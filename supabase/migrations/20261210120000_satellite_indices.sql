-- Satellite indices: uploaded field sets, index runs and their results.
-- Run once in the Supabase SQL editor (or with `supabase db push`).
--
-- Who can see what:
--   * Signed-in users (role "authenticated") can read and write everything here.
--   * Anonymous visitors can see nothing.
--   * The worker uses the service-role key, which bypasses RLS.
-- Turn off public sign-ups in Supabase (Authentication > Sign In / Providers)
-- and invite users, so only your team can sign in.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Field sets: one upload of field boundaries
-- ---------------------------------------------------------------------------
create table if not exists public.field_sets (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  source_file   text,
  field_count   integer not null default 0,
  id_column     text,
  date_column   text,
  cycle_column  text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);

create table if not exists public.sat_fields (
  id            uuid primary key default gen_random_uuid(),
  field_set_id  uuid not null references public.field_sets(id) on delete cascade,
  field_code    text not null,
  plant_date    date,                 -- recorded plant / ratoon date
  crop_cycle    text,                 -- e.g. PLANT CROP, RATOON 1
  area_ha       numeric(12, 4),
  geometry      jsonb not null,       -- GeoJSON Polygon / MultiPolygon, EPSG:4326
  attributes    jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index if not exists sat_fields_set_idx on public.sat_fields (field_set_id);

-- ---------------------------------------------------------------------------
-- Runs: what to compute; the worker picks up QUEUED runs
-- ---------------------------------------------------------------------------
create table if not exists public.sat_runs (
  id                  uuid primary key default gen_random_uuid(),
  run_no              bigint generated always as identity,
  field_set_id        uuid not null references public.field_sets(id) on delete cascade,
  name                text,
  indices             text[] not null,
  start_date          date not null,
  end_date            date not null,
  aggregation         text not null default 'monthly_mean'
                      check (aggregation in ('monthly_mean', 'monthly_median', 'monthly_max', 'weekly_mean', 'scene')),
  cloud_threshold     numeric(4, 2) not null default 0.60,   -- Cloud Score+ cs_cdf
  min_clear_fraction  numeric(4, 2) not null default 0.70,   -- share of the field that must be clear
  detect_seasons      boolean not null default true,
  status              text not null default 'QUEUED'
                      check (status in ('QUEUED', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED')),
  progress            integer not null default 0,            -- 0-100
  message             text,
  scenes_used         integer,
  rows_saved          integer,
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  started_at          timestamptz,
  finished_at         timestamptz,
  constraint sat_runs_period_chk check (end_date > start_date)
);
create index if not exists sat_runs_status_idx on public.sat_runs (status, created_at);

-- One row per field per period (month, week or scene). Index values live in
-- `values` as {"NDRE": 0.41, "CIre": 2.9}, so new indices need no schema change.
create table if not exists public.sat_values (
  id              bigint generated always as identity primary key,
  run_id          uuid not null references public.sat_runs(id) on delete cascade,
  field_id        uuid not null references public.sat_fields(id) on delete cascade,
  period_start    date not null,
  n_scenes        integer not null default 0,
  clear_fraction  numeric(5, 3),
  "values"        jsonb not null default '{}'::jsonb
);
create index if not exists sat_values_run_field_idx on public.sat_values (run_id, field_id, period_start);

create table if not exists public.sat_harvests (
  id            bigint generated always as identity primary key,
  run_id        uuid not null references public.sat_runs(id) on delete cascade,
  field_id      uuid not null references public.sat_fields(id) on delete cascade,
  harvest_date  date not null,
  window_start  date,
  window_end    date,
  window_days   integer,
  index_before  numeric(8, 4),
  index_after   numeric(8, 4)
);
create index if not exists sat_harvests_run_field_idx on public.sat_harvests (run_id, field_id);

create table if not exists public.sat_field_summary (
  run_id                  uuid not null references public.sat_runs(id) on delete cascade,
  field_id                uuid not null references public.sat_fields(id) on delete cascade,
  periods_with_data       integer,
  periods_total           integer,
  latest                  jsonb,       -- latest period's values
  date_check              text,        -- match / partial / mismatch / no data / no date
  harvests_detected       integer,
  harvests_after_record   integer,
  cycle_now               text,
  current_season_start    date,
  current_age_months      numeric(6, 1),
  stage                   text,        -- growing / harvest due / overdue / not cane-like
  expected_harvest_from   date,
  expected_harvest_typical date,
  expected_harvest_to     date,
  cane_confidence         text,        -- high / medium / low
  details                 jsonb,
  primary key (run_id, field_id)
);

-- ---------------------------------------------------------------------------
-- Row level security: signed-in users only
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['field_sets', 'sat_fields', 'sat_runs', 'sat_values', 'sat_harvests', 'sat_field_summary']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "signed-in users" on public.%I', t);
    execute format('create policy "signed-in users" on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- Keep field_sets.field_count in step with its fields
create or replace function public.sat_update_field_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.field_sets fs
     set field_count = (select count(*) from public.sat_fields f where f.field_set_id = fs.id)
   where fs.id = coalesce(new.field_set_id, old.field_set_id);
  return null;
end $$;

drop trigger if exists sat_fields_count_trg on public.sat_fields;
create trigger sat_fields_count_trg
after insert or delete on public.sat_fields
for each row execute function public.sat_update_field_count();
