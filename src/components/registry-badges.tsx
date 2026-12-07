import { fmtDateTime } from "@/lib/format";

export type RegistryCheck = {
  kind: string;
  status: string;
  summary?: string | null;
  checked_at?: string | null;
};

const LABEL: Record<string, string> = {
  "nppes:match": "NPI match",
  "nppes:mismatch": "NPI mismatch",
  "nppes:not_found": "NPI not found",
  "nppes:unavailable": "NPI unavailable",
  "oig_leie:clear": "OIG clear",
  "oig_leie:excluded": "OIG excluded",
  "oig_leie:review": "OIG review",
  "oig_leie:unavailable": "OIG unavailable",
};

const TONE: Record<string, string> = {
  match: "badge-ok",
  clear: "badge-ok",
  mismatch: "badge-danger",
  excluded: "badge-danger",
  not_found: "badge-warn",
  review: "badge-warn",
  unavailable: "badge-muted",
};

function latest(checks: RegistryCheck[], kind: string): RegistryCheck | null {
  return checks.find((c) => c.kind === kind) ?? null;
}

/** Staff-facing NPI and OIG badges. Labels stay short so they wrap instead of overflowing. */
export function RegistryBadges({
  checks,
  showSummary = false,
}: {
  checks: RegistryCheck[];
  showSummary?: boolean;
}) {
  const ordered = [...checks].sort((a, b) =>
    (a.checked_at || "") < (b.checked_at || "") ? 1 : -1,
  );
  const nppes = latest(ordered, "nppes");
  const oig = latest(ordered, "oig_leie");
  const when = nppes?.checked_at || oig?.checked_at;

  return (
    <div className="registry-badges">
      <CheckBadge kind="nppes" check={nppes} empty="NPI not checked" />
      <CheckBadge kind="oig_leie" check={oig} empty="OIG not checked" />
      {when && (
        <span className="registry-checked">Checked {fmtDateTime(when)}</span>
      )}
      {showSummary && (nppes?.summary || oig?.summary) && (
        <div className="registry-summary">
          {nppes?.summary && <p>{nppes.summary}</p>}
          {oig?.summary && <p>{oig.summary}</p>}
        </div>
      )}
    </div>
  );
}

function CheckBadge({
  kind,
  check,
  empty,
}: {
  kind: string;
  check: RegistryCheck | null;
  empty: string;
}) {
  if (!check) {
    return <span className="badge badge-muted">{empty}</span>;
  }
  const label = LABEL[`${kind}:${check.status}`] ?? empty;
  const tone = TONE[check.status] ?? "badge-muted";
  return <span className={`badge ${tone}`}>{label}</span>;
}
