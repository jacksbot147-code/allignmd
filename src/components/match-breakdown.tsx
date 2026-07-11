// AlignMD — explainable match breakdown.
//
// Renders a MatchResult (from src/lib/match.ts) as a compact, self-explaining
// panel: the score, the tier, the per-factor weighted bars (the `components`
// exposed by scoreMatch), and the plain-English reasons. Presentational and
// server-safe (no client JS); uses inline styles + the app's badge classes so
// it drops into any surface without depending on the design-token refactor.

import { TIER_META, type MatchResult } from "@/lib/match";

const BAR: Record<string, string> = {
  ok: "#0d9488",
  warn: "#d97706",
  danger: "#dc2626",
};
const BADGE: Record<string, string> = {
  ok: "badge-ok",
  teal: "badge-teal",
  warn: "badge-warn",
  danger: "badge-danger",
};

export function MatchBreakdown({
  match,
  title = "Why this match",
}: {
  match: MatchResult;
  title?: string;
}) {
  const tier = TIER_META[match.tier];
  return (
    <div className="card" style={{ padding: 16 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>{title}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>
            {match.score}
            <span style={{ fontSize: 12, fontWeight: 600, color: "#94a3b8" }}>/100</span>
          </span>
          <span className={`badge ${BADGE[tier.tone] ?? "badge-muted"}`}>{tier.label}</span>
        </div>
      </div>

      <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
        {match.components.map((c) => (
          <div key={c.key}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
              <span style={{ fontWeight: 600, color: "#334155" }}>{c.label}</span>
              <span className="muted" style={{ fontVariantNumeric: "tabular-nums" }}>
                {c.points}/{c.weight}
              </span>
            </div>
            <div
              style={{
                height: 6,
                borderRadius: 999,
                background: "#e2e8f0",
                overflow: "hidden",
                marginTop: 4,
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${Math.round(c.ratio * 100)}%`,
                  background: BAR[c.tone] ?? "#0d9488",
                  borderRadius: 999,
                }}
              />
            </div>
          </div>
        ))}
      </div>

      {match.reasons.length > 0 && (
        <ul
          style={{
            margin: "12px 0 0",
            padding: 0,
            listStyle: "none",
            display: "grid",
            gap: 6,
          }}
        >
          {match.reasons.map((r, i) => (
            <li
              key={i}
              style={{
                fontSize: 12,
                color: r.ok ? "#0f766e" : r.severity === "major" ? "#b91c1c" : "#a16207",
              }}
            >
              {r.ok ? "✓ " : "• "}
              {r.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
