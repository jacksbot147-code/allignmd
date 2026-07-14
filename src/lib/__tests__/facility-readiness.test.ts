import { describe, it, expect } from "vitest";
import {
  facilityReadinessFor,
  facilityReadinessUnknown,
  facilityReadinessLabel,
  FACILITY_READINESS_ORDER,
} from "../facility-readiness";

describe("facilityReadinessFor", () => {
  it("maps an empty packet to the facility-framed 'Onboarding pending'", () => {
    const s = facilityReadinessFor({ items: [], credentials: [] });
    expect(s.tier).toBe("not_started");
    expect(s.label).toBe("Onboarding pending");
    expect(s.tone).toBe("muted");
  });

  it("NEVER leaks internal counts — the signal has exactly four fields", () => {
    const s = facilityReadinessFor({
      items: [],
      credentials: [{ expires_on: "2020-01-01" }],
    });
    expect(Object.keys(s).sort()).toEqual(["label", "summary", "tier", "tone"]);
    for (const leak of [
      "packetPercent",
      "majorGaps",
      "openGaps",
      "expiredCredentials",
      "blocked",
    ]) {
      expect(leak in s).toBe(false);
    }
  });
});

describe("facilityReadinessUnknown", () => {
  it("is the not_started, onboarding-pending verdict", () => {
    const s = facilityReadinessUnknown();
    expect(s.tier).toBe("not_started");
    expect(s.label).toBe("Onboarding pending");
  });
});

describe("facilityReadinessLabel / ORDER", () => {
  it("orders most-ready first", () => {
    expect(FACILITY_READINESS_ORDER[0]).toBe("ready");
    expect(FACILITY_READINESS_ORDER[FACILITY_READINESS_ORDER.length - 1]).toBe(
      "not_started",
    );
  });
  it("uses facility-friendly labels with no internal jargon", () => {
    expect(facilityReadinessLabel("ready")).toBe("Ready to start");
    expect(facilityReadinessLabel("in_progress")).toBe("In credentialing");
    for (const tier of FACILITY_READINESS_ORDER) {
      expect(facilityReadinessLabel(tier)).not.toMatch(/place/i);
    }
  });
});
