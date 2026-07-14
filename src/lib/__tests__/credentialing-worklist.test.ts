import { describe, it, expect } from "vitest";
import {
  sortWorklist,
  buildWorklist,
  buildRenewalTasks,
  buildReverifyTasks,
  summarizeWorklist,
  RENEWAL_WINDOW_DAYS,
  type WorklistProvider,
  type WorklistCredential,
  type WorklistTask,
} from "../credentialing-worklist";
import type { CredentialingItem } from "../types";

const isoInDays = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const P: WorklistProvider = {
  id: "p1",
  full_name: "Jane Doe",
  clinician_role: "NP",
  specialty: "Family Medicine",
};

function cred(overrides: Partial<WorklistCredential>): WorklistCredential {
  return {
    id: "c1",
    provider_id: "p1",
    type: "state_license",
    state: "TX",
    expires_on: null,
    ...overrides,
  } as WorklistCredential;
}

function task(overrides: Partial<WorklistTask>): WorklistTask {
  return {
    key: "k",
    source: "packet",
    provider: P,
    itemType: "state_license",
    label: "Item",
    severity: "minor",
    status: null,
    statusLabel: "",
    dueDate: null,
    daysOverdue: null,
    text: "",
    ...overrides,
  } as WorklistTask;
}

describe("sortWorklist", () => {
  it("puts major before minor, most-overdue first within a band", () => {
    const sorted = sortWorklist([
      task({ key: "minor", severity: "minor" }),
      task({ key: "major-10", severity: "major", daysOverdue: 10 }),
      task({ key: "major-40", severity: "major", daysOverdue: 40 }),
    ]);
    expect(sorted.map((t) => t.key)).toEqual(["major-40", "major-10", "minor"]);
  });
  it("does not mutate the input array", () => {
    const input = [task({ key: "a" }), task({ key: "b" })];
    sortWorklist(input);
    expect(input.map((t) => t.key)).toEqual(["a", "b"]);
  });
});

describe("buildRenewalTasks", () => {
  it("flags an expired credential as a major renewal", () => {
    const tasks = buildRenewalTasks(
      [P],
      new Map([["p1", [cred({ expires_on: isoInDays(-5) })]]]),
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].source).toBe("renewal");
    expect(tasks[0].severity).toBe("major");
    expect(tasks[0].daysOverdue).toBeGreaterThan(0);
  });
  it("treats a soon-but-not-imminent expiry as minor", () => {
    const tasks = buildRenewalTasks(
      [P],
      new Map([["p1", [cred({ expires_on: isoInDays(45) })]]]),
    );
    expect(tasks[0].severity).toBe("minor");
  });
  it("ignores credentials beyond the renewal window", () => {
    const tasks = buildRenewalTasks(
      [P],
      new Map([["p1", [cred({ expires_on: isoInDays(RENEWAL_WINDOW_DAYS + 30) })]]]),
    );
    expect(tasks).toHaveLength(0);
  });
});

describe("buildReverifyTasks", () => {
  it("surfaces a never-verified credential as a major re-verify task", () => {
    const tasks = buildReverifyTasks(
      [P],
      new Map([["p1", [cred({ verified: false })]]]),
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].source).toBe("reverify");
    expect(tasks[0].severity).toBe("major");
  });
  it("keeps a currently-verified credential off the queue", () => {
    const tasks = buildReverifyTasks(
      [P],
      new Map([
        [
          "p1",
          [
            cred({
              verified: true,
              verified_at: new Date(Date.now() - 5 * 86_400_000).toISOString(),
            }),
          ],
        ],
      ]),
    );
    expect(tasks).toHaveLength(0);
  });
});

describe("buildWorklist degradation", () => {
  it("surfaces packet gaps for a clinician with no items (0011 not applied)", () => {
    const tasks = buildWorklist([P], new Map<string, CredentialingItem[]>());
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.every((t) => t.source === "packet")).toBe(true);
  });
});

describe("summarizeWorklist", () => {
  it("counts by severity, source, overdue and distinct clinicians", () => {
    const other: WorklistProvider = { ...P, id: "p2", full_name: "Bob Roe" };
    const s = summarizeWorklist([
      task({ severity: "major", source: "packet", daysOverdue: 5 }),
      task({ severity: "minor", source: "renewal", provider: other }),
      task({ severity: "major", source: "reverify" }),
    ]);
    expect(s.total).toBe(3);
    expect(s.major).toBe(2);
    expect(s.minor).toBe(1);
    expect(s.overdue).toBe(1);
    expect(s.packet).toBe(1);
    expect(s.renewals).toBe(1);
    expect(s.reverify).toBe(1);
    expect(s.cliniciansAffected).toBe(2);
  });
});
