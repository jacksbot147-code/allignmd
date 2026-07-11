// AlignMD — credential-verification-monitoring CSV export.
//
// Streams the verification monitor (every credential's primary-source
// verification currency) as a downloadable CSV — the audit trail auditors and
// facilities ask for: when each credential was verified, by what source, and
// whether it is due for re-verification. Mirrors the /monitoring page exactly:
//   - same query (provider_credentials joined to the owning provider),
//   - same derived status (verificationStatus, reused verbatim),
//   - same `?view=review` scoping (only unverified / due / overdue rows).
//
// Read-only and additive — it sends nothing and writes nothing. This is the
// fourth tracker to get the export pattern, after /credentials, /readiness and
// /worklist, and reuses src/lib/csv.ts unchanged.
//
// Auth: staff only, same posture as /api/credentials/export. The export carries
// clinician PII (names, verification detail), so it is never exposed to the
// clinician or facility portals.

import { NextResponse } from "next/server";
import { getAppUser, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CREDENTIAL_LABELS } from "@/lib/constants";
import type { CredentialType } from "@/lib/types";
import {
  verificationStatus,
  needsReview,
  monitorRank,
  daysSince,
  daysUntilReverify,
  reverifyIntervalDays,
  MONITOR_STATUS_META,
} from "@/lib/credential-monitoring";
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

  const reviewOnly =
    new URL(request.url).searchParams.get("view") === "review";

  const supabase = createClient();
  const { data, error } = await supabase
    .from("provider_credentials")
    .select("*, provider:providers(id, full_name)")
    .order("verified_at", { ascending: true, nullsFirst: true });

  if (error) {
    return NextResponse.json(
      { ok: false, error: "Could not load credentials" },
      { status: 500 },
    );
  }

  const scored = (data ?? [])
    .map((c: any) => ({ c, status: verificationStatus(c) }))
    .sort((a, b) => {
      const r = monitorRank(a.status) - monitorRank(b.status);
      if (r !== 0) return r;
      const av = a.c.verified_at ? new Date(a.c.verified_at).getTime() : 0;
      const bv = b.c.verified_at ? new Date(b.c.verified_at).getTime() : 0;
      return av - bv;
    });

  const rows = reviewOnly
    ? scored.filter((s) => needsReview(s.status))
    : scored;

  const headers = [
    "Provider",
    "Credential",
    "State",
    "Compact",
    "Verified",
    "Verified on",
    "Verification age (days)",
    "Source",
    "Re-verify interval (days)",
    "Days to re-verify",
    "Status",
  ];

  const body = rows.map(({ c, status }) => {
    const age = daysSince(c.verified_at);
    const remaining = daysUntilReverify(c);
    return [
      c.provider?.full_name ?? "—",
      CREDENTIAL_LABELS[c.type as CredentialType] ?? c.type,
      c.state ?? "",
      Boolean(c.is_compact),
      Boolean(c.verified),
      c.verified_at ? String(c.verified_at).slice(0, 10) : "",
      age != null ? age : "",
      c.verification_source ?? "",
      reverifyIntervalDays(c),
      remaining != null ? remaining : "",
      MONITOR_STATUS_META[status].label,
    ];
  });

  // Prepend a UTF-8 BOM so Excel opens accented names correctly.
  const csv = "﻿" + toCsv(headers, body);

  const today = new Date().toISOString().slice(0, 10);
  const filename = `alignmd-verification-monitor${
    reviewOnly ? "-needs-review" : ""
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
