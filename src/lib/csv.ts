// Minimal, dependency-free CSV serialization.
//
// Used by audit-ready credential-compliance exports (and reusable for any
// future tabular export). Pure — no I/O — so it can be unit-reasoned and shared
// freely. Follows RFC 4180: fields containing a comma, double-quote, or newline
// are wrapped in double-quotes and embedded quotes are doubled.

export type CsvValue = string | number | boolean | null | undefined;

/** Escape one cell value to an RFC-4180-safe CSV field. */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  const s = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);
  // Quote when the value contains a delimiter, quote, or any line break.
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Serialize a header row + body rows into a CSV string (CRLF line endings). */
export function toCsv(headers: CsvValue[], rows: CsvValue[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
  return lines.join("\r\n");
}
