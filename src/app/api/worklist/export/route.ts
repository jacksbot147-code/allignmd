// AlignMD — credentialing-worklist CSV export.
//
// Streams the Credentialing worklist (every open credentialing-packet item,
// every credential renewal due, and every credential needing primary-source
// re-verification across the active roster, flattened into one prioritised,
// item-level queue) as a downloadable CSV so a credentialing coordinator can
// hand an auditor, a facility, or a spreadsheet an audit-ready snapshot of the
// open credentialing work — the exact tasks that gate placement, hardest
// first, who they belong to, and how overdue they are.
//
// This mirrors the /worklist page exactly:
//   - same three reads (active roster + credentialing_items + credentials with
//     their verification fields),
//   - same task construction (buildWorklist + buildRenewalTasks +
//     buildReverifyTasks, reused verbatim, so the export and the on-screen
//     queue can never drift),
//   - same hardest-first ordering (sortWorklist),
//   - same `?sev=` and `?src=` filters (severity band and task source), so the
//     download matches whatever the coordinator is looking at.
//
// It is read-only and additive — it sends nothing and writes nothing. It reuses
// the same generic CSV serializer (src/lib/csv.ts) the credential and readiness
// exports use.
//
// Auth: staff only. A signed-in CRM-staff user is required; everyone else gets a
// 401. The export carries clinician PII (names, credentialing status), so this
// is deliberately not exposed to the clinician or facility portals — same
// posture as /api/credentials/export and /api/readiness/export.
//
// Degrades cleanly: if migration 0011 (credentialing_items) has not been applied
// the items query errors, every clinician's full checklist surfaces as open
// "not started" packet tasks rather than crashing — exactly how the /worklist
// board, the Credentialing tab, and the readiness board behave on missing data.

import { NextResponse } from "next/server";
import { getAppUser, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  buildWorklist,
  buildRenewalTasks,
  buildReverifyTasks,
  sortWorklist,
  WORKLIST_SEVERITIES,
  WORKLIST_SEVERITY_META,
  WORKLIST_SOURCES,
  WORKLIST_SOURCE_META,
  type WorklistCredential,
  type WorklistProvider,
  type WorklistSeverity,
  type WorklistSource,
} from "@/lib/credentialing-worklist";
import type { CredentialingItem } from "@/lib/credentialing";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  // ── Staff-only gate (same posture as /api/credentials/export). ─────────
  let user;
  try {
    user = await getAppUser();
  } catch {
    user = null;
  }
  if (!isStaff(user?.role)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 },
    );
  }

  // Honour the board's active filters, if valid ones are passed.
  const params = new URL(request.url).searchParams;
  const sevRaw = params.get("sev");
  const sevParam =
    sevRaw && (WORKLIST_SEVERITIES as string[]).includes(sevRaw)
      ? (sevRaw as WorklistSeverity)
      : null;
  const srcRaw = params.get("src");
  const srcParam =
    srcRaw && (WORKLIST_SOURCES as string[]).includes(srcRaw)
      ? (srcRaw as WorklistSource)
      : null;

  // Same three reads as the /worklist page. credentialing_items (0011) may not
  // be applied yet — the query is allowed to error and we degrade to an
  // every-item "not started" worklist rather than failing.
  const supabase = createClient();
  const [providersRes, itemsRes, credsRes] = await Promise.all([
    supabase
      .from("providers")
      .select("id, full_name, clinician_role, specialty")
      .is("archived_at", null)
      .order("full_name", { ascending: true }),
    supabase.from("credentialing_items").select("*"),
    supabase
      .from("provider_credentials")
      .select("id, provider_id, type, state, expires_on, verified, verified_at"),
  ]);

  if (providersRes.error) {
    return NextResponse.json(
      { ok: false, error: "Could not load roster" },
      { status: 500 },
    );
  }

  const providers = (providersRes.data as WorklistProvider[]) ?? [];

  // Group credentialing_items by provider.
  const itemsByProvider = new Map<string, CredentialingItem[]>();
  for (const it of (itemsRes.data as CredentialingItem[]) ?? []) {
    const list = itemsByProvider.get(it.provider_id) ?? [];
    list.push(it);
    itemsByProvider.set(it.provider_id, list);
  }

  // Group dated credentials by provider.
  const credsByProvider = new Map<string, WorklistCredential[]>();
  for (const c of (credsRes.data as WorklistCredential[]) ?? []) {
    const list = credsByProvider.get(c.provider_id) ?? [];
    list.push(c);
    credsByProvider.set(c.provider_id, list);
  }

  // Identical task construction + ordering to the /worklist board, so the file
  // matches exactly what the coordinator sees.
  const tasks = sortWorklist([
    ...buildWorklist(providers, itemsByProvider),
    ...buildRenewalTasks(providers, credsByProvider),
    ...buildReverifyTasks(providers, credsByProvider),
  ]);

  const visible = tasks.filter(
    (t) =>
      (!sevParam || t.severity === sevParam) &&
      (!srcParam || t.source === srcParam),
  );

  const headers = [
    "Clinician",
    "Role",
    "Specialty",
    "Task",
    "Source",
    "Status",
    "Severity",
    "Due date",
    "Days overdue",
    "Detail",
  ];

  const body = visible.map((t) => [
    t.provider.full_name,
    t.provider.clinician_role ?? "",
    t.provider.specialty ?? "",
    t.label,
    WORKLIST_SOURCE_META[t.source].label,
    t.statusLabel,
    WORKLIST_SEVERITY_META[t.severity].label,
    t.dueDate ?? "",
    t.daysOverdue ?? "",
    t.text,
  ]);

  // Prepend a UTF-8 BOM so Excel opens accented names correctly.
  const csv = "﻿" + toCsv(headers, body);

  const today = new Date().toISOString().slice(0, 10);
  const scope = [sevParam, srcParam].filter(Boolean).join("-");
  const filename = `alignmd-credentialing-worklist${
    scope ? `-${scope}` : ""
  }-${today}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
