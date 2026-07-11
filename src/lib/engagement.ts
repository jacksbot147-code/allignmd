// AlignMD — worker-classification / engagement-model engine.
//
// Decides how a clinician should be engaged for an assignment — W-2 (via an
// employer-of-record) vs 1099 independent contractor — by clinician role and
// the state of the assignment, using the state classification test in
// src/lib/compliance.ts. This is the "dual model" the regulatory research
// recommends:
//   • Physicians (MD/DO): 1099 locum is more defensible (own malpractice,
//     independent, multiple clients) and they are commonly exempt from strict
//     ABC tests (e.g., California AB5 exempts physicians).
//   • NP / PA / CRNA / PT / OT / SLP: in strict-ABC states a staffing
//     marketplace fails Prong B ("outside the usual business"), so these roles
//     default to W-2/EOR; 1099 is defensible only in common-law states.
//
// INFORMATIONAL ONLY, NOT LEGAL ADVICE. The federal DOL contractor rule is in
// flux (a Feb 2026 NPRM would rescind the 2024 rule and reinstate an
// economic-reality test) — verify current federal + state law with employment
// counsel before classifying anyone.

import {
  getStateCompliance,
  roleCompactStatus,
  type ClinicianRole,
  type ClassificationTest,
} from "./compliance";

export const DOL_RULE_IN_FLUX = true;

export type EngagementModel = "w2_eor" | "ten99_ok" | "either";

export interface EngagementDecision {
  role: ClinicianRole;
  state: string;
  model: EngagementModel;
  label: string;
  classificationTest: ClassificationTest | null;
  /** Plain-English basis for the decision. */
  rationale: string;
  /** Things to verify / watch before relying on this. */
  cautions: string[];
  /** Licensing pathway note for this role/state (from the compact matrix). */
  licensingNote: string;
}

const PHYSICIAN: ReadonlyArray<ClinicianRole> = ["MD", "DO"];
const isPhysician = (r: ClinicianRole) => PHYSICIAN.includes(r);

const MODEL_LABEL: Record<EngagementModel, string> = {
  w2_eor: "W-2 (employer of record)",
  ten99_ok: "1099 contractor eligible",
  either: "Either — confirm per state",
};

export function decideEngagement(role: ClinicianRole, state: string): EngagementDecision {
  const c = getStateCompliance(state);
  const test = c?.classification ?? null;
  const cautions: string[] = [];
  if (DOL_RULE_IN_FLUX) {
    cautions.push("Federal DOL contractor rule is in flux (2026) — confirm current federal test.");
  }
  const licensingNote = roleCompactStatus(role, state).note;

  let model: EngagementModel;
  let rationale: string;

  if (!test) {
    model = "either";
    rationale = "Unknown state — cannot determine the classification test; confirm before engaging.";
  } else if (isPhysician(role)) {
    if (test === "strict_abc") {
      model = "either";
      rationale =
        "Physicians are commonly exempt from strict ABC tests (e.g., CA AB5 exempts physicians, reverting to the Borello control test), so a genuinely independent 1099 locum is often defensible — but this state applies a strict ABC test, so confirm the physician exemption here.";
      cautions.push("Verify this state's physician exemption from the ABC test.");
    } else {
      model = "ten99_ok";
      rationale =
        test === "modified_abc"
          ? "Modified ABC state; physicians engaging as genuinely independent locums (own malpractice, multiple clients, schedule control) are defensible as 1099."
          : "Common-law / right-to-control state — an independent 1099 locum physician is the classic, defensible model.";
    }
  } else {
    // NP / PA / CRNA / PT / OT / SLP
    if (test === "strict_abc") {
      model = "w2_eor";
      rationale =
        "Strict ABC test: a staffing marketplace supplying this role fails Prong B ('outside the usual business'), so the clinician must be engaged as W-2 (via an employer of record).";
    } else if (test === "modified_abc") {
      model = "w2_eor";
      rationale =
        "Modified ABC state: Prong-B-equivalent concerns remain for a staffing marketplace, so default this role to W-2/EOR.";
      cautions.push("1099 is higher-risk here; only with demonstrable independence and counsel sign-off.");
    } else {
      model = "ten99_ok";
      rationale =
        "Common-law / right-to-control state: 1099 contracting is defensible for this role with proper independence (own malpractice, multiple clients, control over schedule).";
    }
  }

  return {
    role,
    state: (c?.state ?? state.toUpperCase()),
    model,
    label: MODEL_LABEL[model],
    classificationTest: test,
    rationale,
    cautions,
    licensingNote,
  };
}

/** Quick badge tone for the decision, matching the app's tone vocabulary. */
export function engagementTone(model: EngagementModel): "ok" | "teal" | "warn" {
  return model === "ten99_ok" ? "ok" : model === "either" ? "teal" : "warn";
}
