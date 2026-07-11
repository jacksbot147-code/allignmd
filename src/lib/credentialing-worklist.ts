// AlignMD — credentialing worklist.
//
// The credentialing packet (src/lib/credentialing.ts) answers "is THIS
// clinician's onboarding paperwork done?" one provider at a time, and the
// placement-readiness rollup (src/lib/readiness.ts) answers "WHO is ready /
// blocked?" one row per clinician. Neither answers the question a
// credentialing coordinator actually opens the day with: "across the whole
// roster, what are the individual items I have to chase today, hardest first?"
//
// The market names incomplete application packages as the single greatest
// source of credentialing delay — the bottleneck is items sitting open, not a
// shortage of clinicians. This module flattens every clinician's open packet
// gaps into one prioritised, item-level worklist so nothing slips.
//
// The worklist carries two task sources:
//
//  • "packet"  — open credentialing-packet gaps (buildPacket / packetGaps,
//    reused verbatim, so a clinician's packet-task count here always equals
//    their "open gaps" on /readiness).
//  • "renewal" — credentials that are expired or expiring soon
//    (provider_credentials, core schema). The 2026 guidance is unanimous
//    that renewals belong in the same coordinator queue as packet work —
//    "schedulers fill shifts with clinicians whose credentials expired last
//    month, because no alert surfaced" is the named failure mode. Renewals
//    enter the queue inside RENEWAL_WINDOW_DAYS (60) of expiry — the
//    /credentials tracker keeps the wider 90-day watch view; the worklist is
//    the action queue. Escalation mirrors the market-standard 90/60/30
//    sequence: expired or ≤ 30 days = major, 31–60 days = minor.
//  • "reverify" — credentials whose primary-source verification is missing or
//    no longer current (src/lib/credential-monitoring.ts, reused verbatim, so
//    a credential's status here always equals its tier on /monitoring). The
//    2026 NCQA-era shift is from periodic verification to continuous
//    monitoring — credentialing is now "a continuous compliance function",
//    and verification currency belongs in the same coordinator queue as
//    packet and renewal work, not only on a separate report. Never-verified
//    and re-verify-due = major; re-verify-soon = minor; current stays off the
//    queue. The /monitoring page keeps the full-roster currency view; the
//    worklist is the action queue.
//
// Pure — no I/O. The /worklist page does the Supabase reads and passes the
// rows in.

import {
  buildPacket,
  packetGaps,
  CREDENTIALING_STATUS_LABELS,
  type CredentialingItem,
  type CredentialingItemType,
  type CredentialingStatus,
} from "./credentialing";
import { daysUntil } from "./credentials";
import {
  verificationStatus,
  daysUntilReverify,
  reverifyDueOn,
  reverifyIntervalDays,
  MONITOR_STATUS_META,
} from "./credential-monitoring";
import { CREDENTIAL_LABELS } from "./constants";
import type { CredentialType } from "./types";

export type WorklistSeverity = "major" | "minor";

export type WorklistSource = "packet" | "renewal" | "reverify";

// Renewals enter the worklist this many days before expiry. The /credentials
// tracker keeps the wider 90-day watch; the worklist is the action queue.
export const RENEWAL_WINDOW_DAYS = 60;

// Expired or within this many days of expiry escalates a renewal to major —
// the market-standard 90/60/30 alert sequence escalates at 30 days.
export const RENEWAL_MAJOR_DAYS = 30;

export const WORKLIST_SOURCES: WorklistSource[] = [
  "packet",
  "renewal",
  "reverify",
];

export const WORKLIST_SOURCE_META: Record<
  WorklistSource,
  { label: string; plural: string; tone: string; hint: string }
> = {
  packet: {
    label: "Packet item",
    plural: "Packet items",
    tone: "teal",
    hint: "An open item on the clinician's credentialing packet.",
  },
  renewal: {
    label: "Renewal",
    plural: "Renewals",
    tone: "warn",
    hint: `A license or certification expired or expiring within ${RENEWAL_WINDOW_DAYS} days.`,
  },
  reverify: {
    label: "Re-verification",
    plural: "Re-verifications",
    tone: "danger",
    hint: "A credential never primary-source verified, or past its re-verification interval (cadence varies by credential type).",
  },
};

// Display + sort order — most urgent first.
export const WORKLIST_SEVERITIES: WorklistSeverity[] = ["major", "minor"];

export const WORKLIST_SEVERITY_META: Record<
  WorklistSeverity,
  { label: string; tone: string; hint: string }
