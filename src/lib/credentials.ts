// Credential expiry logic — the 30/60/90-day tracker.

export type ExpiryStatus =
  | "expired"
  | "expiring_30"
  | "expiring_60"
  | "expiring_90"
  | "ok"
  | "none";

export function daysUntil(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const target = new Date(dateStr + "T00:00:00").getTime();
  if (isNaN(target)) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today.getTime()) / 86400000);
}

export function expiryStatus(expiresOn: string | null | undefined): ExpiryStatus {
  const d = daysUntil(expiresOn);
  if (d === null) return "none";
  if (d < 0) return "expired";
  if (d <= 30) return "expiring_30";
  if (d <= 60) return "expiring_60";
  if (d <= 90) return "expiring_90";
  return "ok";
}

export const EXPIRY_META: Record<
  ExpiryStatus,
  { label: string; tone: string }
> = {
  expired: { label: "Expired", tone: "danger" },
  expiring_30: { label: "≤ 30 days", tone: "danger" },
  expiring_60: { label: "≤ 60 days", tone: "warn" },
  expiring_90: { label: "≤ 90 days", tone: "warn" },
  ok: { label: "Current", tone: "ok" },
  none: { label: "No expiry", tone: "muted" },
};

/** True when a credential needs attention (expired or within 90 days). */
export function needsAttention(expiresOn: string | null | undefined): boolean {
  const s = expiryStatus(expiresOn);
  return s === "expired" || s.startsWith("expiring");
}

export function expiryCopy(expiresOn: string | null | undefined): string {
  const d = daysUntil(expiresOn);
  if (d === null) return "No expiry date";
  if (d < 0) return `Expired ${Math.abs(d)} day${Math.abs(d) === 1 ? "" : "s"} ago`;
  if (d === 0) return "Expires today";
  return `Expires in ${d} day${d === 1 ? "" : "s"}`;
}

// ── Self-service renewal nudge ────────────────────────────────────────────
// Escalating renewal urgency for an at-risk credential, mirroring the
// industry-standard 60/30/14/7-day expiry-reminder cadence. Drives the
// clinician-facing "renew to stay placement-ready" prompt on
// /clinician/credentials. Pure — no I/O — so the clinician's view and the
// recruiter's credential tracker can never drift on what counts as at-risk.

export type RenewalUrgency = "overdue" | "urgent" | "soon" | "upcoming";

export const RENEWAL_URGENCY_META: Record<
  RenewalUrgency,
  { label: string; tone: string }
> = {
  overdue: { label: "Renew now", tone: "danger" },
  urgent: { label: "Renew this week", tone: "danger" },
  soon: { label: "Renew soon", tone: "warn" },
  upcoming: { label: "Plan renewal", tone: "warn" },
};

/**
 * Renewal urgency for a credential, or null when it is current beyond 90 days
 * or carries no expiry date. The non-null set is exactly `needsAttention`'s —
 * expired or expiring within 90 days — so the nudge can never disagree with the
 * "Need attention" count.
 */
export function renewalUrgency(
  expiresOn: string | null | undefined,
): RenewalUrgency | null {
  const d = daysUntil(expiresOn);
  if (d === null) return null;
  if (d < 0) return "overdue";
  if (d <= 14) return "urgent";
  if (d <= 30) return "soon";
  if (d <= 90) return "upcoming";
  return null;
}

/**
 * A friendly, plain-English self-service renewal prompt for one at-risk
 * credential. `label` is the already-formatted credential name
 * (e.g. "CA State License", "BLS").
 */
export function renewalPrompt(
  label: string,
  expiresOn: string | null | undefined,
): string {
  const d = daysUntil(expiresOn);
  if (d === null) return `Renew your ${label} to stay placement-ready.`;
  if (d < 0) {
    const n = Math.abs(d);
    return `Your ${label} expired ${n} day${n === 1 ? "" : "s"} ago — renew it to stay placement-ready.`;
  }
  if (d === 0) return `Your ${label} expires today — renew it to stay placement-ready.`;
  return `Your ${label} expires in ${d} day${d === 1 ? "" : "s"} — renew it to stay placement-ready.`;
}
