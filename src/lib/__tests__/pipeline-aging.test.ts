import { describe, it, expect } from "vitest";
import {
  daysSince,
  classifyAging,
  agingSummary,
  summarizeBoard,
  STAGE_SLA_DAYS,
  AGING_META,
  type AgingCard,
} from "../pipeline-aging";

const NOW = new Date("2026-06-15T12:00:00Z");
const daysAgo = (n: number) =>
  new Date(NOW.getTime() - n * 86_400_000).toISOString();

describe("daysSince", () => {
  it("returns null for missing / unparseable timestamps", () => {
    expect(daysSince(null, NOW)).toBeNull();
    expect(daysSince("garbage", NOW)).toBeNull();
  });
  it("floors to whole days and never goes negative", () => {
    expect(daysSince(daysAgo(3), NOW)).toBe(3);
    expect(daysSince(new Date(NOW.getTime() + 86_400_000).toISOString(), NOW)).toBe(0);
  });
});

describe("classifyAging", () => {
  it("marks a card past its stage SLA as stale", () => {
    const r = classifyAging("screen", daysAgo(6), NOW);
    expect(r.state).toBe("stale");
    expect(r.thresholdDays).toBe(STAGE_SLA_DAYS.screen);
  });

  it("marks a card just under the threshold as watch", () => {
    expect(classifyAging("screen", daysAgo(4), NOW).state).toBe("watch");
  });

  it("marks a comfortably recent card as fresh", () => {
    expect(classifyAging("screen", daysAgo(1), NOW).state).toBe("fresh");
  });

  it("treats a stage with no SLA (placed) as none", () => {
    const r = classifyAging("placed", daysAgo(400), NOW);
    expect(r.state).toBe("none");
    expect(r.thresholdDays).toBeNull();
  });

  it("treats a missing timestamp as fresh, not stale", () => {
    expect(classifyAging("screen", null, NOW).state).toBe("fresh");
  });
});

describe("agingSummary", () => {
  it("describes a stale card with its day count and target", () => {
    const r = classifyAging("screen", daysAgo(6), NOW);
    const s = agingSummary(r, "Screen");
    expect(s).toMatch(/6 days/);
    expect(s).toMatch(/past/);
  });
  it("handles the no-SLA case", () => {
    const r = classifyAging("placed", daysAgo(10), NOW);
    expect(agingSummary(r, "Placed")).toMatch(/no dwell-time target/);
  });
});

describe("summarizeBoard", () => {
  it("rolls per-stage counts and finds the worst stage", () => {
    const cards: AgingCard[] = [
      { stage: "screen", aging: classifyAging("screen", daysAgo(9), NOW) },
      { stage: "screen", aging: classifyAging("screen", daysAgo(8), NOW) },
      { stage: "new", aging: classifyAging("new", daysAgo(9), NOW) },
      { stage: "offer", aging: classifyAging("offer", daysAgo(1), NOW) },
      { stage: "placed", aging: classifyAging("placed", daysAgo(50), NOW) },
    ];
    const s = summarizeBoard(cards);
    expect(s.totalCards).toBe(5);
    expect(s.staleTotal).toBe(3);
    expect(s.trackedCards).toBe(4);
    expect(s.worstStage?.stage).toBe("screen");
    expect(s.worstStage?.staleCount).toBe(2);
  });

  it("returns null worstStage and null average when there is nothing to track", () => {
    const s = summarizeBoard([]);
    expect(s.totalCards).toBe(0);
    expect(s.worstStage).toBeNull();
    expect(s.averageDaysSinceUpdate).toBeNull();
  });
});

describe("AGING_META", () => {
  it("maps every aging state to a label and tone", () => {
    for (const state of ["fresh", "watch", "stale", "none"] as const) {
      expect(AGING_META[state].label).toBeTruthy();
      expect(AGING_META[state].tone).toBeTruthy();
    }
  });
});
