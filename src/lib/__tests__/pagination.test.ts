import { describe, it, expect } from "vitest";
import { parsePageParam, pageInfo, PAGE_SIZE } from "../pagination";

describe("parsePageParam", () => {
  it("defaults to 1 for missing / invalid values", () => {
    expect(parsePageParam(undefined)).toBe(1);
    expect(parsePageParam("")).toBe(1);
    expect(parsePageParam("0")).toBe(1);
    expect(parsePageParam("-3")).toBe(1);
    expect(parsePageParam("abc")).toBe(1);
    expect(parsePageParam("2.5")).toBe(1);
  });
  it("parses a positive integer", () => {
    expect(parsePageParam("4")).toBe(4);
  });
  it("takes the first entry of an array param", () => {
    expect(parsePageParam(["3", "9"])).toBe(3);
  });
});

describe("pageInfo", () => {
  it("computes a middle page window", () => {
    const info = pageInfo(2, 100, 25);
    expect(info.page).toBe(2);
    expect(info.from).toBe(25);
    expect(info.to).toBe(49);
    expect(info.totalPages).toBe(4);
    expect(info.hasPrev).toBe(true);
    expect(info.hasNext).toBe(true);
  });

  it("clamps a page past the end back to the last page", () => {
    const info = pageInfo(999, 30, 25);
    expect(info.page).toBe(2);
    expect(info.totalPages).toBe(2);
    expect(info.hasNext).toBe(false);
    expect(info.hasPrev).toBe(true);
  });

  it("always yields at least one page even with zero rows", () => {
    const info = pageInfo(1, 0);
    expect(info.totalPages).toBe(1);
    expect(info.page).toBe(1);
    expect(info.hasPrev).toBe(false);
    expect(info.hasNext).toBe(false);
    expect(info.from).toBe(0);
  });

  it("uses PAGE_SIZE by default", () => {
    const info = pageInfo(1, PAGE_SIZE * 3);
    expect(info.pageSize).toBe(PAGE_SIZE);
    expect(info.totalPages).toBe(3);
  });
});
