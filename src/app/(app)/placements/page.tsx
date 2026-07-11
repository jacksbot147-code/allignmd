import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui";
import { CREDENTIAL_LABELS } from "@/lib/constants";
import {
  computeCompliance,
  summarizeCompliance,
  complianceRank,
  COMPLIANCE_META,
  COMPLIANCE_TIERS,
  type ComplianceResult,
  type ComplianceTier,
} from "@/lib/placement-compliance";
import type { CredentialingItem } from "@/lib/credentialing";
import { fmtDate } from "@/lib/format";

export const metadata: Metadata = { title: "On assignment" };
export const dynamic = "force-dynamic";

// Maps a COMPLIANCE_META tone onto the project's badge classes.
const badgeTone: Record<string, string> = {
  ok: "badge-ok",
  teal: "badge-teal",
  warn: "badge-warn",
  danger: "badge-danger",
  muted: "badge-muted",
};

// Just the provider columns this view renders.
interface ProviderLite {
  id: string;
  full_name: string;
  clinician_role: string | null;
  specialty: string | null;
}

interface AssignmentInfo {
  jobTitle: string | null;
  facilityName: string | null;
  placedOn: string | null;
}

interface ComplianceRow {
  provider: ProviderLite;
  assignment: AssignmentInfo | null;
  result: ComplianceResult;
}

