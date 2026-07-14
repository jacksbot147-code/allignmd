import { describe, it, expect } from "vitest";
import {
  computeCompliance,
  summarizeCompliance,
  complianceRank,
  COMPLIANCE_TIERS,
  COMPLIANCE_META,
  type ComplianceResult,
} from "../placement-compliance";

const isoInDays = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe("computeCompliance", () => {
  it("an expired credential drives the tier to lapsed", () => {
    const r = computeCompliance({
      credentials: [{ type: "state_license", state: "TX", expires_on: isoInDays(-5) }],
      items: [],
    });
    expect(r.tier).toBe("lapsed");
    expect(r.expired).toBe(1);
  });

  it("a credential due within 30 days -> due_soon and buckets correctly", () => {
    const r = computeCompliance({
      credentials: [{ type: "dea", state: null, expires_on: isoInDays(15) }],
      items: [],
    });
    expect(r.tier).toBe("due_soon");
    expect(r.d30).toBe(1);
    expect(r.nextExpiry?.days).toBeGreaterThanOrEqual(0);
  });

  it("a credential in the 31-90 day window buckets as d90", () => {
    const r = computeCompliance({
      credentials: [{ type: "bls", state: null, expires_on: isoInDays(75) }],
      items: [],
    });
    expect(r.d90).toBe(1);
    expect(r.expired).toBe(0);
    expect(r.d30).toBe(0);
  });

  it("far-future credentials are treated as noise (not tracked)", () => {
    const r = computeCompliance({
      credentials: [{ type: "state_license", state: "CA", expires_on: isoInDays(400) }],
      items: [],
    });
    expect(r.expired).toBe(0);
    expect(r.d30).toBe(0);
    expect(r.d90).toBe(0);
    expect(r.nextExpiry).toBeNull();
  });
});

describe("summarizeCompliance / complianceRank", () => {
  it("counts each tier and totals", () => {
    const mk = (tier: ComplianceResult["tier"]) => ({ tier }) as ComplianceResult;
    const board = summarizeCompliance([
      mk("lapsed"),
      mk("lapsed"),
      mk("clear"),
      mk("watch"),
    ]);
    expect(board.total).toBe(4);
    expect(board.counts.lapsed).toBe(2);
    expect(board.counts.clear).toBe(1);
    expect(board.counts.watch).toBe(1);
    expect(board.counts.due_soon).toBe(0);
  });
  it("ranks lapsed worst-first", () => {
    expect(complianceRank("lapsed")).toBe(0);
    expect(complianceRank("clear")).toBe(COMPLIANCE_TIERS.length - 1);
  });
  it("has meta for every tier", () => {
    for (const t of COMPLIANCE_TIERS) {
      expect(COMPLIANCE_META[t].label).toBeTruthy();
      expect(COMPLIANCE_META[t].tone).toBeTruthy();
    }
  });
});
