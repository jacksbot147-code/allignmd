import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui";
import { CREDENTIAL_LABELS, CREDENTIAL_TYPES } from "@/lib/constants";
import { fmtDate } from "@/lib/format";
import type { CredentialType } from "@/lib/types";
import {
  verificationStatus,
  needsReview,
  monitorRank,
  verifiedAgeCopy,
  daysUntilReverify,
  reverifyIntervalDays,
  reverifyCadenceLabel,
  MONITOR_STATUS_META,
  type MonitorStatus,
} from "@/lib/credential-monitoring";

export const metadata: Metadata = { title: "Verification monitor" };
export const dynamic = "force-dynamic";

const badgeTone: Record<string, string> = {
  ok: "badge-ok",
  teal: "badge-teal",
  warn: "badge-warn",
  danger: "badge-danger",
  muted: "badge-muted",
};

export default async function MonitoringPage({
  searchParams,
}: {
  searchParams: { view?: string };
}) {
  const reviewOnly = searchParams.view === "review";
  const supabase = createClient();

  // Same read as the credential tracker: every credential joined to its owner.
  // provider_credentials is core schema (migration 0001) and always present; if
  // the query errors anyway we degrade to a clean empty state rather than crash.
  const { data } = await supabase
    .from("provider_credentials")
    .select("*, provider:providers(id, full_name)")
    .order("verified_at", { ascending: true, nullsFirst: true });

  const creds = (data ?? []) as any[];

  // Attach the derived verification status once, then sort worst-first
  // (unverified → overdue → due_soon → current), oldest verification first.
  const scored = creds
    .map((c) => ({ c, status: verificationStatus(c) }))
    .sort((a, b) => {
      const r = monitorRank(a.status) - monitorRank(b.status);
      if (r !== 0) return r;
      const av = a.c.verified_at ? new Date(a.c.verified_at).getTime() : 0;
      const bv = b.c.verified_at ? new Date(b.c.verified_at).getTime() : 0;
      return av - bv;
    });

  const counts: Record<MonitorStatus, number> = {
    unverified: 0,
    overdue: 0,
    due_soon: 0,
    current: 0,
  };
  for (const s of scored) counts[s.status] += 1;

  // Re-verification cadence grouped by credential type, for the reference card.
  const cadenceGroups = (() => {
    const order: string[] = [];
    const byLabel: Record<string, { days: number; types: string[] }> = {};
    for (const t of CREDENTIAL_TYPES) {
      const days = reverifyIntervalDays({ type: t });
      const key = reverifyCadenceLabel(days);
      if (!byLabel[key]) {
        byLabel[key] = { days, types: [] };
        order.push(key);
      }
      byLabel[key].types.push(CREDENTIAL_LABELS[t]);
    }
    return order
      .map((label) => ({
        label,
        days: byLabel[label].days,
        types: byLabel[label].types,
      }))
      .sort((a, b) => a.days - b.days);
  })();

  const rows = reviewOnly ? scored.filter((s) => needsReview(s.status)) : scored;

  const kpis = [
    { label: "Unverified", value: counts.unverified, tone: "var(--danger)" },
    { label: "Re-verify due", value: counts.overdue, tone: "var(--danger)" },
    { label: "Re-verify soon", value: counts.due_soon, tone: "var(--warn)" },
    { label: "Verified — current", value: counts.current, tone: "var(--ok)" },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Verification monitor</h2>
          <p>
            Primary-source verification currency across every credential —
            what has never been verified and what is due for re-verification
            (cadence varies by credential type; see the reference below).
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        {kpis.map((k) => (
          <div className="kpi" key={k.label}>
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-value" style={{ color: k.tone }}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
          Re-verification cadence by credential type
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
          {cadenceGroups.map((g) => (
            <div key={g.label} style={{ fontSize: 12 }}>
              <span className="badge badge-muted" style={{ marginRight: 6 }}>
                {g.label}
              </span>
              <span className="muted">{g.types.join(", ")}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="toolbar">
        <Link
          href="/monitoring"
          className={`btn btn-sm${!reviewOnly ? " btn-primary" : ""}`}
        >
          All credentials
        </Link>
        <Link
          href="/monitoring?view=review"
          className={`btn btn-sm${reviewOnly ? " btn-primary" : ""}`}
        >
          Needs review
        </Link>
        <div className="spacer" />
        <span className="muted" style={{ fontSize: 12 }}>
          {rows.length} shown
        </span>
        {rows.length > 0 && (
          <a
            href={`/api/monitoring/export${reviewOnly ? "?view=review" : ""}`}
            className="btn btn-sm"
            style={{ marginLeft: 12 }}
            title={`Download ${
              reviewOnly ? "the needs-review" : "every"
            } credential's verification status as a CSV (audit-ready verification trail)`}
          >
            Export CSV
          </a>
        )}
      </div>

      <div className="card">
        {rows.length === 0 ? (
          <EmptyState
            title={
              reviewOnly
                ? "Nothing needs review"
                : "No credentials recorded"
            }
            hint={
              reviewOnly
                ? "Every credential has been verified within the re-verification interval."
                : "Credentials added to a provider profile show up here."
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Credential</th>
                  <th>State</th>
                  <th>Verified on</th>
                  <th>Age</th>
                  <th>Source</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ c, status }) => {
                  const meta = MONITOR_STATUS_META[status];
                  const remaining = daysUntilReverify(c);
                  return (
                    <tr key={c.id} className="table-row-link">
                      <td>
                        <Link
                          href={`/providers/${c.provider?.id}?tab=credentials`}
                          style={{ fontWeight: 600 }}
                        >
                          {c.provider?.full_name ?? "—"}
                        </Link>
                      </td>
                      <td>
                        {CREDENTIAL_LABELS[c.type as CredentialType] ?? c.type}
                        {c.is_compact && (
                          <span
                            className="badge badge-teal"
                            style={{ marginLeft: 6 }}
                          >
                            Compact
                          </span>
                        )}
                      </td>
                      <td>{c.state || "—"}</td>
                      <td className="muted">{fmtDate(c.verified_at)}</td>
                      <td className="muted">
                        {verifiedAgeCopy(c)}
                        {remaining != null && (
                          <div style={{ fontSize: 11 }}>
                            {remaining >= 0
                              ? `Re-verify in ${remaining} day${
                                  remaining === 1 ? "" : "s"
                                }`
                              : `Overdue ${Math.abs(remaining)} day${
                                  Math.abs(remaining) === 1 ? "" : "s"
                                }`}
                          </div>
                        )}
                      </td>
                      <td className="muted" style={{ fontSize: 12 }}>
                        {c.verification_source || "—"}
                      </td>
                      <td>
                        <span
                          className={`badge ${badgeTone[meta.tone]}`}
                          title={meta.blurb}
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
        )}
      </div>
    </>
  );
}