> = {
  major: {
    label: "Major",
    tone: "danger",
    hint: "Expired, or past its due date — chase before placement.",
  },
  minor: {
    label: "Minor",
    tone: "warn",
    hint: "Open but not yet overdue.",
  },
};

/** Just the provider columns the worklist renders. */
export interface WorklistProvider {
  id: string;
  full_name: string;
  clinician_role: string | null;
  specialty: string | null;
}

/** The credential columns renewal and re-verification tasks are built from. */
export interface WorklistCredential {
  id: string;
  provider_id: string;
  type: CredentialType;
  state: string | null;
  expires_on: string | null;
  /** Verification fields (migration 0001) — drive the "reverify" source. */
  verified?: boolean | null;
  verified_at?: string | null;
}

/** One outstanding task — a packet gap or a credential renewal. */
export interface WorklistTask {
  /** Stable unique key — "packet:{providerId}:{itemType}" or "renewal:{credId}". */
  key: string;
  source: WorklistSource;
  provider: WorklistProvider;
  itemType: CredentialingItemType | CredentialType;
  label: string;
  severity: WorklistSeverity;
  /** Packet-item status; null for renewal tasks. */
  status: CredentialingStatus | null;
  statusLabel: string;
  dueDate: string | null;
  /** Days past the due/expiry date — positive, or null when not overdue. */
  daysOverdue: number | null;
  text: string;
}

function severityRank(s: WorklistSeverity): number {
  return WORKLIST_SEVERITIES.indexOf(s);
}

/**
 * Hardest-first ordering: major before minor; within a band, most-overdue
 * first, then earliest due date, then clinician name, then canonical item.
 */
export function sortWorklist(tasks: WorklistTask[]): WorklistTask[] {
  return [...tasks].sort((a, b) => {
    const bySeverity = severityRank(a.severity) - severityRank(b.severity);
    if (bySeverity !== 0) return bySeverity;

    // More overdue first; tasks with no overdue count sort after overdue ones.
    const aOver = a.daysOverdue ?? -1;
    const bOver = b.daysOverdue ?? -1;
    if (aOver !== bOver) return bOver - aOver;

    // Then by soonest due date (no due date sorts last).
    const aDue = a.dueDate ?? "9999-12-31";
    const bDue = b.dueDate ?? "9999-12-31";
    if (aDue !== bDue) return aDue < bDue ? -1 : 1;

    const byName = a.provider.full_name.localeCompare(b.provider.full_name);
    if (byName !== 0) return byName;
    return a.label.localeCompare(b.label);
  });
}

/**
 * Flatten every clinician's open packet gaps into one prioritised worklist.
 *
 * Degrades cleanly: pass an empty items map (e.g. when migration 0011 has not
 * been applied) and every clinician's packet reads as "not started", so every
 * canonical item surfaces as an open task — never a crash, exactly how the
 * Credentialing tab and the readiness board behave on missing data.
 */
export function buildWorklist(
  providers: WorklistProvider[],
  itemsByProvider: Map<string, CredentialingItem[]>,
): WorklistTask[] {
  const tasks: WorklistTask[] = [];
  for (const p of providers) {
    const rows = buildPacket(itemsByProvider.get(p.id) ?? []);
    const rowByType = new Map(rows.map((r) => [r.item_type, r]));
    for (const gap of packetGaps(rows)) {
      const row = rowByType.get(gap.item_type);
      const status = row?.status ?? "not_started";
      const dueDate = row?.item?.due_date ?? null;
      const d = daysUntil(dueDate);
      const daysOverdue = d != null && d < 0 ? -d : null;
      tasks.push({
        key: `packet:${p.id}:${gap.item_type}`,
        source: "packet",
        provider: p,
        itemType: gap.item_type,
        label: gap.label,
        severity: gap.severity,
        status,
        statusLabel: CREDENTIALING_STATUS_LABELS[status],
        dueDate,
        daysOverdue,
        text: gap.text,
      });
    }
  }
  return sortWorklist(tasks);
}

/**
 * Build renewal tasks from each clinician's credentials: anything expired or
 * expiring within RENEWAL_WINDOW_DAYS becomes a worklist task. Expired or
 * within RENEWAL_MAJOR_DAYS = major; the rest of the window = minor.
 *
 * Degrades cleanly: pass an empty credentials map and no renewal tasks are
 * produced — the packet half of the worklist is unaffected.
 */
