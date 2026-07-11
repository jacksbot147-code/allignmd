// AlignMD — redeployment radar classification.
//
// The platform's lifecycle engines cover pre-placement (readiness.ts,
// opportunities.ts, today.ts), in-flight operations (pipeline-aging.ts,
// job-health.ts) and on-assignment compliance (placement-compliance.ts).
// This module owns the lifecycle's END: when does each placed clinician's
// assignment finish, and is the desk's next placement for them already in
// motion? The 2026 staffing research is unanimous that redeployment outreach
// should start *before* the assignment ends (~2–4 weeks ahead) — a clinician
// idle between assignments is revenue lost and a provider another agency
// re-signs. Recruitment automation built on exactly this trigger reports
// materially more placements per recruiter.
//
// The bands classify a placed clinician by their assignment end date
// (`submissions.assignment_end_date`, migration 0015):
//
//   ended       — end date has passed but the card still sits in `placed`:
//                 the clinician may already be idle. Most urgent.
//   ending_soon — ends within ENDING_SOON_DAYS (30): redeployment outreach
//                 should be in motion now (credentialing for the next role
//                 takes longer than the assignment has left).
//   on_horizon  — ends within HORIZON_DAYS (60): line up options.
//   unknown     — no end date recorded: the desk is blind on this clinician;
//                 the action is to record the date. Sorted between
//                 ending_soon and on_horizon because blindness can hide an
//                 imminent end.
//   scheduled   — ends beyond HORIZON_DAYS: nothing to do yet.
//
// Pure — no I/O. The /redeploy page does the Supabase reads and hands each
// clinician's end date here; the same page reuses the match + readiness +
// opportunity engines verbatim for the "where could they go next?" leads, so
// a redeployment lead and an /opportunities lead can never disagree.

import { daysUntil } from "./credentials";

export type RedeployBand =
  | "ended"
  | "ending_soon"
  | "unknown"
  | "on_horizon"
  | "scheduled";

/** Outreach should be in motion inside this window. */
export const ENDING_SOON_DAYS = 30;
/** Start lining up options inside this window. */
export const HORIZON_DAYS = 60;

/** Display + sort order — most urgent first. */
export const REDEPLOY_BANDS: RedeployBand[] = [
  "ended",
  "ending_soon",
  "unknown",
  "on_horizon",
  "scheduled",
];

export const REDEPLOY_META: Record<
  RedeployBand,
  { label: string; tone: string; hint: string }
> = {
  ended: {
    label: "Assignment ended",
    tone: "danger",
    hint: "The recorded end date has passed — the clinician may already be idle.",
  },
  ending_soon: {
    label: `Ending ≤ ${ENDING_SOON_DAYS}d`,
    tone: "warn",
    hint: "Redeployment outreach should be in motion now.",
  },
  unknown: {
    label: "No end date",
    tone: "muted",
    hint: "Record the assignment end date so the radar can watch this clinician.",
  },
  on_horizon: {
    label: `Ending ≤ ${HORIZON_DAYS}d`,
    tone: "teal",
    hint: "Start lining up the next assignment.",
  },
  scheduled: {
    label: "On assignment",
    tone: "ok",
    hint: "The assignment runs beyond the planning horizon.",
  },
};

export interface RedeployVerdict {
  band: RedeployBand;
  /** Days until the end date (negative = days since it passed); null when unknown. */
  daysToEnd: number | null;
  /** One-line plain-English status for tooltips. */
  summary: string;
}

/**
 * Classify one placed clinician by assignment end date. `endDate` is an ISO
 * date string or null/undefined (no date recorded — e.g. migration 0015 not
 * applied yet, which must degrade to "unknown", never crash).
 */
export function classifyRedeploy(
  endDate: string | null | undefined,
): RedeployVerdict {
  if (!endDate) {
    return {
      band: "unknown",
      daysToEnd: null,
      summary: "No assignment end date recorded — the radar cannot watch this clinician.",
    };
  }
  const days = daysUntil(endDate);
  if (days == null) {
    return {
      band: "unknown",
      daysToEnd: null,
      summary: "The recorded end date could not be read.",
    };
  }
  if (days < 0) {
    return {
      band: "ended",
      daysToEnd: days,
      summary: `Assignment ended ${Math.abs(days)}d ago — redeploy now.`,
    };
  }
  if (days <= ENDING_SOON_DAYS) {
    return {
      band: "ending_soon",
      daysToEnd: days,
      summary: `Assignment ends in ${days}d — outreach should be in motion.`,
    };
  }
  if (days <= HORIZON_DAYS) {
    return {
      band: "on_horizon",
      daysToEnd: days,
      summary: `Assignment ends in ${days}d — start lining up options.`,
    };
  }
  return {
    band: "scheduled",
    daysToEnd: days,
    summary: `Assignment runs another ${days}d.`,
  };
}

/** Sort rank for a band — lower is more urgent. */
export function redeployRank(band: RedeployBand): number {
  return REDEPLOY_BANDS.indexOf(band);
}

export interface RedeploySummary {
  total: number;
  counts: Record<RedeployBand, number>;
  /** Clinicians whose end date has passed or falls inside the soon window. */
  actionable: number;
}

/** Roll per-clinician verdicts into the KPI figures the page renders. */
export function summarizeRedeploy(
  verdicts: RedeployVerdict[],
): RedeploySummary {
  const counts: Record<RedeployBand, number> = {
    ended: 0,
    ending_soon: 0,
    unknown: 0,
    on_horizon: 0,
    scheduled: 0,
  };
  for (const v of verdicts) counts[v.band]++;
  return {
    total: verdicts.length,
    counts,
    actionable: counts.ended + counts.ending_soon,
  };
}
