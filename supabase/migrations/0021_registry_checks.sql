-- AlignMD — 0021 free registry checks
-- Run after 0020. Idempotent for the policies. Do not run from CI.
--
-- Stores the latest NPPES (NPI) and OIG LEIE results for a clinician.
-- Both sources are free public files/APIs. No vendor key is required.
-- Apply this file by hand in the Supabase SQL editor.

create table if not exists provider_registry_checks (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  kind text not null check (kind in ('nppes', 'oig_leie')),
  status text not null check (status in (
    'match', 'mismatch', 'not_found', 'clear', 'excluded', 'review', 'unavailable'
  )),
  npi text,
  summary text not null,
  detail jsonb not null default '{}'::jsonb,
  checked_at timestamptz not null default now(),
  checked_by uuid references app_users(id)
);

create index if not exists provider_registry_checks_lookup
  on provider_registry_checks (provider_id, kind, checked_at desc);

alter table provider_registry_checks enable row level security;

drop policy if exists registry_checks_staff on provider_registry_checks;
create policy registry_checks_staff on provider_registry_checks
  for all using (is_staff()) with check (is_staff());

drop policy if exists registry_checks_self on provider_registry_checks;
create policy registry_checks_self on provider_registry_checks
  for select using (provider_id = current_provider_id());
