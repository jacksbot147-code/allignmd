"use client";

// AlignMD — guided clinician onboarding / profile-completion wizard.
//
// A clinician's profile is created and linked by staff (see the data model);
// this wizard walks the linked clinician through *completing* that profile in
// a few friendly steps, and ends with a live, educational W-2-vs-1099
// engagement recommendation computed from the compliance engine. On finish it
// posts every collected field to the real `updateMyProfile` server action
// (passed in as `saveAction`), so nothing here is a mock.

import { useMemo, useState } from "react";
import { PROVIDER_ROLES, PROVIDER_ROLE_LABELS, SPECIALTIES } from "@/lib/constants";
import { US_STATES, STATE_NAMES, type ClinicianRole } from "@/lib/compliance";
import { decideEngagement, engagementTone } from "@/lib/engagement";
import { isValidNpi } from "@/lib/validation";
import type { Provider } from "@/lib/types";

const badgeTone: Record<string, string> = {
  ok: "badge-ok",
  teal: "badge-teal",
  warn: "badge-warn",
  danger: "badge-danger",
  muted: "badge-muted",
};

interface Draft {
  clinician_role: string;
  specialty: string;
  subspecialty: string;
  years_experience: string;
  npi: string;
  languages: string;
  travel_radius_miles: string;
  telehealth_ok: boolean;
  available_start: string;
  /** Advisory only — drives the engagement preview, not persisted. */
  target_state: string;
}

const STEPS = [
  "Role",
  "About you",
  "Identity",
  "Preferences",
  "Engagement",
  "Review",
] as const;

