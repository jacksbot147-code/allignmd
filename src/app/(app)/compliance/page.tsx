import type { Metadata } from "next";
import {
  rankLaunchStates,
  STATE_COMPLIANCE,
  US_STATES,
  type ClassificationTest,
  type CpomTier,
  type RateRule,
  type ReadinessLevel,
} from "@/lib/compliance";

export const metadata: Metadata = { title: "Launch & compliance" };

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
  strict_abc: "Strict ABC",
  modified_abc: "Modified ABC",
  common_law: "Common law",
};
const classBadge: Record<ClassificationTest, string> = {
  strict_abc: "badge-danger",
  modified_abc: "badge-warn",
  common_law: "badge-ok",
};

const cpomLabel: Record<CpomTier, string> = {
  strict: "Strict",
  moderate: "Moderate",
  permissive: "Permissive",
  unclear: "Unclear",
};
const cpomBadge: Record<CpomTier, string> = {
  strict: "badge-danger",
  moderate: "badge-warn",
  permissive: "badge-ok",
  unclear: "badge-muted",
};

const rateLabel: Record<RateRule, string> = {
  cap: "Rate cap",
  reporting: "Reporting",
  proposed: "Proposed",
  authority: "May set",
  none: "None",
};

export default function CompliancePage() {
  const ranked = rankLaunchStates();
  const counts = ranked.reduce(
    (a, r) => ((a[r.level] += 1), a),
    { green: 0, yellow: 0, red: 0 } as Record<ReadinessLevel, number>,
  );

  const kpis: { label: string; value: number; tone: string }[] = [
    { label: "Ready to enter", value: counts.green, tone: "var(--ok)" },
    { label: "Moderate lift", value: counts.yellow, tone: "var(--warn)" },
    { label: "Complex", value: counts.red, tone: "var(--danger)" },
    { label: "Jurisdictions", value: ranked.length, tone: "var(--ink)" },
  ];

  // Matrix rows sorted alphabetically by state name.
  const matrix = [...US_STATES]
    .map((s) => STATE_COMPLIANCE[s])
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Launch &amp; compliance</h2>
          <p>
            Every U.S. state + D.C. scored for ease of entry from the four regimes that
            gate a nationwide staffing marketplace — worker classification, corporate
            practice of medicine, staffing-agency licensure, and rate rules. Ranking is a
            planning aid, <strong>not legal advice</strong>; confirm with counsel (source:
            the AlignMD regulatory report).
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        {kpis.map((k) => (
          <div className="kpi" key={k.label}>
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-value" style={{ color: k.tone }}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Launch-readiness ranking */}
      <div className="card" style={{ marginTop: 16 }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 40 }}>#</th>
                <th>State</th>
                <th style={{ width: 70 }}>Score</th>
                <th style={{ width: 110 }}>Status</th>
                <th>Key constraints to plan for</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((r, i) => (
                <tr key={r.state}>
                  <td className="muted tabular">{i + 1}</td>
                  <td style={{ fontWeight: 600 }}>
                    {r.name} <span className="muted">· {r.state}</span>
                  </td>
                  <td className="tabular">{r.score}</td>
                  <td>
                    <span className={`badge ${levelBadge[r.level]}`}>
                      {levelLabel[r.level]}
                    </span>
                  </td>
                  <td className="muted" style={{ fontSize: 12 }}>
                    {r.flags.length ? r.flags.join(" ") : "No major barriers flagged."}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* State compliance matrix */}
      <h3 style={{ margin: "22px 0 8px", fontSize: 15 }}>State compliance matrix</h3>
      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>State</th>
                <th>Worker classification</th>
                <th>Corporate practice (CPOM)</th>
                <th>Agency license</th>
                <th>Rate rule</th>
                <th>IMLC</th>
                <th>NLC</th>
                <th>PT</th>
              </tr>
            </thead>
            <tbody>
              {matrix.map((c) => (
                <tr key={c.state}>
                  <td style={{ fontWeight: 600 }}>
                    {c.name} <span className="muted">· {c.state}</span>
                  </td>
                  <td>
                    <span className={`badge ${classBadge[c.classification]}`}>
                      {classLabel[c.classification]}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${cpomBadge[c.cpom]}`}>{cpomLabel[c.cpom]}</span>
                  </td>
                  <td>
                    <span className={`badge ${c.agencyLicense ? "badge-warn" : "badge-ok"}`}>
                      {c.agencyLicense ? "Required" : "None"}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        c.rateRule === "cap"
                          ? "badge-danger"
                          : c.rateRule === "none"
                            ? "badge-ok"
                            : "badge-warn"
                      }`}
                    >
                      {rateLabel[c.rateRule]}
                    </span>
                  </td>
                  <td className="muted">{c.imlc ? "✓" : "—"}</td>
                  <td className="muted">{c.nlc ? "✓" : "—"}</td>
                  <td className="muted">{c.ptCompact ? "✓" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
        Compacts: IMLC (physicians), NLC (RN/LPN — does <em>not</em> convey NP/CRNA authority),
        PT Compact. The APRN and PA compacts are enacted in several states but not yet
        operational, so NPs, CRNAs and PAs license state-by-state today.
      </p>
    </>
  );
}
