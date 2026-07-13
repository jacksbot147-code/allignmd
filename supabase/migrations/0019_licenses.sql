-- AlignMD — 0019 NPI/NPPES + license verification & monitoring (spec S04)
--
-- Real NPPES identity/taxonomy + license PSV and continuous monitoring, per
-- clinician × state × profession, aligned to NCQA-2025 (90/120-day windows,
-- ≤30-day monitoring). NPI is identity only, never a license-status source.
-- Compact awareness: a home-state license event can collapse privileges across
-- all compact states at once (home_state_multistate_impact).
--
-- Apply AFTER 0009/0011/0014/0015 and 0016. Draft — test before applying.
-- Not legal advice.

create type nppes_type       as enum ('NPI-1','NPI-2');
create type license_status   as enum ('active','inactive','expired','suspended','revoked','probation','unknown');
create type compact_type     as enum ('NLC','IMLC','PT','OT','ASLP');
create type psv_source       as enum ('Nursys','FCVS','state_board','FSMB','manual');
create type monitor_source   as enum ('Nursys_eNotify','FSMB','state_board','SAM_gov','manual');
create type monitor_event    as enum ('status_change','expiration_upcoming','disciplinary_action','reverify','privilege_risk');
create type verification_job_type as enum ('nppes_sync','nursys_poll','fsmb_poll','expiration_scan','reverify_sweep');

create table npi_records (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  npi text unique not null,
  enumeration_type nppes_type,
  legal_name text,
  sole_proprietor boolean,
  primary_taxonomy_code text,
  primary_taxonomy_desc text,
  taxonomies jsonb not null default '[]'::jsonb,
  nppes_last_updated date,
  fetched_at timestamptz not null default now(),
  sync_status text
);
create index on npi_records (provider_id);

create table licenses (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  profession text not null,               -- MD|DO|RN|LPN|NP|PA|CRNA|PT|OT|SLP
  state char(2) not null,
  license_number text,
  status license_status not null default 'unknown',
  is_home_state boolean not null default false,
  is_compact_privilege boolean not null default false,
  compact compact_type,
  issue_date date,
  expiration_date date,
  psv_source psv_source,
  psv_evidence_ref text,
  psv_verified_at timestamptz,
  ncqa_currency_deadline date,
  disciplinary_flag boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on licenses (provider_id);
create index on licenses (state);
create index on licenses (expiration_date);

-- APPEND-ONLY status/discipline feed log.
create table license_monitor_events (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null references licenses(id) on delete cascade,
  provider_id uuid not null references providers(id) on delete cascade,
  source monitor_source not null,
  event_type monitor_event not null,
  prior_status text,
  new_status text,
  detail jsonb,
  detected_at timestamptz not null default now(),
  home_state_multistate_impact boolean not null default false
);
create index on license_monitor_events (license_id);
create index on license_monitor_events (provider_id);

create table verification_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type verification_job_type not null,
  provider_id uuid references providers(id) on delete cascade,
  run_at timestamptz not null default now(),
  next_due_at timestamptz,
  status text,
  result jsonb
);

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table npi_records            enable row level security;
alter table licenses               enable row level security;
alter table license_monitor_events enable row level security;
alter table verification_jobs      enable row level security;

create policy npi_provider on npi_records for select using (provider_id = current_provider_id());
create policy npi_staff on npi_records for all using (is_staff()) with check (is_staff());

create policy licenses_provider on licenses for select using (provider_id = current_provider_id());
create policy licenses_staff on licenses for all using (is_staff()) with check (is_staff());

-- append-only monitor events (staff read + insert; no update/delete policy).
create policy monitor_staff_read on license_monitor_events for select using (is_staff());
create policy monitor_staff_insert on license_monitor_events for insert with check (is_staff());

create policy verjobs_staff on verification_jobs for all using (is_staff()) with check (is_staff());

-- ── audit triggers ───────────────────────────────────────────────────────────
create trigger audit_licenses after insert or update or delete on licenses for each row execute function audit_trigger();