export function OnboardingWizard({
  provider,
  saveAction,
}: {
  provider: Provider;
  saveAction: (fd: FormData) => void | Promise<void>;
}) {
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>({
    clinician_role: provider.clinician_role ?? "",
    specialty: provider.specialty ?? "",
    subspecialty: (provider as { subspecialty?: string | null }).subspecialty ?? "",
    years_experience:
      provider.years_experience != null ? String(provider.years_experience) : "",
    npi: provider.npi ?? "",
    languages: Array.isArray(provider.languages) ? provider.languages.join(", ") : "",
    travel_radius_miles:
      (provider as { travel_radius_miles?: number | null }).travel_radius_miles != null
        ? String((provider as { travel_radius_miles?: number | null }).travel_radius_miles)
        : "",
    telehealth_ok:
      Boolean((provider as { telehealth_ok?: boolean | null }).telehealth_ok),
    available_start: provider.available_start ?? "",
    target_state: "",
  });

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) =>
    setD((prev) => ({ ...prev, [k]: v }));

  const npiValid = d.npi === "" || isValidNpi(d.npi);
  const canAdvance = useMemo(() => {
    if (step === 0) return d.clinician_role !== "";
    if (step === 2) return npiValid;
    return true;
  }, [step, d.clinician_role, npiValid]);

  const engagement = useMemo(() => {
    if (!d.clinician_role || !d.target_state) return null;
    return decideEngagement(d.clinician_role as ClinicianRole, d.target_state);
  }, [d.clinician_role, d.target_state]);

  const pct = Math.round(((step + 1) / STEPS.length) * 100);

  return (
    <div className="card" style={{ maxWidth: 720, margin: "0 auto" }}>
      {/* Progress header */}
      <div style={{ marginBottom: 20 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 12,
            color: "var(--faint)",
            marginBottom: 8,
          }}
        >
          <span style={{ fontWeight: 700 }}>
            Step {step + 1} of {STEPS.length} · {STEPS[step]}
          </span>
          <span>{pct}% complete</span>
        </div>
        <div style={{ height: 6, background: "var(--line)", borderRadius: 999 }}>
          <div
            style={{
              width: `${pct}%`,
              height: "100%",
              borderRadius: 999,
              background: "linear-gradient(90deg, #13a294, var(--teal))",
              transition: "width .25s ease",
            }}
          />
        </div>
      </div>

      {/* Step body */}
      {step === 0 && (
        <div>
          <h3 style={{ marginTop: 0 }}>What&apos;s your clinical role?</h3>
          <p className="hint">This shapes your matches and how you&apos;re engaged.</p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
              gap: 10,
              marginTop: 14,
            }}
          >
            {PROVIDER_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => set("clinician_role", r)}
                className={`btn${d.clinician_role === r ? " btn-primary" : ""}`}
                style={{ padding: "16px 8px", flexDirection: "column", height: "auto" }}
              >
                <span style={{ fontWeight: 700, fontSize: 15 }}>{r}</span>
                <span style={{ fontSize: 11, opacity: 0.8 }}>
                  {PROVIDER_ROLE_LABELS[r]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 1 && (
        <div>
          <h3 style={{ marginTop: 0 }}>Tell us about your practice</h3>
          <div className="field">
            <label htmlFor="specialty">Primary specialty</label>
            <select
              id="specialty"
              className="input"
              value={d.specialty}
              onChange={(e) => set("specialty", e.target.value)}
            >
              <option value="">Select a specialty…</option>
              {SPECIALTIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="subspecialty">Subspecialty (optional)</label>
            <input
              id="subspecialty"
              className="input"
              value={d.subspecialty}
              onChange={(e) => set("subspecialty", e.target.value)}
              placeholder="e.g. Hospitalist, Critical Care"
            />
          </div>
          <div className="field">
            <label htmlFor="years">Years of experience</label>
            <input
              id="years"
              className="input"
              type="number"
              min={0}
              max={70}
              value={d.years_experience}
              onChange={(e) => set("years_experience", e.target.value)}
              placeholder="e.g. 8"
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div>
          <h3 style={{ marginTop: 0 }}>Your identity &amp; licensure</h3>
          <p className="hint">
            Your NPI links your profile to the national registry — credentialing
            can&apos;t move without it.
          </p>
          <div className="field">
            <label htmlFor="npi">NPI number</label>
            <input
              id="npi"
              className="input"
              value={d.npi}
              onChange={(e) => set("npi", e.target.value.replace(/\D/g, "").slice(0, 10))}
              placeholder="10-digit NPI"
              inputMode="numeric"
            />
            {d.npi !== "" && (
              <span
                className={`badge ${npiValid ? "badge-ok" : "badge-danger"}`}
                style={{ marginTop: 6, display: "inline-flex" }}
              >
                {npiValid ? "Valid NPI checksum" : "Invalid NPI — check the digits"}
              </span>
            )}
            <span className="hint">
              Saving checks the NPI against the public NPPES registry and the OIG exclusion list.
            </span>
          </div>
        </div>
      )}

      {step === 3 && (
        <div>
          <h3 style={{ marginTop: 0 }}>Availability &amp; preferences</h3>
          <div className="field">
            <label htmlFor="available">Available from</label>
            <input
              id="available"
              className="input"
              type="date"
              value={d.available_start}
              onChange={(e) => set("available_start", e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="travel">Travel radius (miles)</label>
            <input
              id="travel"
              className="input"
              type="number"
              min={0}
              max={5000}
              value={d.travel_radius_miles}
              onChange={(e) => set("travel_radius_miles", e.target.value)}
              placeholder="e.g. 250"
            />
          </div>
          <div className="field">
            <label htmlFor="languages">Languages (comma-separated)</label>
            <input
              id="languages"
              className="input"
              value={d.languages}
              onChange={(e) => set("languages", e.target.value)}
              placeholder="English, Spanish"
            />
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6 }}>
            <input
              type="checkbox"
              checked={d.telehealth_ok}
              onChange={(e) => set("telehealth_ok", e.target.checked)}
            />
            <span>I&apos;m open to telehealth engagements</span>
          </label>
        </div>
      )}

      {step === 4 && (
        <div>
          <h3 style={{ marginTop: 0 }}>How you&apos;d be engaged</h3>
          <p className="hint">
            Pick a state you&apos;d work in and we&apos;ll show whether the role
            is typically W-2 (via an employer of record) or 1099 there. Advisory
            only — final terms are confirmed with counsel.
          </p>
          <div className="field">
            <label htmlFor="target_state">Target state</label>
            <select
              id="target_state"
              className="input"
              value={d.target_state}
              onChange={(e) => set("target_state", e.target.value)}
            >
              <option value="">Select a state…</option>
              {US_STATES.map((s) => (
                <option key={s} value={s}>
                  {STATE_NAMES[s]}
                </option>
              ))}
            </select>
          </div>
          {engagement && (
            <div className="card" style={{ background: "var(--surface-2, #f7f9fb)" }}>
              <span className={`badge ${badgeTone[engagementTone(engagement.model)]}`}>
                {engagement.label}
              </span>
              <p style={{ marginTop: 10, marginBottom: 8 }}>{engagement.rationale}</p>
              {engagement.licensingNote && (
                <p className="hint" style={{ marginBottom: 8 }}>
                  Licensing: {engagement.licensingNote}
                </p>
              )}
              {engagement.cautions.length > 0 && (
                <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                  {engagement.cautions.map((c, i) => (
                    <li key={i} className="hint" style={{ marginBottom: 4 }}>
                      {c}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {step === 5 && (
        <div>
          <h3 style={{ marginTop: 0 }}>Review &amp; finish</h3>
          <p className="hint">Confirm your details — you can edit anything later from your profile.</p>
          <dl className="review-grid" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 16px", margin: "14px 0" }}>
            <dt style={{ color: "var(--faint)" }}>Role</dt>
            <dd style={{ margin: 0, fontWeight: 600 }}>{d.clinician_role || "—"}</dd>
            <dt style={{ color: "var(--faint)" }}>Specialty</dt>
            <dd style={{ margin: 0 }}>{d.specialty || "—"}{d.subspecialty ? ` · ${d.subspecialty}` : ""}</dd>
            <dt style={{ color: "var(--faint)" }}>Experience</dt>
            <dd style={{ margin: 0 }}>{d.years_experience ? `${d.years_experience} yrs` : "—"}</dd>
            <dt style={{ color: "var(--faint)" }}>NPI</dt>
            <dd style={{ margin: 0 }}>{d.npi || "—"}</dd>
            <dt style={{ color: "var(--faint)" }}>Available</dt>
            <dd style={{ margin: 0 }}>{d.available_start || "—"}</dd>
          </dl>

          <form action={saveAction}>
            <input type="hidden" name="full_name" value={provider.full_name ?? ""} />
            <input type="hidden" name="clinician_role" value={d.clinician_role} />
            <input type="hidden" name="specialty" value={d.specialty} />
            <input type="hidden" name="subspecialty" value={d.subspecialty} />
            <input type="hidden" name="years_experience" value={d.years_experience} />
            <input type="hidden" name="npi" value={d.npi} />
            <input type="hidden" name="languages" value={d.languages} />
            <input type="hidden" name="travel_radius_miles" value={d.travel_radius_miles} />
            {d.telehealth_ok && <input type="hidden" name="telehealth_ok" value="on" />}
            <input type="hidden" name="available_start" value={d.available_start} />
            <button type="submit" className="btn btn-primary btn-block">
              Save my profile &amp; finish
            </button>
          </form>
        </div>
      )}

      {/* Nav footer */}
      {step < 5 && (
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 24 }}>
          <button
            type="button"
            className="btn"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0}
            style={{ visibility: step === 0 ? "hidden" : "visible" }}
          >
            Back
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
            disabled={!canAdvance}
          >
            Continue
          </button>
        </div>
      )}
    </div>
  );
}
