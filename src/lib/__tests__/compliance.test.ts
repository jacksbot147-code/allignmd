import { describe, it, expect } from "vitest";
import {
  rankLaunchStates,
  launchReadiness,
  roleCompactStatus,
  getStateCompliance,
  US_STATES,
} from "@/lib/compliance";

describe("compliance matrix", () => {
  it("covers 50 states + DC", () => {
    expect(US_STATES.length).toBe(51);
  });
  it("ranks every jurisdiction", () => {
    expect(rankLaunchStates().length).toBe(51);
  });
  it("puts a green (easy-entry) state at the top", () => {
    expect(rankLaunchStates()[0].level).toBe("green");
  });
  it("flags California as complex (strict ABC)", () => {
    const ca = launchReadiness("CA")!;
    expect(ca.level).toBe("red");
    expect(ca.flags.some((f) => /ABC/i.test(f))).toBe(true);
  });
  it("APRN compact is not operational for NP", () => {
    expect(roleCompactStatus("NP", "TX").operational).toBe(false);
  });
  it("IMLC is operational for physicians; AZ is a member", () => {
    const s = roleCompactStatus("MD", "AZ");
    expect(s.operational).toBe(true);
    expect(s.memberInState).toBe(true);
  });
  it("returns null for an unknown state", () => {
    expect(getStateCompliance("ZZ")).toBeNull();
  });
});
