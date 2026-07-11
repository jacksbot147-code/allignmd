-- AlignMD — 0015 assignment end dates on placed submissions
-- Run after 0001–0014. Idempotent — safe to re-run.
--
-- Unblocks the staff Redeployment radar (/redeploy): the desk records when a
-- placed clinician's assignment ends, so redeployment outreach can start
-- BEFORE the assignment finishes (the 2026 staffing consensus is to trigger
-- redeployment sequences ~2–4 weeks ahead of the end date — a clinician left
-- idle between assignments is the placement the desk loses to another agency).
--
-- Scope decisions:
--  • One nullable date column on submissions — no new table, no backfill
--    needed (existing placed rows simply read "no end date set" until the
--    desk records one).
--  • No RLS change: submissions row policies (0003 staff write / 0007 portal
--    reads) already govern this table, and the new column rides them.
--    Column-level scoping stays in page/server code, matching the established
--    pattern (0003 / 0007 header note). The clinician and facility portals do
--    not render this column today; the staff CRM owns writes via the
--    /redeploy server action (requireStaff).
--  • date (not timestamptz) — assignments end on a day, matching placed_on /
--    submitted_on / interview_on / offer_on on the same table.

alter table submissions
  add column if not exists assignment_end_date date;

comment on column submissions.assignment_end_date is
  'Scheduled last day of the placed assignment. Set by staff on /redeploy; '
  'drives the redeployment radar bands (ended / ending soon / on horizon).';

-- Partial index: the radar always queries placed rows; end-date ordering is
-- its hot path. No-op if it already exists.
create index if not exists submissions_placed_end_date_idx
  on submissions (assignment_end_date)
  where stage = 'placed';
