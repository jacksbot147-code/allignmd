import { describe, it, expect } from "vitest";
import { profileCompleteness } from "../profile-completeness";
import type { Provider } from "../types";

function provider(overrides: Partial<Provider> = {}): Provider {
  return {
    clinician_role: null,
    specialty: null,
    years_experience: null,
    npi: null,
    languages: null,
    available_start: null,
    ...overrides,
  } as unknown as Provider;
}

describe("profileCompleteness", () => {
  it("scores an empty profile at 0% with everything missing", () => {
    const r = profileCompleteness({
      provider: provider(),
      availabilityCount: 0,
      documentCount: 0,
    });
    expect(r.done).toBe(0);
    expect(r.percent).toBe(0);
    expect(r.complete).toBe(false);
    expect(r.missing.length).toBe(r.total);
  });

  it("scores a fully-populated profile at 100% and complete", () => {
    const r = profileCompleteness({
      provider: provider({
        clinician_role: "NP",
        specialty: "Family Medicine",
        years_experience: 8,
        npi: "1234567893",
        languages: ["English", "Spanish"],
        available_start: "2026-08-01",
      }),
      availabilityCount: 2,
      documentCount: 1,
    });
    expect(r.percent).toBe(100);
    expect(r.complete).toBe(true);
    expect(r.missing).toHaveLength(0);
  });

  it("treats whitespace-only and empty arrays as not done", () => {
    const r = profileCompleteness({
      provider: provider({ specialty: "   ", languages: [] }),
      availabilityCount: 0,
      documentCount: 0,
    });
    expect(r.fields.find((f) => f.key === "specialty")?.done).toBe(false);
    expect(r.fields.find((f) => f.key === "languages")?.done).toBe(false);
  });

  it("counts years_experience of 0 as filled (a real value)", () => {
    const r = profileCompleteness({
      provider: provider({ years_experience: 0 }),
      availabilityCount: 0,
      documentCount: 0,
    });
    expect(r.fields.find((f) => f.key === "years_experience")?.done).toBe(true);
  });

  it("reflects availability and document counts", () => {
    const r = profileCompleteness({
      provider: provider(),
      availabilityCount: 1,
      documentCount: 3,
    });
    expect(r.fields.find((f) => f.key === "availability")?.done).toBe(true);
    expect(r.fields.find((f) => f.key === "documents")?.done).toBe(true);
    expect(r.done).toBe(2);
  });

  it("gives every missing field an actionable nudge and href", () => {
    const r = profileCompleteness({
      provider: provider(),
      availabilityCount: 0,
      documentCount: 0,
    });
    for (const f of r.missing) {
      expect(f.nudge.length).toBeGreaterThan(0);
      expect(f.href.startsWith("/clinician")).toBe(true);
    }
  });
});
