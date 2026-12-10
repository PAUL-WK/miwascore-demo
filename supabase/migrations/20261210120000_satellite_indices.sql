-- Satellite indices: uploaded layers, index runs and their results.
-- Run once in the Supabase SQL editor (or with `supabase db push`).
--
-- Tables (all in public):
--   layers               one row per uploaded layer
--   lyr_<name>           one table per upload: every column of the file + geom (created by create_layer)
--   index_runs           what to compute: layer, indices, period, harmonisation, settings, status
--   indices              raw values: one row per field per Sentinel-2 scene, one column per index
--   indices_harmonized   the series for graphs: one row per field per month (or week), one column per index
--   harvest_events       harvests found per field
--   crop_seasons         seasons per field (plant crop, ratoon 1, ...)
--   field_status         one row per field per run: date check, cycle now, stage, expected harvest
--
-- Access: signed-in users (role "authenticated") can read and write; anonymous
-- visitors see nothing. The worker uses the service-role key.
-- Turn off public sign-ups in Supabase and invite users.

create extension if not exists postgis with schema extensions;

-- ---------------------------------------------------------------------------
-- Layers
-- ---------------------------------------------------------------------------
create table if not exists public.layers (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  table_name         text not null unique,
  source_file        text,
  geometry_type      text,
  srid               integer not null default 4326,
  feature_count      integer not null default 0,
  bbox               jsonb,                 -- [xmin, ymin, xmax, ymax]
  columns            jsonb not null default '[]'::jsonb,   -- [{ "name": source name, "column": table column, "type": ... }]
  field_id_column    text,                  -- column holding the field / parcel id
  plant_date_column  text,                  -- recorded plant / ratoon date
  crop_cycle_column  text,                  -- e.g. PLANT CROP, RATOON 1
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now()
);

-- Create the table for a new upload. Column names and types are checked here,
-- not trusted from the browser.
create or replace function public.create_layer(
  p_name text,
  p_source_file text,
  p_geometry_type text,
  p_columns jsonb,
  p_field_id_column text default null,
  p_plant_date_column text default null,
  p_crop_cycle_column text default null
) returns public.layers
language plpgsql security definer set search_path = public, extensions as $$
declare
  base text;
  tbl text;
  n int := 1;
  c jsonb;
  defs text := '';
  col text;
  typ text;
  cols text[] := '{}';
  lyr public.layers;
begin
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Layer name is required';
  end if;

  for c in select * from jsonb_array_elements(coalesce(p_columns, '[]'::jsonb)) loop
    col := c->>'column';
    typ := c->>'type';
    if col !~ '^[a-z_][a-z0-9_]{0,62}$' or col in ('gid', 'geom', 'area_ha', 'created_at') then
      raise exception 'Column name "%" is not allowed', col;
    end if;
    if typ not in ('text', 'numeric', 'integer', 'date', 'boolean') then
      raise exception 'Column type "%" is not allowed', typ;
    end if;
    if col = any(cols) then
      raise exception 'Column "%" appears twice', col;
    end if;
    cols := cols || col;
    defs := defs || format('%I %s, ', col, typ);
  end loop;

  if p_field_id_column is not null and not p_field_id_column = any(cols) then
    raise exception 'Field ID column "%" is not in the layer', p_field_id_column;
  end if;
  if p_crop_cycle_column is not null and not p_crop_cycle_column = any(cols) then
    raise exception 'Crop cycle column "%" is not in the layer', p_crop_cycle_column;
  end if;
  if p_plant_date_column is not null and not exists (
       select 1 from jsonb_array_elements(p_columns) x
        where x->>'column' = p_plant_date_column and x->>'type' = 'date') then
    raise exception 'Plant date column "%" must be a date column', p_plant_date_column;
  end if;

  base := 'lyr_' || left(trim(both '_' from regexp_replace(lower(p_name), '[^a-z0-9]+', '_', 'g')), 50);
  if base = 'lyr_' then base := 'lyr_layer'; end if;
  tbl := base;
  while to_regclass('public.' || quote_ident(tbl)) is not null loop
    n := n + 1;
    tbl := base || '_' || n;
  end loop;

  execute format(
    'create table public.%I (gid bigint generated always as identity primary key, %s'
    'geom geometry(MultiPolygon, 4326) not null, area_ha numeric(12, 4), created_at timestamptz not null default now())',
    tbl, defs);
  execute format('create index on public.%I using gist (geom)', tbl);
  execute format('alter table public.%I enable row level security', tbl);
  execute format('create policy "signed-in users" on public.%I for all to authenticated using (true) with check (true)', tbl);
  execute format('revoke all on public.%I from anon', tbl);
  execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', tbl);

  insert into public.layers (name, table_name, source_file, geometry_type, columns,
                             field_id_column, plant_date_column, crop_cycle_column)
  values (trim(p_name), tbl, p_source_file, p_geometry_type, coalesce(p_columns, '[]'::jsonb),
          p_field_id_column, p_plant_date_column, p_crop_cycle_column)
  returning * into lyr;

  notify pgrst, 'reload schema';
  return lyr;
