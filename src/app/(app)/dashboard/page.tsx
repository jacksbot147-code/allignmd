import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getAppUser } from "@/lib/auth";
import { ExpiryBadge, EmptyState } from "@/components/ui";
import {
  IconArrowRight,
  IconAlert,
  IconPipeline,
  IconActivity,
  IconCalendarCheck,
  IconRedeploy,
} from "@/components/icons";
import { needsAttention } from "@/lib/credentials";
import { CREDENTIAL_LABELS, PIPELINE_STAGES, STAGE_LABELS, ACTIVITY_LABELS } from "@/lib/constants";
import { fmtDate, relativeTime, initials } from "@/lib/format";
import {
  AGING_META,
  agingSummary,
  classifyAging,
  summarizeBoard,
  type AgingResult,
} from "@/lib/pipeline-aging";
import {
  classifyJobHealthLite,
  daysOpen,
  IN_PIPELINE_STAGES,
  isSameCalendarMonth,
  JOB_HEALTH_META,
  mostAdvancedActive,
  projectTimeToFillLite,
  projectedStartDate,
  type ActiveSubmissionLite,
  type JobHealthState,
} from "@/lib/job-health";
import {
  classifyRedeploy,
  redeployRank,
  summarizeRedeploy,
  REDEPLOY_META,
  type RedeployBand,
  type RedeployVerdict,
} from "@/lib/redeployment";
import type { PipelineStage } from "@/lib/types";
import { draftRedeployOutreach } from "../redeploy/actions";

