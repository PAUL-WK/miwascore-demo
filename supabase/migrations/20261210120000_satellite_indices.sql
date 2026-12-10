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
--   parcels              every parcel in every layer, by PlotNo (unique across all layers)
--   farmers              farmers, recognised by ID number on re-import
--   farmer_parcels       which farmers hold which parcels (a parcel can have several farmers)
--   loans, loan_parcels  loans to a farmer, against one or more of that farmer's parcels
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
  plot_no_column     text,                  -- source column used as PlotNo (blank values get PLT-000001, ...)
  plant_date_column  text,                  -- recorded plant / ratoon date
  crop_cycle_column  text,                  -- e.g. PLANT CROP, RATOON 1
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Parcels: every row of every layer table, by PlotNo
-- ---------------------------------------------------------------------------
create sequence if not exists public.plot_no_seq;

create table if not exists public.parcels (
  plot_no     text primary key,              -- e.g. PLT-000001, or the PlotNo given in the upload
  layer_id    uuid not null references public.layers(id) on delete cascade,
  gid         bigint not null,               -- row in the layer table
  field_code  text,
  area_ha     numeric(12, 4),
  created_at  timestamptz not null default now(),
  unique (layer_id, gid)
);

-- Next free system PlotNo (skips any code already given by hand)
create or replace function public.next_plot_no() returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  loop
    v := 'PLT-' || lpad(nextval('public.plot_no_seq')::text, 6, '0');
    exit when not exists (select 1 from public.parcels where plot_no = v);
  end loop;
  return v;
end $$;

-- Create the table for a new upload. Column names and types are checked here,
-- not trusted from the browser.
create or replace function public.create_layer(
  p_name text,
  p_source_file text,
  p_geometry_type text,
  p_columns jsonb,
  p_field_id_column text default null,
  p_plant_date_column text default null,
  p_crop_cycle_column text default null,
  p_plot_no_column text default null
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
    if col !~ '^[a-z_][a-z0-9_]{0,62}$' or col in ('gid', 'plot_no', 'geom', 'area_ha', 'created_at') then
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
    'create table public.%I (gid bigint generated always as identity primary key, plot_no text not null unique, %s'
    'geom geometry(MultiPolygon, 4326) not null, area_ha numeric(12, 4), created_at timestamptz not null default now())',
    tbl, defs);
  execute format('create index on public.%I using gist (geom)', tbl);
  execute format('alter table public.%I enable row level security', tbl);
  execute format('create policy "signed-in users" on public.%I for all to authenticated using (true) with check (true)', tbl);
  execute format('revoke all on public.%I from anon', tbl);
  execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', tbl);

  insert into public.layers (name, table_name, source_file, geometry_type, columns,
                             field_id_column, plant_date_column, crop_cycle_column, plot_no_column)
  values (trim(p_name), tbl, p_source_file, p_geometry_type, coalesce(p_columns, '[]'::jsonb),
          p_field_id_column, p_plant_date_column, p_crop_cycle_column, p_plot_no_column)
  returning * into lyr;

  notify pgrst, 'reload schema';
  return lyr;
end $$;

-- Add features to a layer table: used for the first upload and to add more rows later
-- (one or a few polygons, e.g. drawn while verifying). Returns the gids of the new rows.
-- p_features: [{ "properties": { column: value, "plot_no": optional }, "geometry": GeoJSON }].
-- Property keys are the table column names; unknown keys are ignored. Geometries are made valid and
-- stored as MultiPolygon. Rows without a plot_no get the next PLT-number; every row is added to parcels.
create or replace function public.insert_layer_features(p_layer_id uuid, p_features jsonb)
returns bigint[]
language plpgsql security definer set search_path = public, extensions as $$
declare
  lyr public.layers;
  cols text;
  scols text;
  code_expr text;
  new_gids bigint[];
  bad text[];
