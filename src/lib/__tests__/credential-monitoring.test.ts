import { describe, it, expect } from "vitest";
import {
  reverifyIntervalDays,
  reverifyCadenceLabel,
  verificationStatus,
  needsReview,
  monitorRank,
  daysUntilReverify,
  reverifyDueOn,
  verifiedAgeCopy,
  daysSince,
  MONITOR_STATUSES,
  MONITOR_STATUS_META,
  type MonitorCredential,
} from "../credential-monitoring";

const verifiedDaysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString();

describe("reverifyIntervalDays", () => {
  it("selects the per-type cadence when the type is known", () => {
    expect(reverifyIntervalDays({ type: "state_license" })).toBe(180);
    expect(reverifyIntervalDays({ type: "board_certification" })).toBe(730);
    expect(reverifyIntervalDays({ type: "npi" })).toBe(730);
  });
  it("falls back to the annual default for unknown/missing type", () => {
    expect(reverifyIntervalDays({ type: "mystery" as never })).toBe(365);
    expect(reverifyIntervalDays({})).toBe(365);
  });
});

describe("reverifyCadenceLabel", () => {
  it("labels common cadences", () => {
    expect(reverifyCadenceLabel(365)).toBe("Annual");
    expect(reverifyCadenceLabel(730)).toBe("Every 2 years");
    expect(reverifyCadenceLabel(180)).toBe("Every 6 months");
    expect(reverifyCadenceLabel(60)).toBe("Every 2 months");
  });
});

describe("verificationStatus", () => {
  it("unverified when not verified", () => {
    expect(verificationStatus({ verified: false })).toBe("unverified");
    expect(verificationStatus({})).toBe("unverified");
  });
  it("overdue when verified but no date is recorded", () => {
    expect(verificationStatus({ verified: true, verified_at: null })).toBe(
      "overdue",
    );
  });
  it("current when verified well within the interval", () => {
    expect(
      verificationStatus({
        verified: true,
        verified_at: verifiedDaysAgo(10),
        type: "state_license",
      }),
    ).toBe("current");
  });
  it("due_soon inside the soon-window before the interval", () => {
    expect(
      verificationStatus({
        verified: true,
        verified_at: verifiedDaysAgo(140),
        type: "state_license",
      }),
    ).toBe("due_soon");
  });
  it("overdue past the interval", () => {
    expect(
      verificationStatus({
        verified: true,
        verified_at: verifiedDaysAgo(200),
        type: "state_license",
      }),
    ).toBe("overdue");
  });
});

describe("needsReview / monitorRank / statuses", () => {
  it("everything but current needs review", () => {
    expect(needsReview("current")).toBe(false);
    expect(needsReview("unverified")).toBe(true);
    expect(needsReview("overdue")).toBe(true);
    expect(needsReview("due_soon")).toBe(true);
  });
  it("ranks unverified worst and current last", () => {
    expect(monitorRank("unverified")).toBe(0);
    expect(monitorRank("current")).toBe(MONITOR_STATUSES.length - 1);
  });
  it("has meta for every status", () => {
    for (const s of MONITOR_STATUSES) {
      expect(MONITOR_STATUS_META[s].label).toBeTruthy();
      expect(MONITOR_STATUS_META[s].tone).toBeTruthy();
    }
  });
});

describe("daysUntilReverify / reverifyDueOn", () => {
  it("returns null for unverified or dateless credentials", () => {
    expect(daysUntilReverify({ verified: false })).toBeNull();
    expect(daysUntilReverify({ verified: true, verified_at: null })).toBeNull();
    expect(reverifyDueOn({ verified: true, verified_at: null })).toBeNull();
  });
  it("counts down from the interval and goes negative when overdue", () => {
    const cred: MonitorCredential = {
      verified: true,
      verified_at: verifiedDaysAgo(200),
      type: "state_license",
    };
    expect(daysUntilReverify(cred)).toBeLessThan(0);
  });
  it("reverifyDueOn returns a bare YYYY-MM-DD date", () => {
    const due = reverifyDueOn({
      verified: true,
      verified_at: verifiedDaysAgo(10),
      type: "state_license",
    });
    expect(due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("daysSince / verifiedAgeCopy", () => {
  it("daysSince floors elapsed days, null on bad input", () => {
    expect(daysSince(verifiedDaysAgo(3))).toBe(3);
    expect(daysSince(null)).toBeNull();
    expect(daysSince("nope")).toBeNull();
  });
  it("verifiedAgeCopy reads naturally", () => {
    expect(verifiedAgeCopy({ verified: false })).toBe("Not verified");
    expect(verifiedAgeCopy({ verified: true, verified_at: null })).toMatch(
      /not recorded/,
    );
    expect(
      verifiedAgeCopy({ verified: true, verified_at: verifiedDaysAgo(1) }),
    ).toMatch(/1 day ago/);
  });
});
