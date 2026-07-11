import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { scoreMatch, TIER_META, type MatchResult } from "@/lib/match";
import { computeReadiness } from "@/lib/readiness";
import {
  classifyOpportunity,
  isOpportunityMatch,
  opportunityRank,
  OPPORTUNITY_META,
  type OpportunityState,
} from "@/lib/opportunities";
import {
  classifyRedeploy,
  redeployRank,
  summarizeRedeploy,
  REDEPLOY_BANDS,
  REDEPLOY_META,
  type RedeployBand,
  type RedeployVerdict,
} from "@/lib/redeployment";
import type { CredentialingItem } from "@/lib/credentialing";
import { setAssignmentEnd, draftRedeployOutreach } from "./actions";

export const metadata: Metadata = { title: "Redeployment" };
export const dynamic = "force-dynamic";

// Maps engine tones onto the project's badge classes.
const badgeTone: Record<string, string> = {
  ok: "badge-ok",
  teal: "badge-teal",
  warn: "badge-warn",
  danger: "badge-danger",
  muted: "badge-muted",
};

// Next-role leads surfaced per clinician — an action list, not an archive.
const TOP_LEADS = 3;

interface ProviderLite {
  id: string;
  full_name: string;
  clinician_role: string | null;
  specialty: string | null;
  years_experience: number | null;
  telehealth_ok: boolean | null;
}

interface CredRow {
  type: string;
  state: string | null;
  is_compact: boolean | null;
  expires_on: string | null;
}

interface Assignment {
  submissionId: string;
  jobId: string | null;
  jobTitle: string | null;
  facilityName: string | null;
  placedOn: string | null;
  endDate: string | null;
}

interface Lead {
  jobId: string;
  title: string;
  facilityName: string | null;
  match: MatchResult;
  state: OpportunityState;
}

interface RadarRow {
  provider: ProviderLite;
  assignment: Assignment | null;
  verdict: RedeployVerdict;
  leads: Lead[];
}

