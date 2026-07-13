import { describe, it, expect } from "vitest";
import { decideEngagement } from "@/lib/engagement";

describe("engagement model (W-2/EOR vs 1099)", () => {
  it("NP in a strict-ABC state → W-2/EOR", () => {
    expect(decideEngagement("NP", "CA").model).toBe("w2_eor");
  });
  it("physician in CA → either (AB5 physician exemption)", () => {
    expect(decideEngagement("MD", "CA").model).toBe("either");
  });
  it("CRNA in a common-law state → 1099 eligible", () => {
    expect(decideEngagement("CRNA", "TX").model).toBe("ten99_ok");
  });
  it("PT in a strict-ABC state → W-2/EOR", () => {
    expect(decideEngagement("PT", "IL").model).toBe("w2_eor");
  });
  it("physician in a common-law state → 1099 eligible", () => {
    expect(decideEngagement("MD", "TX").model).toBe("ten99_ok");
  });
  it("always carries the DOL-in-flux caution", () => {
    expect(decideEngagement("MD", "TX").cautions.some((c) => /DOL/i.test(c))).toBe(true);
  });
});
