-- AlignMD — 0018 FCRA screening + exclusion monitoring (spec S03)
--
-- FCRA disclosure/authorization/adverse-action flow (append-only adverse trail),
-- plus monthly OIG LEIE / SAM.gov / state-Medicaid exclusion monitoring.
-- DELIBERATELY no NPDB table/column/endpoint anywhere — AlignMD cannot query the
-- NPDB; only a facility's own attestation may ever be recorded (facility_attestations).
--
-- Apply AFTER 0009/0011/0014/0015 and 0016. Draft — test before applying.
-- Informational compliance content; not legal advice.

create type screening_consent_type as enum ('fcra_disclosure','fcra_authorization','ongoing_authorization');
create type consent_status        as enum ('sent','signed','declined','expired');
create type cra_mode              as enum ('alignmd_as_cra','partner_cra');
create type adverse_step          as enum ('pre_adverse','final_adverse');
create type adverse_delivery      as enum ('email','mail','electronic');
create type exclusion_source      as enum ('OIG_LEIE','SAM_GOV','STATE_MEDICAID');
create type exclusion_match       as enum ('clear','potential_match','confirmed_exclusion');
create type alert_severity        as enum ('info','review','block');
create type alert_status          as enum ('open','investigating','cleared_false_positive','confirmed','escalated');
create type fingerprint_channel   as enum ('state_ori','facility','third_party');
create type fingerprint_status    as enum ('requested','scheduled','submitted','result_at_facility');

create table screening_consents (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  consent_type screening_consent_type not null,
  standalone boolean not null default true,        -- FCRA: must be a solo document
  jurisdiction char(2),
  document_version text,
  esign_envelope_id text,
  signed_at timestamptz,
  ip_ref text,
  status consent_status not null default 'sent',
  covers_ongoing boolean not null default false,
  created_at timestamptz not null default now()
);
create index on screening_consents (provider_id);

create table background_checks (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  engagement_id uuid references engagements(id) on delete set null,
  cra_mode cra_mode not null default 'partner_cra',
  cra_partner text,
  package text,
  jurisdiction char(2),
  role text,
  permissible_purpose text not null default 'employment',
  certification_made boolean not null default false,   -- certified to CRA (15 USC 1681b(b)(1))
  status text not null default 'disclosure_sent',      -- see spec S03.2 state machine
  external_ref text,
  ordered_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on background_checks (provider_id);

-- APPEND-ONLY two-step adverse-action trail.
create table adverse_actions (
  id uuid primary key default gen_random_uuid(),
  background_check_id uuid not null references background_checks(id) on delete cascade,
  step adverse_step not null,
  report_copy_ref text,
  fcra_rights_doc_version text,
  sent_at timestamptz not null default now(),
  wait_until date,                        -- reasonable dispute window (default ~5 business days)
  delivery_method adverse_delivery,
  disputed boolean not null default false,
  dispute_opened_at timestamptz,
  resolution text
);
create index on adverse_actions (background_check_id);

create table exclusion_screenings (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  npi text,
  source exclusion_source not null,
  state char(2),
  run_at timestamptz not null default now(),
  next_due_at timestamptz,                -- ≤ 30 days (continuous monitoring)
  match_status exclusion_match not null default 'clear',
  match_detail jsonb,
  primary_source_evidence_ref text,
  resolved_by uuid,
  resolved_at timestamptz
);
create index on exclusion_screenings (provider_id);
create index on exclusion_screenings (next_due_at);

create table exclusion_alerts (
  id uuid primary key default gen_random_uuid(),
  exclusion_screening_id uuid not null references exclusion_screenings(id) on delete cascade,
  provider_id uuid not null references providers(id) on delete cascade,
  severity alert_severity not null default 'review',
  status alert_status not null default 'open',
  blocks_placement boolean not null default false,
  escalated_to text,
  created_at timestamptz not null default now()
);
create index on exclusion_alerts (provider_id);

-- AlignMD coordinates fingerprinting; it never stores raw FBI/CHRI results.
create table fingerprint_coordinations (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  facility_id uuid references facilities(id) on delete set null,
  state char(2),
  channel fingerprint_channel not null,
  status fingerprint_status not null default 'requested',
  note text,
  created_at timestamptz not null default now()
);

-- The ONLY NPDB-related record permitted: a facility's own attestation that IT
-- queried the NPDB. AlignMD never stores NPDB result data.
create table facility_npdb_attestations (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  facility_id uuid not null references facilities(id) on delete cascade,
  attested_by uuid,
  attested_at timestamptz not null default now(),
  note text
);

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table screening_consents        enable row level security;
alter table background_checks          enable row level security;
alter table adverse_actions            enable row level security;
alter table exclusion_screenings       enable row level security;
alter table exclusion_alerts           enable row level security;
alter table fingerprint_coordinations  enable row level security;
alter table facility_npdb_attestations enable row level security;

create policy consents_provider on screening_consents for select using (provider_id = current_provider_id());
create policy consents_staff on screening_consents for all using (is_staff()) with check (is_staff());

create policy bgchecks_provider on background_checks for select using (provider_id = current_provider_id());
create policy bgchecks_staff on background_checks for all using (is_staff()) with check (is_staff());

-- adverse_actions: append-only (staff read + insert; no update/delete policy).
create policy adverse_staff_read on adverse_actions for select using (is_staff());
create policy adverse_staff_insert on adverse_actions for insert with check (is_staff());

create policy excl_screen_provider on exclusion_screenings for select using (provider_id = current_provider_id());
create policy excl_screen_staff on exclusion_screenings for all using (is_staff()) with check (is_staff());
create policy excl_alerts_provider on exclusion_alerts for select using (provider_id = current_provider_id());
create policy excl_alerts_staff on exclusion_alerts for all using (is_staff()) with check (is_staff());

create policy fp_facility on fingerprint_coordinations for select using (facility_id = current_facility_id());
create policy fp_staff on fingerprint_coordinations for all using (is_staff()) with check (is_staff());

create policy npdb_att_facility on facility_npdb_attestations for select using (facility_id = current_facility_id());
create policy npdb_att_staff on facility_npdb_attestations for all using (is_staff()) with check (is_staff());

-- ── audit triggers ───────────────────────────────────────────────────────────
create trigger audit_background_checks after insert or update or delete on background_checks for each row execute function audit_trigger();
create trigger audit_exclusion_alerts  after insert or update or delete on exclusion_alerts  for each row execute function audit_trigger();
