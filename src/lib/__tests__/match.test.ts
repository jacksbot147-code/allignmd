import { describe, it, expect } from "vitest";
import { scoreMatch, type MatchInput } from "@/lib/match";

const base: MatchInput = {
  provider: {
    clinician_role: "MD",
    specialty: "Hospitalist",
    years_experience: 8,
    telehealth_ok: false,
  },
  credentials: [{ type: "state_license", state: "TX", is_compact: false, expires_on: null }],
  jobSpecialty: "Hospitalist",
  jobStates: ["TX"],
  requiredCerts: [],
  minYears: 3,
};

describe("match engine", () => {
  it("returns a 5-factor weighted breakdown", () => {
    expect(scoreMatch(base).components.length).toBe(5);
  });
  it("component points sum to the score", () => {
    const r = scoreMatch(base);
    const sum = r.components.reduce((a, c) => a + c.points, 0);
    expect(Math.abs(sum - r.score)).toBeLessThanOrEqual(1);
  });
  it("a fully-licensed, specialty-matched provider scores strong", () => {
    const r = scoreMatch(base);
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.tier).toBe("strong");
  });
  it("no license for the job caps the tier and raises a major gap", () => {
    const r = scoreMatch({ ...base, credentials: [] });
    expect(["stretch", "ineligible"]).toContain(r.tier);
    expect(r.reasons.some((x) => x.severity === "major")).toBe(true);
  });
});