export function buildRenewalTasks(
  providers: WorklistProvider[],
  credsByProvider: Map<string, WorklistCredential[]>,
): WorklistTask[] {
  const tasks: WorklistTask[] = [];
  for (const p of providers) {
    for (const cred of credsByProvider.get(p.id) ?? []) {
      const d = daysUntil(cred.expires_on);
      if (d == null || d > RENEWAL_WINDOW_DAYS) continue;
      const expired = d < 0;
      const label = `${CREDENTIAL_LABELS[cred.type]}${
        cred.state ? ` (${cred.state})` : ""
      } renewal`;
      tasks.push({
        key: `renewal:${cred.id}`,
        source: "renewal",
        provider: p,
        itemType: cred.type,
        label,
        severity: expired || d <= RENEWAL_MAJOR_DAYS ? "major" : "minor",
        status: null,
        statusLabel: expired ? "Expired" : "Expiring",
        dueDate: cred.expires_on,
        daysOverdue: expired ? -d : null,
        text: expired
          ? `Expired ${-d} day${-d === 1 ? "" : "s"} ago — must be renewed before placement.`
          : d === 0
            ? "Expires today — chase the renewal now."
            : `Expires in ${d} day${d === 1 ? "" : "s"} — start the renewal now.`,
      });
    }
  }
  return sortWorklist(tasks);
}

/**
 * Build re-verification tasks from each clinician's credentials: anything
 * whose primary-source verification is missing or no longer current (per
 * src/lib/credential-monitoring.ts, reused verbatim — a credential's status
 * here always equals its tier on /monitoring) becomes a worklist task.
 * Never-verified or past the re-verification interval = major; inside the
 * due-soon window = minor; current credentials stay off the queue.
 *
 * Degrades cleanly: pass an empty credentials map (or rows without the
 * verification columns) and unverified tasks simply surface for what is
 * there — never a crash.
 */
export function buildReverifyTasks(
  providers: WorklistProvider[],
  credsByProvider: Map<string, WorklistCredential[]>,
): WorklistTask[] {
  const tasks: WorklistTask[] = [];
  for (const p of providers) {
    for (const cred of credsByProvider.get(p.id) ?? []) {
      const status = verificationStatus(cred);
      if (status === "current") continue;
      const label = `${CREDENTIAL_LABELS[cred.type]}${
        cred.state ? ` (${cred.state})` : ""
      } re-verification`;
      const remaining = daysUntilReverify(cred);
      const over = remaining != null && remaining < 0 ? -remaining : null;
      tasks.push({
        key: `reverify:${cred.id}`,
        source: "reverify",
        provider: p,
        itemType: cred.type,
        label,
        severity: status === "due_soon" ? "minor" : "major",
        status: null,
        statusLabel: MONITOR_STATUS_META[status].label,
        dueDate: reverifyDueOn(cred),
        daysOverdue: over,
        text:
          status === "unverified"
            ? "Never primary-source verified — verify before placement."
            : status === "overdue"
              ? over != null
                ? `Verification is ${over} day${over === 1 ? "" : "s"} past the ${reverifyIntervalDays(cred)}-day re-verification interval — re-verify now.`
                : "Verified, but no verification date recorded — re-verify to restore the audit trail."
              : remaining != null
                ? `Re-verification due in ${remaining} day${remaining === 1 ? "" : "s"} — schedule the re-check.`
                : "Re-verification approaching — schedule the re-check.",
      });
    }
  }
  return sortWorklist(tasks);
}

export interface WorklistSummary {
  total: number;
  major: number;
  minor: number;
  overdue: number;
  packet: number;
  renewals: number;
  reverify: number;
  cliniciansAffected: number;
}

export function summarizeWorklist(tasks: WorklistTask[]): WorklistSummary {
  let major = 0;
  let minor = 0;
  let overdue = 0;
  let packet = 0;
  let renewals = 0;
  let reverify = 0;
  const clinicians = new Set<string>();
  for (const t of tasks) {
    if (t.severity === "major") major++;
    else minor++;
    if (t.daysOverdue != null) overdue++;
    if (t.source === "renewal") renewals++;
    else if (t.source === "reverify") reverify++;
    else packet++;
    clinicians.add(t.provider.id);
  }
  return {
    total: tasks.length,
    major,
    minor,
    overdue,
    packet,
    renewals,
    reverify,
    cliniciansAffected: clinicians.size,
  };
}
