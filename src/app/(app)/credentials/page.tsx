import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { ExpiryBadge, VerifiedBadge, EmptyState } from "@/components/ui";
import { CREDENTIAL_LABELS } from "@/lib/constants";
import {
  expiryStatus,
  expiryCopy,
  daysUntil,
  needsAttention,
} from "@/lib/credentials";
import { fmtDate } from "@/lib/format";
import { draftCredentialReminder, draftAllCredentialReminders } from "./actions";

export const metadata: Metadata = { title: "Credentials" };
export const dynamic = "force-dynamic";

export default async function CredentialsPage({
  searchParams,
}: {
  searchParams: {
    view?: string;
    drafted?: string;
    error?: string;
    bulk?: string;
    clinicians?: string;
  };
}) {
  const riskOnly = searchParams.view === "risk";
  const supabase = createClient();

  const { data } = await supabase
    .from("provider_credentials")
    .select("*, provider:providers(id, full_name)")
    .order("expires_on", { ascending: true, nullsFirst: false });

  const creds = data ?? [];

  const counts = {
    expired: creds.filter((c: any) => expiryStatus(c.expires_on) === "expired").length,
    d30: creds.filter((c: any) => expiryStatus(c.expires_on) === "expiring_30").length,
    d60: creds.filter((c: any) => expiryStatus(c.expires_on) === "expiring_60").length,
    d90: creds.filter((c: any) => expiryStatus(c.expires_on) === "expiring_90").length,
  };

  const rows = riskOnly
    ? creds.filter((c: any) => {
        const s = expiryStatus(c.expires_on);
        return s === "expired" || s.startsWith("expiring");
      })
    : creds;

  // At-risk credentials with a linked clinician — the set the bulk-reminder
  // action would draft for (it re-derives this same set server-side).
  const atRiskCount = creds.filter(
    (c: any) => needsAttention(c.expires_on) && c.provider?.id,
  ).length;

  const kpis = [
    { label: "Expired", value: counts.expired, tone: "var(--danger)" },
    { label: "Due ≤ 30 days", value: counts.d30, tone: "var(--danger)" },
    { label: "Due ≤ 60 days", value: counts.d60, tone: "var(--warn)" },
    { label: "Due ≤ 90 days", value: counts.d90, tone: "var(--warn)" },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Credential tracker</h2>
          <p>
            Every license and certification across the CRM, ranked by how soon
            it expires.
          </p>
        </div>
      </div>

      {searchParams.error && (
        <div className="alert alert-danger">{searchParams.error}</div>
      )}
      {searchParams.drafted && (
        <div className="alert alert-ok">
          Drafted a renewal email + SMS for {searchParams.drafted} — review,
          edit and send them from{" "}
          <Link href="/outreach">Outreach</Link>. Nothing was sent.
        </div>
      )}
      {searchParams.bulk && (
        <div className="alert alert-ok">
          Drafted renewal reminders (email + SMS) for {searchParams.bulk} at-risk{" "}
          {Number(searchParams.bulk) === 1 ? "credential" : "credentials"}
          {searchParams.clinicians
            ? ` across ${searchParams.clinicians} ${
                Number(searchParams.clinicians) === 1
                  ? "clinician"
                  : "clinicians"
              }`
            : ""}{" "}
          — review, edit and send them from{" "}
          <Link href="/outreach">Outreach</Link>. Nothing was sent.
        </div>
      )}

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

      <div className="toolbar">
        <Link
          href="/credentials"
          className={`btn btn-sm${!riskOnly ? " btn-primary" : ""}`}
        >
          All credentials
        </Link>
        <Link
          href="/credentials?view=risk"
          className={`btn btn-sm${riskOnly ? " btn-primary" : ""}`}
        >
          Needs attention
        </Link>
        <div className="spacer" />
        <span className="muted" style={{ fontSize: 12 }}>
          {rows.length} shown
        </span>
        {rows.length > 0 && (
          <a
            href={`/api/credentials/export${riskOnly ? "?view=risk" : ""}`}
            className="btn btn-sm"
            style={{ marginLeft: 12 }}
            title={`Download ${
              riskOnly ? "the at-risk" : "every"
            } credential as a CSV (audit-ready compliance export)`}
          >
            Export CSV
          </a>
        )}
        {atRiskCount > 0 && (
          <form action={draftAllCredentialReminders} style={{ marginLeft: 12 }}>
            <button
              className="btn btn-sm"
              type="submit"
              title="Generate an email + SMS renewal reminder for every at-risk credential (logged to Outreach — nothing is sent)"
            >
              Draft reminders for all at-risk ({atRiskCount})
            </button>
          </form>
        )}
      </div>

      <div className="card">
        {rows.length === 0 ? (
          <EmptyState
            title={riskOnly ? "Nothing needs attention" : "No credentials recorded"}
            hint={
              riskOnly
                ? "Every credential is current beyond 90 days."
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
                  <th>Number</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th>Verified</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c: any) => (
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
                      {CREDENTIAL_LABELS[c.type as keyof typeof CREDENTIAL_LABELS]}
                      {c.is_compact && (
                        <span className="badge badge-teal" style={{ marginLeft: 6 }}>
                          Compact
                        </span>
                      )}
                    </td>
                    <td>{c.state || "—"}</td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {c.number || "—"}
                    </td>
                    <td className="muted">
                      {fmtDate(c.expires_on)}
                      <div style={{ fontSize: 11 }}>{expiryCopy(c.expires_on)}</div>
                    </td>
                    <td><ExpiryBadge expiresOn={c.expires_on} /></td>
                    <td><VerifiedBadge verified={c.verified} /></td>
                    <td>
                      {needsAttention(c.expires_on) && c.provider?.id && (
                        <form action={draftCredentialReminder}>
                          <input
                            type="hidden"
                            name="provider_id"
                            value={c.provider.id}
                          />
                          <input
                            type="hidden"
                            name="credential_label"
                            value={
                              CREDENTIAL_LABELS[
                                c.type as keyof typeof CREDENTIAL_LABELS
                              ] ?? "credential"
                            }
                          />
                          <input
                            type="hidden"
                            name="credential_state"
                            value={c.state ?? ""}
                          />
                          <input
                            type="hidden"
                            name="days_to_expiry"
                            value={
                              daysUntil(c.expires_on) != null
                                ? String(daysUntil(c.expires_on))
                                : ""
                            }
                          />
                          <input
                            type="hidden"
                            name="expired"
                            value={
                              expiryStatus(c.expires_on) === "expired" ? "1" : ""
                            }
                          />
                          <button
                            className="btn btn-sm"
                            type="submit"
                            title="Generate an email + SMS renewal reminder for this clinician (logged to Outreach — nothing is sent)"
                          >
                            Draft reminder
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
