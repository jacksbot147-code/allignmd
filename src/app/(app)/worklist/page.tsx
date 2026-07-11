import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import {
  buildWorklist,
  buildRenewalTasks,
  buildReverifyTasks,
  sortWorklist,
  summarizeWorklist,
  RENEWAL_WINDOW_DAYS,
  WORKLIST_SEVERITIES,
  WORKLIST_SEVERITY_META,
  WORKLIST_SOURCES,
  WORKLIST_SOURCE_META,
  type WorklistCredential,
  type WorklistProvider,
  type WorklistSeverity,
  type WorklistSource,
} from "@/lib/credentialing-worklist";
import type { CredentialingItem } from "@/lib/credentialing";

export const metadata: Metadata = { title: "Credentialing worklist" };
export const dynamic = "force-dynamic";

// Maps a tone key onto the project's badge classes.
const badgeTone: Record<string, string> = {
  ok: "badge-ok",
  teal: "badge-teal",
  warn: "badge-warn",
  danger: "badge-danger",
  muted: "badge-muted",
};

export default async function WorklistPage({
  searchParams,
}: {
  searchParams: { sev?: string; src?: string };
}) {
  const supabase = createClient();

  const sevParam =
    searchParams.sev &&
    (WORKLIST_SEVERITIES as string[]).includes(searchParams.sev)
      ? (searchParams.sev as WorklistSeverity)
      : null;

  const srcParam =
    searchParams.src &&
    (WORKLIST_SOURCES as string[]).includes(searchParams.src)
      ? (searchParams.src as WorklistSource)
      : null;

  // Active roster + every credentialing_items row + credentials.
  // credentialing_items (migration 0011) may not be applied yet — the query
  // is allowed to error and we degrade to an every-item "not started"
  // worklist rather than crashing, exactly like the Credentialing tab and
  // the readiness board. provider_credentials is core schema and always
  // present; if it errors anyway we simply show no renewal or
  // re-verification tasks. The read covers undated credentials too (renewal
  // tasks skip them; re-verification tasks need every credential) and the
  // verification fields (migration 0001) that drive the "reverify" source.
  const [providersRes, itemsRes, credsRes] = await Promise.all([
    supabase
      .from("providers")
      .select("id, full_name, clinician_role, specialty")
      .is("archived_at", null)
      .order("full_name", { ascending: true }),
    supabase.from("credentialing_items").select("*"),
    supabase
      .from("provider_credentials")
      .select("id, provider_id, type, state, expires_on, verified, verified_at"),
  ]);

  const providers = (providersRes.data as WorklistProvider[]) ?? [];
  const credentialingReady = !itemsRes.error;

  // Group credentialing_items by provider.
  const itemsByProvider = new Map<string, CredentialingItem[]>();
  for (const it of (itemsRes.data as CredentialingItem[]) ?? []) {
    const list = itemsByProvider.get(it.provider_id) ?? [];
    list.push(it);
    itemsByProvider.set(it.provider_id, list);
  }

  // Group dated credentials by provider.
  const credsByProvider = new Map<string, WorklistCredential[]>();
  for (const c of (credsRes.data as WorklistCredential[]) ?? []) {
    const list = credsByProvider.get(c.provider_id) ?? [];
    list.push(c);
    credsByProvider.set(c.provider_id, list);
  }

  const tasks = sortWorklist([
    ...buildWorklist(providers, itemsByProvider),
    ...buildRenewalTasks(providers, credsByProvider),
    ...buildReverifyTasks(providers, credsByProvider),
  ]);
  const summary = summarizeWorklist(tasks);

  const sourceCounts: Record<WorklistSource, number> = {
    packet: summary.packet,
    renewal: summary.renewals,
    reverify: summary.reverify,
  };

  const visible = tasks.filter(
    (t) =>
      (!sevParam || t.severity === sevParam) &&
      (!srcParam || t.source === srcParam),
  );

  // Preserve the other filter when toggling one of them.
  const filterHref = (
    sev: WorklistSeverity | null,
    src: WorklistSource | null,
  ) => {
    const params = new URLSearchParams();
    if (sev) params.set("sev", sev);
    if (src) params.set("src", src);
    const qs = params.toString();
    return qs ? `/worklist?${qs}` : "/worklist";
  };

  // Query string carrying the active filters onto the CSV export, so the
  // download matches exactly what the coordinator is looking at.
  const exportParams = new URLSearchParams();
  if (sevParam) exportParams.set("sev", sevParam);
  if (srcParam) exportParams.set("src", srcParam);
  const exportQs = exportParams.toString() ? `?${exportParams.toString()}` : "";

  const kpis = [
    {
      label: "Open tasks",
      value: summary.total,
      sub: `${summary.packet} packet · ${summary.renewals} renewal${
        summary.renewals === 1 ? "" : "s"
      } · ${summary.reverify} re-verif${summary.reverify === 1 ? "y" : "ies"}`,
    },
    {
      label: "Major",
      value: summary.major,
      sub: "expired or overdue",
    },
    {
      label: "Overdue",
      value: summary.overdue,
      sub: "past due or expired",
    },
    {
      label: "Clinicians affected",
      value: summary.cliniciansAffected,
      sub: "with open tasks",
    },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Credentialing worklist</h2>
          <p>
            Every open credentialing-packet item, every credential renewal due
            within {RENEWAL_WINDOW_DAYS} days, and every credential needing
            primary-source re-verification, across the active roster, in one
            prioritised queue — hardest first — so a coordinator can clear the
            work that gates placement without opening each clinician one at a
            time.
          </p>
        </div>
      </div>

      {!credentialingReady && (
        <div className="alert alert-info">
          Credentialing-packet tracking is not set up yet — apply migration{" "}
          <code>0011_credentialing.sql</code> to record packet progress. Until
          then every clinician&apos;s full checklist shows here as &quot;not
          started&quot;.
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
          href={filterHref(null, srcParam)}
          className={`btn btn-sm${!sevParam ? " btn-primary" : ""}`}
        >
          All ({tasks.length})
        </Link>
        {WORKLIST_SEVERITIES.map((s) => (
          <Link
            key={s}
            href={filterHref(s, srcParam)}
            className={`btn btn-sm${sevParam === s ? " btn-primary" : ""}`}
          >
            {WORKLIST_SEVERITY_META[s].label} (
            {s === "major" ? summary.major : summary.minor})
          </Link>
        ))}
        <span className="muted" style={{ fontSize: 12, margin: "0 4px" }}>
          ·
        </span>
        <Link
          href={filterHref(sevParam, null)}
          className={`btn btn-sm${!srcParam ? " btn-primary" : ""}`}
        >
          All sources
        </Link>
        {WORKLIST_SOURCES.map((s) => (
          <Link
            key={s}
            href={filterHref(sevParam, s)}
            className={`btn btn-sm${srcParam === s ? " btn-primary" : ""}`}
            title={WORKLIST_SOURCE_META[s].hint}
          >
            {WORKLIST_SOURCE_META[s].plural} ({sourceCounts[s]})
          </Link>
        ))}
        <div className="spacer" />
        {visible.length > 0 && (
          <a
            href={`/api/worklist/export${exportQs}`}
            className="btn btn-sm"
            style={{ marginLeft: 12 }}
            title="Download the open credentialing tasks shown here as a CSV (audit-ready worklist export)"
          >
            Export CSV
          </a>
        )}
      </div>

      {providers.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No clinicians on the roster yet"
            hint="Add clinicians, or import them in bulk, and their open credentialing items will queue here."
            action={
              <Link href="/providers/new" className="btn btn-primary btn-sm">
                Add a clinician
              </Link>
            }
          />
        </div>
      ) : visible.length === 0 ? (
        <div className="card">
          <EmptyState
            title={
              sevParam || srcParam
                ? "No tasks match this filter"
                : "Nothing outstanding"
            }
            hint={
              sevParam || srcParam
                ? "Try another filter."
                : "Every packet is complete and nothing expires soon. Nice."
            }
          />
        </div>
      ) : (
        <div className="card">
          <div className="card-head">
            <h3>
              {sevParam || srcParam
                ? [
                    sevParam ? WORKLIST_SEVERITY_META[sevParam].label : null,
                    srcParam ? WORKLIST_SOURCE_META[srcParam].plural : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "All open tasks"}
            </h3>
            <span className="muted" style={{ fontSize: 12 }}>
              {sevParam || srcParam
                ? `${visible.length} of ${tasks.length} shown`
                : `${tasks.length} task${tasks.length === 1 ? "" : "s"}`}
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Clinician</th>
                  <th>Status</th>
                  <th>Due</th>
                  <th>Severity</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((t) => {
                  const meta = WORKLIST_SEVERITY_META[t.severity];
                  const sourceMeta = WORKLIST_SOURCE_META[t.source];
                  const tab =
                    t.source === "packet" ? "credentialing" : "credentials";
                  return (
                    <tr key={t.key}>
                      <td>
                        <span style={{ fontWeight: 700 }}>{t.label}</span>
                        <span
                          className={`badge ${
                            badgeTone[sourceMeta.tone] ?? "badge-muted"
                          }`}
                          style={{ marginLeft: 6 }}
                          title={sourceMeta.hint}
                        >
                          {sourceMeta.label}
                        </span>
                        <span
                          className="muted"
                          style={{
                            display: "block",
                            fontSize: 11,
                            marginTop: 2,
                          }}
                        >
                          {t.text}
                        </span>
                      </td>
                      <td>
                        <Link
                          href={`/providers/${t.provider.id}?tab=${tab}`}
                          style={{ fontWeight: 700 }}
                        >
                          {t.provider.full_name}
                        </Link>
                        {t.provider.clinician_role && (
                          <span className="muted" style={{ fontSize: 11 }}>
                            {" · "}
                            {t.provider.clinician_role}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="muted" style={{ fontSize: 12 }}>
                          {t.statusLabel}
                        </span>
                      </td>
                      <td>
                        {t.dueDate ? (
                          <span style={{ fontSize: 12 }}>
                            {fmtDate(t.dueDate)}
                            {t.daysOverdue != null && (
                              <span
                                className="badge badge-danger"
                                style={{ marginLeft: 6 }}
                              >
                                {t.daysOverdue}d{" "}
                                {t.source === "renewal"
                                  ? "expired"
                                  : "overdue"}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>
                            No due date
                          </span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            badgeTone[meta.tone] ?? "badge-muted"
                          }`}
                          title={meta.hint}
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
        Packet tasks flatten the open items from every clinician&apos;s
        Credentialing tab — their count matches the open gaps on the readiness
        board. Renewal tasks come from the credential tracker: anything expired
        or expiring within {RENEWAL_WINDOW_DAYS} days queues here (expired or ≤
        30 days is major). Re-verification tasks come from the verification
        monitor: anything never verified or past the re-verification interval
        is major; approaching it is minor — their statuses match /monitoring
        exactly. The credential tracker keeps the wider 90-day watch view.
        Click a clinician to work the task.
      </p>
    </>
  );
}
