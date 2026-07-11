// AlignMD — placement-readiness CSV export.
//
// Streams the Placement Readiness board (every active clinician's credentialing
// packet + credential expiry, rolled up into a single placement verdict) as a
// downloadable CSV so an operator can hand a facility, an auditor, or a
// spreadsheet an audit-ready snapshot of the "deployment-ready clinician pool" —
// who can be put in front of a facility right now, and who is still blocked.
//
// This mirrors the /readiness page exactly:
//   - same query (active roster + credentialing_items + provider_credentials),
//   - same scoring (computeReadiness verbatim, so the export and the on-screen
//     board can never drift),
//   - same ordering (best-prepared first, then packet %, then name),
//   - same `?tier=` scoping (only the chosen readiness band, when one is active).
//
// It is read-only and additive — it sends nothing and writes nothing. It reuses
// the same generic CSV serializer (src/lib/csv.ts) the credential export uses.
//
// Auth: staff only. A signed-in CRM-staff user is required; everyone else gets
// a 401. The export carries clinician PII (names, credentialing status), so this
// is deliberately not exposed to the clinician or facility portals.
//
// Degrades cleanly: if migration 0011 (credentialing_items) has not been applied
// the items query errors, every clinician simply reads as "not started" rather
// than crashing — exactly how the /readiness board and Credentialing tab behave.

import { NextResponse } from "next/server";
import { getAppUser, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STAGE_LABELS } from "@/lib/constants";
import {
  computeReadiness,
  READINESS_META,
  READINESS_TIERS,
  type ReadinessTier,
} from "@/lib/readiness";
import type { CredentialingItem } from "@/lib/credentialing";
import type { PipelineStage } from "@/lib/types";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

interface ProviderLite {
  id: string;
  full_name: string;
  clinician_role: string | null;
  specialty: string | null;
  pipeline_stage: PipelineStage;
}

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

  // Honour the board's active tier filter, if a valid one is passed.
  const tierParamRaw = new URL(request.url).searchParams.get("tier");
  const tierParam =
    tierParamRaw && (READINESS_TIERS as string[]).includes(tierParamRaw)
      ? (tierParamRaw as ReadinessTier)
      : null;

  // Same three reads as the /readiness page. credentialing_items (0011) may not
  // be applied yet — the query is allowed to error and we degrade to an
  // every-clinician "not started" export rather than failing.
  const supabase = createClient();
  const [providersRes, itemsRes, credsRes] = await Promise.all([
    supabase
      .from("providers")
      .select("id, full_name, clinician_role, specialty, pipeline_stage")
      .is("archived_at", null)
      .order("full_name", { ascending: true }),
    supabase.from("credentialing_items").select("*"),
    supabase
      .from("provider_credentials")
      .select("provider_id, expires_on")
      .not("expires_on", "is", null),
  ]);

  if (providersRes.error) {
    return NextResponse.json(
      { ok: false, error: "Could not load roster" },
      { status: 500 },
    );
  }

  const providers = (providersRes.data as ProviderLite[]) ?? [];

  // Group credentialing_items by provider.
  const itemsByProvider = new Map<string, CredentialingItem[]>();
  for (const it of (itemsRes.data as CredentialingItem[]) ?? []) {
    const list = itemsByProvider.get(it.provider_id) ?? [];
    list.push(it);
    itemsByProvider.set(it.provider_id, list);
  }

  // Group expiring/expired credentials by provider.
  const credsByProvider = new Map<string, { expires_on: string | null }[]>();
  for (const c of (credsRes.data as
    | { provider_id: string; expires_on: string | null }[]
    | null) ?? []) {
    const list = credsByProvider.get(c.provider_id) ?? [];
    list.push({ expires_on: c.expires_on });
    credsByProvider.set(c.provider_id, list);
  }

  // Score every clinician once (computeReadiness, verbatim).
  const rows = providers.map((p) => ({
    provider: p,
    result: computeReadiness({
      items: itemsByProvider.get(p.id) ?? [],
      credentials: credsByProvider.get(p.id) ?? [],
    }),
  }));

  // Best-prepared first, then packet completion, then name — identical to the
  // /readiness board's sort so the file matches what the recruiter sees.
  const tierRank = (t: ReadinessTier) => READINESS_TIERS.indexOf(t);
  const sorted = [...rows].sort((a, b) => {
    const byTier = tierRank(a.result.tier) - tierRank(b.result.tier);
    if (byTier !== 0) return byTier;
    const byPacket = b.result.packetPercent - a.result.packetPercent;
    if (byPacket !== 0) return byPacket;
    return a.provider.full_name.localeCompare(b.provider.full_name);
  });

  const visible = tierParam
    ? sorted.filter((r) => r.result.tier === tierParam)
    : sorted;

  const headers = [
    "Clinician",
    "Role",
    "Specialty",
    "Stage",
    "Readiness",
    "Packet %",
    "Packet complete",
    "Packet items",
    "Open gaps",
    "Major gaps",
    "Expired credentials",
    "Expiring credentials",
    "Blocked",
    "Summary",
  ];

  const body = visible.map(({ provider, result }) => [
    provider.full_name,
    provider.clinician_role ?? "",
    provider.specialty ?? "",
    STAGE_LABELS[provider.pipeline_stage] ?? provider.pipeline_stage,
    READINESS_META[result.tier].label,
    result.packetPercent,
    result.packetComplete,
    result.packetCountable,
    result.openGaps,
    result.majorGaps,
    result.expiredCredentials,
    result.expiringCredentials,
    result.blocked,
    result.summary,
  ]);

  // Prepend a UTF-8 BOM so Excel opens accented names correctly.
  const csv = "﻿" + toCsv(headers, body);

  const today = new Date().toISOString().slice(0, 10);
  const filename = `alignmd-placement-readiness${
    tierParam ? `-${tierParam.replace(/_/g, "-")}` : ""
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
