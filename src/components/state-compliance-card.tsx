// AlignMD — compact per-state compliance card (launch readiness + key regimes)
// from src/lib/compliance.ts. Presentational, server-safe. Drop it anywhere a
// state is in context (a job's facility state, a provider's licensed state).

import Link from "next/link";
import {
  launchReadiness,
  getStateCompliance,
  type ReadinessLevel,
  type ClassificationTest,
  type CpomTier,
} from "@/lib/compliance";

const levelBadge: Record<ReadinessLevel, string> = {
  green: "badge-ok",
  yellow: "badge-warn",
  red: "badge-danger",
};
const levelLabel: Record<ReadinessLevel, string> = {
  green: "Ready",
  yellow: "Moderate",
  red: "Complex",
};
const classLabel: Record<ClassificationTest, string> = {
  strict_abc: "Strict ABC → W-2",
  modified_abc: "Modified ABC",
  common_law: "Common law → 1099 ok",
};
const cpomLabel: Record<CpomTier, string> = {
  strict: "Strict",
  moderate: "Moderate",
  permissive: "Permissive",
  unclear: "Unclear",
};

export function StateComplianceCard({ state }: { state?: string | null }) {
  if (!state) return null;
  const r = launchReadiness(state);
  const c = getStateCompliance(state);
  if (!r || !c) return null;

  const facts: [string, string][] = [
    ["Worker classification", classLabel[c.classification]],
    ["Corporate practice", cpomLabel[c.cpom]],
    ["Agency license", c.agencyLicense ? "Required" : "None"],
    ["Rate rule", c.rateRule === "none" ? "None" : c.rateRule],
  ];

  return (
    <div className="card" style={{ padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>
          Compliance · {c.name}
        </span>
        <span className={`badge ${levelBadge[r.level]}`}>
          {levelLabel[r.level]} · {r.score}
        </span>
      </div>

      <div style={{ marginTop: 10, display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 12px" }}>
        {facts.map(([k, v]) => (
          <div key={k}>
            <div className="muted" style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4 }}>
              {k}
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#334155" }}>{v}</div>
          </div>
        ))}
      </div>

      {r.flags.length > 0 && (
        <ul style={{ margin: "10px 0 0", padding: 0, listStyle: "none", display: "grid", gap: 4 }}>
          {r.flags.map((f, i) => (
            <li key={i} style={{ fontSize: 11, color: "#a16207" }}>
              • {f}
            </li>
          ))}
        </ul>
      )}

      <p className="muted" style={{ fontSize: 10, marginTop: 10 }}>
        Planning aid, not legal advice · <Link href="/compliance">full matrix →</Link>
      </p>
    </div>
  );
}
