import { describe, it, expect } from "vitest";
import {
  daysOpen,
  classifyJobHealth,
  JOB_HEALTH_META,
  JOB_HEALTH_ORDER,
  JOB_AGING_WATCH_DAYS,
  JOB_AGING_AT_RISK_DAYS,
  type JobHealthInput,
} from "../job-health";

const base: JobHealthInput = {
  ageDays: 0,
  submissionsTotal: 0,
  submissionsActive: 0,
  submissionsPlaced: 0,
  submitReadyOpportunities: 0,
  inProgressOpportunities: 0,
  blockedOpportunities: 0,
};

const NOW = new Date("2026-06-15T12:00:00Z");

describe("daysOpen", () => {
  it("returns null for missing/unparseable input", () => {
    expect(daysOpen(null, NOW)).toBeNull();
    expect(daysOpen("nope", NOW)).toBeNull();
  });
  it("floors to whole days", () => {
    const tenDaysAgo = new Date(NOW.getTime() - 10 * 86_400_000).toISOString();
    expect(daysOpen(tenDaysAgo, NOW)).toBe(10);
  });
});

describe("classifyJobHealth decision order", () => {
  it("a placed submission wins over everything -> filled", () => {
    const v = classifyJobHealth({ ...base, ageDays: 200, submissionsPlaced: 1 });
    expect(v.state).toBe("filled");
  });

  it("movement (active submission) beats age -> on_track", () => {
    const v = classifyJobHealth({
      ...base,
      ageDays: 90,
      submissionsActive: 1,
      inProgressOpportunities: 1,
    });
    expect(v.state).toBe("on_track");
  });

  it("a submit-ready lead counts as movement -> on_track", () => {
    const v = classifyJobHealth({ ...base, ageDays: 90, submitReadyOpportunities: 2 });
    expect(v.state).toBe("on_track");
    expect(v.reason).toMatch(/submit-ready/);
  });

  it("no roster supply at all -> at_risk even when young", () => {
    const v = classifyJobHealth({ ...base, ageDays: 5 });
    expect(v.state).toBe("at_risk");
    expect(v.noSupply).toBe(true);
  });

  it("old with supply but no movement -> at_risk past threshold", () => {
    const v = classifyJobHealth({
      ...base,
      ageDays: JOB_AGING_AT_RISK_DAYS + 1,
      blockedOpportunities: 1,
    });
    expect(v.state).toBe("at_risk");
    expect(v.noSupply).toBe(false);
  });

  it("aging with a shallow pipeline -> watch", () => {
    const v = classifyJobHealth({
      ...base,
      ageDays: JOB_AGING_WATCH_DAYS + 1,
      inProgressOpportunities: 1,
    });
    expect(v.state).toBe("watch");
  });

  it("fresh with supply but no movement yet -> on_track", () => {
    const v = classifyJobHealth({ ...base, ageDays: 3, inProgressOpportunities: 1 });
    expect(v.state).toBe("on_track");
  });
});

describe("JOB_HEALTH_META / ORDER", () => {
  it("orders worst-first and has meta for every state", () => {
    expect(JOB_HEALTH_ORDER[0]).toBe("at_risk");
    for (const s of JOB_HEALTH_ORDER) {
      expect(JOB_HEALTH_META[s].label).toBeTruthy();
      expect(JOB_HEALTH_META[s].tone).toBeTruthy();
    }
  });
});
