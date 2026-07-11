"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import {
  buildRedeployEmailDraft,
  buildRedeploySmsDraft,
  type RedeployOutreachContext,
} from "@/lib/outreach";

// Records (or clears) the scheduled end date of a placed assignment —
// `submissions.assignment_end_date`, migration 0015. Staff-only; the
// clinician and facility portals never render this form.
export async function setAssignmentEnd(fd: FormData) {
  await requireStaff();

  const submissionId = String(fd.get("submission_id") ?? "").trim();
  if (!submissionId) redirect("/redeploy");

  // An empty date input clears the end date (back to the "unknown" band).
  const raw = String(fd.get("end_date") ?? "").trim();
  let endDate: string | null = null;
  if (raw) {
    if (isNaN(new Date(raw + "T00:00:00").getTime())) {
      redirect(
        "/redeploy?error=" +
          encodeURIComponent("That end date could not be read."),
      );
    }
    endDate = raw;
  }

  const supabase = createClient();
  const { error } = await supabase
    .from("submissions")
    .update({
      assignment_end_date: endDate,
      updated_at: new Date().toISOString(),
    })
    .eq("id", submissionId)
    .eq("stage", "placed");

  if (error) {
    // Most likely cause: migration 0015 has not been applied yet — surface
    // the page's own explanation rather than a raw Postgres message.
    redirect(
      "/redeploy?error=" +
        encodeURIComponent(
          "Could not save the end date. If assignment-date tracking has not been set up yet, apply migration 0015_assignment_end_dates.sql first.",
        ),
    );
  }

  revalidatePath("/redeploy");
  redirect("/redeploy");
}

// ── Redeployment outreach ──────────────────────────────────────────────────
//
// One-click: generate an email + SMS DRAFT for a clinician coming off
// assignment and log them to outreach_drafts (migration 0009) — the exact
// same write path /outreach uses. Nothing is sent. The /redeploy radar has
// already computed this clinician's timing and best next-role lead, so the
// page hands that context in via hidden fields; the action re-reads the
// provider's authoritative name/role/specialty (like generateDrafts does) and
// builds the continuity-framed copy. Staff-only.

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

// Where to send the recruiter back to after drafting. The /redeploy radar
// posts nothing here (defaults to "/redeploy", its original behaviour); the
// dashboard "Coming off assignment" widget posts return_to=/dashboard so the
// recruiter stays on their home screen. Allowlisted to avoid open redirects —
// only these known internal paths are ever honoured.
const RETURN_PATHS = ["/redeploy", "/dashboard"] as const;
function resolveReturn(fd: FormData): string {
  const v = String(fd.get("return_to") ?? "").trim();
  return (RETURN_PATHS as readonly string[]).includes(v) ? v : "/redeploy";
}

export async function draftRedeployOutreach(fd: FormData) {
  const me = await requireStaff();

  const returnTo = resolveReturn(fd);

  const providerId = String(fd.get("provider_id") ?? "").trim();
  if (!providerId) {
    redirect(
      returnTo +
        "?error=" +
        encodeURIComponent("No clinician was selected for outreach."),
    );
  }

  const supabase = createClient();
  const { data: provider } = await supabase
    .from("providers")
    .select("id, full_name, clinician_role, specialty")
    .eq("id", providerId)
    .maybeSingle();

  if (!provider) {
    redirect(
      returnTo +
        "?error=" +
        encodeURIComponent("That clinician could not be found."),
    );
  }

  // Page-computed redeployment context (the radar already classified this row).
  const ctx: RedeployOutreachContext = {
    providerName: provider.full_name ?? "there",
    providerRole: provider.clinician_role ?? null,
    providerSpecialty: provider.specialty ?? null,
    recruiterName: me.full_name || me.email || "Your AlignMD recruiter",
    currentFacility: strOrNull(fd, "current_facility"),
    daysToEnd: intOrNull(fd, "days_to_end"),
    ended: String(fd.get("ended") ?? "").trim() === "1",
    nextRoleTitle: strOrNull(fd, "lead_title"),
    nextRoleFacility: strOrNull(fd, "lead_facility"),
  };

  const email = buildRedeployEmailDraft(ctx);
  const sms = buildRedeploySmsDraft(ctx);
  // Link the drafts to the next-role lead job when there is one (else null).
  const leadJobId = strOrNull(fd, "lead_job_id");

  const { error } = await supabase.from("outreach_drafts").insert([
    {
      provider_id: provider.id,
      job_id: leadJobId,
      channel: "email",
      subject: email.subject,
      body: email.body,
      created_by: me.id,
    },
    {
      provider_id: provider.id,
      job_id: leadJobId,
      channel: "sms",
      subject: null,
      body: sms.body,
      created_by: me.id,
    },
  ]);

  if (error) {
    // Most likely cause: outreach_drafts (migration 0009) is not applied yet.
    redirect(
      returnTo +
        "?error=" +
        encodeURIComponent(
          "Could not save the outreach drafts. If outreach is not set up yet, apply migration 0009_phase6.sql first.",
        ),
    );
  }

  revalidatePath("/redeploy");
  revalidatePath("/dashboard");
  revalidatePath("/outreach");
  redirect(
    returnTo +
      "?drafted=" +
      encodeURIComponent(provider.full_name ?? "clinician"),
  );
}
