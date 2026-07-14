// AlignMD — U.S. state regulatory compliance matrix.
//
// This module turns the regulatory research (see the project's
// `regulatory-report.md`) into product logic: for every U.S. state + D.C. it
// records the four regimes that gate a multi-state healthcare-workforce
// marketplace — licensure compacts, Corporate Practice of Medicine (CPOM),
// worker-classification test, healthcare-staffing-agency licensure, and
// rate-cap/reporting rules — plus helpers that rank the easiest states to enter
// and advise the W-2/1099 engagement model.
//
// IMPORTANT: informational only, NOT legal advice. State classifications are
// drawn from secondary sources that disagree at the margins and were not all
// verified against primary law. Confirm with healthcare + employment counsel
// before relying on any cell. Review the compact rosters against NCSBN / IMLCC
// at least annually. Last synthesized: 2026-07-11.

export type UsState =
  | "AL" | "AK" | "AZ" | "AR" | "CA" | "CO" | "CT" | "DE" | "DC" | "FL"
  | "GA" | "HI" | "ID" | "IL" | "IN" | "IA" | "KS" | "KY" | "LA" | "ME"
  | "MD" | "MA" | "MI" | "MN" | "MS" | "MO" | "MT" | "NE" | "NV" | "NH"
  | "NJ" | "NM" | "NY" | "NC" | "ND" | "OH" | "OK" | "OR" | "PA" | "RI"
  | "SC" | "SD" | "TN" | "TX" | "UT" | "VT" | "VA" | "WA" | "WV" | "WI" | "WY";

export type ClinicianRole = "MD" | "DO" | "NP" | "PA" | "CRNA" | "PT" | "OT" | "SLP";

/** Corporate Practice of Medicine strictness. */
export type CpomTier = "strict" | "moderate" | "permissive" | "unclear";
/** Worker-classification test a state applies. */
export type ClassificationTest = "strict_abc" | "modified_abc" | "common_law";
/** Fee-splitting stance toward percentage fees. */
export type FeeSplitStance = "strict" | "restricted" | "permitted_fmv" | "none";
/** Staffing-agency rate regulation. */
export type RateRule = "cap" | "reporting" | "proposed" | "authority" | "none";

export interface StateCompliance {
  state: UsState;
  name: string;
  /** Nurse Licensure Compact (RN/LPN) member. NOTE: does NOT grant NP/CRNA authority. */
  nlc: boolean;
  /** Interstate Medical Licensure Compact (MD/DO) member. */
  imlc: boolean;
  /** PT Compact member (operational). */
  ptCompact: boolean;
  /** OT Compact issuing (operational as of May 2026). */
  otCompact: boolean;
  cpom: CpomTier;
  classification: ClassificationTest;
  feeSplit: FeeSplitStance;
  /** Healthcare / nurse staffing-agency licensure or registration required. */
  agencyLicense: boolean;
  rateRule: RateRule;
}

// The APRN Compact (NP/CRNA) and PA Licensure Compact are ENACTED in several
// states but NOT yet operational (issuing privileges). Until they are, NPs,
// CRNAs and PAs must license state-by-state. Verify status before launch.
export const APRN_COMPACT_OPERATIONAL = false;
export const PA_COMPACT_OPERATIONAL = false;

export const STATE_NAMES: Record<UsState, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

export const US_STATES = Object.keys(STATE_NAMES) as UsState[];

const set = (...s: UsState[]) => new Set<UsState>(s);

// ── Licensure compacts (curated May–Jul 2026; verify against NCSBN/IMLCC) ────
const NLC = set("AL","AZ","AR","CO","CT","DE","FL","GA","ID","IN","IA","KS",
  "KY","LA","ME","MD","MS","MO","MT","NE","NH","NJ","NM","NC","ND","OH","OK",
  "PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY");
const IMLC = set("AL","AZ","CO","DC","GA","IL","IA","ID","KS","KY","ME","MD",
  "MI","MN","MS","MT","NE","NV","NH","NJ","NM","ND","OH","OK","PA","SC","SD",
  "TN","UT","VT","VA","WA","WV","WI","WY");
const PT = set("AZ","AR","CO","DE","FL","GA","IA","KS","KY","LA","ME","MD",
  "MS","MO","MT","NE","NH","NJ","NC","ND","OH","OK","OR","PA","SC","SD","TN",
  "TX","UT","VA","WA","WV","WI","WY");
