-- AlignMD — 0017 payments & billing (spec S01)
--
-- Facility subscriptions + facility-paid flat placement fees + transparent
-- EOR-hours pass-through markup. By design there is NO percentage-of-
-- clinician-revenue fee type anywhere in the schema (highest CPOM/fee-splitting/
-- AKS risk). References eor_partners + engagements from 0016.
--
-- Apply AFTER 0009/0011/0014/0015 and 0016. Draft — test against the live DB
-- before applying. Money is integer minor units (_cents). Not legal advice.

create type plan_interval          as enum ('month', 'year');
create type subscription_status    as enum ('trialing','active','past_due','canceled','incomplete');
create type placement_fee_status   as enum ('pending','held','invoiced','paid','waived','refunded','voided');
create type invoice_type           as enum ('subscription','placement','eor_hours','adjustment');
create type invoice_status         as enum ('draft','open','paid','void','uncollectible');
create type invoice_line_source    as enum ('subscription','placement_fee','eor_hours');
create type payment_status         as enum ('requires_capture','succeeded','failed','refunded','partially_refunded');
create type payout_kind            as enum ('clinician_1099','eor_remittance');
create type payout_status          as enum ('pending','in_transit','paid','failed','reversed');
create type refund_reason          as enum ('duplicate','dispute','placement_failed','goodwill','rate_cap_correction');
create type escrow_subject         as enum ('placement_fee','eor_hours');
create type escrow_state           as enum ('held','released','refunded','forfeited');
create type tax_doc_type           as enum ('1099-NEC','W-2');
create type tax_issuer             as enum ('alignmd','aor','eor_partner');
create type tax_doc_status         as enum ('pending','issued','corrected','void');
create type processor_event_status as enum ('received','processed','ignored','error');

