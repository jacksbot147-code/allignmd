"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";
import { ROLE_LABELS, STAFF_ROLES } from "@/lib/constants";
import type { UserRole } from "@/lib/types";

function str(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

const VALID_ROLES = Object.keys(ROLE_LABELS) as UserRole[];

/**
 * Admin-only: set a teammate's role, and the links the portals depend on —
 * a facility for a facility_contact, a provider record for a clinician.
 * Account creation and credentials are never touched here.
 */
export async function updateTeamMember(fd: FormData) {
  const me = await requireAdmin();
  const userId = str(fd, "user_id");
  const role = str(fd, "role") as UserRole | null;
  const facilityId = str(fd, "facility_id");
  const providerId = str(fd, "provider_id");

  if (!userId) redirect("/team?error=" + encodeURIComponent("Missing user."));
  if (!role || !VALID_ROLES.includes(role)) {
    redirect("/team?error=" + encodeURIComponent("Pick a valid role."));
  }
  // Guard against an admin removing their own admin access and locking
  // everyone out of team management.
  if (userId === me.id && role !== "admin") {
    redirect(
      "/team?error=" +
        encodeURIComponent("You can't change your own role away from admin."),
    );
  }

  const supabase = createClient();

  // app_users: role + facility link (facility link only for facility_contact).
  const { error: userErr } = await supabase
    .from("app_users")
    .update({
      role,
      facility_id: role === "facility_contact" ? facilityId : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);
  if (userErr) {
    redirect("/team?error=" + encodeURIComponent(userErr.message));
  }

  // providers.user_id: clear any existing link for this user, then re-point
  // it at the chosen provider record when the role is 'provider'.
  await supabase
    .from("providers")
    .update({ user_id: null, updated_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (role === "provider" && providerId) {
    const { error: linkErr } = await supabase
      .from("providers")
      .update({ user_id: userId, updated_at: new Date().toISOString() })
      .eq("id", providerId);
    if (linkErr) {
      redirect("/team?error=" + encodeURIComponent(linkErr.message));
    }
  }

  revalidatePath("/team");
  redirect("/team?saved=1");
}

const INVITE_ROLES = new Set<UserRole>(STAFF_ROLES);

/**
 * Admin-only. Sends a Supabase invite and records the staff role in
 * app_metadata.invited_role — the only place handle_new_user() will read a
 * staff role from. The trigger runs during the invite insert, before
 * app_metadata can be attached, so the role row is corrected immediately
 * after and the empty clinician shell the trigger created is removed.
 */
export async function inviteTeammate(fd: FormData) {
  await requireAdmin();
  const email = (str(fd, "email") || "").toLowerCase();
  const fullName = str(fd, "full_name");
  const role = str(fd, "role") as UserRole | null;

  if (!email || !email.includes("@")) {
    redirect("/team?error=" + encodeURIComponent("A work email is required."));
  }
  if (!role || !INVITE_ROLES.has(role)) {
    redirect(
      "/team?error=" +
        encodeURIComponent("Invite a staff role. Clinicians and facilities sign up themselves."),
    );
  }

  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const origin = host ? `${proto}://${host}` : "";

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: fullName ? { full_name: fullName } : undefined,
    redirectTo: origin ? `${origin}/auth/callback` : undefined,
  });
  if (error || !data.user) {
    redirect(
      "/team?error=" +
        encodeURIComponent(error?.message || "Could not send the invite."),
    );
  }

  const invitedId = data.user.id;
  const { error: metaErr } = await admin.auth.admin.updateUserById(invitedId, {
    app_metadata: { invited_role: role },
  });
  if (metaErr) {
    redirect("/team?error=" + encodeURIComponent(metaErr.message));
  }

  const supabase = createClient();
  const { error: roleErr } = await supabase
    .from("app_users")
    .update({
      role,
      ...(fullName ? { full_name: fullName } : {}),
      facility_id: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", invitedId);
  if (roleErr) {
    redirect("/team?error=" + encodeURIComponent(roleErr.message));
  }

  // The insert trigger provisioned a clinician row before the invite role
  // existed. A staff invite should not keep that linked profile.
  await supabase.from("providers").delete().eq("user_id", invitedId);

  revalidatePath("/team");
  redirect("/team?invited=1");
}