const OT = set("IN","OH","MD","MN","TN","VA","WV","WI");

// ── CPOM strictness ─────────────────────────────────────────────────────────
const CPOM_STRICT = set("AR","CA","CO","CT","IA","IL","IN","KS","KY","MA","MD",
  "MI","MN","MO","NC","ND","NJ","NV","NY","OH","OK","OR","PA","RI","SC","SD",
  "TN","TX","VT","WA","WV","WI");
const CPOM_MODERATE = set("AZ","DC","GA","HI","LA","MS","MT");
const CPOM_PERMISSIVE = set("AL","FL","NE","VA");
// remaining → "unclear": AK, DE, ID, ME, NH, NM, UT, WY

// ── Worker-classification test ──────────────────────────────────────────────
const ABC_STRICT = set("AK","AR","CA","CT","DE","GA","HI","IL","IN","KS","LA",
  "MA","MD","ME","NE","NH","NJ","NM","NV","OH","OR","RI","TN","UT","VT","WA","WV");
const ABC_MODIFIED = set("CO","ID","MT","OK","PA","VA","WI","WY");
// remaining → "common_law": AL, AZ, DC, FL, IA, KY, MI, MN, MS, MO, NC, ND, NY, SC, SD, TX

// ── Fee-splitting ───────────────────────────────────────────────────────────
const FEESPLIT_STRICT = set("NY","FL","TN","NC");
const FEESPLIT_PERMITTED = set("CA","IL");
const FEESPLIT_NONE = set("AK","AR","CT","IN","IA","LA","ME","MA","MS","MO",
  "NH","NJ","ND","OR","PA","SC","WY");
// remaining → "restricted"

// ── Staffing-agency licensure required ──────────────────────────────────────
const AGENCY_LICENSE = set("CT","DC","FL","IL","IN","IA","KY","LA","ME","MD",
  "MA","MN","NV","NH","NJ","NY","NC","PA","RI","TN","TX","WA");

// ── Rate rules ──────────────────────────────────────────────────────────────
const RATE_CAP = set("MA","MN");
const RATE_REPORTING = set("IL","IA","CT","NY");
const RATE_PROPOSED = set("OH","PA");
const RATE_AUTHORITY = set("OR");

function cpomOf(s: UsState): CpomTier {
  if (CPOM_STRICT.has(s)) return "strict";
  if (CPOM_MODERATE.has(s)) return "moderate";
  if (CPOM_PERMISSIVE.has(s)) return "permissive";
  return "unclear";
}
function classificationOf(s: UsState): ClassificationTest {
  if (ABC_STRICT.has(s)) return "strict_abc";
  if (ABC_MODIFIED.has(s)) return "modified_abc";
  return "common_law";
}
function feeSplitOf(s: UsState): FeeSplitStance {
  if (FEESPLIT_STRICT.has(s)) return "strict";
  if (FEESPLIT_PERMITTED.has(s)) return "permitted_fmv";
  if (FEESPLIT_NONE.has(s)) return "none";
  return "restricted";
}
function rateOf(s: UsState): RateRule {
  if (RATE_CAP.has(s)) return "cap";
  if (RATE_REPORTING.has(s)) return "reporting";
  if (RATE_PROPOSED.has(s)) return "proposed";
  if (RATE_AUTHORITY.has(s)) return "authority";
  return "none";
}

export const STATE_COMPLIANCE: Record<UsState, StateCompliance> = US_STATES.reduce(
  (acc, s) => {
    acc[s] = {
      state: s,
      name: STATE_NAMES[s],
      nlc: NLC.has(s),
      imlc: IMLC.has(s),
      ptCompact: PT.has(s),
      otCompact: OT.has(s),
      cpom: cpomOf(s),
      classification: classificationOf(s),
      feeSplit: feeSplitOf(s),
      agencyLicense: AGENCY_LICENSE.has(s),
      rateRule: rateOf(s),
    };
    return acc;
  },
  {} as Record<UsState, StateCompliance>,
);

export function getStateCompliance(state: string): StateCompliance | null {
  const s = state.toUpperCase() as UsState;
  return STATE_COMPLIANCE[s] ?? null;
}