create table plans (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  description text,
  interval plan_interval not null default 'month',
  amount_cents bigint not null,
  currency char(3) not null default 'USD',
  stripe_price_id text,
  seat_based boolean not null default false,
  features jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references facilities(id) on delete cascade,
  plan_id uuid not null references plans(id),
  stripe_customer_id text,
  stripe_subscription_id text,
  status subscription_status not null default 'incomplete',
  seats int not null default 1,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on subscriptions (facility_id);

create table placement_fees (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid,
  facility_id uuid not null references facilities(id) on delete cascade,
  provider_id uuid not null references providers(id) on delete cascade,
  amount_cents bigint not null,
  currency char(3) not null default 'USD',
  status placement_fee_status not null default 'pending',
  hold_release_at timestamptz,             -- e.g. CO 30-day new-hire window
  waived_reason text,
  conversion_fee_blocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on placement_fees (facility_id);

create table eor_hours (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid references engagements(id) on delete set null,
  assignment_id uuid,
  provider_id uuid not null references providers(id) on delete cascade,
  facility_id uuid not null references facilities(id) on delete cascade,
  work_week_start date not null,
  hours numeric(6,2) not null,
  bill_rate_cents bigint not null,
  pay_rate_cents bigint not null,
  markup_cents bigint generated always as (bill_rate_cents - pay_rate_cents) stored,
  rate_cap_state_flag boolean not null default false,
  rate_cap_ok boolean not null default true,
  approved_by uuid,
  approved_at timestamptz,
  eor_partner_id uuid references eor_partners(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on eor_hours (engagement_id);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references facilities(id) on delete cascade,
  invoice_type invoice_type not null,
  stripe_invoice_id text,
  number text unique,
  status invoice_status not null default 'draft',
  subtotal_cents bigint not null default 0,
  tax_cents bigint not null default 0,
  total_cents bigint not null default 0,
  currency char(3) not null default 'USD',
  issued_at timestamptz,
  due_at timestamptz,
  paid_at timestamptz,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on invoices (facility_id);

create table invoice_line_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  source_type invoice_line_source not null,
  source_id uuid,
  description text not null,
  quantity numeric(10,2) not null default 1,
  unit_amount_cents bigint not null,
  amount_cents bigint not null,
  created_at timestamptz not null default now()
);
create index on invoice_line_items (invoice_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references invoices(id) on delete set null,
  facility_id uuid not null references facilities(id) on delete cascade,
  stripe_payment_intent_id text,
  amount_cents bigint not null,
  currency char(3) not null default 'USD',
  method text,
  status payment_status not null default 'requires_capture',
  captured_at timestamptz,
  failure_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on payments (facility_id);

create table payouts (
  id uuid primary key default gen_random_uuid(),
  payout_kind payout_kind not null,
  provider_id uuid references providers(id) on delete set null,
  eor_partner_id uuid references eor_partners(id) on delete set null,
  engagement_id uuid references engagements(id) on delete set null,
  stripe_transfer_id text,
  stripe_payout_id text,
  amount_cents bigint not null,
  currency char(3) not null default 'USD',
  status payout_status not null default 'pending',
  released_from_hold boolean not null default false,
  tax_reportable boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index on payouts (provider_id);

create table refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid references payments(id) on delete set null,
  invoice_id uuid references invoices(id) on delete set null,
  stripe_refund_id text,
  amount_cents bigint not null,
  reason refund_reason not null,
  status text,
  requested_by uuid,
  created_at timestamptz not null default now()
);

create table escrow_holds (
  id uuid primary key default gen_random_uuid(),
  subject_type escrow_subject not null,
  subject_id uuid not null,
  amount_cents bigint not null,
  state escrow_state not null default 'held',
  release_condition text,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table tax_documents (
  id uuid primary key default gen_random_uuid(),
  tax_year int not null,
  provider_id uuid not null references providers(id) on delete cascade,
  doc_type tax_doc_type not null,
  issuer tax_issuer not null,          -- W-2 is issued by the EOR, never AlignMD
  eor_partner_id uuid references eor_partners(id) on delete set null,
  total_reportable_cents bigint not null default 0,
  status tax_doc_status not null default 'pending',
  external_ref text,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  -- structural guard: AlignMD never issues a W-2
  constraint tax_documents_w2_not_alignmd check (doc_type <> 'W-2' or issuer <> 'alignmd')
);
create index on tax_documents (provider_id);

create table processor_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'stripe',
  event_id text unique not null,
  type text,
  payload jsonb,
  processed_at timestamptz,
  status processor_event_status not null default 'received',
  created_at timestamptz not null default now()
);

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table plans              enable row level security;
alter table subscriptions      enable row level security;
alter table placement_fees     enable row level security;
alter table eor_hours          enable row level security;
alter table invoices           enable row level security;
alter table invoice_line_items enable row level security;
alter table payments           enable row level security;
alter table payouts            enable row level security;
alter table refunds            enable row level security;
alter table escrow_holds       enable row level security;
alter table tax_documents      enable row level security;
alter table processor_events   enable row level security;

-- plan catalog: readable by any authenticated user; admin writes.
create policy plans_read on plans for select using (true);
create policy plans_admin_write on plans for all
  using (current_app_role() = 'admin') with check (current_app_role() = 'admin');

-- facility-scoped billing: facility sees own; staff all; providers no access.
create policy subscriptions_facility on subscriptions for select
  using (facility_id = current_facility_id());
create policy subscriptions_staff on subscriptions for all
  using (is_staff()) with check (is_staff());
create policy placement_fees_facility on placement_fees for select
  using (facility_id = current_facility_id());
create policy placement_fees_staff on placement_fees for all
  using (is_staff()) with check (is_staff());
create policy eor_hours_facility on eor_hours for select
  using (facility_id = current_facility_id());
create policy eor_hours_staff on eor_hours for all
  using (is_staff()) with check (is_staff());
create policy invoices_facility on invoices for select
  using (facility_id = current_facility_id());
create policy invoices_staff on invoices for all
  using (is_staff()) with check (is_staff());
create policy invoice_lines_read on invoice_line_items for select
  using (exists (select 1 from invoices i where i.id = invoice_line_items.invoice_id
                 and (i.facility_id = current_facility_id() or is_staff())));
create policy invoice_lines_staff on invoice_line_items for all
  using (is_staff()) with check (is_staff());
create policy payments_facility on payments for select
  using (facility_id = current_facility_id());
create policy payments_staff on payments for all
  using (is_staff()) with check (is_staff());

-- provider-visible outbound money (amounts only; bank tokens live at Stripe).
create policy payouts_provider on payouts for select
  using (provider_id = current_provider_id());
create policy payouts_staff on payouts for all
  using (is_staff()) with check (is_staff());
create policy tax_documents_provider on tax_documents for select
  using (provider_id = current_provider_id());
create policy tax_documents_staff on tax_documents for all
  using (is_staff()) with check (is_staff());

-- ops-only ledgers.
create policy refunds_staff on refunds for all
  using (is_staff()) with check (is_staff());
create policy escrow_staff on escrow_holds for all
  using (is_staff()) with check (is_staff());
create policy processor_events_staff on processor_events for all
  using (is_staff()) with check (is_staff());

-- ── audit triggers on the money-moving tables ────────────────────────────────
create trigger audit_subscriptions  after insert or update or delete on subscriptions  for each row execute function audit_trigger();
create trigger audit_placement_fees after insert or update or delete on placement_fees for each row execute function audit_trigger();
create trigger audit_invoices       after insert or update or delete on invoices       for each row execute function audit_trigger();
create trigger audit_payments       after insert or update or delete on payments       for each row execute function audit_trigger();
create trigger audit_payouts        after insert or update or delete on payouts        for each row execute function audit_trigger();
create trigger audit_refunds        after insert or update or delete on refunds        for each row execute function audit_trigger();
create trigger audit_tax_documents  after insert or update or delete on tax_documents  for each row execute function audit_trigger();
