// AlignMD — outreach draft generation (Phase 6).
//
// Pure text builders. Given a clinician and (optionally) a job, produce email
// and SMS DRAFT copy for a recruiter to review, edit and send themselves.
//
// AlignMD never sends anything. There is no email / SMS provider wired in —
// these functions only return strings. The /outreach page displays them for
// copy/paste and logs them to outreach_drafts.

import type { OutreachChannel } from "./types";

/** Everything the draft builders need, already resolved by the caller. */
export interface OutreachContext {
  providerName: string;
  providerRole: string | null;
  providerSpecialty: string | null;
  recruiterName: string;
  // Optional job context — the copy adapts when a job is selected.
  jobTitle: string | null;
  facilityName: string | null;
  facilityLocation: string | null;
  rateHourly: number | null;
  isPermanent: boolean | null;
}

export interface OutreachDraftText {
  channel: OutreachChannel;
  subject: string | null; // null for SMS
  body: string;
}

/** First word of a name, with a friendly fallback. */
function firstNameOf(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first || "there";
}

/** Build an email DRAFT. Adapts to whether a job is in context. */
export function buildEmailDraft(ctx: OutreachContext): OutreachDraftText {
  const first = firstNameOf(ctx.providerName);
  const specialtyPhrase = ctx.providerSpecialty
    ? `${ctx.providerSpecialty} `
    : "";
  const lines: string[] = [];

  if (ctx.jobTitle) {
    const where = ctx.facilityName
      ? ` at ${ctx.facilityName}${
          ctx.facilityLocation ? ` (${ctx.facilityLocation})` : ""
        }`
      : "";
    const subject = `${ctx.jobTitle}${
      ctx.facilityName ? ` at ${ctx.facilityName}` : ""
    } — a fit for your profile`;

    lines.push(`Hi ${first},`);
    lines.push("");
    lines.push(
      `I'm ${ctx.recruiterName} with AlignMD. A role just opened that lines up well with your ${specialtyPhrase}background: ${ctx.jobTitle}${where}.`,
    );

    const highlights: string[] = [
      ctx.isPermanent
        ? "Permanent placement"
        : "Locum / temporary coverage",
    ];
    if (ctx.providerSpecialty) {
      highlights.push(`${ctx.providerSpecialty} focus`);
    }
    if (ctx.rateHourly != null) {
      highlights.push(`Compensation around $${ctx.rateHourly}/hr`);
    }
    lines.push("");
    lines.push("A few highlights:");
    for (const h of highlights) lines.push(`- ${h}`);

    lines.push("");
    lines.push(
      "If this sounds like a fit, reply here or let me know a good time to talk and I'll walk you through the full details.",
    );
  } else {
    lines.push(`Hi ${first},`);
    lines.push("");
    lines.push(
      `I'm ${ctx.recruiterName} with AlignMD. I'm reaching out because a few new roles have come up that may suit your ${specialtyPhrase}background.`,
    );
    lines.push("");
    lines.push(
      "If you're open to hearing what's available, reply here or let me know a good time to connect and I'll share the details.",
    );
  }

  lines.push("");
  lines.push("Best,");
  lines.push(ctx.recruiterName);
  lines.push("AlignMD");

  const subject = ctx.jobTitle
    ? `${ctx.jobTitle}${
        ctx.facilityName ? ` at ${ctx.facilityName}` : ""
      } — a fit for your profile`
    : "New opportunities that match your profile";

  return { channel: "email", subject, body: lines.join("\n") };
}

/** Build an SMS DRAFT — short, plain, no links. */
export function buildSmsDraft(ctx: OutreachContext): OutreachDraftText {
  const first = firstNameOf(ctx.providerName);
  let body: string;

  if (ctx.jobTitle) {
    const where = ctx.facilityName ? ` at ${ctx.facilityName}` : "";
    body =
      `Hi ${first}, it's ${ctx.recruiterName} at AlignMD. We have a ` +
      `${ctx.jobTitle} role${where} that fits your ` +
      `${ctx.providerSpecialty || "clinical"} background. Interested in ` +
      `hearing more? Reply here and I can call with details.`;
  } else {
    body =
      `Hi ${first}, it's ${ctx.recruiterName} at AlignMD. A few new roles ` +
      `just came up that match your profile. Want me to send the details? ` +
      `Reply YES and I'll follow up.`;
  }

  return { channel: "sms", subject: null, body };
}

