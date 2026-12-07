import { describe, it, expect } from "vitest";
import { isStaff } from "@/lib/constants";
import { parseSignupAudience, roleForSignup } from "@/lib/signup";

const audiences = [null, undefined, "", "clinician", "facility", "admin", "recruiter"] as const;

describe("parseSignupAudience", () => {
  it("accepts only the two public doors", () => {
    expect(parseSignupAudience("clinician")).toBe("clinician");
    expect(parseSignupAudience("facility")).toBe("facility");
    expect(parseSignupAudience("admin")).toBeNull();
    expect(parseSignupAudience("recruiter")).toBeNull();
    expect(parseSignupAudience("")).toBeNull();
    expect(parseSignupAudience(null)).toBeNull();
  });
});

describe("roleForSignup", () => {
  it("never grants staff on a self-serve signup, including the first account", () => {
    for (const isFirstUser of [true, false]) {
      for (const audience of audiences) {
        const role = roleForSignup({
          isFirstUser,
          audience,
          invitedRole: null,
        });
        expect(isStaff(role)).toBe(false);
      }
    }
  });

  it("maps the public doors onto portal roles", () => {
    expect(
      roleForSignup({ isFirstUser: false, audience: "clinician" }),
    ).toBe("provider");
    expect(
      roleForSignup({ isFirstUser: true, audience: "clinician" }),
    ).toBe("provider");
    expect(
      roleForSignup({ isFirstUser: false, audience: "facility" }),
    ).toBe("facility_contact");
    expect(
      roleForSignup({ isFirstUser: true, audience: "facility" }),
    ).toBe("facility_contact");
  });

  it("defaults a signup with no audience to a clinician, not staff", () => {
    expect(roleForSignup({ isFirstUser: true })).toBe("provider");
    expect(roleForSignup({ isFirstUser: false, audience: "" })).toBe("provider");
    expect(roleForSignup({ isFirstUser: false, audience: "admin" })).toBe(
      "provider",
    );
  });

  it("grants staff only from an invited role", () => {
    expect(
      roleForSignup({
        isFirstUser: false,
        audience: "clinician",
        invitedRole: "admin",
      }),
    ).toBe("admin");
    expect(
      roleForSignup({ isFirstUser: true, invitedRole: "recruiter" }),
    ).toBe("recruiter");
    expect(
      roleForSignup({
        isFirstUser: false,
        invitedRole: " credentialing_coordinator ",
      }),
    ).toBe("credentialing_coordinator");
  });

  it("ignores invited values that are not real roles", () => {
    for (const invitedRole of ["staff", "owner", "superadmin", "ADMINISTRATOR"]) {
      const role = roleForSignup({
        isFirstUser: true,
        audience: "facility",
        invitedRole,
      });
      expect(role).toBe("facility_contact");
      expect(isStaff(role)).toBe(false);
    }
  });

  it("accepts an invite to a portal role", () => {
    expect(
      roleForSignup({
        isFirstUser: false,
        audience: "facility",
        invitedRole: "provider",
      }),
    ).toBe("provider");
    expect(
      roleForSignup({
        isFirstUser: false,
        audience: "clinician",
        invitedRole: "Facility_Contact",
      }),
    ).toBe("facility_contact");
  });
});
