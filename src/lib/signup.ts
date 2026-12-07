import type { UserRole } from "./types";

/**
 * Who a new auth user becomes.
 *
 * Self-serve signup (no `invitedRole`) can never become staff. `isFirstUser`
 * is accepted so callers can pass the account count, and it must not elevate
 * anyone — the old "first signup is admin, everyone else is recruiter" path
 * is exactly the hole this closes. Staff roles exist only when an admin
 * invite stored `invited_role` in app_metadata (never user-editable metadata).
 */
export type SignupAudience = "clinician" | "facility";

const STAFF_ROLES = ["admin", "recruiter", "credentialing_coordinator"] as const;
const PORTAL_ROLES = ["provider", "facility_contact"] as const;
type StaffRole = (typeof STAFF_ROLES)[number];
type PortalRole = (typeof PORTAL_ROLES)[number];

export function parseSignupAudience(value: unknown): SignupAudience | null {
  if (value === "clinician" || value === "facility") return value;
  return null;
}

function asStaffRole(value: string): StaffRole | null {
  return (STAFF_ROLES as readonly string[]).includes(value)
    ? (value as StaffRole)
    : null;
}

function asPortalRole(value: string): PortalRole | null {
  return (PORTAL_ROLES as readonly string[]).includes(value)
    ? (value as PortalRole)
    : null;
}

export function roleForSignup(input: {
  isFirstUser: boolean;
  audience?: string | null;
  invitedRole?: string | null;
}): UserRole {
  const invited = (input.invitedRole ?? "").trim().toLowerCase();
  // Invite wins, and only a real enum value is accepted. Anything else
  // (including "staff") falls through to the public audience.
  const staff = asStaffRole(invited);
  if (staff) return staff;
  const portal = asPortalRole(invited);
  if (portal) return portal;

  if (input.audience === "facility") return "facility_contact";
  // Clinician, missing audience, and the first-ever account all land here.
  // `isFirstUser` is intentionally unused for the result.
  void input.isFirstUser;
  return "provider";
}
