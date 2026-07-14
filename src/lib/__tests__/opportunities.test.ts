import { describe, it, expect } from "vitest";
import {
  isOpportunityMatch,
  classifyOpportunity,
  opportunityRank,
  OPPORTUNITY_ORDER,
  OPPORTUNITY_META,
} from "../opportunities";
import type { ReadinessResult } from "../readiness";

function readiness(overrides: Partial<ReadinessResult>): ReadinessResult {
  return {
    tier: "in_progress",
    packetPercent: 50,
    packetComplete: 3,
    packetCountable: 6,
    majorGaps: 0,
    openGaps: 2,
    expiredCredentials: 0,
    expiringCredentials: 0,
    blocked: false,
    summary: "",
    ...overrides,
  } as ReadinessResult;
}

describe("isOpportunityMatch", () => {
  it("treats strong and fair as real leads, stretch/long-shot as noise", () => {
    expect(isOpportunityMatch("strong")).toBe(true);
    expect(isOpportunityMatch("fair")).toBe(true);
    expect(isOpportunityMatch("stretch")).toBe(false);
    expect(isOpportunityMatch("ineligible")).toBe(false);
  });
});

describe("classifyOpportunity", () => {
  it("blocked readiness -> blocked, regardless of tier", () => {
    expect(classifyOpportunity(readiness({ blocked: true, tier: "ready" }))).toBe(
      "blocked",
    );
  });
  it("a complete (ready) packet -> submit_now", () => {
    expect(
      classifyOpportunity(readiness({ tier: "ready", blocked: false })),
    ).toBe("submit_now");
  });
  it("anything else real -> in_progress", () => {
    expect(
      classifyOpportunity(readiness({ tier: "nearly", blocked: false })),
    ).toBe("in_progress");
    expect(
      classifyOpportunity(readiness({ tier: "not_started", blocked: false })),
    ).toBe("in_progress");
  });
});

describe("opportunityRank / ORDER / META", () => {
  it("ranks submit_now most actionable", () => {
    expect(opportunityRank("submit_now")).toBeLessThan(
      opportunityRank("in_progress"),
    );
    expect(opportunityRank("in_progress")).toBeLessThan(
      opportunityRank("blocked"),
    );
  });
  it("has meta for every state in order", () => {
    for (const s of OPPORTUNITY_ORDER) {
      expect(OPPORTUNITY_META[s].label).toBeTruthy();
      expect(OPPORTUNITY_META[s].tone).toBeTruthy();
    }
  });
});