end $$;

-- Add features to a layer table: used for the first upload and to add more rows later
-- (one or a few polygons, e.g. drawn while verifying). Returns the gids of the new rows.
-- p_features: [{ "properties": { column: value }, "geometry": GeoJSON }]. Property keys are the
-- table column names; unknown keys are ignored. Geometries are made valid and stored as MultiPolygon.
create or replace function public.insert_layer_features(p_layer_id uuid, p_features jsonb)
returns bigint[]
language plpgsql security definer set search_path = public, extensions as $$
declare
  lyr public.layers;
  cols text;
  scols text;
  new_gids bigint[];
begin
  select * into lyr from public.layers where id = p_layer_id;
  if not found then raise exception 'Layer not found'; end if;

  select coalesce(string_agg(format('%I', x->>'column'), ', ') || ', ', ''),
         coalesce(string_agg(format('s.%I', x->>'column'), ', ') || ', ', '')
    into cols, scols
    from jsonb_array_elements(lyr.columns) x;

  execute format($q$
    with ins as (
      insert into public.%1$I (%2$s geom, area_ha)
      select %3$s s.g, round((ST_Area(s.g::geography) / 10000)::numeric, 4)
        from (
          select r.*, ST_Multi(ST_CollectionExtract(ST_MakeValid(
                   ST_SetSRID(ST_GeomFromGeoJSON(f->>'geometry'), 4326)), 3)) as g
            from jsonb_array_elements($1) f
            cross join lateral jsonb_populate_record(null::public.%1$I, coalesce(f->'properties', '{}'::jsonb)) r
        ) s
       where not ST_IsEmpty(s.g)
      returning gid
    )
    select coalesce(array_agg(gid order by gid), '{}') from ins
  $q$, lyr.table_name, cols, scols) using p_features into new_gids;

  execute format($q$
    update public.layers l
       set feature_count = t.cnt,
           bbox = jsonb_build_array(ST_XMin(t.e), ST_YMin(t.e), ST_XMax(t.e), ST_YMax(t.e))
      from (select count(*) as cnt, ST_Extent(geom) as e from public.%I) t
     where l.id = $1
  $q$, lyr.table_name) using p_layer_id;

  return new_gids;
end $$;

-- The fields of a layer as the worker needs them (works with limit/offset through the API)
create or replace function public.layer_fields(p_layer_id uuid)
returns table (gid bigint, field_code text, plant_date date, crop_cycle text, area_ha numeric, geometry jsonb)
language plpgsql stable security definer set search_path = public, extensions as $$
declare lyr public.layers;
begin
  select * into lyr from public.layers where id = p_layer_id;
  if not found then raise exception 'Layer not found'; end if;
  return query execute format(
    'select t.gid, %s, %s, %s, t.area_ha, ST_AsGeoJSON(t.geom, 7)::jsonb from public.%I t order by t.gid',
    case when lyr.field_id_column is null then 't.gid::text' else format('t.%I::text', lyr.field_id_column) end,
    case when lyr.plant_date_column is null then 'null::date' else format('t.%I', lyr.plant_date_column) end,
    case when lyr.crop_cycle_column is null then 'null::text' else format('upper(trim(t.%I::text))', lyr.crop_cycle_column) end,
    lyr.table_name);