// ── Redeployment outreach ──────────────────────────────────────────────────
//
// A different message than a cold new-role pitch: the clinician is already
// placed and their assignment is ending (or has ended). The 2026 staffing
// research is unanimous that continuity of work is the retention lever —
// booking the next assignment *before* the last shift keeps the clinician on
// the roster instead of idle (and re-signed by another agency). These builders
// produce that continuity-framed copy. Still pure, still draft-only — AlignMD
// never sends anything. The /redeploy radar resolves the context (current
// facility, days-to-end, best next-role lead) and the action logs the drafts
// to outreach_drafts, exactly like /outreach.

/** Everything the redeployment draft builders need, resolved by the caller. */
export interface RedeployOutreachContext {
  providerName: string;
  providerRole: string | null;
  providerSpecialty: string | null;
  recruiterName: string;
  /** Facility of the assignment that is ending; null if not on file. */
  currentFacility: string | null;
  /** Days until the assignment ends (negative = days since it ended); null if unknown. */
  daysToEnd: number | null;
  /** True when the recorded end date has already passed. */
  ended: boolean;
  /** Best next-role lead to anchor the continuity hook, if one exists. */
  nextRoleTitle: string | null;
  nextRoleFacility: string | null;
}

/** Plain-English phrase for the assignment's timing. */
function timingPhrase(ctx: RedeployOutreachContext): string {
  const at = ctx.currentFacility
    ? `your assignment at ${ctx.currentFacility}`
    : "your current assignment";
  if (ctx.daysToEnd == null) {
    return ctx.ended ? `${at} has wrapped up` : `${at} is wrapping up soon`;
  }
  if (ctx.daysToEnd < 0) {
    const d = Math.abs(ctx.daysToEnd);
    return `${at} wrapped up ${d} day${d === 1 ? "" : "s"} ago`;
  }
  if (ctx.daysToEnd === 0) return `${at} wraps up today`;
  return `${at} wraps up in ${ctx.daysToEnd} day${ctx.daysToEnd === 1 ? "" : "s"}`;
}

/** Build a redeployment email DRAFT — continuity-framed, next-role anchored. */
export function buildRedeployEmailDraft(
  ctx: RedeployOutreachContext,
): OutreachDraftText {
  const first = firstNameOf(ctx.providerName);
  const lines: string[] = [];

  lines.push(`Hi ${first},`);
  lines.push("");
  lines.push(
    `I'm ${ctx.recruiterName} with AlignMD. I see ${timingPhrase(ctx)}, and I'd ` +
      `like to keep you working without a gap — let's line up what's next.`,
  );

  if (ctx.nextRoleTitle) {
    const where = ctx.nextRoleFacility ? ` at ${ctx.nextRoleFacility}` : "";
    lines.push("");
    lines.push(
      `One role already looks like a strong fit for your ` +
        `${ctx.providerSpecialty ? `${ctx.providerSpecialty} ` : ""}background: ` +
        `${ctx.nextRoleTitle}${where}. I can walk you through the details and ` +
        `get credentialing moving so there's no downtime between assignments.`,
    );
  } else {
    lines.push("");
    lines.push(
      `I'm pulling together the open roles that fit your ` +
        `${ctx.providerSpecialty ? `${ctx.providerSpecialty} ` : ""}background and ` +
        `can have options for you shortly — getting ahead of it now means no ` +
        `downtime between assignments.`,
    );
  }

  lines.push("");
  lines.push(
    "Reply here or let me know a good time to talk and I'll take it from there.",
  );
  lines.push("");
  lines.push("Best,");
  lines.push(ctx.recruiterName);
  lines.push("AlignMD");

  const subject = ctx.ended
    ? "Let's line up your next assignment"
    : "Your assignment is wrapping up — let's line up what's next";

  return { channel: "email", subject, body: lines.join("\n") };
}

/** Build a redeployment SMS DRAFT — short, plain, no links. */
export function buildRedeploySmsDraft(
  ctx: RedeployOutreachContext,
): OutreachDraftText {
  const first = firstNameOf(ctx.providerName);
  const lead = ctx.nextRoleTitle
    ? `I've got a ${ctx.nextRoleTitle} role${
        ctx.nextRoleFacility ? ` at ${ctx.nextRoleFacility}` : ""
      } that fits — want the details?`
    : "Want me to send over the next-assignment options that fit you?";
  const body =
    `Hi ${first}, it's ${ctx.recruiterName} at AlignMD. ` +
    `${timingPhrase(ctx).replace(/^your/, "Your")} — let's keep you working with no gap. ` +
    `${lead} Reply here and I'll follow up.`;

  return { channel: "sms", subject: null, body };
}

