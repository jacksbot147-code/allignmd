// AlignMD — credential verification monitoring.
//
// The credential tracker (src/lib/credentials.ts, /credentials) answers "what
// is expiring?". This module answers the *other* credentialing-currency
// question that 2026 compliance has moved from nice-to-have to table stakes:
// "has each credential actually been primary-source verified, and is that
// verification still current?" Auditors, facilities and boards increasingly
// expect a continuous-monitoring posture — an audit trail of when each
// credential was verified, by whom, and whether it is due for re-verification —
// not just an expiry calendar.
//
// The data already exists: provider_credentials carries `verified`,
// `verified_at`, `verified_by` and `verification_source` (migration 0001,
// long applied). Nothing in the app surfaced verification *recency* until now.
//
// Pure — no I/O. So the monitor page and its CSV export can never drift on what
// counts as verified / due / overdue. It reads verification fields only; it
// does not change how verification is performed (that stays in the providers
// verification workflow) — a safe, additive credentialing improvement.

/**
 * Re-verification cadence, in days. A credential verified longer ago than this
 * is treated as due for re-verification. 365 days (annual re-attestation) is a
 * deliberately conservative, defensible interval: NCQA recredentialing runs on
 * a 36-month cycle while continuous-monitoring guidance pushes for far more
 * frequent checks, so an annual re-verification floor sits sensibly between the
 * two. It is the default fallback; REVERIFY_INTERVAL_DAYS_BY_TYPE overrides it
 * per credential type.
 */
import type { CredentialType } from "./types";

export const REVERIFY_INTERVAL_DAYS = 365;

/**
 * How far ahead of the re-verification due date a credential starts showing as
 * "re-verify soon" rather than still-current.
 */
export const DUE_SOON_WINDOW_DAYS = 60;

/**
 * Per-credential-type re-verification cadence, in days. A single annual floor
 * is too blunt: an active state license or DEA/CSR registration carries live
 * disciplinary and exclusion exposure — the credential classes 2026 guidance
 * now pushes toward *continuous* monitoring — and so warrants a tighter
 * re-verification interval than a board certification or NPI, which change
 * rarely. Any type absent from this map falls back to REVERIFY_INTERVAL_DAYS.
 * Still pure and I/O-free; easy to tune per type in one place.
 */
export const REVERIFY_INTERVAL_DAYS_BY_TYPE: Partial<Record<CredentialType, number>> = {
  // Licensure & controlled-substance registrations — highest currency risk.
  state_license: 180,
  dea: 180,
  csr: 180,
  // Life-support / resuscitation cards renew on ~2-year cycles; annual
  // re-verification of currency sits comfortably inside that.
  bls: 365,
  acls: 365,
  pals: 365,
  atls: 365,
  // Malpractice coverage is verified per (annual) policy period.
  malpractice: 365,
  // Board certification (multi-year MOC cycles) and NPI (a stable registry
  // identifier) change rarely — a longer interval avoids busywork.
  board_certification: 730,
  npi: 730,
  // Anything else: the conservative annual default.
  other: 365,
};

/**
 * The re-verification interval that applies to a credential, chosen by its
 * type — REVERIFY_INTERVAL_DAYS_BY_TYPE when the type is known, otherwise the
 * annual REVERIFY_INTERVAL_DAYS default (which also covers rows carrying no
 * recorded type, so callers that omit `type` keep the prior behaviour).
 */
export function reverifyIntervalDays(cred: MonitorCredential): number {
  const t = cred.type;
  if (t) return REVERIFY_INTERVAL_DAYS_BY_TYPE[t as CredentialType] ?? REVERIFY_INTERVAL_DAYS;
  return REVERIFY_INTERVAL_DAYS;
}

/**
 * Compact human label for a cadence in days — "Annual", "Every 6 months",
 * "Every 2 years" — for the monitor's cadence reference.
 */
export function reverifyCadenceLabel(days: number): string {
  if (days % 365 === 0) {
    const years = days / 365;
    return years === 1 ? "Annual" : `Every ${years} years`;
  }
  if (days % 30 === 0) return `Every ${days / 30} months`;
  return `Every ${days} days`;
}

