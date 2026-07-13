// AlignMD — engagement-model badge (W-2/EOR vs 1099) for a clinician role in a
// given assignment state, from src/lib/engagement.ts. Presentational, server-safe.

import { decideEngagement, engagementTone } from "@/lib/engagement";
import type { ClinicianRole } from "@/lib/compliance";

const KNOWN: ClinicianRole[] = ["MD", "DO", "NP", "PA", "CRNA", "PT", "OT", "SLP"];
const toneClass: Record<string, string> = {
  ok: "badge-ok",
  teal: "badge-teal",
  warn: "badge-warn",
};

export function EngagementBadge({
  role,
  state,
}: {
  role?: string | null;
  state?: string | null;
}) {
  if (!role || !state || !KNOWN.includes(role as ClinicianRole)) return null;
  const d = decideEngagement(role as ClinicianRole, state);
  return (
    <span
      className={`badge ${toneClass[engagementTone(d.model)] ?? "badge-muted"}`}
      title={d.rationale}
    >
      {d.label}
    </span>
  );
}
