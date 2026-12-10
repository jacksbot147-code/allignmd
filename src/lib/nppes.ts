// NPPES NPI Registry — free public API, no key.
// https://npiregistry.cms.hhs.gov/api-page
//
// Pure interpretation of a registry payload. Network I/O lives in
// registry-checks.ts so these rules can be tested without calling CMS.

export type NppesStatus = "match" | "mismatch" | "not_found";

export interface NppesDetail {
  registryName: string | null;
  taxonomy: string | null;
  taxonomyCode: string | null;
  state: string | null;
  nameOk: boolean | null;
  stateOk: boolean | null;
  taxonomyPresent: boolean;
}

export interface NppesVerdict {
  status: NppesStatus;
  summary: string;
  detail: NppesDetail;
}

export interface NppesExpectation {
  fullName?: string | null;
  /** Two-letter state already on the clinician record, if any. */
  state?: string | null;
}

const emptyDetail = (): NppesDetail => ({
  registryName: null,
  taxonomy: null,
  taxonomyCode: null,
  state: null,
  nameOk: null,
  stateOk: null,
  taxonomyPresent: false,
});

export function normName(value: string | null | undefined): string {
  return (value || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "Last, First Middle" or "First Middle Last" → first + last tokens. */
export function splitPersonName(fullName: string | null | undefined): {
  first: string;
  last: string;
} {
  const raw = (fullName || "").trim();
  if (!raw) return { first: "", last: "" };
  if (raw.includes(",")) {
    const [last, rest] = raw.split(",");
    const first = normName(rest).split(" ")[0] || "";
    return { first, last: normName(last) };
  }
  const parts = normName(raw).split(" ").filter(Boolean);
  if (parts.length === 1) return { first: "", last: parts[0] };
  return { first: parts[0], last: parts[parts.length - 1] };
}

function nameAgrees(expected: string, registry: string): boolean {
  const a = normName(expected);
  const b = normName(registry);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  return shorter.length >= 3 && longer.startsWith(shorter);
}

function readResults(payload: unknown): any[] {
  if (!payload || typeof payload !== "object") return [];
  const results = (payload as { results?: unknown }).results;
  return Array.isArray(results) ? results : [];
}

export function interpretNppes(
  payload: unknown,
  expected: NppesExpectation = {},
): NppesVerdict {
  const results = readResults(payload);
  if (results.length === 0) {
    return {
      status: "not_found",
      summary: "No NPPES record for this NPI.",
      detail: emptyDetail(),
    };
  }

  const hit = results[0] as any;
  const basic = hit.basic ?? {};
  const first = String(basic.first_name || "");
  const last = String(basic.last_name || basic.organization_name || "");
  const registryName = [first, basic.middle_name, last].filter(Boolean).join(" ");

  const taxonomies: any[] = Array.isArray(hit.taxonomies) ? hit.taxonomies : [];
  const primary = taxonomies.find((t) => t && t.primary) ?? taxonomies[0];
  const taxonomy = primary?.desc ? String(primary.desc) : null;
  const taxonomyCode = primary?.code ? String(primary.code) : null;

  const addresses: any[] = Array.isArray(hit.addresses) ? hit.addresses : [];
  const location =
    addresses.find((a) => a?.address_purpose === "LOCATION") ?? addresses[0];
  const state = location?.state
    ? String(location.state).toUpperCase()
    : primary?.state
      ? String(primary.state).toUpperCase()
      : null;

  const want = splitPersonName(expected.fullName);
  const nameOk = want.last
    ? nameAgrees(want.last, last) &&
      (want.first ? nameAgrees(want.first, first) : true)
    : null;

  const wantState = (expected.state || "").trim().toUpperCase();
  const stateOk = wantState ? state === wantState : null;
  const taxonomyPresent = Boolean(taxonomy);

  const problems: string[] = [];
  if (nameOk === false) problems.push("name does not match the registry");
  if (!taxonomyPresent) problems.push("registry record has no taxonomy");
  if (stateOk === false) {
    problems.push(`registry state is ${state || "blank"}, record says ${wantState}`);
  }

  const detail: NppesDetail = {
    registryName: registryName || null,
    taxonomy,
    taxonomyCode,
    state,
    nameOk,
    stateOk,
    taxonomyPresent,
  };

  if (problems.length) {
    return {
      status: "mismatch",
      summary: `NPPES record found — ${problems.join("; ")}.`,
      detail,
    };
  }

  const bits = [
    registryName ? `Name ${registryName}` : null,
    taxonomy ? `taxonomy ${taxonomy}` : null,
    state ? `state ${state}` : null,
  ].filter(Boolean);
  return {
    status: "match",
    summary: `NPPES match${bits.length ? `: ${bits.join(", ")}` : ""}.`,
    detail,
  };
}