export type MonitorStatus = "unverified" | "overdue" | "due_soon" | "current";

/** Worst-first ordering — drives both the roster sort and the KPI columns. */
export const MONITOR_STATUSES: MonitorStatus[] = [
  "unverified",
  "overdue",
  "due_soon",
  "current",
];

export const MONITOR_STATUS_META: Record<
  MonitorStatus,
  { label: string; tone: string; blurb: string }
> = {
  unverified: {
    label: "Unverified",
    tone: "danger",
    blurb: "Never primary-source verified",
  },
  overdue: {
    label: "Re-verify due",
    tone: "danger",
    blurb: "Verification is past the re-verification interval",
  },
  due_soon: {
    label: "Re-verify soon",
    tone: "warn",
    blurb: "Verification is approaching the re-verification interval",
  },
  current: {
    label: "Verified — current",
    tone: "ok",
    blurb: "Verified within the re-verification interval",
  },
};

/** The minimal shape this module reads off a provider_credentials row. */
export interface MonitorCredential {
  verified?: boolean | null;
  verified_at?: string | null;
  /** Credential type — selects the per-type re-verification cadence. */
  type?: CredentialType | null;
}

/**
 * Whole days since a timestamp (e.g. `verified_at`, a timestamptz), or null
 * when absent/unparseable. Unlike credentials.ts `daysUntil` (which expects a
 * bare `YYYY-MM-DD` date), this accepts a full ISO timestamp and measures the
 * elapsed age from now.
 */
export function daysSince(ts: string | null | undefined): number | null {
  if (!ts) return null;
  const then = new Date(ts).getTime();
  if (isNaN(then)) return null;
  return Math.floor((Date.now() - then) / 86400000);
}

/**
 * Verification-currency status for one credential.
 *
 * - Not verified                     → "unverified"
 * - Verified but no `verified_at`     → "overdue" (currency can't be proven)
 * - Verified, age > interval          → "overdue"
 * - Verified, age within soon-window  → "due_soon"
 * - Verified, age well within interval→ "current"
 */
export function verificationStatus(cred: MonitorCredential): MonitorStatus {
  if (!cred.verified) return "unverified";
  const age = daysSince(cred.verified_at);
  if (age === null) return "overdue";
  const interval = reverifyIntervalDays(cred);
  if (age > interval) return "overdue";
  if (age > interval - DUE_SOON_WINDOW_DAYS) return "due_soon";
  return "current";
}

/** True when a credential needs a coordinator's attention (anything but current). */
export function needsReview(status: MonitorStatus): boolean {
  return status !== "current";
}

/** Sort rank — worst (unverified) first, current last. */
export function monitorRank(status: MonitorStatus): number {
  return MONITOR_STATUSES.indexOf(status);
}

/**
 * Days remaining until re-verification is due (negative when already overdue),
 * or null when the credential is unverified / carries no verification date.
 */
export function daysUntilReverify(cred: MonitorCredential): number | null {
  if (!cred.verified) return null;
  const age = daysSince(cred.verified_at);
  if (age === null) return null;
  return reverifyIntervalDays(cred) - age;
}

/**
 * The bare `YYYY-MM-DD` date re-verification falls due (`verified_at` +
 * REVERIFY_INTERVAL_DAYS), or null when the credential is unverified or has no
 * recorded verification date. Lets re-verification tasks carry a due date in
 * the same shape as packet due dates and credential expiries (bare dates), so
 * the credentialing worklist can sort all three sources on one axis.
 */
export function reverifyDueOn(cred: MonitorCredential): string | null {
  if (!cred.verified || !cred.verified_at) return null;
  const then = new Date(cred.verified_at).getTime();
  if (isNaN(then)) return null;
  return new Date(then + reverifyIntervalDays(cred) * 86400000)
    .toISOString()
    .slice(0, 10);
}

/** Plain-English age of a credential's verification, for table + export cells. */
export function verifiedAgeCopy(cred: MonitorCredential): string {
  if (!cred.verified) return "Not verified";
  const age = daysSince(cred.verified_at);
  if (age === null) return "Verified — date not recorded";
  if (age <= 0) return "Verified today";
  return `Verified ${age} day${age === 1 ? "" : "s"} ago`;
}