export default async function PlacementsPage({
  searchParams,
}: {
  searchParams: { tier?: string };
}) {
  const supabase = createClient();

  const tierParam =
    searchParams.tier &&
    (COMPLIANCE_TIERS as string[]).includes(searchParams.tier)
      ? (searchParams.tier as ComplianceTier)
      : null;

  // Placed clinicians, their credentials, their packet items, and their
  // placed submission (for the "where are they?" column). credentialing_items
  // (migration 0011) may not be applied yet — that query is allowed to error
  // and the packet column degrades to "—" with an info banner, never a crash.
  const [providersRes, credsRes, itemsRes, subsRes] = await Promise.all([
    supabase
      .from("providers")
      .select("id, full_name, clinician_role, specialty")
      .eq("pipeline_stage", "placed")
      .is("archived_at", null)
      .order("full_name", { ascending: true }),
    supabase
      .from("provider_credentials")
      .select("provider_id, type, state, expires_on"),
    supabase.from("credentialing_items").select("*"),
    supabase
      .from("submissions")
      .select("provider_id, placed_on, job:jobs(title, facility:facilities(name))")
      .eq("stage", "placed"),
  ]);

  const providers = (providersRes.data as ProviderLite[]) ?? [];
  const credentialingReady = !itemsRes.error;

  // Group credentials by provider.
  const credsByProvider = new Map<
    string,
    { type: string | null; state: string | null; expires_on: string | null }[]
  >();
  for (const c of (credsRes.data as any[]) ?? []) {
    const list = credsByProvider.get(c.provider_id) ?? [];
    list.push({ type: c.type, state: c.state, expires_on: c.expires_on });
    credsByProvider.set(c.provider_id, list);
  }

  // Group credentialing_items by provider.
  const itemsByProvider = new Map<string, CredentialingItem[]>();
  for (const it of (itemsRes.data as CredentialingItem[]) ?? []) {
    const list = itemsByProvider.get(it.provider_id) ?? [];
    list.push(it);
    itemsByProvider.set(it.provider_id, list);
  }

  // Latest placed submission per provider — the assignment we display.
  const assignmentByProvider = new Map<string, AssignmentInfo>();
  for (const s of (subsRes.data as any[]) ?? []) {
    const existing = assignmentByProvider.get(s.provider_id);
    if (existing && (existing.placedOn ?? "") >= (s.placed_on ?? "")) continue;
    const job = Array.isArray(s.job) ? s.job[0] : s.job;
    const facility = job
      ? Array.isArray(job.facility)
        ? job.facility[0]
        : job.facility
      : null;
    assignmentByProvider.set(s.provider_id, {
      jobTitle: job?.title ?? null,
      facilityName: facility?.name ?? null,
      placedOn: s.placed_on ?? null,
    });
  }

  // Score every placed clinician once.
  const rows: ComplianceRow[] = providers.map((p) => ({
    provider: p,
    assignment: assignmentByProvider.get(p.id) ?? null,
    result: computeCompliance({
      credentials: credsByProvider.get(p.id) ?? [],
      items: itemsByProvider.get(p.id) ?? [],
    }),
  }));

  const board = summarizeCompliance(rows.map((r) => r.result));

  // Worst first, then soonest deadline, then name.
  const sorted = [...rows].sort((a, b) => {
    const byTier = complianceRank(a.result.tier) - complianceRank(b.result.tier);
    if (byTier !== 0) return byTier;
    const aDays = a.result.nextExpiry?.days ?? Number.POSITIVE_INFINITY;
    const bDays = b.result.nextExpiry?.days ?? Number.POSITIVE_INFINITY;
    if (aDays !== bDays) return aDays - bDays;
    return a.provider.full_name.localeCompare(b.provider.full_name);
  });

  const visible = tierParam
    ? sorted.filter((r) => r.result.tier === tierParam)
    : sorted;

  const kpis = [
    { label: "On assignment", value: board.total, sub: "placed clinicians" },
    {
      label: "Lapsed",
      value: board.counts.lapsed,
      sub: "expired credential or major gap",
    },
    {
      label: "Due ≤ 30 days",
      value: board.counts.due_soon,
      sub: "renewals to start now",
    },
    {
      label: "Watch",
      value: board.counts.watch,
      sub: "due ≤ 90 days or items open",
    },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2>On-assignment compliance</h2>
          <p>
            Continuous monitoring for every placed clinician — who is at risk
            of a credential lapsing mid-assignment, before the facility or a
            payer finds it first.
          </p>
        </div>
      </div>

      {!credentialingReady && (
        <div className="alert alert-info">
          Credentialing-packet tracking is not set up yet — apply migration{" "}
          <code>0011_credentialing.sql</code> to monitor packet items here.
          Until then this board watches credential expiry only.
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
          href="/placements"
          className={`btn btn-sm${!tierParam ? " btn-primary" : ""}`}
        >
          All ({board.total})
        </Link>
        {COMPLIANCE_TIERS.map((t) => (
          <Link
            key={t}
            href={`/placements?tier=${t}`}
            className={`btn btn-sm${tierParam === t ? " btn-primary" : ""}`}
          >
            {COMPLIANCE_META[t].label} ({board.counts[t]})
          </Link>
        ))}
      </div>

      {providers.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No clinicians on assignment"
            hint="Clinicians in the Placed pipeline stage are monitored here for credential lapses while they work."
          />
        </div>
      ) : visible.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No clinicians in that band"
            hint="Try another compliance filter."
          />
        </div>
      ) : (
        <div className="card">
          <div className="card-head">
            <h3>
              {tierParam ? COMPLIANCE_META[tierParam].label : "All placed clinicians"}
            </h3>
            <span className="muted" style={{ fontSize: 12 }}>
              {tierParam
                ? `${visible.length} of ${rows.length} shown`
                : `${rows.length} clinician${rows.length === 1 ? "" : "s"}`}
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Clinician</th>
                  <th>Assignment</th>
                  <th>Next deadline</th>
                  <th>Credentials</th>
                  <th>Packet items open</th>
                  <th>Compliance</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ provider, assignment, result }) => {
                  const meta = COMPLIANCE_META[result.tier];
                  const next = result.nextExpiry;
                  const nextLabel =
                    next?.type &&
                    CREDENTIAL_LABELS[next.type as keyof typeof CREDENTIAL_LABELS]
                      ? CREDENTIAL_LABELS[
                          next.type as keyof typeof CREDENTIAL_LABELS
                        ]
                      : next?.type ?? null;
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
                        {next ? (
                          <>
                            <div style={{ fontSize: 13 }}>
                              {nextLabel ?? "Credential"}
                              {next.state ? ` · ${next.state}` : ""}
                            </div>
                            <div
                              className="muted"
                              style={{ fontSize: 11 }}
                            >
                              {fmtDate(next.date)}
                              {next.days < 0
                                ? ` · ${Math.abs(next.days)}d overdue`
                                : ` · in ${next.days}d`}
                            </div>
                          </>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>
                            Nothing within 90 days
                          </span>
                        )}
                      </td>
                      <td>
                        {result.expired > 0 && (
                          <span className="badge badge-danger" style={{ marginRight: 6 }}>
                            {result.expired} expired
                          </span>
                        )}
                        {result.d30 > 0 && (
                          <span className="badge badge-danger" style={{ marginRight: 6 }}>
                            {result.d30} ≤ 30d
                          </span>
                        )}
                        {result.d90 > 0 && (
                          <span className="badge badge-warn" style={{ marginRight: 6 }}>
                            {result.d90} ≤ 90d
                          </span>
                        )}
                        {result.expired === 0 &&
                          result.d30 === 0 &&
                          result.d90 === 0 && (
                            <span className="badge badge-ok">Current</span>
                          )}
                      </td>
                      <td>
                        {!credentialingReady ? (
                          <span className="muted" style={{ fontSize: 12 }}>
                            —
                          </span>
                        ) : result.openGaps === 0 ? (
                          <span className="muted" style={{ fontSize: 12 }}>
                            None
                          </span>
                        ) : (
                          <span style={{ fontSize: 12 }}>
                            {result.openGaps}
                            {result.majorGaps > 0 && (
                              <span
                                className="badge badge-danger"
                                style={{ marginLeft: 6 }}
                              >
                                {result.majorGaps} major
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`badge ${badgeTone[meta.tone] ?? "badge-muted"}`}
                          title={result.summary}
                        >
                          {meta.label}
                        </span>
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
        A clinician is <b>Lapsed</b> when a credential has expired or a major
        packet gap is open while they are placed; <b>Due ≤ 30 days</b> when a
        renewal window has opened; <b>Watch</b> when something falls due within
        90 days or packet items remain open. Click a clinician to work their
        packet — the verdicts here use the same expiry and gap logic as the
        Credentials tracker, the Readiness board, and the Worklist.
      </p>
    </>
  );
}
