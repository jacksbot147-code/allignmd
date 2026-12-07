// Runs the two free checks and stores one row each.
// NPPES: https://npiregistry.cms.hhs.gov/api/?version=2.1&number=
// LEIE:  https://oig.hhs.gov/exclusions/downloadables/UPDATED.csv
// No API key. A failed download is stored as unavailable, not as a clear.

import { isValidNpi } from "./validation";
import { interpretNppes, type NppesVerdict } from "./nppes";
import {
  indexLeie,
  parseLeieCsv,
  screenLeie,
  type LeieIndex,
  type LeieVerdict,
} from "./leie";

export const NPPES_URL = "https://npiregistry.cms.hhs.gov/api/";
export const LEIE_CSV_URL =
  "https://oig.hhs.gov/exclusions/downloadables/UPDATED.csv";

const LEIE_TTL_MS = 24 * 60 * 60 * 1000;

let leieCache: { at: number; index: LeieIndex } | null = null;

export function resetLeieCache() {
  leieCache = null;
}

async function loadLeieIndex(
  fetchImpl: typeof fetch,
  csvOverride?: string,
): Promise<LeieIndex | null> {
  if (csvOverride != null) return indexLeie(parseLeieCsv(csvOverride));
  if (leieCache && Date.now() - leieCache.at < LEIE_TTL_MS) return leieCache.index;
  const res = await fetchImpl(LEIE_CSV_URL, {
    headers: { accept: "text/csv" },
  });
  if (!res.ok) return null;
  const text = await res.text();
  const index = indexLeie(parseLeieCsv(text));
  leieCache = { at: Date.now(), index };
  return index;
}

export async function evaluateRegistry(
  input: {
    npi?: string | null;
    fullName?: string | null;
    state?: string | null;
  },
  deps: { fetchImpl?: typeof fetch; leieCsv?: string; nppesPayload?: unknown } = {},
): Promise<{ nppes: NppesVerdict | { status: "unavailable"; summary: string; detail: Record<string, unknown> }; oig: LeieVerdict | { status: "unavailable"; summary: string; detail: Record<string, unknown> } }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const npi = (input.npi || "").replace(/\D/g, "");
  const expected = { fullName: input.fullName, state: input.state };

  let nppes: NppesVerdict | { status: "unavailable"; summary: string; detail: Record<string, unknown> };
  if (!npi || !isValidNpi(npi)) {
    nppes = {
      status: "not_found",
      summary: npi
        ? "NPI failed the checksum, so NPPES was not queried."
        : "No NPI on file, so NPPES was not queried.",
      detail: {
        registryName: null,
        taxonomy: null,
        taxonomyCode: null,
        state: null,
        nameOk: null,
        stateOk: null,
        taxonomyPresent: false,
      },
    };
  } else if (deps.nppesPayload !== undefined) {
    nppes = interpretNppes(deps.nppesPayload, expected);
  } else {
    try {
      const url = `${NPPES_URL}?version=2.1&number=${encodeURIComponent(npi)}`;
      const res = await fetchImpl(url, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(String(res.status));
      nppes = interpretNppes(await res.json(), expected);
    } catch {
      nppes = {
        status: "unavailable",
        summary: "NPPES could not be reached. Try the check again later.",
        detail: {},
      };
    }
  }

  let oig: LeieVerdict | { status: "unavailable"; summary: string; detail: Record<string, unknown> };
  try {
    const index = await loadLeieIndex(fetchImpl, deps.leieCsv);
    if (!index) {
      oig = {
        status: "unavailable",
        summary: "The OIG LEIE file could not be downloaded. Staff should retry.",
        detail: {},
      };
    } else {
      oig = screenLeie(index, { npi, fullName: input.fullName });
    }
  } catch {
    oig = {
      status: "unavailable",
      summary: "The OIG LEIE file could not be downloaded. Staff should retry.",
      detail: {},
    };
  }

  return { nppes, oig };
}

export function checksToRows(
  providerId: string,
  checkedBy: string | null,
  checkedAt: string,
  npi: string | null,
  result: Awaited<ReturnType<typeof evaluateRegistry>>,
) {
  return [
    {
      provider_id: providerId,
      kind: "nppes",
      status: result.nppes.status,
      npi,
      summary: result.nppes.summary,
      detail: result.nppes.detail,
      checked_at: checkedAt,
      checked_by: checkedBy,
    },
    {
      provider_id: providerId,
      kind: "oig_leie",
      status: result.oig.status,
      npi,
      summary: result.oig.summary,
      detail: result.oig.detail,
      checked_at: checkedAt,
      checked_by: checkedBy,
    },
  ];
}
