"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { CREDENTIAL_LABELS } from "@/lib/constants";
import { daysUntil, expiryStatus, needsAttention } from "@/lib/credentials";
import {
  buildCredentialReminderEmailDraft,
  buildCredentialReminderSmsDraft,
  type CredentialReminderContext,
} from "@/lib/outreach";

// ── Credential-renewal outreach ─────────────────────────────────────────────
//
// One-click: generate an email + SMS renewal-reminder DRAFT for a clinician
// whose credential is expired or expiring, and log them to outreach_drafts
// (migration 0009) — the exact same write path /outreach and /redeploy use.
// Nothing is sent. The /credentials tracker has already computed each row's
// expiry status, so the page hands the credential context in via hidden
// fields; the action re-reads the provider's authoritative name (like
// generateDrafts / draftRedeployOutreach do) and builds the copy. Staff-only.

/** Parse an integer form field; null when blank or unparseable. */
function intOrNull(fd: FormData, key: string): number | null {
  const v = String(fd.get(key) ?? "").trim();
  if (v === "") return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

/** Trimmed string form field, or null when blank. */
function strOrNull(fd: FormData, key: string): string | null {
  const v = String(fd.get(key) ?? "").trim();
  return v === "" ? null : v;
}

export async function draftCredentialReminder(fd: FormData) {
  const me = await requireStaff();

  const providerId = String(fd.get("provider_id") ?? "").trim();
  if (!providerId) {
    redirect(
      "/credentials?error=" +
        encodeURIComponent("No clinician was selected for the reminder."),
    );
  }

  const supabase = createClient();
  const { data: provider } = await supabase
    .from("providers")
    .select("id, full_name")
    .eq("id", providerId)
    .maybeSingle();

  if (!provider) {
    redirect(
      "/credentials?error=" +
        encodeURIComponent("That clinician could not be found."),
    );
  }

  // Page-computed credential context (the tracker already classified this row).
  const ctx: CredentialReminderContext = {
    providerName: provider.full_name ?? "there",
    recruiterName: me.full_name || me.email || "Your AlignMD recruiter",
    credentialLabel: strOrNull(fd, "credential_label") ?? "credential",
    credentialState: strOrNull(fd, "credential_state"),
    daysToExpiry: intOrNull(fd, "days_to_expiry"),
    expired: String(fd.get("expired") ?? "").trim() === "1",
  };

  const email = buildCredentialReminderEmailDraft(ctx);
  const sms = buildCredentialReminderSmsDraft(ctx);

  // Credential reminders are not tied to a specific job opening.
  const { error } = await supabase.from("outreach_drafts").insert([
    {
      provider_id: provider.id,
      job_id: null,
      channel: "email",
      subject: email.subject,
      body: email.body,
      created_by: me.id,
    },
    {
      provider_id: provider.id,
      job_id: null,
      channel: "sms",
      subject: null,
      body: sms.body,
      created_by: me.id,
    },
  ]);

  if (error) {
    // Most likely cause: outreach_drafts (migration 0009) is not applied yet.
    redirect(
      "/credentials?error=" +
        encodeURIComponent(
          "Could not save the reminder drafts. If outreach is not set up yet, apply migration 0009_phase6.sql first.",
        ),
    );
  }

  revalidatePath("/credentials");
  revalidatePath("/outreach");
  redirect(
    "/credentials?drafted=" +
      encodeURIComponent(provider.full_name ?? "clinician"),
  );
}

// ── Bulk credential-renewal outreach ────────────────────────────────────────
//
// One click drafts a renewal email + SMS for EVERY at-risk credential on the
// tracker (expired or expiring within 90 days), logged to outreach_drafts —
// the same draft-only write path the per-row "Draft reminder" button uses.
// The 2026 staffing-automation research is consistent that bulk credential
// reminders are where small operators reclaim recruiter hours; this is the
// roster-wide companion to the per-row action.
//
// Unlike the per-row action this trusts NOTHING from the client — it re-reads
// the authoritative at-risk set straight from provider_credentials and
// classifies each row with the same lib helpers the page uses, so the bulk run
// can never drift from what the tracker shows. One reminder per at-risk
// credential, matching the per-row behaviour. Staff-only.
export async function draftAllCredentialReminders() {
  const me = await requireStaff();
  const supabase = createClient();

  const { data, error: readError } = await supabase
    .from("provider_credentials")
    .select("*, provider:providers(id, full_name)")
    .order("expires_on", { ascending: true, nullsFirst: false });

  if (readError) {
    redirect(
      "/credentials?error=" +
        encodeURIComponent(
          "Could not read the credential tracker to draft reminders. Please try again.",
        ),
    );
  }

  // Re-derive the exact at-risk set the tracker shows (expired or ≤ 90 days),
  // skipping any orphaned credential with no linked provider.
  const atRisk = (data ?? []).filter(
    (c: any) => needsAttention(c.expires_on) && c.provider?.id,
  );

  if (atRisk.length === 0) {
    redirect(
      "/credentials?error=" +
        encodeURIComponent(
          "Nothing needs a renewal reminder right now — every credential is current beyond 90 days.",
        ),
    );
  }

  const recruiterName = me.full_name || me.email || "Your AlignMD recruiter";
  const drafts: Array<Record<string, unknown>> = [];
  const clinicianIds = new Set<string>();

  for (const c of atRisk) {
    const ctx: CredentialReminderContext = {
      providerName: c.provider.full_name ?? "there",
      recruiterName,
      credentialLabel:
        CREDENTIAL_LABELS[c.type as keyof typeof CREDENTIAL_LABELS] ??
        "credential",
      credentialState: (c.state ?? "").trim() || null,
      daysToExpiry: daysUntil(c.expires_on),
      expired: expiryStatus(c.expires_on) === "expired",
    };

    const email = buildCredentialReminderEmailDraft(ctx);
    const sms = buildCredentialReminderSmsDraft(ctx);

    // Credential reminders are not tied to a specific job opening.
    drafts.push(
      {
        provider_id: c.provider.id,
        job_id: null,
        channel: "email",
        subject: email.subject,
        body: email.body,
        created_by: me.id,
      },
      {
        provider_id: c.provider.id,
        job_id: null,
        channel: "sms",
        subject: null,
        body: sms.body,
        created_by: me.id,
      },
    );
    clinicianIds.add(c.provider.id);
  }

  const { error } = await supabase.from("outreach_drafts").insert(drafts);

  if (error) {
    // Most likely cause: outreach_drafts (migration 0009) is not applied yet.
    redirect(
      "/credentials?error=" +
        encodeURIComponent(
          "Could not save the reminder drafts. If outreach is not set up yet, apply migration 0009_phase6.sql first.",
        ),
    );
  }

  revalidatePath("/credentials");
  revalidatePath("/outreach");
  redirect(
    `/credentials?bulk=${atRisk.length}&clinicians=${clinicianIds.size}`,
  );
}