export default async function RedeployPage({
  searchParams,
}: {
  searchParams: { band?: string; error?: string; drafted?: string };
}) {
  const supabase = createClient();

  const bandParam =
    searchParams.band &&
    (REDEPLOY_BANDS as string[]).includes(searchParams.band)
      ? (searchParams.band as RedeployBand)
      : null;

  // Placed clinicians, their placed submissions, the open jobs they could go
  // to next, and the match/readiness inputs. Two queries are allowed to
  // error: credentialing_items (migration 0011 — clinicians degrade to
  // "credentialing underway") and the assignment_end_date read (migration
  // 0015 — every clinician degrades to the "no end date" band). Never a crash.
  const [providersRes, placedSubsRes, endDatesRes, jobsRes, credsRes, itemsRes, allSubsRes] =
    await Promise.all([
      supabase
        .from("providers")
        .select(
          "id, full_name, clinician_role, specialty, years_experience, telehealth_ok",
        )
        .eq("pipeline_stage", "placed")
        .is("archived_at", null)
        .order("full_name", { ascending: true }),
      supabase
        .from("submissions")
        .select(
          "id, provider_id, job_id, placed_on, job:jobs(id, title, facility:facilities(name))",
        )
        .eq("stage", "placed"),
      supabase
        .from("submissions")
        .select("id, assignment_end_date")
        .eq("stage", "placed"),
      supabase
        .from("jobs")
        .select(
          "id, title, specialty, setting, facility:facilities(id, name, state)",
        )
        .eq("status", "open")
        .order("created_at", { ascending: false }),
      supabase
        .from("provider_credentials")
        .select("provider_id, type, state, is_compact, expires_on"),
      supabase.from("credentialing_items").select("*"),
      supabase.from("submissions").select("job_id, provider_id"),
    ]);

  const providers = (providersRes.data as ProviderLite[]) ?? [];
  const jobs = (jobsRes.data as any[]) ?? [];
  const credentialingReady = !itemsRes.error;
  const datesReady = !endDatesRes.error;

  // End date per placed submission (migration 0015; absent → all unknown).
  const endDateBySubmission = new Map<string, string | null>();
  for (const r of (endDatesRes.data as
    | { id: string; assignment_end_date: string | null }[]
    | null) ?? []) {
    endDateBySubmission.set(r.id, r.assignment_end_date);
  }

  // Latest placed submission per provider — the assignment on the radar.
  const assignmentByProvider = new Map<string, Assignment>();
  for (const s of (placedSubsRes.data as any[]) ?? []) {
    const existing = assignmentByProvider.get(s.provider_id);
    if (existing && (existing.placedOn ?? "") >= (s.placed_on ?? "")) continue;
    const job = Array.isArray(s.job) ? s.job[0] : s.job;
    const facility = job
      ? Array.isArray(job.facility)
        ? job.facility[0]
        : job.facility
      : null;
    assignmentByProvider.set(s.provider_id, {
      submissionId: s.id,
      jobId: job?.id ?? null,
      jobTitle: job?.title ?? null,
      facilityName: facility?.name ?? null,
      placedOn: s.placed_on ?? null,
      endDate: endDateBySubmission.get(s.id) ?? null,
    });
  }

  // Match requirements for the open jobs — same derivation as /opportunities.
  const jobIds = jobs.map((j) => j.id as string);
  let requirements: any[] = [];
  if (jobIds.length) {
    const { data } = await supabase
      .from("job_requirements")
      .select(
        "job_id, required_license_states, required_certs, min_years_experience",
      )
      .in("job_id", jobIds);
    requirements = data ?? [];
  }
  const requirementByJob = new Map<string, any>();
  for (const r of requirements) requirementByJob.set(r.job_id, r);

  const credsByProvider = new Map<string, CredRow[]>();
  for (const c of (credsRes.data as
    | (CredRow & { provider_id: string })[]
    | null) ?? []) {
    const list = credsByProvider.get(c.provider_id) ?? [];
    list.push({
      type: c.type,
      state: c.state,
      is_compact: c.is_compact,
      expires_on: c.expires_on,
    });
    credsByProvider.set(c.provider_id, list);
  }

  const itemsByProvider = new Map<string, CredentialingItem[]>();
  for (const it of (itemsRes.data as CredentialingItem[]) ?? []) {
    const list = itemsByProvider.get(it.provider_id) ?? [];
    list.push(it);
    itemsByProvider.set(it.provider_id, list);
  }

  // (job, provider) pairs already submitted — never re-surface as leads.
  const submittedPairs = new Set<string>();
  for (const s of (allSubsRes.data as
    | { job_id: string; provider_id: string }[]
    | null) ?? []) {
    submittedPairs.add(`${s.job_id}::${s.provider_id}`);
  }

  // Classify every placed clinician and find their next-role leads — the
  // same scoreMatch → isOpportunityMatch → computeReadiness →
  // classifyOpportunity chain /opportunities runs, restricted to the placed
  // roster (small: placed clinicians × open jobs).
  const rows: RadarRow[] = providers.map((p) => {
    const assignment = assignmentByProvider.get(p.id) ?? null;
    const verdict = classifyRedeploy(assignment?.endDate ?? null);
    const creds = credsByProvider.get(p.id) ?? [];

    const leads: Lead[] = [];
    for (const job of jobs) {
      if (assignment?.jobId && job.id === assignment.jobId) continue;
      if (submittedPairs.has(`${job.id}::${p.id}`)) continue;
      const facility = job.facility ?? null;
      const req = requirementByJob.get(job.id) ?? null;
      const jobStates: string[] =
        req?.required_license_states && req.required_license_states.length
          ? req.required_license_states
          : facility?.state
            ? [facility.state]
            : [];
      const jobIsTelehealth =
        /telehealth/i.test(job.setting || "") ||
        /telehealth/i.test(job.specialty || "");
      const match = scoreMatch({
        provider: {
          clinician_role: p.clinician_role,
          specialty: p.specialty,
          years_experience: p.years_experience,
          telehealth_ok: p.telehealth_ok,
        },
        credentials: creds,
        jobSpecialty: job.specialty,
        jobStates,
        jobIsTelehealth,
        requiredCerts: (req?.required_certs ?? []) as string[],
        minYears: req?.min_years_experience ?? null,
      });
      if (!isOpportunityMatch(match.tier)) continue;
      const readiness = computeReadiness({
        items: itemsByProvider.get(p.id) ?? [],
        credentials: creds,
      });
      leads.push({
        jobId: job.id,
        title: job.title,
        facilityName: facility?.name ?? null,
        match,
        state: classifyOpportunity(readiness),
      });
    }
    leads.sort((a, b) => {
      const byState = opportunityRank(a.state) - opportunityRank(b.state);
      if (byState !== 0) return byState;
      return b.match.score - a.match.score;
    });

    return { provider: p, assignment, verdict, leads };
  });

  const board = summarizeRedeploy(rows.map((r) => r.verdict));
  const withReadyLead = rows.filter((r) =>
    r.leads.some((l) => l.state === "submit_now"),
  ).length;

  // Most urgent first: band, then soonest/most-overdue end date, then name.
  const sorted = [...rows].sort((a, b) => {
    const byBand = redeployRank(a.verdict.band) - redeployRank(b.verdict.band);
    if (byBand !== 0) return byBand;
    const aDays = a.verdict.daysToEnd ?? Number.POSITIVE_INFINITY;
    const bDays = b.verdict.daysToEnd ?? Number.POSITIVE_INFINITY;
    if (aDays !== bDays) return aDays - bDays;
    return a.provider.full_name.localeCompare(b.provider.full_name);
  });

  const visible = bandParam
    ? sorted.filter((r) => r.verdict.band === bandParam)
    : sorted;

  const kpis = [
    { label: "On assignment", value: board.total, sub: "placed clinicians" },
    {
      label: "Redeploy now",
      value: board.actionable,
      sub: "ended or ending ≤ 30 days",
    },
    {
      label: "No end date",
      value: board.counts.unknown,
      sub: "record the date to watch them",
    },
    {
      label: "Submit-ready next role",
      value: withReadyLead,
      sub: "clinicians with a lead to action",
    },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Redeployment radar</h2>
          <p>
            Every placed clinician by when their assignment ends — and where
            they could go next — so redeployment outreach starts before the
            last shift, not after.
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

      {!datesReady && (
        <div className="alert alert-info">
          Assignment-date tracking is not set up yet — apply migration{" "}
          <code>0015_assignment_end_dates.sql</code> to record end dates here.
          Until then every placed clinician reads as &ldquo;no end
          date.&rdquo;
        </div>
      )}

      {!credentialingReady && (
        <div className="alert alert-info">
          Credentialing-packet tracking is not set up yet — apply migration{" "}
          <code>0011_credentialing.sql</code> for the ready/blocked split on
          next-role leads. Until then leads read as &ldquo;credentialing
          underway.&rdquo;
        </div>
      )}

      <div className="kpi-grid">
        {kpis.map((k) => (
          <div className="kpi" key={k.label}>
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-value">{k.value}</div>
            <div className="kpi-sub">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="toolbar">
        <Link
          href="/redeploy"
          className={`btn btn-sm${!bandParam ? " btn-primary" : ""}`}
        >
          All ({board.total})
        </Link>
        {REDEPLOY_BANDS.map((b) => (
          <Link
            key={b}
            href={`/redeploy?band=${b}`}
            className={`btn btn-sm${bandParam === b ? " btn-primary" : ""}`}
          >
            {REDEPLOY_META[b].label} ({board.counts[b]})
          </Link>
        ))}
      </div>

      {providers.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No clinicians on assignment"
            hint="Clinicians in the Placed pipeline stage appear here as their assignments approach the end."
          />
        </div>
      ) : visible.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No clinicians in that band"
            hint="Try another filter."
          />
        </div>
      ) : (
        <div className="card">
          <div className="card-head">
            <h3>
              {bandParam ? REDEPLOY_META[bandParam].label : "All placed clinicians"}
            </h3>
            <span className="muted" style={{ fontSize: 12 }}>
              {bandParam
                ? `${visible.length} of ${rows.length} shown`
                : `${rows.length} clinician${rows.length === 1 ? "" : "s"}`}
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Clinician</th>
                  <th>Current assignment</th>
                  <th>Ends</th>
                  <th>Status</th>
                  <th>Next-role leads</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ provider, assignment, verdict, leads }) => {
                  const meta = REDEPLOY_META[verdict.band];
                  // One-click redeployment outreach is offered only when the
                  // clinician is actually coming off (ended / ending ≤30d) —
                  // the bands the radar already calls "Redeploy now". The best
                  // lead (already sorted submit-ready first) anchors the copy.
                  const isActionable =
                    verdict.band === "ended" || verdict.band === "ending_soon";
                  const topLead = leads[0] ?? null;
                  return (
                    <tr key={provider.id}>
                      <td>
                        <Link
                          href={`/providers/${provider.id}?tab=credentialing`}
                          style={{ fontWeight: 700 }}
                        >
                          {provider.full_name}
                        </Link>
                        {provider.clinician_role && (
                          <span className="muted" style={{ fontSize: 11 }}>
                            {" · "}
                            {provider.clinician_role}
                          </span>
                        )}
                      </td>
                      <td>
                        {assignment ? (
                          <>
                            <div style={{ fontSize: 13 }}>
                              {assignment.jobTitle ?? "—"}
                            </div>
                            <div className="muted" style={{ fontSize: 11 }}>
                              {assignment.facilityName ?? "—"}
                              {assignment.placedOn &&
                                ` · placed ${fmtDate(assignment.placedOn)}`}
                            </div>
                          </>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>
                            No placed submission on file
                          </span>
                        )}
                      </td>
                      <td>
                        {assignment && datesReady ? (
                          <form
                            action={setAssignmentEnd}
                            style={{
                              display: "flex",
                              gap: 6,
                              alignItems: "center",
                            }}
                          >
                            <input
                              type="hidden"
                              name="submission_id"
                              value={assignment.submissionId}
                            />
                            <input
                              type="date"
                              name="end_date"
                              defaultValue={assignment.endDate ?? ""}
                              className="input"
                              style={{ width: 140, fontSize: 12 }}
                            />
                            <button className="btn btn-sm" type="submit">
                              Save
                            </button>
                          </form>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>
                            —
                          </span>
                        )}
                        {verdict.daysToEnd != null && (
                          <div className="muted" style={{ fontSize: 11 }}>
                            {verdict.daysToEnd < 0
                              ? `${Math.abs(verdict.daysToEnd)}d ago`
                              : `in ${verdict.daysToEnd}d`}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`badge ${badgeTone[meta.tone] ?? "badge-muted"}`}
                          title={verdict.summary}
                        >
                          {meta.label}
                        </span>
                        {isActionable && (
                          <form
                            action={draftRedeployOutreach}
                            style={{ marginTop: 6 }}
                          >
                            <input
                              type="hidden"
                              name="provider_id"
                              value={provider.id}
                            />
                            <input
                              type="hidden"
                              name="current_facility"
                              value={assignment?.facilityName ?? ""}
                            />
                            <input
                              type="hidden"
                              name="days_to_end"
                              value={
                                verdict.daysToEnd != null
                                  ? String(verdict.daysToEnd)
                                  : ""
                              }
                            />
                            <input
                              type="hidden"
                              name="ended"
                              value={verdict.band === "ended" ? "1" : ""}
                            />
                            <input
                              type="hidden"
                              name="lead_job_id"
                              value={topLead?.jobId ?? ""}
                            />
                            <input
                              type="hidden"
                              name="lead_title"
                              value={topLead?.title ?? ""}
                            />
                            <input
                              type="hidden"
                              name="lead_facility"
                              value={topLead?.facilityName ?? ""}
                            />
                            <button
                              className="btn btn-sm"
                              type="submit"
                              title="Generate an email + SMS redeployment draft for this clinician (logged to Outreach — nothing is sent)"
                            >
                              Draft outreach
                            </button>
                          </form>
                        )}
                      </td>
                      <td>
                        {leads.length === 0 ? (
                          <span className="muted" style={{ fontSize: 12 }}>
                            No open-job match yet
                          </span>
                        ) : (
                          leads.slice(0, TOP_LEADS).map((l) => {
                            const tier = TIER_META[l.match.tier];
                            const opp = OPPORTUNITY_META[l.state];
                            return (
                              <div
                                key={l.jobId}
                                style={{ marginBottom: 4, fontSize: 12 }}
                              >
                                <Link href={`/jobs/${l.jobId}`}>{l.title}</Link>
                                {l.facilityName && (
                                  <span className="muted"> · {l.facilityName}</span>
                                )}{" "}
                                <span
                                  className={`badge ${badgeTone[tier.tone] ?? "badge-muted"}`}
                                  title={`Match score ${l.match.score}`}
                                >
                                  {tier.label}
                                </span>{" "}
                                <span
                                  className={`badge ${badgeTone[opp.tone] ?? "badge-muted"}`}
                                  title={opp.hint}
                                >
                                  {opp.label}
                                </span>
                              </div>
                            );
                          })
                        )}
                        {leads.length > TOP_LEADS && (
                          <span className="muted" style={{ fontSize: 11 }}>
                            +{leads.length - TOP_LEADS} more on{" "}
                            <Link href="/opportunities">Opportunities</Link>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
        A clinician is <b>Assignment ended</b> when their recorded end date has
        passed while they still sit in the Placed stage; <b>Ending ≤ 30d</b>{" "}
        means redeployment outreach should be in motion now; <b>No end date</b>{" "}
        means the radar is blind until the date is recorded. Next-role leads
        use the same match, readiness, and opportunity engines as the
        Opportunities board — a lead here is the same lead there.
      </p>
    </>
  );
}
