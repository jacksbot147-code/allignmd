import { describe, it, expect } from "vitest";
import { buildTodayDigest, type OpportunityEntry } from "../today";
import type { MatchResult } from "../match";
import type { ReadinessResult } from "../readiness";
import type { OpportunityState } from "../opportunities";

function match(score: number, tier: MatchResult["tier"]): MatchResult {
  return { score, tier, reasons: [], components: [] } as unknown as MatchResult;
}

function readiness(packetPercent: number): ReadinessResult {
  return {
    tier: "in_progress",
    packetPercent,
    packetComplete: 0,
    packetCountable: 0,
    majorGaps: 0,
    openGaps: 0,
    expiredCredentials: 0,
    expiringCredentials: 0,
    blocked: false,
    summary: "",
  } as ReadinessResult;
}

function entry(
  providerId: string,
  providerName: string,
  jobId: string,
  state: OpportunityState,
  score: number,
  tier: MatchResult["tier"],
  packetPercent = 50,
): OpportunityEntry {
  return {
    providerId,
    providerName,
    providerRole: "NP",
    providerSpecialty: "Family Medicine",
    jobId,
    jobTitle: `Job ${jobId}`,
    facilityName: "General Hospital",
    facilityState: "TX",
    match: match(score, tier),
    readiness: readiness(packetPercent),
    state,
  };
}

describe("buildTodayDigest", () => {
  it("dedupes to one top-pick row per clinician, keeping the rest as others", () => {
    const entries = [
      entry("p1", "Ann", "j1", "submit_now", 90, "strong"),
      entry("p1", "Ann", "j2", "submit_now", 70, "fair"),
      entry("p2", "Bob", "j3", "submit_now", 85, "strong"),
    ];
    const d = buildTodayDigest(entries);
    expect(d.topPicks).toHaveLength(2);
    const ann = d.topPicks.find((r) => r.providerId === "p1");
    expect(ann?.top.jobId).toBe("j1");
    expect(ann?.others).toHaveLength(1);
  });

  it("ranks stronger matches first in top picks", () => {
    const d = buildTodayDigest([
      entry("p1", "Ann", "j1", "submit_now", 70, "fair"),
      entry("p2", "Bob", "j2", "submit_now", 95, "strong"),
    ]);
    expect(d.topPicks[0].providerId).toBe("p2");
  });

  it("breaks a score tie by the more-complete packet", () => {
    const d = buildTodayDigest([
      entry("p1", "Ann", "j1", "submit_now", 80, "strong", 60),
      entry("p2", "Bob", "j2", "submit_now", 80, "strong", 100),
    ]);
    expect(d.topPicks[0].providerId).toBe("p2");
  });

  it("populates the chase list from blocked entries only", () => {
    const d = buildTodayDigest([
      entry("p1", "Ann", "j1", "submit_now", 90, "strong"),
      entry("p3", "Cid", "j4", "blocked", 88, "strong"),
    ]);
    expect(d.chaseList).toHaveLength(1);
    expect(d.chaseList[0].providerId).toBe("p3");
  });

  it("counts totals across bands before dedupe", () => {
    const d = buildTodayDigest([
      entry("p1", "Ann", "j1", "submit_now", 90, "strong"),
      entry("p1", "Ann", "j2", "submit_now", 70, "fair"),
      entry("p2", "Bob", "j3", "in_progress", 65, "fair"),
      entry("p3", "Cid", "j4", "blocked", 88, "strong"),
    ]);
    expect(d.totals.submitReadyPairs).toBe(2);
    expect(d.totals.inProgressPairs).toBe(1);
    expect(d.totals.blockedPairs).toBe(1);
    expect(d.totals.cliniciansWithSubmitReady).toBe(1);
    expect(d.totals.cliniciansBlocked).toBe(1);
    expect(d.totals.strongSubmitReady).toBe(1);
  });
});
