import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import { createAdminClient } from "./supabase/admin";
import type { AppUser, Provider } from "./types";
import {
  isStaff as roleIsStaff,
  isPrivileged as roleIsPrivileged,
  homePathForRole,
} from "./constants";
import { roleForSignup } from "./signup";

/**
 * Resolve the current app_users row for the signed-in user.
 * If the signup trigger didn't write one, provision it with the same role
 * rules as handle_new_user() — a missing row never becomes staff.
 * Returns null when nobody is signed in.
 */
export async function getAppUser(): Promise<AppUser | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: existing } = await supabase
    .from("app_users")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  if (existing) return existing as AppUser;

  const admin = createAdminClient();
  const { count } = await admin
    .from("app_users")
    .select("id", { count: "exact", head: true });
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
  const audience = typeof meta.audience === "string" ? meta.audience : null;
  // app_metadata only. user_metadata.invited_role is ignored on purpose.
  const invitedRole =
    typeof appMeta.invited_role === "string" ? appMeta.invited_role : null;
  const role = roleForSignup({
    isFirstUser: (count ?? 0) === 0,
    audience,
    invitedRole,
  });
  const fullName =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    null;
  const email = user.email ?? "";
  const displayName = fullName || email.split("@")[0] || "New user";

  let facilityId: string | null = null;
  if (role === "facility_contact") {
    const facilityName =
      (typeof meta.facility_name === "string" && meta.facility_name.trim()) ||
      displayName;
    const { data: facility } = await admin
      .from("facilities")
      .insert({ name: facilityName })
      .select("id")
      .single();
    facilityId = (facility?.id as string | undefined) ?? null;
  }

  const { data: created } = await admin
    .from("app_users")
    .insert({
      id: user.id,
      email,
      full_name: fullName,
      role,
      facility_id: facilityId,
    })
    .select("*")
    .single();

  if (created && role === "provider") {
    await admin.from("providers").insert({
      user_id: user.id,
      full_name: displayName,
      created_by: user.id,
    });
  }

  return (created as AppUser) ?? null;
}

/** Require a signed-in user; redirect to /login otherwise. */
export async function requireUser(): Promise<AppUser> {
  const u = await getAppUser();
  if (!u) redirect("/login");
  return u;
}

/** Require a CRM-staff user; redirect non-staff to their own home. */
export async function requireStaff(): Promise<AppUser> {
  const u = await requireUser();
  if (!roleIsStaff(u.role)) redirect(homePathForRole(u.role));
  return u;
}

/** Require an admin; redirect everyone else to their own home. */
export async function requireAdmin(): Promise<AppUser> {
  const u = await requireUser();
  if (u.role !== "admin") redirect(homePathForRole(u.role));
  return u;
}

/** Require a clinician (provider portal); redirect everyone else home. */
export async function requireProvider(): Promise<AppUser> {
  const u = await requireUser();
  if (u.role !== "provider") redirect(homePathForRole(u.role));
  return u;
}

/** Require a facility contact (facility portal); redirect everyone else home. */
export async function requireFacilityContact(): Promise<AppUser> {
  const u = await requireUser();
  if (u.role !== "facility_contact") redirect(homePathForRole(u.role));
  return u;
}

/**
 * The provider record owned by the signed-in user, if one has been linked.
 * Relies on the `provider_self_read` RLS policy (providers.user_id = uid).
 */
export async function getMyProvider(): Promise<Provider | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("providers")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  return (data as Provider) ?? null;
}

export const isStaff = roleIsStaff;
export const isPrivileged = roleIsPrivileged;