// ── Compact pathway per clinician role ──────────────────────────────────────
export interface RoleCompactStatus {
  mechanism: string;
  /** True when a multistate pathway is actually operational for this role/state today. */
  operational: boolean;
  memberInState: boolean;
  note: string;
}

export function roleCompactStatus(role: ClinicianRole, state: string): RoleCompactStatus {
  const c = getStateCompliance(state);
  const member = (has: boolean) => !!c && has;
  switch (role) {
    case "MD":
    case "DO":
      return {
        mechanism: "IMLC",
        operational: true,
        memberInState: member(c?.imlc ?? false),
        note: "IMLC expedites physician licensure but still issues a separate per-state license; clean record required.",
      };
    case "NP":
    case "CRNA":
      return {
        mechanism: "APRN Compact",
        operational: APRN_COMPACT_OPERATIONAL,
        memberInState: false,
        note: "APRN Compact is not yet operational; the Nurse Licensure Compact does NOT grant advanced-practice authority. License state-by-state today.",
      };
    case "PA":
      return {
        mechanism: "PA Licensure Compact",
        operational: PA_COMPACT_OPERATIONAL,
        memberInState: false,
        note: "PA Compact is enacted in several states but not yet issuing privileges (targeted ~2027). License state-by-state today.",
      };
    case "PT":
      return {
        mechanism: "PT Compact",
        operational: true,
        memberInState: member(c?.ptCompact ?? false),
        note: "PT Compact is mature and issuing in member states.",
      };
    case "OT":
      return {
        mechanism: "OT Compact",
        operational: true,
        memberInState: member(c?.otCompact ?? false),
        note: "OT Compact began issuing May 2026 in a small set of states.",
      };
    case "SLP":
      return {
        mechanism: "ASLP-IC",
        operational: true,
        memberInState: false,
        note: "Audiology & SLP Interstate Compact is early-operational in only a few states; verify membership.",
      };
    default:
      return { mechanism: "none", operational: false, memberInState: false, note: "No compact pathway." };
  }
}

// ── Launch-state readiness ──────────────────────────────────────────────────
export type ReadinessLevel = "green" | "yellow" | "red";

export interface LaunchReadiness {
  state: UsState;
  name: string;
  score: number; // 0–100, higher = easier to enter
  level: ReadinessLevel;
  flags: string[]; // binding constraints to plan for
}

export function launchReadiness(state: string): LaunchReadiness | null {
  const c = getStateCompliance(state);
  if (!c) return null;
  const flags: string[] = [];
  let score = 0;

  // Worker classification (drives W-2/1099 feasibility)
  score += c.classification === "common_law" ? 30 : c.classification === "modified_abc" ? 18 : 5;
  if (c.classification === "strict_abc") flags.push("Strict ABC test — APPs/therapists must be W-2/EOR.");

  // CPOM
  score += c.cpom === "permissive" ? 25 : c.cpom === "unclear" ? 18 : c.cpom === "moderate" ? 14 : 3;
  if (c.cpom === "strict") flags.push("Strict corporate-practice-of-medicine — use flat fees / friendly-PC structure.");

  // Agency licensure
  score += c.agencyLicense ? 3 : 15;
  if (c.agencyLicense) flags.push("Healthcare staffing-agency licensure/registration required before operating.");

  // Rate rules
  score += c.rateRule === "none" ? 10 : c.rateRule === "proposed" ? 7 : c.rateRule === "authority" ? 5 : c.rateRule === "reporting" ? 4 : 0;
  if (c.rateRule === "cap") flags.push("Statutory rate cap on staffing charges.");
  if (c.rateRule === "reporting") flags.push("Fee/cost reporting required.");

  // Compacts (physician + nurse breadth)
  const compactPoints = (c.imlc ? 1 : 0) + (c.nlc ? 1 : 0);
  score += compactPoints === 2 ? 20 : compactPoints === 1 ? 12 : 4;

  if (c.feeSplit === "strict") flags.push("Strict fee-splitting law — avoid percentage-of-revenue fees.");

  const level: ReadinessLevel = score >= 72 ? "green" : score >= 50 ? "yellow" : "red";
  return { state: c.state, name: c.name, score, level, flags };
}

/** Every state ranked easiest → hardest to enter. */
export function rankLaunchStates(): LaunchReadiness[] {
  return US_STATES
    .map((s) => launchReadiness(s)!)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
