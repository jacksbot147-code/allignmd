-- AlignMD — 0016 engagements & worker-classification records (spec S02)
--
-- Persists and versions the decideEngagement(role, state) output from
-- src/lib/engagement.ts as an immutable, defensible W-2/EOR-vs-1099 record per
-- placement, plus an append-only classification audit trail, e-sign contract
-- references, and the shared eor_partners table.
--
-- Apply AFTER pending 0009/0011/0014/0015. Draft — review against the live
-- schema before applying (not yet run against the database). Informational
-- compliance content per the AlignMD regulatory report; not legal advice.

-- ── enums ───────────────────────────────────────────────────────────────────
create type engagement_classification as enum ('W-2', '1099');
create type engagement_model as enum ('W2_DIRECT', 'W2_EOR', '1099_LOCUM');
create type classification_state_test as enum ('strict_abc', 'modified_abc', 'common_law');
create type engagement_status as enum ('proposed', 'active', 'ended', 'reclassified', 'voided');
create type classification_event as enum
  ('created', 'recomputed', 'overridden', 'reclassified', 'counsel_reviewed');
create type contract_type as enum
  ('clinician_agreement', 'facility_msa', 'assignment_sow', 'ic_agreement_1099', 'eor_employment');
create type contract_status as enum ('draft', 'sent', 'signed', 'declined', 'voided');

-- ── eor_partners (shared with billing / S01) ─────────────────────────────────
create table eor_partners (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  ein_ref text,                         -- reference/token, never a raw EIN
  licensed_states text[] not null default '{}',
  services jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

-- ── engagements ─────────────────────────────────────────────────────────────
create table engagements (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  facility_id uuid not null references facilities(id) on delete cascade,
  job_id uuid references jobs(id) on delete set null,
  assignment_id uuid,                   -- no assignments table yet; plain ref
  role text not null,                   -- MD|DO|NP|PA|CRNA|PT|OT|SLP (superset of provider_role)
  work_state char(2) not null,          -- state where care is delivered (patient location)
  classification engagement_classification not null,
  model engagement_model not null,
  state_test classification_state_test not null,
  role_exempt boolean not null default false,   -- e.g. CA AB5 physician exemption
  ruleset_version text not null,
  decision_reasons jsonb not null default '[]'::jsonb,
  eor_partner_id uuid references eor_partners(id) on delete set null,
  status engagement_status not null default 'proposed',
  effective_start date,
  effective_end date,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on engagements (provider_id);
create index on engagements (facility_id);
create index on engagements (status);
-- W2_EOR engagements should carry an EOR partner (enforced in app; advisory check):
alter table engagements
  add constraint engagements_eor_when_model
  check (model <> 'W2_EOR' or eor_partner_id is not null) not valid;

-- ── classification_audit (APPEND-ONLY) ───────────────────────────────────────
create table classification_audit (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references engagements(id) on delete cascade,
  event classification_event not null,
  prior_classification text,
  new_classification text,
  ruleset_version text not null,
  decided_by text not null default 'system',   -- system|admin|counsel
  actor_id uuid,
  rationale text,
  decision_reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index on classification_audit (engagement_id);

-- ── contracts (e-sign references) ────────────────────────────────────────────
create table contracts (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references engagements(id) on delete cascade,
  contract_type contract_type not null,
  template_version text,
  esign_provider text,
  esign_envelope_id text,
  status contract_status not null default 'draft',
  signed_at timestamptz,
  document_url_ref text,                 -- storage ref, not a public URL
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on contracts (engagement_id);

-- ── row-level security ───────────────────────────────────────────────────────
alter table eor_partners        enable row level security;
alter table engagements         enable row level security;
alter table classification_audit enable row level security;
alter table contracts           enable row level security;

-- eor_partners: staff only
create policy eor_partners_staff_all on eor_partners
  for all using (is_staff()) with check (is_staff());

-- engagements: provider sees own; facility contact sees own facility; staff all.
create policy engagements_provider_read on engagements
  for select using (provider_id = current_provider_id());
create policy engagements_facility_read on engagements
  for select using (facility_id = current_facility_id());
create policy engagements_staff_read on engagements
  for select using (is_staff());
create policy engagements_staff_write on engagements
  for all using (is_staff()) with check (is_staff());

-- classification_audit: staff read; INSERT staff only; no UPDATE/DELETE policy
-- (append-only — updates/deletes are denied by the absence of a policy).
create policy classification_audit_staff_read on classification_audit
  for select using (is_staff());
create policy classification_audit_staff_insert on classification_audit
  for insert with check (is_staff());

-- contracts: provider sees own engagement's contracts; facility sees own; staff all.
create policy contracts_provider_read on contracts
  for select using (
    exists (select 1 from engagements e
            where e.id = contracts.engagement_id
              and e.provider_id = current_provider_id())
  );
create policy contracts_facility_read on contracts
  for select using (
    exists (select 1 from engagements e
            where e.id = contracts.engagement_id
              and e.facility_id = current_facility_id())
  );
create policy contracts_staff_all on contracts
  for all using (is_staff()) with check (is_staff());

-- ── audit triggers (reuse 0002 audit_trigger) ────────────────────────────────
create trigger audit_engagements
  after insert or update or delete on engagements
  for each row execute function audit_trigger();
create trigger audit_contracts
  after insert or update or delete on contracts
  for each row execute function audit_trigger();
create trigger audit_eor_partners
  after insert or update or delete on eor_partners
  for each row execute function audit_trigger();