begin
  select * into lyr from public.layers where id = p_layer_id;
  if not found then raise exception 'Layer not found'; end if;

  -- PlotNos given in the batch must be new and not repeated
  select array_agg(q.p order by q.p) into bad from (
    select g.p
      from (select upper(trim(f->'properties'->>'plot_no')) as p from jsonb_array_elements(p_features) f) g
     where coalesce(g.p, '') <> ''
     group by g.p
    having count(*) > 1 or exists (select 1 from public.parcels x where x.plot_no = g.p)
  ) q;
  if bad is not null then
    raise exception 'PlotNo already used: %', array_to_string(bad[1:20], ', ');
  end if;

  code_expr := case when lyr.field_id_column is null then 'null::text' else format('%I::text', lyr.field_id_column) end;

  select coalesce(string_agg(format('%I', x->>'column'), ', ') || ', ', ''),
         coalesce(string_agg(format('s.%I', x->>'column'), ', ') || ', ', '')
    into cols, scols
    from jsonb_array_elements(lyr.columns) x;

  execute format($q$
    with ins as (
      insert into public.%1$I (plot_no, %2$s geom, area_ha)
      select coalesce(nullif(upper(trim(s.plot_no)), ''), public.next_plot_no()),
             %3$s s.g, round((ST_Area(s.g::geography) / 10000)::numeric, 4)
        from (
          select r.*, ST_Multi(ST_CollectionExtract(ST_MakeValid(
                   ST_SetSRID(ST_GeomFromGeoJSON(f->>'geometry'), 4326)), 3)) as g
            from jsonb_array_elements($1) f
            cross join lateral jsonb_populate_record(null::public.%1$I, coalesce(f->'properties', '{}'::jsonb)) r
        ) s
       where not ST_IsEmpty(s.g)
      returning gid, plot_no, area_ha, %4$s as field_code
    ), reg as (
      insert into public.parcels (plot_no, layer_id, gid, field_code, area_ha)
      select plot_no, $2, gid, field_code, area_ha from ins
      returning gid
    )
    select coalesce(array_agg(gid order by gid), '{}') from reg
  $q$, lyr.table_name, cols, scols, code_expr) using p_features, p_layer_id into new_gids;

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
returns table (gid bigint, plot_no text, field_code text, plant_date date, crop_cycle text, area_ha numeric, geometry jsonb)
language plpgsql stable security definer set search_path = public, extensions as $$
declare lyr public.layers;
begin
  select * into lyr from public.layers where id = p_layer_id;
  if not found then raise exception 'Layer not found'; end if;
  return query execute format(
    'select t.gid, t.plot_no, %s, %s, %s, t.area_ha, ST_AsGeoJSON(t.geom, 7)::jsonb from public.%I t order by t.gid',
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
  if exists (select 1 from public.loan_parcels lp join public.parcels p using (plot_no) where p.layer_id = p_layer_id) then
    raise exception 'Some parcels in this layer are used in loans. Remove them from the loans first.';
  end if;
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
  plot_no       text,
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
  plot_no            text,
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
  plot_no                   text,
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


-- ---------------------------------------------------------------------------
-- Farmers and their parcels
-- ---------------------------------------------------------------------------
create sequence if not exists public.farmer_no_seq;

create table if not exists public.farmers (
  id          uuid primary key default gen_random_uuid(),
  farmer_no   text not null unique default ('FRM-' || lpad(nextval('public.farmer_no_seq')::text, 6, '0')),
  full_name   text not null,
  id_number   text unique,                   -- national ID: the same ID on a re-import updates this farmer
  phone       text,
  attributes  jsonb not null default '{}'::jsonb,   -- any other columns from the import
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- A farmer can hold many parcels, and a parcel can have several farmers (joint owners, family)
create table if not exists public.farmer_parcels (
  farmer_id   uuid not null references public.farmers(id) on delete cascade,
  plot_no     text not null references public.parcels(plot_no) on delete cascade on update cascade,
  role        text not null default 'owner',  -- owner / co-owner / family / tenant ...
  share_pct   numeric(5, 2) check (share_pct is null or (share_pct > 0 and share_pct <= 100)),
  created_at  timestamptz not null default now(),
  primary key (farmer_id, plot_no)
);
create index if not exists farmer_parcels_plot_idx on public.farmer_parcels (plot_no);

-- Import farmers and attach them to parcels by PlotNo.
-- p_rows: [{ "plot_no", "full_name", "id_number", "phone", "role", "share_pct", "attributes": {} }]
-- One row per farmer per parcel; a farmer with several parcels appears on several rows.
-- Returns counts and the rows that could not be attached.
create or replace function public.import_farmers(p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  i int := 0;
  fid uuid;
  nm text; idn text; ph text; plot text; rl text; shr numeric; attrs jsonb;
  created uuid[] := '{}';
  updated uuid[] := '{}';
  seen jsonb := '{}'::jsonb;           -- farmers without an ID number, by name + phone, within this import
  links int := 0;
  unknown jsonb := '[]'::jsonb;
  skipped jsonb := '[]'::jsonb;
  no_plot int := 0;
  no_id int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    i := i + 1;
    nm := nullif(trim(r->>'full_name'), '');
    idn := nullif(trim(r->>'id_number'), '');
    ph := nullif(trim(r->>'phone'), '');
    plot := nullif(upper(trim(r->>'plot_no')), '');
    rl := coalesce(nullif(lower(trim(r->>'role')), ''), 'owner');
    shr := nullif(trim(r->>'share_pct'), '')::numeric;
    attrs := coalesce(r->'attributes', '{}'::jsonb);

    if idn is not null then
      select id into fid from public.farmers where id_number = idn;
      if found then
        update public.farmers
           set full_name = coalesce(nm, full_name), phone = coalesce(ph, phone),
               attributes = attributes || attrs, updated_at = now()
         where id = fid;
        if not fid = any(created) and not fid = any(updated) then updated := updated || fid; end if;
      elsif nm is null then
        skipped := skipped || jsonb_build_object('row', i, 'reason', 'no name for a new farmer');
        continue;
      else
        insert into public.farmers (full_name, id_number, phone, attributes)
        values (nm, idn, ph, attrs) returning id into fid;
        created := created || fid;
      end if;
    else
      if nm is null then
        skipped := skipped || jsonb_build_object('row', i, 'reason', 'no name and no ID number');
        continue;
      end if;
      fid := (seen->>(lower(nm) || '|' || coalesce(ph, '')))::uuid;
      if fid is null then
        insert into public.farmers (full_name, phone, attributes) values (nm, ph, attrs) returning id into fid;
        created := created || fid;
        no_id := no_id + 1;
        seen := seen || jsonb_build_object(lower(nm) || '|' || coalesce(ph, ''), fid);
      end if;
    end if;

    if plot is null then
      no_plot := no_plot + 1;
      continue;
    end if;
    if not exists (select 1 from public.parcels where plot_no = plot) then
      unknown := unknown || jsonb_build_object('row', i, 'plot_no', plot, 'farmer', coalesce(nm, idn));
      continue;
    end if;
    insert into public.farmer_parcels (farmer_id, plot_no, role, share_pct)
    values (fid, plot, rl, shr)
    on conflict (farmer_id, plot_no) do update set role = excluded.role, share_pct = excluded.share_pct;
    links := links + 1;
  end loop;

  return jsonb_build_object(
    'rows', i,
    'farmers_created', coalesce(array_length(created, 1), 0),
    'farmers_updated', coalesce(array_length(updated, 1), 0),
    'farmers_without_id', no_id,
    'parcels_linked', links,
    'rows_without_plot', no_plot,
    'unknown_plots', unknown,
    'skipped', skipped);
end $$;

-- ---------------------------------------------------------------------------
-- Loans: to a farmer, against one or more of that farmer's parcels
-- ---------------------------------------------------------------------------
create sequence if not exists public.loan_no_seq;

create table if not exists public.loans (
  id            uuid primary key default gen_random_uuid(),
  loan_no       text not null unique default ('LN-' || lpad(nextval('public.loan_no_seq')::text, 6, '0')),
  farmer_id     uuid not null references public.farmers(id) on delete restrict,
  amount_kes    numeric(14, 2) not null check (amount_kes > 0),
  purpose       text,
  status        text not null default 'DRAFT'
                check (status in ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'DISBURSED', 'REPAID', 'DEFAULTED', 'CLOSED')),
  applied_on    date not null default current_date,
  disbursed_on  date,
  due_date      date,
  notes         text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists loans_farmer_idx on public.loans (farmer_id);

create table if not exists public.loan_parcels (
  loan_id  uuid not null references public.loans(id) on delete cascade,
  plot_no  text not null references public.parcels(plot_no) on delete restrict on update cascade,
  primary key (loan_id, plot_no)
);

-- A loan can only be secured on parcels its farmer holds
create or replace function public.loan_parcel_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.farmer_parcels fp join public.loans l on l.farmer_id = fp.farmer_id
     where l.id = new.loan_id and fp.plot_no = new.plot_no) then
    raise exception 'Parcel % is not held by the loan''s farmer', new.plot_no;
  end if;
  return new;
end $$;
drop trigger if exists loan_parcels_check_trg on public.loan_parcels;
create trigger loan_parcels_check_trg before insert or update on public.loan_parcels
for each row execute function public.loan_parcel_check();

-- ---------------------------------------------------------------------------
-- Overviews for the app (security_invoker: they follow the caller's access rules)
-- ---------------------------------------------------------------------------
-- Latest finished satellite result per parcel
create or replace view public.parcel_latest_status with (security_invoker = true) as
select distinct on (fs.layer_id, fs.gid)
       p.plot_no, fs.layer_id, fs.gid, r.id as run_id, r.run_no, r.finished_at,
       fs.date_check, fs.cycle_now, fs.stage, fs.expected_harvest_typical, fs.cane_confidence,
       fs.latest, fs.latest_period
  from public.field_status fs
  join public.index_runs r on r.id = fs.run_id and r.status = 'DONE'
  join public.parcels p on p.layer_id = fs.layer_id and p.gid = fs.gid
 order by fs.layer_id, fs.gid, r.finished_at desc nulls last;

create or replace view public.parcel_overview with (security_invoker = true) as
select p.plot_no, p.layer_id, l.name as layer_name, l.table_name, p.gid, p.field_code, p.area_ha, p.created_at,
       coalesce((select jsonb_agg(jsonb_build_object('farmer_id', f.id, 'farmer_no', f.farmer_no, 'full_name', f.full_name,
                                                     'role', fp.role, 'share_pct', fp.share_pct) order by f.full_name)
                   from public.farmer_parcels fp join public.farmers f on f.id = fp.farmer_id
                  where fp.plot_no = p.plot_no), '[]'::jsonb) as farmers,
       s.stage, s.cane_confidence, s.cycle_now, s.date_check, s.expected_harvest_typical, s.run_no as status_run_no, s.run_id as status_run_id
  from public.parcels p
  join public.layers l on l.id = p.layer_id
  left join public.parcel_latest_status s on s.plot_no = p.plot_no;

create or replace view public.farmer_overview with (security_invoker = true) as
select f.*,
       (select count(*) from public.farmer_parcels fp where fp.farmer_id = f.id) as parcel_count,
       (select coalesce(sum(p.area_ha), 0) from public.farmer_parcels fp join public.parcels p using (plot_no) where fp.farmer_id = f.id) as total_area_ha,
       (select coalesce(array_agg(fp.plot_no order by fp.plot_no), '{}') from public.farmer_parcels fp where fp.farmer_id = f.id) as plot_nos,
       (select count(*) from public.loans x where x.farmer_id = f.id) as loan_count,
       (select coalesce(sum(x.amount_kes), 0) from public.loans x where x.farmer_id = f.id and x.status in ('DISBURSED', 'DEFAULTED')) as outstanding_kes
  from public.farmers f;

create or replace view public.loan_overview with (security_invoker = true) as
select l.*, f.farmer_no, f.full_name as farmer_name, f.id_number as farmer_id_number, f.phone as farmer_phone,
       (select coalesce(array_agg(lp.plot_no order by lp.plot_no), '{}') from public.loan_parcels lp where lp.loan_id = l.id) as plot_nos,
       (select coalesce(sum(p.area_ha), 0) from public.loan_parcels lp join public.parcels p using (plot_no) where lp.loan_id = l.id) as area_ha
  from public.loans l
  join public.farmers f on f.id = l.farmer_id;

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
  foreach t in array array['layers', 'parcels', 'index_runs', 'indices', 'indices_harmonized',
                           'harvest_events', 'crop_seasons', 'field_status',
                           'farmers', 'farmer_parcels', 'loans', 'loan_parcels']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "signed-in users" on public.%I', t);
    execute format('create policy "signed-in users" on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

revoke execute on function public.create_layer(text, text, text, jsonb, text, text, text, text) from public, anon;
revoke execute on function public.insert_layer_features(uuid, jsonb) from public, anon;
revoke execute on function public.layer_fields(uuid) from public, anon;
revoke execute on function public.layer_rows(uuid, integer, integer) from public, anon;
revoke execute on function public.drop_layer(uuid) from public, anon;
revoke execute on function public.add_index_column(text) from public, anon, authenticated;
revoke execute on function public.import_farmers(jsonb) from public, anon;
revoke execute on function public.next_plot_no() from public, anon, authenticated;
grant execute on function public.create_layer(text, text, text, jsonb, text, text, text, text) to authenticated, service_role;
grant execute on function public.insert_layer_features(uuid, jsonb) to authenticated, service_role;
grant execute on function public.layer_fields(uuid) to authenticated, service_role;
grant execute on function public.layer_rows(uuid, integer, integer) to authenticated, service_role;
grant execute on function public.drop_layer(uuid) to authenticated, service_role;
grant execute on function public.add_index_column(text) to service_role;
grant execute on function public.import_farmers(jsonb) to authenticated, service_role;
revoke all on public.parcel_latest_status, public.parcel_overview, public.farmer_overview, public.loan_overview from anon;
grant select on public.parcel_latest_status, public.parcel_overview, public.farmer_overview, public.loan_overview to authenticated, service_role;
grant usage on sequence public.farmer_no_seq, public.loan_no_seq to authenticated, service_role;
