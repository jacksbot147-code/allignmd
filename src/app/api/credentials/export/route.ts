// AlignMD — credential-compliance CSV export.
//
// Streams the credential tracker (every license + certification across the CRM,
// ranked by how soon it expires) as a downloadable CSV so an operator can hand
// an audit-ready, exportable compliance report to a facility, an auditor, or a
// spreadsheet. This mirrors the /credentials page exactly:
//   - same query (provider_credentials joined to the owning provider),
//   - same ordering (soonest-expiring first),
//   - same `?view=risk` scoping (only expired / expiring-within-90-days rows).
//
// It is read-only and additive — it sends nothing and writes nothing. The
// derived columns (expiry status, days-to-expiry) reuse src/lib/credentials.ts
// verbatim, so the export and the on-screen tracker can never drift.
//
// Auth: staff only. A signed-in CRM-staff user is required; everyone else gets
// a 401. The export carries clinician PII (names, license numbers), so this is
// deliberately not exposed to the clinician or facility portals.

import { NextResponse } from "next/server";
import { getAppUser, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CREDENTIAL_LABELS } from "@/lib/constants";
import {
  expiryStatus,
  daysUntil,
  needsAttention,
  EXPIRY_META,
} from "@/lib/credentials";
import type { CredentialType } from "@/lib/types";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  // ── Staff-only gate (same posture as /api/jobs/refresh). ──────────────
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

  const riskOnly = new URL(request.url).searchParams.get("view") === "risk";

  const supabase = createClient();
  const { data, error } = await supabase
    .from("provider_credentials")
    .select("*, provider:providers(id, full_name)")
    .order("expires_on", { ascending: true, nullsFirst: false });

  if (error) {
    return NextResponse.json(
      { ok: false, error: "Could not load credentials" },
      { status: 500 },
    );
  }

  const all = (data ?? []) as any[];
  const rows = riskOnly ? all.filter((c) => needsAttention(c.expires_on)) : all;

  const headers = [
    "Provider",
    "Credential",
    "State",
    "Compact",
    "Number",
    "Issued",
    "Expires",
    "Days to expiry",
    "Status",
    "Verified",
  ];

  const body = rows.map((c) => {
    const days = daysUntil(c.expires_on);
    return [
      c.provider?.full_name ?? "—",
      CREDENTIAL_LABELS[c.type as CredentialType] ?? c.type,
      c.state ?? "",
      Boolean(c.is_compact),
      c.number ?? "",
      c.issued_on ?? "",
      c.expires_on ?? "",
      days != null ? days : "",
      EXPIRY_META[expiryStatus(c.expires_on)].label,
      Boolean(c.verified),
    ];
  });

  // Prepend a UTF-8 BOM so Excel opens accented names correctly.
  const csv = "﻿" + toCsv(headers, body);

  const today = new Date().toISOString().slice(0, 10);
  const filename = `alignmd-credentials${riskOnly ? "-at-risk" : ""}-${today}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
