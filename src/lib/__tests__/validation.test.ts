import { describe, it, expect } from "vitest";
import {
  isValidState,
  isValidNpi,
  isValidDate,
  validateProvider,
  validateCredential,
  validateReference,
  validateApplication,
  validateLicenseSurvey,
  errorSummary,
} from "../validation";

describe("isValidState", () => {
  it("accepts states, DC and territories, case-insensitively", () => {
    expect(isValidState("CA")).toBe(true);
    expect(isValidState("dc")).toBe(true);
    expect(isValidState(" pr ")).toBe(true);
  });
  it("rejects unknown or empty codes", () => {
    expect(isValidState("ZZ")).toBe(false);
    expect(isValidState("")).toBe(false);
    expect(isValidState(null)).toBe(false);
  });
});

describe("isValidNpi", () => {
  it("accepts a Luhn-valid 10-digit NPI", () => {
    expect(isValidNpi("1234567893")).toBe(true);
  });
  it("rejects a wrong check digit", () => {
    expect(isValidNpi("1234567890")).toBe(false);
  });
  it("rejects non-10-digit strings", () => {
    expect(isValidNpi("123")).toBe(false);
    expect(isValidNpi("12345678901")).toBe(false);
    expect(isValidNpi("abcdefghij")).toBe(false);
  });
});

describe("isValidDate", () => {
  it("accepts well-formed calendar dates", () => {
    expect(isValidDate("2026-01-31")).toBe(true);
    expect(isValidDate("2024-02-29")).toBe(true);
  });
  it("rejects malformed or impossible dates", () => {
    expect(isValidDate("2026-13-01")).toBe(false);
    expect(isValidDate("2026-02-31")).toBe(false);
    expect(isValidDate("2026-2-3")).toBe(false);
    expect(isValidDate("")).toBe(false);
    expect(isValidDate(null)).toBe(false);
  });
});

describe("validateProvider", () => {
  it("returns no errors for a minimal valid provider", () => {
    expect(validateProvider({ full_name: "Jane Doe" })).toEqual({});
  });
  it("requires a full name of at least two characters", () => {
    expect(validateProvider({ full_name: "J" }).full_name).toBeDefined();
    expect(validateProvider({ full_name: "" }).full_name).toBeDefined();
  });
  it("flags a bad NPI, SSN, experience range and travel radius", () => {
    const e = validateProvider({
      full_name: "Jane Doe",
      npi: "0000000000",
      ssn_last4: "12",
      years_experience: 99,
      travel_radius_miles: 999999,
    });
    expect(e.npi).toBeDefined();
    expect(e.ssn_last4).toBeDefined();
    expect(e.years_experience).toBeDefined();
    expect(e.travel_radius_miles).toBeDefined();
  });
  it("accepts boundary values", () => {
    expect(
      validateProvider({
        full_name: "Jane Doe",
        years_experience: 0,
        travel_radius_miles: 0,
      }),
    ).toEqual({});
    expect(
      validateProvider({ full_name: "Jane Doe", years_experience: 70 }),
    ).toEqual({});
  });
});

describe("validateCredential", () => {
  it("requires a type", () => {
    expect(validateCredential({}).type).toBeDefined();
  });
  it("rejects an expiry before the issue date", () => {
    const e = validateCredential({
      type: "state_license",
      issued_on: "2026-05-01",
      expires_on: "2026-01-01",
    });
    expect(e.expires_on).toBeDefined();
  });
  it("accepts a valid credential window", () => {
    expect(
      validateCredential({
        type: "state_license",
        state: "TX",
        issued_on: "2026-01-01",
        expires_on: "2028-01-01",
      }),
    ).toEqual({});
  });
});

describe("validateReference", () => {
  it("requires a name", () => {
    expect(validateReference({ name: "" }).name).toBeDefined();
    expect(validateReference({ name: "Dr. Ada Lovelace" })).toEqual({});
  });
});

describe("validateApplication & validateLicenseSurvey", () => {
  it("flags a bad email and NPI on the application", () => {
    const e = validateApplication({ npi: "1", email: "not-an-email" });
    expect(e.npi).toBeDefined();
    expect(e.email).toBeDefined();
  });
  it("flags a bad date of birth on the license survey", () => {
    expect(
      validateLicenseSurvey({ date_of_birth: "2026-02-31" }).date_of_birth,
    ).toBeDefined();
  });
});

describe("errorSummary", () => {
  it("joins all error messages with a space", () => {
    expect(errorSummary({ a: "One.", b: "Two." })).toBe("One. Two.");
    expect(errorSummary({})).toBe("");
  });
});