// ── Credential-renewal reminders ────────────────────────────────────────────
//
// The /credentials tracker already shows which licenses and certifications are
// expired or expiring (the 30/60/90 buckets). But surfacing the risk is only
// half the job — the recruiter still has to chase the clinician to renew. The
// 2026 staffing-automation research is consistent that "credential reminders"
// are a core automation alongside assignment and redeployment outreach, and
// that an expired credential silently makes an otherwise-matched clinician
// unplaceable. These builders produce a friendly, draft-only renewal nudge so
// the recruiter can act on an at-risk credential in one click — exactly like
// the redeployment outreach, logged to outreach_drafts. Still pure, still
// draft-only: AlignMD never sends anything.

/** Everything the credential-reminder builders need, resolved by the caller. */
export interface CredentialReminderContext {
  providerName: string;
  recruiterName: string;
  /** Human label of the credential, e.g. "State License", "BLS". */
  credentialLabel: string;
  /** State code for state-scoped credentials; null otherwise. */
  credentialState: string | null;
  /** Days until expiry (negative = already expired); null if unknown. */
  daysToExpiry: number | null;
  /** True when the credential's expiry date has already passed. */
  expired: boolean;
}

/** "CA State License" / "BLS" — state prefix only when present. */
function credentialName(ctx: CredentialReminderContext): string {
  return ctx.credentialState
    ? `${ctx.credentialState} ${ctx.credentialLabel}`
    : ctx.credentialLabel;
}

/** Plain-English phrase for how the credential's expiry sits relative to today. */
function expiryTimingPhrase(ctx: CredentialReminderContext): string {
  const what = `your ${credentialName(ctx)}`;
  if (ctx.daysToExpiry == null) {
    return ctx.expired ? `${what} has expired` : `${what} is expiring soon`;
  }
  if (ctx.daysToExpiry < 0) {
    const d = Math.abs(ctx.daysToExpiry);
    return `${what} expired ${d} day${d === 1 ? "" : "s"} ago`;
  }
  if (ctx.daysToExpiry === 0) return `${what} expires today`;
  return `${what} expires in ${ctx.daysToExpiry} day${
    ctx.daysToExpiry === 1 ? "" : "s"
  }`;
}

/** Build a credential-renewal email DRAFT — a friendly, helpful nudge. */
export function buildCredentialReminderEmailDraft(
  ctx: CredentialReminderContext,
): OutreachDraftText {
  const first = firstNameOf(ctx.providerName);
  const lines: string[] = [];

  lines.push(`Hi ${first},`);
  lines.push("");
  lines.push(
    `I'm ${ctx.recruiterName} with AlignMD. A quick heads-up that ` +
      `${expiryTimingPhrase(ctx)} — keeping it current is what keeps you ` +
      `placement-ready, so I wanted to flag it early.`,
  );
  lines.push("");
  lines.push(
    "Once you've renewed, send over an updated copy and I'll get your file " +
      "refreshed right away. If anything about the renewal is holding you up, " +
      "let me know and I'll help however I can.",
  );
  lines.push("");
  lines.push("Best,");
  lines.push(ctx.recruiterName);
  lines.push("AlignMD");

  const name = credentialName(ctx);
  const subject = ctx.expired
    ? `Action needed: your ${name} has expired`
    : `Heads-up: your ${name} is expiring soon`;

  return { channel: "email", subject, body: lines.join("\n") };
}

/** Build a credential-renewal SMS DRAFT — short, plain, no links. */
export function buildCredentialReminderSmsDraft(
  ctx: CredentialReminderContext,
): OutreachDraftText {
  const first = firstNameOf(ctx.providerName);
  const phrase = expiryTimingPhrase(ctx).replace(/^your/, "Your");
  const body =
    `Hi ${first}, it's ${ctx.recruiterName} at AlignMD. Quick reminder that ` +
    `${phrase}. Renewing it keeps you placement-ready — send me an updated ` +
    `copy once it's done, or reply if you need a hand. Thanks!`;

  return { channel: "sms", subject: null, body };
}
