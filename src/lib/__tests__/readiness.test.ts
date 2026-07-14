import { describe, it, expect } from "vitest";
import {
  computeReadiness,
  READINESS_TIERS,
  READINESS_META,
} from "../readiness";

const isoInDays = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe("computeReadiness", () => {
  it("degrades to not_started with an empty packet and no credentials", () => {
    const r = computeReadiness({ items: [], credentials: [] });
    expect(r.tier).toBe("not_started");
    expect(r.packetComplete).toBe(0);
    expect(r.blocked).toBe(false);
    expect(r.expiredCredentials).toBe(0);
  });

  it("an expired credential blocks readiness and is counted", () => {
    const r = computeReadiness({
      items: [],
      credentials: [{ expires_on: isoInDays(-3) }],
    });
    expect(r.expiredCredentials).toBe(1);
    expect(r.blocked).toBe(true);
    expect(r.tier).not.toBe("ready");
  });

  it("a credential expiring within 90 days counts as expiring, not expired", () => {
    const r = computeReadiness({
      items: [],
      credentials: [{ expires_on: isoInDays(45) }],
    });
    expect(r.expiringCredentials).toBe(1);
    expect(r.expiredCredentials).toBe(0);
    expect(r.blocked).toBe(false);
  });

  it("tolerates undefined items/credentials without throwing", () => {
    const r = computeReadiness({
      items: undefined as never,
      credentials: undefined as never,
    });
    expect(r.tier).toBe("not_started");
  });
});

describe("READINESS_META / TIERS", () => {
  it("orders best-prepared first and has meta for every tier", () => {
    expect(READINESS_TIERS[0]).toBe("ready");
    for (const t of READINESS_TIERS) {
      expect(READINESS_META[t].label).toBeTruthy();
      expect(READINESS_META[t].tone).toBeTruthy();
      expect(READINESS_META[t].hint).toBeTruthy();
    }
  });
});