end $$;

-- A page of a layer's rows (without geometry), for viewing in the app
create or replace function public.layer_rows(p_layer_id uuid, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare lyr public.layers; out jsonb;
begin
  select * into lyr from public.layers where id = p_layer_id;
  if not found then raise exception 'Layer not found'; end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t) - ''geom'' order by t.gid), ''[]''::jsonb)
       from (select * from public.%I order by gid limit %s offset %s) t',
    lyr.table_name, least(greatest(p_limit, 1), 500), greatest(p_offset, 0))
    into out;
  return out;
end $$;

-- Remove a layer: its table, its runs and all their results
create or replace function public.drop_layer(p_layer_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare lyr public.layers;
begin
  select * into lyr from public.layers where id = p_layer_id;
  if not found then return; end if;
  execute format('drop table if exists public.%I', lyr.table_name);
  delete from public.layers where id = p_layer_id;
  notify pgrst, 'reload schema';
end $$;

-- ---------------------------------------------------------------------------
-- Runs
-- ---------------------------------------------------------------------------
create table if not exists public.index_runs (
  id                  uuid primary key default gen_random_uuid(),
  run_no              bigint generated always as identity,
  layer_id            uuid not null references public.layers(id) on delete cascade,
  feature_gids        bigint[],              -- only these rows of the layer; null = every row
  name                text,
  indices             text[] not null,       -- column names, e.g. {ndre, cire}
  start_date          date not null,
  end_date            date not null,
  period              text not null default 'month' check (period in ('month', 'week', 'scene')),
  stat                text not null default 'mean'  check (stat in ('mean', 'median', 'max')),
  cloud_threshold     numeric(4, 2) not null default 0.60,   -- Cloud Score+ cs_cdf
  min_clear_fraction  numeric(4, 2) not null default 0.70,   -- share of the field that must be clear
  detect_seasons      boolean not null default true,
  status              text not null default 'QUEUED'
                      check (status in ('QUEUED', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED')),
  progress            integer not null default 0,
  message             text,
  scenes_used         integer,
  rows_saved          integer,
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  started_at          timestamptz,
  finished_at         timestamptz,
  constraint index_runs_period_chk check (end_date > start_date)
);
create index if not exists index_runs_status_idx on public.index_runs (status, created_at);

-- ---------------------------------------------------------------------------
-- Raw computations: one row per field per scene, one column per index
-- ---------------------------------------------------------------------------
create table if not exists public.indices (
  id              bigint generated always as identity primary key,
  run_id          uuid not null references public.index_runs(id) on delete cascade,
  layer_id        uuid not null references public.layers(id) on delete cascade,
  gid             bigint not null,           -- row in the layer table
  scene_date      date not null,
  satellite       text,
  clear_pixels    integer,
  field_pixels    integer,
  clear_fraction  numeric(5, 3),
  ndre            double precision,
  cire            double precision,
  cigreen         double precision,
  cvi             double precision,
  ndvi            double precision,
  evi             double precision,
  ndmi            double precision,
  unique (run_id, gid, scene_date)
);

-- ---------------------------------------------------------------------------
-- Harmonised series for graphs: one row per field per period, one column per index
-- ---------------------------------------------------------------------------
create table if not exists public.indices_harmonized (
  id              bigint generated always as identity primary key,
  run_id          uuid not null references public.index_runs(id) on delete cascade,
  layer_id        uuid not null references public.layers(id) on delete cascade,
  gid             bigint not null,
  period          text not null,             -- month / week / scene
  stat            text not null,             -- mean / median / max
  period_start    date not null,
  n_scenes        integer not null,
  clear_fraction  numeric(5, 3),
  ndre            double precision,
  cire            double precision,
  cigreen         double precision,
  cvi             double precision,
  ndvi            double precision,
  evi             double precision,
  ndmi            double precision,
  unique (run_id, gid, period_start)
);

-- ---------------------------------------------------------------------------
-- Results per field
-- ---------------------------------------------------------------------------
create table if not exists public.harvest_events (
  id            bigint generated always as identity primary key,
  run_id        uuid not null references public.index_runs(id) on delete cascade,
  layer_id      uuid not null references public.layers(id) on delete cascade,
  gid           bigint not null,
  field_code    text,
  harvest_date  date not null,               -- estimate (middle of the window)
  window_start  date,
  window_end    date,
  window_days   integer,
  ndre_before   double precision,
  ndre_after    double precision
);
create index if not exists harvest_events_run_gid_idx on public.harvest_events (run_id, gid);

create table if not exists public.crop_seasons (
  id                 bigint generated always as identity primary key,
  run_id             uuid not null references public.index_runs(id) on delete cascade,
  layer_id           uuid not null references public.layers(id) on delete cascade,
  gid                bigint not null,
  field_code         text,
  season_no          integer not null,
  crop_cycle         text,                   -- PLANT CROP, RATOON 1, ...
  start_date         date,
  end_date           date,                   -- null while the season is still running
  status             text,                   -- harvested / current
  length_months      numeric(6, 1),
  peak_ndre          double precision,
  weeks_full_canopy  integer
);
create index if not exists crop_seasons_run_gid_idx on public.crop_seasons (run_id, gid);

create table if not exists public.field_status (
  run_id                    uuid not null references public.index_runs(id) on delete cascade,
  layer_id                  uuid not null references public.layers(id) on delete cascade,
  gid                       bigint not null,
  field_code                text,
  recorded_plant_date       date,
  recorded_cycle            text,
  area_ha                   numeric(12, 4),
  periods_with_data         integer,
  periods_total             integer,
  latest_period             date,
  latest                    jsonb,         -- latest harmonised values, e.g. {"ndre": 0.38, "cire": 2.4}
  date_check                text,          -- match / partial / mismatch / no data / no date
  harvests_detected         integer,
  harvests_after_record     integer,
  cycle_now                 text,
  current_season_start      date,
  current_age_months        numeric(6, 1),
  stage                     text,          -- growing / harvest due / overdue / not cane-like
  expected_harvest_from     date,
  expected_harvest_typical  date,
  expected_harvest_to       date,
  cane_confidence           text,          -- high / medium / low
  longest_canopy_weeks      integer,
  primary key (run_id, gid)
);

-- Adding a new index later: one call adds the column to both index tables,
-- e.g.  select public.add_index_column('savi');
create or replace function public.add_index_column(p_name text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_name !~ '^[a-z][a-z0-9_]{0,40}$' then
    raise exception 'Index name "%" is not allowed', p_name;
  end if;
  execute format('alter table public.indices add column if not exists %I double precision', p_name);
  execute format('alter table public.indices_harmonized add column if not exists %I double precision', p_name);
  notify pgrst, 'reload schema';
end $$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['layers', 'index_runs', 'indices', 'indices_harmonized',
                           'harvest_events', 'crop_seasons', 'field_status']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "signed-in users" on public.%I', t);
    execute format('create policy "signed-in users" on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

revoke execute on function public.create_layer(text, text, text, jsonb, text, text, text) from public, anon;
revoke execute on function public.insert_layer_features(uuid, jsonb) from public, anon;
revoke execute on function public.layer_fields(uuid) from public, anon;
revoke execute on function public.layer_rows(uuid, integer, integer) from public, anon;
revoke execute on function public.drop_layer(uuid) from public, anon;
revoke execute on function public.add_index_column(text) from public, anon, authenticated;
grant execute on function public.create_layer(text, text, text, jsonb, text, text, text) to authenticated, service_role;
grant execute on function public.insert_layer_features(uuid, jsonb) to authenticated, service_role;
grant execute on function public.layer_fields(uuid) to authenticated, service_role;
grant execute on function public.layer_rows(uuid, integer, integer) to authenticated, service_role;
grant execute on function public.drop_layer(uuid) to authenticated, service_role;
grant execute on function public.add_index_column(text) to service_role;
