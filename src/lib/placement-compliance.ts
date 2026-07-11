// On-assignment compliance — continuous monitoring for placed clinicians.
//
// The 2026 compliance research is blunt: most staffing desks verify
// credentials at the point of hire and then go blind. Licenses lapse
// mid-assignment, payers running continuous monitoring suspend the provider
// before the agency even notices, and a lapse costs the operation roughly
// $7,500 per day. This module classifies every clinician currently in the
// `placed` pipeline stage by how safe their paperwork is *while they are on
// assignment* — the post-placement mirror of `readiness.ts`, which owns the
// pre-placement grain.
//
// It reuses `expiryStatus` / `daysUntil` (credentials.ts) and
// `buildPacket` / `packetGaps` (credentialing.ts) verbatim, so a credential
// that reads "expired" here reads "expired" on /credentials, and a packet gap
// counted here is the same gap /readiness and /worklist count. Pure — no I/O;
// the page does the reads.

import { daysUntil, expiryStatus } from "./credentials";
import {
  buildPacket,
  packetGaps,
  type CredentialingItem,
} from "./credentialing";

export type ComplianceTier = "lapsed" | "due_soon" | "watch" | "clear";

/** Worst-first — the order the board's filters and sort use. */
export const COMPLIANCE_TIERS: ComplianceTier[] = [
  "lapsed",
  "due_soon",
  "watch",
  "clear",
];

export const COMPLIANCE_META: Record<
  ComplianceTier,
  { label: string; tone: string; blurb: string }
> = {
  lapsed: {
    label: "Lapsed",
    tone: "danger",
    blurb: "an expired credential or major packet gap while on assignment",
  },
  due_soon: {
    label: "Due ≤ 30 days",
    tone: "danger",
    blurb: "a credential expires within 30 days — start the renewal now",
  },
  watch: {
    label: "Watch",
    tone: "warn",
    blurb: "a credential expires within 90 days, or packet items are open",
  },
  clear: {
    label: "Clear",
    tone: "ok",
    blurb: "nothing expired, nothing due within 90 days, no open items",
  },
};

export interface ComplianceCredential {
  type: string | null;
  state: string | null;
  expires_on: string | null;
}

export interface ComplianceInput {
  credentials: ComplianceCredential[];
  items: CredentialingItem[];
}

export interface ComplianceResult {
  tier: ComplianceTier;
  /** Credentials already expired. */
  expired: number;
  /** Credentials expiring within 30 days. */
  d30: number;
  /** Credentials expiring in 31–90 days. */
  d90: number;
  /** Open credentialing-packet items (any severity). */
  openGaps: number;
  /** Open packet items flagged major by packetGaps. */
  majorGaps: number;
  /** The soonest credential deadline still ahead (or the worst expired one). */
  nextExpiry: { type: string | null; state: string | null; date: string; days: number } | null;
  /** One-line plain-English verdict for tooltips. */
  summary: string;
}

/** Classify one placed clinician's on-assignment compliance. */
export function computeCompliance(input: ComplianceInput): ComplianceResult {
  let expired = 0;
  let d30 = 0;
  let d90 = 0;

  // The soonest deadline that still matters: prefer the most-overdue expired
  // credential; otherwise the nearest future expiry.
  let nextExpiry: ComplianceResult["nextExpiry"] = null;
  for (const c of input.credentials) {
    const s = expiryStatus(c.expires_on);
    if (s === "none" || s === "ok") {
      // Still track the nearest future date even when it's beyond 90 days?
      // No — beyond 90 days is noise on a monitoring board. Skip.
      continue;
    }
    if (s === "expired") expired++;
    else if (s === "expiring_30") d30++;
    else d90++; // expiring_60 | expiring_90

    const days = daysUntil(c.expires_on);
    if (days === null || !c.expires_on) continue;
    if (nextExpiry === null || days < nextExpiry.days) {
      nextExpiry = { type: c.type, state: c.state, date: c.expires_on, days };
    }
  }

  const gaps = packetGaps(buildPacket(input.items));
  const majorGaps = gaps.filter((g) => g.severity === "major").length;
  const openGaps = gaps.length;

  let tier: ComplianceTier;
  if (expired > 0 || majorGaps > 0) tier = "lapsed";
  else if (d30 > 0) tier = "due_soon";
  else if (d90 > 0 || openGaps > 0) tier = "watch";
  else tier = "clear";

  return {
    tier,
    expired,
    d30,
    d90,
    openGaps,
    majorGaps,
    nextExpiry,
    summary: complianceSummary({ tier, expired, d30, d90, openGaps, majorGaps }),
  };
}

function complianceSummary(r: {
  tier: ComplianceTier;
  expired: number;
  d30: number;
  d90: number;
  openGaps: number;
  majorGaps: number;
}): string {
  const parts: string[] = [];
  if (r.expired > 0)
    parts.push(`${r.expired} credential${r.expired === 1 ? "" : "s"} expired`);
  if (r.majorGaps > 0)
    parts.push(`${r.majorGaps} major packet gap${r.majorGaps === 1 ? "" : "s"}`);
  if (r.d30 > 0)
    parts.push(`${r.d30} credential${r.d30 === 1 ? "" : "s"} due within 30 days`);
  if (r.d90 > 0)
    parts.push(`${r.d90} due within 90 days`);
  const minor = r.openGaps - r.majorGaps;
  if (minor > 0) parts.push(`${minor} open packet item${minor === 1 ? "" : "s"}`);
  if (parts.length === 0) return "Fully compliant — nothing due within 90 days.";
  return parts.join(" · ") + ".";
}

/** Roster-level rollup for the KPI strip. */
export interface ComplianceBoard {
  total: number;
  counts: Record<ComplianceTier, number>;
}

export function summarizeCompliance(results: ComplianceResult[]): ComplianceBoard {
  const counts: Record<ComplianceTier, number> = {
    lapsed: 0,
    due_soon: 0,
    watch: 0,
    clear: 0,
  };
  for (const r of results) counts[r.tier]++;
  return { total: results.length, counts };
}

/** Worst-first sort rank for a tier. */
export function complianceRank(tier: ComplianceTier): number {
  return COMPLIANCE_TIERS.indexOf(tier);
}
