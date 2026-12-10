// OIG List of Excluded Individuals/Entities (LEIE).
// Free monthly download, no key, no account:
// https://oig.hhs.gov/exclusions/exclusions_list.asp
// File: https://oig.hhs.gov/exclusions/downloadables/UPDATED.csv
//
// An NPI hit is an exclusion. A last+first hit without that NPI is only a
// review flag — common names are not treated as exclusions.

import { splitPersonName } from "./nppes";

export type LeieStatus = "clear" | "excluded" | "review";

export interface LeieRow {
  npi: string;
  last: string;
  first: string;
  exclType: string;
  exclDate: string;
}

export interface LeieVerdict {
  status: LeieStatus;
  summary: string;
  detail: {
    matches: number;
    exclType: string | null;
    exclDate: string | null;
    matchedOn: "npi" | "name" | null;
  };
}

export interface LeieIndex {
  byNpi: Map<string, LeieRow>;
  byName: Map<string, LeieRow>;
}

/** RFC-style split that keeps commas inside quotes. */
export function parseCsvTable(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") {
      field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function col(header: string[], name: string): number {
  return header.findIndex((h) => h.trim().toUpperCase() === name);
}

function usableNpi(value: string | null | undefined): string {
  const digits = (value || "").replace(/\D/g, "");
  return digits.length === 10 && digits !== "0000000000" ? digits : "";
}

export function parseLeieCsv(text: string): LeieRow[] {
  const table = parseCsvTable(text);
  if (!table.length) return [];
  const header = table[0];
  const iLast = col(header, "LASTNAME");
  const iFirst = col(header, "FIRSTNAME");
  const iNpi = col(header, "NPI");
  const iType = col(header, "EXCLTYPE");
  const iDate = col(header, "EXCLDATE");
  const rows: LeieRow[] = [];
  for (const cells of table.slice(1)) {
    rows.push({
      npi: usableNpi(iNpi >= 0 ? cells[iNpi] : ""),
      last: (iLast >= 0 ? cells[iLast] : "").trim().toUpperCase(),
      first: (iFirst >= 0 ? cells[iFirst] : "").trim().toUpperCase(),
      exclType: (iType >= 0 ? cells[iType] : "").trim(),
      exclDate: (iDate >= 0 ? cells[iDate] : "").trim(),
    });
  }
  return rows;
}

export function indexLeie(rows: LeieRow[]): LeieIndex {
  const byNpi = new Map<string, LeieRow>();
  const byName = new Map<string, LeieRow>();
  for (const row of rows) {
    if (row.npi && !byNpi.has(row.npi)) byNpi.set(row.npi, row);
    if (row.last && row.first) {
      const key = `${row.last}|${row.first}`;
      if (!byName.has(key)) byName.set(key, row);
    }
  }
  return { byNpi, byName };
}

export function screenLeie(
  index: LeieIndex,
  query: { npi?: string | null; fullName?: string | null },
): LeieVerdict {
  const npi = usableNpi(query.npi);
  if (npi && index.byNpi.has(npi)) {
    const hit = index.byNpi.get(npi)!;
    return {
      status: "excluded",
      summary: `OIG LEIE lists this NPI (${hit.exclType || "exclusion"}${
        hit.exclDate ? `, ${hit.exclDate}` : ""
      }). Staff review required.`,
      detail: {
        matches: 1,
        exclType: hit.exclType || null,
        exclDate: hit.exclDate || null,
        matchedOn: "npi",
      },
    };
  }

  const person = splitPersonName(query.fullName);
  const key =
    person.last && person.first
      ? `${person.last.toUpperCase()}|${person.first.toUpperCase()}`
      : "";
  if (key && index.byName.has(key)) {
    const hit = index.byName.get(key)!;
    return {
      status: "review",
      summary:
        "A LEIE name matches this clinician, but the NPI does not. Staff should confirm it is the same person.",
      detail: {
        matches: 1,
        exclType: hit.exclType || null,
        exclDate: hit.exclDate || null,
        matchedOn: "name",
      },
    };
  }

  if (!npi) {
    return {
      status: "review",
      summary: "No NPI on file, so the LEIE could not be checked by NPI.",
      detail: { matches: 0, exclType: null, exclDate: null, matchedOn: null },
    };
  }

  return {
    status: "clear",
    summary: "This NPI is not on the OIG LEIE download.",
    detail: { matches: 0, exclType: null, exclDate: null, matchedOn: null },
  };
}
