import { describe, it, expect } from "vitest";
import { csvCell, toCsv } from "../csv";

describe("csvCell", () => {
  it("renders null/undefined as an empty field", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });
  it("renders booleans as Yes/No", () => {
    expect(csvCell(true)).toBe("Yes");
    expect(csvCell(false)).toBe("No");
  });
  it("passes plain values through unquoted", () => {
    expect(csvCell("hello")).toBe("hello");
    expect(csvCell(42)).toBe("42");
  });
  it("quotes and escapes values containing comma, quote or newline (RFC 4180)", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('she said "hi"')).toBe('"she said ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("carriage\rreturn")).toBe('"carriage\rreturn"');
  });
});

describe("toCsv", () => {
  it("joins a header row and body rows with CRLF", () => {
    const out = toCsv(
      ["Name", "State", "Active"],
      [
        ["Jane Doe", "TX", true],
        ["John, Jr.", "CA", false],
      ],
    );
    expect(out).toBe(
      'Name,State,Active\r\nJane Doe,TX,Yes\r\n"John, Jr.",CA,No',
    );
  });
  it("handles an empty body (header only)", () => {
    expect(toCsv(["A", "B"], [])).toBe("A,B");
  });
});
