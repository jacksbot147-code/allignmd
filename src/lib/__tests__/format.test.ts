import { describe, it, expect } from "vitest";
import {
  fmtDate,
  fmtDateTime,
  relativeTime,
  initials,
  titleCase,
  fmtMoney,
} from "../format";

describe("fmtDate", () => {
  it("renders an em dash for empty / invalid input", () => {
    expect(fmtDate(null)).toBe("—");
    expect(fmtDate(undefined)).toBe("—");
    expect(fmtDate("")).toBe("—");
    expect(fmtDate("not-a-date")).toBe("—");
  });

  it("formats a valid ISO date as a US short date", () => {
    expect(fmtDate("2026-03-05T12:00:00Z")).toBe("Mar 5, 2026");
  });
});

describe("fmtDateTime", () => {
  it("renders an em dash for missing/invalid input", () => {
    expect(fmtDateTime(null)).toBe("—");
    expect(fmtDateTime("garbage")).toBe("—");
  });

  it("includes a month and a time for valid input", () => {
    const out = fmtDateTime("2026-03-05T12:30:00Z");
    expect(out).toMatch(/Mar/);
    expect(out).toMatch(/\d{1,2}:\d{2}/);
  });
});

describe("relativeTime", () => {
  it("renders an em dash for missing/invalid input", () => {
    expect(relativeTime(null)).toBe("—");
    expect(relativeTime("nope")).toBe("—");
  });

  it("says 'just now' for the current instant", () => {
    expect(relativeTime(new Date().toISOString())).toBe("just now");
  });

  it("uses minute granularity a few minutes back", () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(relativeTime(fiveMinAgo)).toBe("5m ago");
  });

  it("uses hour granularity a few hours back", () => {
    const threeHrAgo = new Date(Date.now() - 3 * 3_600_000).toISOString();
    expect(relativeTime(threeHrAgo)).toBe("3h ago");
  });

  it("uses day granularity a few days back", () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
    expect(relativeTime(twoDaysAgo)).toBe("2d ago");
  });

  it("falls back to an absolute date beyond a month", () => {
    const longAgo = new Date(Date.now() - 90 * 86_400_000).toISOString();
    expect(relativeTime(longAgo)).not.toMatch(/ago/);
  });
});

describe("initials", () => {
  it("returns a question mark for empty input", () => {
    expect(initials(null)).toBe("?");
    expect(initials("")).toBe("?");
  });

  it("takes the first two words, uppercased", () => {
    expect(initials("jane doe")).toBe("JD");
    expect(initials("Mary Beth Clark")).toBe("MB");
    expect(initials("cher")).toBe("C");
  });

  it("collapses extra whitespace", () => {
    expect(initials("  john   smith ")).toBe("JS");
  });
});

describe("titleCase", () => {
  it("returns an empty string for empty input", () => {
    expect(titleCase(null)).toBe("");
  });

  it("splits on underscores/hyphens and capitalizes words", () => {
    expect(titleCase("credentialing_coordinator")).toBe(
      "Credentialing Coordinator",
    );
    expect(titleCase("w2-eor")).toBe("W2 Eor");
  });
});

describe("fmtMoney", () => {
  it("renders an em dash for null/undefined", () => {
    expect(fmtMoney(null)).toBe("—");
    expect(fmtMoney(undefined)).toBe("—");
  });

  it("formats whole-dollar USD without cents", () => {
    expect(fmtMoney(0)).toBe("$0");
    expect(fmtMoney(1500)).toBe("$1,500");
    expect(fmtMoney(2000000)).toBe("$2,000,000");
  });
});
