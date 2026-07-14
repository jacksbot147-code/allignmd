import { describe, it, expect } from "vitest";
import {
  classifyRedeploy,
  redeployRank,
  REDEPLOY_BANDS,
  REDEPLOY_META,
  ENDING_SOON_DAYS,
  HORIZON_DAYS,
} from "../redeployment";

const isoInDays = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe("classifyRedeploy", () => {
  it("no end date -> unknown", () => {
    expect(classifyRedeploy(null).band).toBe("unknown");
    expect(classifyRedeploy(undefined).band).toBe("unknown");
    expect(classifyRedeploy(null).daysToEnd).toBeNull();
  });
  it("a past end date -> ended", () => {
    const v = classifyRedeploy(isoInDays(-10));
    expect(v.band).toBe("ended");
    expect(v.daysToEnd).toBeLessThan(0);
  });
  it("within the ending-soon window -> ending_soon", () => {
    expect(classifyRedeploy(isoInDays(ENDING_SOON_DAYS - 15)).band).toBe(
      "ending_soon",
    );
  });
  it("between ending-soon and the horizon -> on_horizon", () => {
    expect(classifyRedeploy(isoInDays(HORIZON_DAYS - 15)).band).toBe(
      "on_horizon",
    );
  });
  it("well beyond the horizon -> scheduled", () => {
    expect(classifyRedeploy(isoInDays(200)).band).toBe("scheduled");
  });
});

describe("redeployRank / BANDS / META", () => {
  it("ranks ended most urgent and scheduled least", () => {
    expect(redeployRank("ended")).toBe(0);
    expect(redeployRank("scheduled")).toBe(REDEPLOY_BANDS.length - 1);
  });
  it("has meta for every band", () => {
    for (const b of REDEPLOY_BANDS) {
      expect(REDEPLOY_META[b].label).toBeTruthy();
      expect(REDEPLOY_META[b].tone).toBeTruthy();
    }
  });
});