// Maps a pipeline-aging tone onto the project's badge classes — same convention
// as /pipeline, /opportunities and /today.
const badgeTone: Record<string, string> = {
  ok: "badge-ok",
  teal: "badge-teal",
  warn: "badge-warn",
  danger: "badge-danger",
  muted: "badge-muted",
};

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: { drafted?: string; error?: string };
}) {
  const user = await getAppUser();
  const supabase = createClient();

  const [
    providersRes,
    credsRes,
    activitiesRes,
    tasksRes,
    jobsRes,
    subsRes,
    placedSubsRes,
  ] = await Promise.all([
      supabase
        .from("providers")
        .select(
          "id, full_name, clinician_role, specialty, pipeline_stage, updated_at",
        )
        .is("archived_at", null),
      supabase
        .from("provider_credentials")
        .select("id, type, state, expires_on, provider:providers(id, full_name)")
        .not("expires_on", "is", null)
        .order("expires_on", { ascending: true }),
      supabase
        .from("activities")
        .select("id, type, body, occurred_at, provider:providers(id, full_name)")
        .order("occurred_at", { ascending: false })
        .limit(7),
      supabase.from("tasks_reminders").select("id").eq("status", "open"),
      supabase
        .from("jobs")
        .select(
          "id, title, specialty, created_at, facility:facilities(name, state)",
        )
        .eq("status", "open")
        .order("created_at", { ascending: false }),
      supabase.from("submissions").select("id, job_id, stage, updated_at"),
      // Placed submissions with their assignment end date — feeds the
      // "Coming off assignment" widget. `assignment_end_date` (migration 0015)
      // may not exist yet; this query is read defensively (its `.error` flips
      // the widget to a clean "not set up" state) so the dashboard never
      // crashes on a missing column.
      supabase
        .from("submissions")
        .select(
          "provider_id, placed_on, assignment_end_date, job:jobs(title, facility:facilities(name))",
        )
        .eq("stage", "placed"),
    ]);

  const providers = providersRes.data ?? [];
  const creds = credsRes.data ?? [];
  const activities = activitiesRes.data ?? [];
  const openTasks = tasksRes.data ?? [];
  const openJobs = jobsRes.data ?? [];
  const submissions = subsRes.data ?? [];

  const inPipeline = providers.filter((p: any) => p.pipeline_stage !== "placed");
  const placed = providers.filter((p: any) => p.pipeline_stage === "placed");
  const expiring = creds
    .filter((c: any) => needsAttention(c.expires_on))
    .slice(0, 8);

  const stageCounts = PIPELINE_STAGES.map((stage) => ({
    stage,
    count: providers.filter((p: any) => p.pipeline_stage === stage).length,
  }));
  const maxStage = Math.max(1, ...stageCounts.map((s) => s.count));

  // ── Pipeline-at-risk morning briefing ────────────────────────────
  //
  // Cheapest insight to surface on the landing page: the stalest in-pipeline
  // cards already classified by `classifyAging`. Reuses the same engine as
  // `/pipeline`, so the dashboard's "Pipeline at risk" widget and the board's
  // stale badges can never drift. Excludes `placed` because that terminal
  // stage carries no SLA (see STAGE_SLA_DAYS in pipeline-aging.ts).
  const now = new Date();
  type AgingCard = {
    id: string;
    full_name: string;
    clinician_role: string | null;
    specialty: string | null;
    pipeline_stage: PipelineStage;
    aging: AgingResult;
  };
  const agingCards: AgingCard[] = inPipeline.map((p: any) => ({
    id: p.id,
    full_name: p.full_name,
    clinician_role: p.clinician_role,
    specialty: p.specialty,
    pipeline_stage: p.pipeline_stage,
    aging: classifyAging(p.pipeline_stage, p.updated_at ?? null, now),
  }));
  const agingSummaryRollup = summarizeBoard(
    agingCards.map((c) => ({ stage: c.pipeline_stage, aging: c.aging })),
  );
  const STATE_ORDER: Record<string, number> = {
    stale: 0,
    watch: 1,
    fresh: 2,
    none: 3,
  };
  const stalest = [...agingCards]
    .filter((c) => c.aging.state === "stale" || c.aging.state === "watch")
    .sort((a, b) => {
      const byState = STATE_ORDER[a.aging.state] - STATE_ORDER[b.aging.state];
      if (byState !== 0) return byState;
      return (b.aging.days ?? 0) - (a.aging.days ?? 0);
    })
    .slice(0, 5);

  // ── Jobs-at-risk morning briefing ────────────────────────────────
  //
  // Per-requisition complement of the pipeline-at-risk widget above. Reuses
  // `classifyJobHealthLite` from src/lib/job-health.ts — the lightweight
  // age + pipeline-depth classifier that deliberately omits the
  // (job × provider) opportunities cross-product so it can render cheaply
  // on every dashboard load. The /jobs/health board runs the full engine
  // and is the canonical view — the "View board →" link points there.
  type JobAtRiskCard = {
    id: string;
    title: string;
    facilityName: string | null;
    facilityState: string | null;
    ageDays: number | null;
    submissionsTotal: number;
    submissionsActive: number;
    state: JobHealthState;
    reason: string;
  };
  const subsByJob = new Map<string, PipelineStage[]>();
  for (const s of submissions as { job_id: string; stage: PipelineStage }[]) {
    const list = subsByJob.get(s.job_id) ?? [];
    list.push(s.stage);
    subsByJob.set(s.job_id, list);
  }
  const jobHealthCards: JobAtRiskCard[] = openJobs.map((j: any) => {
    const stages = subsByJob.get(j.id) ?? [];
    const submissionsTotal = stages.length;
    const submissionsActive = stages.filter((st) =>
      IN_PIPELINE_STAGES.includes(st),
    ).length;
    const submissionsPlaced = stages.filter((st) => st === "placed").length;
    const ageDays = daysOpen(j.created_at as string | null, now);
    const verdict = classifyJobHealthLite({
      ageDays,
      submissionsTotal,
      submissionsActive,
      submissionsPlaced,
    });
    return {
      id: j.id as string,
      title: j.title as string,
      facilityName: j.facility?.name ?? null,
      facilityState: j.facility?.state ?? null,
      ageDays,
      submissionsTotal,
      submissionsActive,
      state: verdict.state,
      reason: verdict.reason,
    };
  });
  const JOB_STATE_ORDER: Record<JobHealthState, number> = {
    at_risk: 0,
    watch: 1,
    on_track: 2,
    filled: 3,
  };
  const jobsAtRiskList = [...jobHealthCards]
    .filter((j) => j.state === "at_risk" || j.state === "watch")
    .sort((a, b) => {
      const byState = JOB_STATE_ORDER[a.state] - JOB_STATE_ORDER[b.state];
      if (byState !== 0) return byState;
      return (b.ageDays ?? 0) - (a.ageDays ?? 0);
    })
    .slice(0, 5);
  const jobsAtRiskCount = jobHealthCards.filter(
    (j) => j.state === "at_risk",
  ).length;
  const jobsWatchCount = jobHealthCards.filter(
    (j) => j.state === "watch",
  ).length;
  const oldestUnfilledDays = jobHealthCards.reduce(
    (max, j) =>
      j.state !== "filled" && j.ageDays !== null && j.ageDays > max
        ? j.ageDays
        : max,
    0,
  );

  // ── Projected fills this month morning briefing ──────────────────
  //
  // Forward-looking complement to the jobs-at-risk widget: where that flags
  // the requisitions that are stuck, this flags the ones landing soon. Reuses
  // `projectTimeToFillLite` from src/lib/job-health.ts — the high-confidence
  // subset of the /jobs/health projection engine that runs off a job's active
  // in-pipeline submissions only, so it renders cheaply on every dashboard
  // load (same reason the at-risk widget uses `classifyJobHealthLite`). The
  // full board at /jobs/health also projects credentialing-stage leads at
  // medium/low confidence and is the canonical view — the "View board →" link
  // points there.
  const activeSubsByJob = new Map<string, ActiveSubmissionLite[]>();
  for (const s of submissions as {
    job_id: string;
    stage: PipelineStage;
    updated_at: string | null;
  }[]) {
    if (!IN_PIPELINE_STAGES.includes(s.stage)) continue;
    const list = activeSubsByJob.get(s.job_id) ?? [];
    list.push({ stage: s.stage, updatedAt: s.updated_at });
    activeSubsByJob.set(s.job_id, list);
  }
  type ProjectedFill = {
    id: string;
    title: string;
    facilityName: string | null;
    facilityState: string | null;
    stage: PipelineStage | null;
    days: number;
    date: string;
    basis: string;
  };
  const projectedFills: ProjectedFill[] = openJobs
    .map((j: any): ProjectedFill | null => {
      const stages = subsByJob.get(j.id) ?? [];
      if (stages.some((st) => st === "placed")) return null;
      const active = activeSubsByJob.get(j.id) ?? [];
      const proj = projectTimeToFillLite(active, now);
      const date = projectedStartDate(proj.daysToFill, now);
      if (proj.daysToFill === null || date === null) return null;
      if (!isSameCalendarMonth(date, now)) return null;
      const advanced = mostAdvancedActive(active);
      return {
        id: j.id as string,
        title: j.title as string,
        facilityName: j.facility?.name ?? null,
        facilityState: j.facility?.state ?? null,
        stage: advanced?.stage ?? null,
        days: proj.daysToFill,
        date: date.toISOString(),
        basis: proj.basis,
      };
    })
    .filter((x: ProjectedFill | null): x is ProjectedFill => x !== null)
    .sort((a, b) => a.days - b.days);
  const projectedFillsCount = projectedFills.length;
  const soonestFill = projectedFills[0] ?? null;
  const monthLabel = now.toLocaleDateString("en-US", { month: "long" });

  // ── Coming-off-assignment morning briefing ───────────────────────
  //
  // The END of the placement lifecycle on the landing page: which placed
  // clinicians are coming off assignment, so redeployment outreach starts
  // before the last shift, not after. Reuses `classifyRedeploy` /
  // `summarizeRedeploy` from src/lib/redeployment.ts verbatim — the same
  // engine the /redeploy radar runs — so this widget and the board can never
  // drift. It deliberately omits the radar's (placed clinician × open job)
  // next-role lead cross-product so it renders cheaply on every dashboard
  // load (same reason the jobs-at-risk widget uses the Lite classifier); the
  // full radar at /redeploy surfaces the leads and the "View radar →" link
  // points there. The placed-submission read is guarded: a missing migration
  // 0015 (`assignment_end_date`) degrades the whole widget to a clean
  // "not set up" prompt rather than crashing.
  const redeployReady = !placedSubsRes.error;

  type ComingOffRow = {
    id: string;
    full_name: string;
    clinician_role: string | null;
    specialty: string | null;
    jobTitle: string | null;
    facilityName: string | null;
    verdict: RedeployVerdict;
  };
  // Latest placed submission per provider — the assignment on the radar.
  const latestPlacedSub = new Map<
    string,
    { placed_on: string | null; endDate: string | null; jobTitle: string | null; facilityName: string | null }
  >();
  for (const s of (placedSubsRes.data as any[]) ?? []) {
    const existing = latestPlacedSub.get(s.provider_id);
    if (existing && (existing.placed_on ?? "") >= (s.placed_on ?? "")) continue;
    const job = Array.isArray(s.job) ? s.job[0] : s.job;
    const facility = job
      ? Array.isArray(job.facility)
        ? job.facility[0]
        : job.facility
      : null;
    latestPlacedSub.set(s.provider_id, {
      placed_on: s.placed_on ?? null,
      endDate: s.assignment_end_date ?? null,
      jobTitle: job?.title ?? null,
      facilityName: facility?.name ?? null,
    });
  }
  const comingOffRows: ComingOffRow[] = placed.map((p: any) => {
    const sub = latestPlacedSub.get(p.id) ?? null;
    return {
      id: p.id,
      full_name: p.full_name,
      clinician_role: p.clinician_role,
      specialty: p.specialty,
      jobTitle: sub?.jobTitle ?? null,
      facilityName: sub?.facilityName ?? null,
      verdict: classifyRedeploy(sub?.endDate ?? null),
    };
  });
  const redeployBoard = summarizeRedeploy(comingOffRows.map((r) => r.verdict));
  // Surface the actionable bands (ended + ending ≤30d), most urgent first.
  const ACTIONABLE_BANDS: RedeployBand[] = ["ended", "ending_soon"];
  const comingOffList = comingOffRows
    .filter((r) => ACTIONABLE_BANDS.includes(r.verdict.band))
    .sort((a, b) => {
      const byBand =
        redeployRank(a.verdict.band) - redeployRank(b.verdict.band);
      if (byBand !== 0) return byBand;
      const aDays = a.verdict.daysToEnd ?? Number.POSITIVE_INFINITY;
      const bDays = b.verdict.daysToEnd ?? Number.POSITIVE_INFINITY;
      if (aDays !== bDays) return aDays - bDays;
      return a.full_name.localeCompare(b.full_name);
    })
    .slice(0, 5);

  const kpis = [
    { label: "Providers", value: providers.length, sub: "in the CRM" },
    { label: "Active pipeline", value: inPipeline.length, sub: "not yet placed" },
    { label: "Open jobs", value: openJobs.length, sub: "roles to fill" },
    {
      label: "Submissions",
      value: submissions.length,
      sub: "clinicians put forward",
    },
    {
      label: "Credentials at risk",
      value: creds.filter((c: any) => needsAttention(c.expires_on)).length,
      sub: "expired or ≤ 90 days",
    },
    { label: "Open tasks", value: openTasks.length, sub: "credentialing items" },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Dashboard</h2>
          <p>
            Welcome back{user?.full_name ? `, ${user.full_name.split(" ")[0]}` : ""} —
            here&apos;s where your placements stand.
          </p>
        </div>
      </div>

      {searchParams.error && (
        <div className="alert alert-danger">{searchParams.error}</div>
      )}

      {searchParams.drafted && (
        <div className="alert alert-ok">
          Drafted redeployment email + SMS for {searchParams.drafted} — review,
          edit and send them from <Link href="/outreach">Outreach</Link>.
        </div>
      )}

      <div className="kpi-grid kpi-grid-3">
        {kpis.map((k) => (
          <div className="kpi" key={k.label}>
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-value">{k.value}</div>
            <div className="kpi-sub">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid-3">
        <div className="stack">
          <div className="card">
            <div className="card-head">
              <h3>
                <span className="row" style={{ gap: 7 }}>
                  <IconPipeline
                    width={15}
                    height={15}
                    style={{ color: "var(--warn)" }}
                  />
                  Pipeline at risk
                </span>
              </h3>
              <Link
                href="/pipeline?filter=stale"
                className="muted"
                style={{ fontSize: 12, fontWeight: 600 }}
              >
                View board →
              </Link>
            </div>
            {agingSummaryRollup.staleTotal === 0 &&
            agingSummaryRollup.watchTotal === 0 ? (
              <EmptyState
                title="Pipeline is on track"
                hint="No cards are past or approaching their stage SLA."
              />
            ) : (
              <>
                <div
                  className="card-pad"
                  style={{
                    paddingTop: 0,
                    paddingBottom: 6,
                    display: "flex",
                    gap: 16,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    <span
                      className="badge badge-danger"
                      style={{ marginRight: 6 }}
                    >
                      {agingSummaryRollup.staleTotal}
                    </span>
                    stale
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    <span
                      className="badge badge-warn"
                      style={{ marginRight: 6 }}
                    >
                      {agingSummaryRollup.watchTotal}
                    </span>
                    watch
                  </span>
                  {agingSummaryRollup.worstStage && (
                    <span className="muted" style={{ fontSize: 12 }}>
                      worst stage:{" "}
                      <b style={{ color: "var(--text)" }}>
                        {STAGE_LABELS[agingSummaryRollup.worstStage.stage]}
                      </b>{" "}
                      ({agingSummaryRollup.worstStage.staleCount})
                    </span>
                  )}
                </div>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Clinician</th>
                      <th>Stage</th>
                      <th>Days</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stalest.map((c) => {
                      const meta = AGING_META[c.aging.state];
                      const stageLabel = STAGE_LABELS[c.pipeline_stage];
                      return (
                        <tr key={c.id}>
                          <td>
                            <Link
                              href={`/providers/${c.id}`}
                              style={{ fontWeight: 600 }}
                            >
                              {c.full_name}
                            </Link>
                            {c.clinician_role && (
                              <div className="muted" style={{ fontSize: 11 }}>
                                {c.clinician_role}
                                {c.specialty ? ` · ${c.specialty}` : ""}
                              </div>
                            )}
                          </td>
                          <td className="muted">{stageLabel}</td>
                          <td className="muted">
                            {c.aging.days != null ? `${c.aging.days}d` : "—"}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                badgeTone[meta.tone] ?? "badge-muted"
                              }`}
                              title={agingSummary(c.aging, stageLabel)}
                            >
                              {meta.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <span className="row" style={{ gap: 7 }}>
                  <IconActivity
                    width={15}
                    height={15}
                    style={{ color: "var(--warn)" }}
                  />
                  Jobs at risk
                </span>
              </h3>
              <Link
                href="/jobs/health?filter=at_risk"
                className="muted"
                style={{ fontSize: 12, fontWeight: 600 }}
              >
                View board →
              </Link>
            </div>
            {jobsAtRiskCount === 0 && jobsWatchCount === 0 ? (
              <EmptyState
                title="Every open job has movement"
                hint="No open requisition is past or approaching the aging threshold without an in-pipeline candidate."
              />
            ) : (
              <>
                <div
                  className="card-pad"
                  style={{
                    paddingTop: 0,
                    paddingBottom: 6,
                    display: "flex",
                    gap: 16,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    <span
                      className="badge badge-danger"
                      style={{ marginRight: 6 }}
                    >
                      {jobsAtRiskCount}
                    </span>
                    at risk
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    <span
                      className="badge badge-warn"
                      style={{ marginRight: 6 }}
                    >
                      {jobsWatchCount}
                    </span>
                    watch
                  </span>
                  {oldestUnfilledDays > 0 && (
                    <span className="muted" style={{ fontSize: 12 }}>
                      oldest unfilled:{" "}
                      <b style={{ color: "var(--text)" }}>
                        {oldestUnfilledDays}d
                      </b>
                    </span>
                  )}
                </div>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Requisition</th>
                      <th>Age</th>
                      <th>Pipeline</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobsAtRiskList.map((j) => {
                      const meta = JOB_HEALTH_META[j.state];
                      return (
                        <tr key={j.id}>
                          <td>
                            <Link
                              href={`/jobs/${j.id}`}
                              style={{ fontWeight: 600 }}
                            >
                              {j.title}
                            </Link>
                            {(j.facilityName || j.facilityState) && (
                              <div className="muted" style={{ fontSize: 11 }}>
                                {j.facilityName ?? "—"}
                                {j.facilityState ? ` · ${j.facilityState}` : ""}
                              </div>
                            )}
                          </td>
                          <td className="muted">
                            {j.ageDays != null ? `${j.ageDays}d` : "—"}
                          </td>
                          <td className="muted">
                            {j.submissionsActive > 0
                              ? `${j.submissionsActive} active`
                              : j.submissionsTotal > 0
                                ? `${j.submissionsTotal} early`
                                : "none"}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                badgeTone[meta.tone] ?? "badge-muted"
                              }`}
                              title={j.reason}
                            >
                              {meta.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <span className="row" style={{ gap: 7 }}>
                  <IconCalendarCheck
                    width={15}
                    height={15}
                    style={{ color: "var(--teal)" }}
                  />
                  Projected fills this month
                </span>
              </h3>
              <Link
                href="/jobs/health"
                className="muted"
                style={{ fontSize: 12, fontWeight: 600 }}
              >
                View board →
              </Link>
            </div>
            {projectedFillsCount === 0 ? (
              <EmptyState
                title="No fills projected this month"
                hint="No open requisition has an active in-pipeline candidate projected to place before month-end. The job-health board projects credentialing-stage leads too."
              />
            ) : (
              <>
                <div
                  className="card-pad"
                  style={{
                    paddingTop: 0,
                    paddingBottom: 6,
                    display: "flex",
                    gap: 16,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    <span className="badge badge-ok" style={{ marginRight: 6 }}>
                      {projectedFillsCount}
                    </span>
                    projected to fill in {monthLabel}
                  </span>
                  {soonestFill && (
                    <span className="muted" style={{ fontSize: 12 }}>
                      soonest:{" "}
                      <b style={{ color: "var(--text)" }}>
                        {fmtDate(soonestFill.date)}
                      </b>{" "}
                      (~{soonestFill.days}d)
                    </span>
                  )}
                </div>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Requisition</th>
                      <th>Stage</th>
                      <th>In</th>
                      <th>Projected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projectedFills.slice(0, 5).map((f) => (
                      <tr key={f.id}>
                        <td>
                          <Link
                            href={`/jobs/${f.id}`}
                            style={{ fontWeight: 600 }}
                          >
                            {f.title}
                          </Link>
                          {(f.facilityName || f.facilityState) && (
                            <div className="muted" style={{ fontSize: 11 }}>
                              {f.facilityName ?? "—"}
                              {f.facilityState ? ` · ${f.facilityState}` : ""}
                            </div>
                          )}
                        </td>
                        <td className="muted">
                          {f.stage ? STAGE_LABELS[f.stage] : "—"}
                        </td>
                        <td className="muted" title={f.basis}>
                          ~{f.days}d
                        </td>
                        <td className="muted">{fmtDate(f.date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <span className="row" style={{ gap: 7 }}>
                  <IconRedeploy
                    width={15}
                    height={15}
                    style={{ color: "var(--danger)" }}
                  />
                  Coming off assignment
                </span>
              </h3>
              <Link
                href="/redeploy"
                className="muted"
                style={{ fontSize: 12, fontWeight: 600 }}
              >
                View radar →
              </Link>
            </div>
            {!redeployReady ? (
              <EmptyState
                title="Assignment-date tracking isn't set up"
                hint="Apply migration 0015_assignment_end_dates.sql to record assignment end dates and surface redeployments here."
              />
            ) : redeployBoard.total === 0 ? (
              <EmptyState
                title="No clinicians on assignment"
                hint="Clinicians in the Placed stage appear here as their assignments approach the end."
              />
            ) : comingOffList.length === 0 ? (
              <EmptyState
                title="No redeployments due"
                hint={
                  redeployBoard.counts.unknown > 0
                    ? `No assignment has ended or ends within 30 days. ${redeployBoard.counts.unknown} placed clinician${redeployBoard.counts.unknown === 1 ? " has" : "s have"} no end date on file — record dates on the radar to watch them.`
                    : "No assignment has ended or ends within the next 30 days."
                }
              />
            ) : (
              <>
                <div
                  className="card-pad"
                  style={{
                    paddingTop: 0,
                    paddingBottom: 6,
                    display: "flex",
                    gap: 16,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    <span
                      className="badge badge-danger"
                      style={{ marginRight: 6 }}
                    >
                      {redeployBoard.counts.ended}
                    </span>
                    ended
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    <span
                      className="badge badge-warn"
                      style={{ marginRight: 6 }}
                    >
                      {redeployBoard.counts.ending_soon}
                    </span>
                    ending ≤ 30d
                  </span>
                  {redeployBoard.counts.unknown > 0 && (
                    <span className="muted" style={{ fontSize: 12 }}>
                      no end date:{" "}
                      <b style={{ color: "var(--text)" }}>
                        {redeployBoard.counts.unknown}
                      </b>
                    </span>
                  )}
                </div>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Clinician</th>
                      <th>Assignment</th>
                      <th>Ends</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {comingOffList.map((r) => {
                      const meta = REDEPLOY_META[r.verdict.band];
                      return (
                        <tr key={r.id}>
                          <td>
                            <Link
                              href={`/providers/${r.id}?tab=credentialing`}
                              style={{ fontWeight: 600 }}
                            >
                              {r.full_name}
                            </Link>
                            {r.clinician_role && (
                              <div className="muted" style={{ fontSize: 11 }}>
                                {r.clinician_role}
                                {r.specialty ? ` · ${r.specialty}` : ""}
                              </div>
                            )}
                          </td>
                          <td className="muted">
                            {r.jobTitle ?? "—"}
                            {r.facilityName ? (
                              <div style={{ fontSize: 11 }}>
                                {r.facilityName}
                              </div>
                            ) : null}
                          </td>
                          <td className="muted">
                            {r.verdict.daysToEnd != null
                              ? r.verdict.daysToEnd < 0
                                ? `${Math.abs(r.verdict.daysToEnd)}d ago`
                                : `in ${r.verdict.daysToEnd}d`
                              : "—"}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                badgeTone[meta.tone] ?? "badge-muted"
                              }`}
                              title={r.verdict.summary}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td>
                            {/* One-click redeployment outreach, the same
                                draft-only action the /redeploy radar runs.
                                The dashboard widget doesn't compute next-role
                                leads, so the lead fields are omitted (the
                                builder degrades to continuity-only copy);
                                return_to keeps the recruiter on the dashboard.
                                Nothing is sent. */}
                            <form action={draftRedeployOutreach}>
                              <input
                                type="hidden"
                                name="provider_id"
                                value={r.id}
                              />
                              <input
                                type="hidden"
                                name="current_facility"
                                value={r.facilityName ?? ""}
                              />
                              <input
                                type="hidden"
                                name="days_to_end"
                                value={
                                  r.verdict.daysToEnd != null
                                    ? String(r.verdict.daysToEnd)
                                    : ""
                                }
                              />
                              <input
                                type="hidden"
                                name="ended"
                                value={r.verdict.band === "ended" ? "1" : ""}
                              />
                              <input
                                type="hidden"
                                name="return_to"
                                value="/dashboard"
                              />
                              <button
                                className="btn btn-sm"
                                type="submit"
                                title="Generate an email + SMS redeployment draft for this clinician (logged to Outreach — nothing is sent)"
                              >
                                Draft outreach
                              </button>
                            </form>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <span className="row" style={{ gap: 7 }}>
                  <IconAlert width={15} height={15} style={{ color: "var(--warn)" }} />
                  Credentials needing attention
                </span>
              </h3>
              <Link href="/credentials" className="muted" style={{ fontSize: 12, fontWeight: 600 }}>
                View all →
              </Link>
            </div>
            {expiring.length === 0 ? (
              <EmptyState title="All credentials current" hint="Nothing expires within 90 days." />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Credential</th>
                    <th>Expires</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {expiring.map((c: any) => (
                    <tr key={c.id}>
                      <td>
                        <Link
                          href={`/providers/${c.provider?.id}`}
                          style={{ fontWeight: 600 }}
                        >
                          {c.provider?.full_name ?? "—"}
                        </Link>
                      </td>
                      <td>
                        {CREDENTIAL_LABELS[c.type as keyof typeof CREDENTIAL_LABELS]}
                        {c.state ? ` · ${c.state}` : ""}
                      </td>
                      <td className="muted">{fmtDate(c.expires_on)}</td>
                      <td><ExpiryBadge expiresOn={c.expires_on} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Newest open jobs</h3>
              <Link href="/jobs" className="muted" style={{ fontSize: 12, fontWeight: 600 }}>
                View all →
              </Link>
            </div>
            {openJobs.length === 0 ? (
              <EmptyState
                title="No open jobs"
                hint="Post a job to start matching clinicians."
              />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Facility</th>
                    <th>Specialty</th>
                  </tr>
                </thead>
                <tbody>
                  {openJobs.slice(0, 6).map((j: any) => (
                    <tr key={j.id}>
                      <td>
                        <Link href={`/jobs/${j.id}`} style={{ fontWeight: 600 }}>
                          {j.title}
                        </Link>
                      </td>
                      <td className="muted">
                        {j.facility?.name ?? "—"}
                        {j.facility?.state ? ` · ${j.facility.state}` : ""}
                      </td>
                      <td className="muted">{j.specialty || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Recent activity</h3>
            </div>
            {activities.length === 0 ? (
              <EmptyState title="No activity yet" hint="Calls, emails and notes will appear here." />
            ) : (
              <div style={{ padding: "4px 18px" }}>
                <div className="timeline">
                  {activities.map((a: any) => (
                    <div className="timeline-item" key={a.id}>
                      <div className="timeline-ico">
                        {initials(a.provider?.full_name)}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row-between">
                          <b style={{ fontSize: 13 }}>
                            {a.provider?.full_name ?? "—"}
                          </b>
                          <span className="muted" style={{ fontSize: 11 }}>
                            {relativeTime(a.occurred_at)}
                          </span>
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          <span className="badge badge-muted" style={{ marginRight: 6 }}>
                            {ACTIVITY_LABELS[a.type as keyof typeof ACTIVITY_LABELS]}
                          </span>
                          {a.body}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="card" style={{ alignSelf: "start" }}>
          <div className="card-head">
            <h3>Pipeline snapshot</h3>
            <Link href="/pipeline" className="muted" style={{ fontSize: 12, fontWeight: 600 }}>
              Board →
            </Link>
          </div>
          <div className="card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {stageCounts.map(({ stage, count }) => (
              <div key={stage}>
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    {STAGE_LABELS[stage as PipelineStage]}
                  </span>
                  <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>
                    {count}
                  </span>
                </div>
                <div
                  style={{
                    height: 6,
                    borderRadius: 0,
                    background: "var(--surface-3)",
                    overflow: "hidden",
                    border: "1px solid var(--line)",
                  }}
                >
                  <div
                    style={{
                      width: `${(count / maxStage) * 100}%`,
                      height: "100%",
                      background: "var(--teal)",
                      borderRadius: 0,
                      transition: "width 0.5s var(--ease)",
                    }}
                  />
                </div>
              </div>
            ))}
            <Link
              href="/providers"
              className="btn btn-block"
              style={{ marginTop: 6 }}
            >
              Browse all providers <IconArrowRight width={14} height={14} />
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
