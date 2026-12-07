import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/brand";
import {
  IconShield,
  IconCredentials,
  IconActivity,
  IconCheck,
  IconArrowRight,
} from "@/components/icons";
import { getAppUser, isStaff } from "@/lib/auth";
import { homePathForRole } from "@/lib/constants";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: "AlignMD — Match clinicians to facility jobs by credentials",
  },
  description:
    "AlignMD is a two-sided healthcare staffing platform. Clinicians and facilities get a rule-based match score across licensure, specialty, certifications, experience, and location.",
  openGraph: {
    title: "AlignMD — Match clinicians to facility jobs by credentials",
    description:
      "A credential-aware match for clinicians and healthcare facilities. The score is rule-based and explainable — licensure, specialty, certifications, experience, and location.",
  },
};

const PATHS = [
  {
    id: "clinicians",
    audience: "clinician" as const,
    tag: "For clinicians",
    title: "One credential profile",
    lede: "NP, PA, MD, DO, CRNA, PT, OT, and SLP.",
    points: [
      "State licenses, DEA, board certifications, and life-support certs are structured fields",
      "Compact licenses count in every member state of that compact",
      "Expiry alerts fire automatically at 30, 60, and 90 days",
    ],
    cta: "Get started as a clinician",
  },
  {
    id: "facilities",
    audience: "facility" as const,
    tag: "For facilities",
    title: "Candidates scored against the job",
    lede: "Inpatient, clinic, OR, emergency, urgent care, and telehealth.",
    points: [
      "A job states the specialty, license states, required certs, and experience",
      "Every clinician gets an explainable 0–100 score, with gaps flagged",
      "Sensitive-record changes are written to an audit log from day one",
    ],
    cta: "Get started as a facility",
  },
];

const WHY = [
  {
    label: "How a match is chosen",
    agency: "A recruiter compares notes, inboxes, and memory.",
    align: "A rule-based score across licensure, specialty, certifications, experience, and location.",
  },
  {
    label: "Where credentials live",
    agency: "PDFs, spreadsheets, and free-text notes.",
    align: "Structured fields — state license, DEA, board certification, and life-support certs.",
  },
  {
    label: "Before a license expires",
    agency: "Someone has to notice in time.",
    align: "Automatic alerts at 30, 60, and 90 days, so a placement does not quietly lapse.",
  },
];

const STEPS = [
  {
    n: "1",
    t: "Put credentials on the record",
    d: "Licenses, certifications, specialty, and experience are saved as data the matcher can read.",
  },
  {
    n: "2",
    t: "Write what the job requires",
    d: "The facility sets specialty, license states, required certifications, and minimum experience.",
  },
  {
    n: "3",
    t: "Read the score",
    d: "Every pair is scored from 0 to 100. What helped and what is missing is written out. Gaps are flagged, not hidden.",
  },
];

function Arrow() {
  return <IconArrowRight width={16} height={16} aria-hidden="true" />;
}

export default async function LandingPage() {
  // Skip the auth client entirely when this environment has no Supabase
  // config — the public page must paint without a doomed network call.
  // When config exists, a failure still falls back to the anonymous view.
  let user: Awaited<ReturnType<typeof getAppUser>> = null;
  const authConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  if (authConfigured) {
    try {
      user = await getAppUser();
    } catch {
      user = null;
    }
  }

  const home = user ? homePathForRole(user.role) : "/login?mode=signup";
  const homeLabel = user
    ? isStaff(user.role)
      ? "Open dashboard"
      : "Open portal"
    : "Get started";

  const hrefFor = (audience?: "clinician" | "facility") => {
    if (user) return home;
    if (!audience) return "/login?mode=signup";
    return `/login?mode=signup&audience=${audience}`;
  };

  return (
    <div className="lp">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="lp-nav-wrap">
        <header>
          <nav className="lp-nav" aria-label="Primary">
            <Link href="/" aria-label="AlignMD home">
              <Wordmark size={26} />
            </Link>
            <div className="lp-nav-links">
              <a href="#clinicians" className="hide-sm">
                Clinicians
              </a>
              <a href="#facilities" className="hide-sm">
                Facilities
              </a>
              <a href="#how" className="hide-sm">
                How it works
              </a>
              {user ? (
                <Link href={home} className="btn btn-primary btn-sm">
                  {homeLabel}
                </Link>
              ) : (
                <>
                  <Link href="/login">Sign in</Link>
                  <Link href={hrefFor()} className="btn btn-primary btn-sm">
                    Get started
                  </Link>
                </>
              )}
            </div>
          </nav>
        </header>
      </div>

      <main id="main">
        <section className="lp-hero" aria-labelledby="hero-title">
          <div className="lp-hero-inner">
            <div className="lp-hero-copy">
              <p className="pill-note">
                <IconShield width={12} height={12} aria-hidden="true" />
                For clinicians and healthcare facilities
              </p>
              <h1 id="hero-title">
                Match clinicians to facility jobs{" "}
                <span className="accent">by credentials.</span>
              </h1>
              <p className="sub">
                AlignMD scores every clinician–job pair from the license, the
                specialty, and the certs — not from a recruiter’s inbox.
              </p>
              <div className="cta-row">
                <Link href={hrefFor()} className="btn btn-primary btn-lg">
                  {homeLabel} <Arrow />
                </Link>
              </div>
              <p className="lp-hero-next">
                {user ? (
                  <Link href={home}>Continue to your workspace</Link>
                ) : (
                  <>
                    <Link href={hrefFor("clinician")}>I’m a clinician</Link>
                    <Link href={hrefFor("facility")}>I’m a facility</Link>
                  </>
                )}
              </p>
            </div>

            <aside
              className="lp-hero-visual"
              aria-label="Example match score. Illustrative only — not a live placement."
            >
              <div className="match-card">
                <div className="match-card-head">
                  <div>
                    <div className="eyebrow">Example score</div>
                    <div className="match-card-title">Hospitalist role</div>
                  </div>
                  <div className="match-score-ring" aria-hidden="true">
                    <span>80</span>
                  </div>
                </div>
                <div className="match-row">
                  <div className="mr-ico">
                    <IconCredentials width={16} height={16} />
                  </div>
                  <div className="mr-text">
                    <b>Licensure</b>
                    <span>Active license in the job’s state</span>
                  </div>
                  <span className="badge badge-ok">
                    <span className="dot" /> Pass
                  </span>
                </div>
                <div className="match-row">
                  <div className="mr-ico">
                    <IconActivity width={16} height={16} />
                  </div>
                  <div className="mr-text">
                    <b>Specialty</b>
                    <span>Specialty matches the job</span>
                  </div>
                  <span className="badge badge-ok">
                    <span className="dot" /> Strong
                  </span>
                </div>
                <div className="match-row">
                  <div className="mr-ico">
                    <IconShield width={16} height={16} />
                  </div>
                  <div className="mr-text">
                    <b>Certifications</b>
                    <span>A required cert is missing</span>
                  </div>
                  <span className="badge badge-warn">
                    <span className="dot" /> Review
                  </span>
                </div>
              </div>
            </aside>
          </div>
        </section>

        <section className="lp-section alt" aria-labelledby="paths-title">
          <div>
            <div className="lp-section-head">
              <p className="eyebrow">Two sides, one score</p>
              <h2 id="paths-title">Pick the side you are on</h2>
              <p className="lead">
                One portal either way. A public signup is never a staff account.
              </p>
            </div>
            <div className="split">
              {PATHS.map((path) => (
                <article
                  key={path.id}
                  id={path.id}
                  className={`split-card${path.id === "facilities" ? " dark" : ""}`}
                >
                  <p className="sc-tag">{path.tag}</p>
                  <h3>{path.title}</h3>
                  <p>{path.lede}</p>
                  <ul className="check-list">
                    {path.points.map((point) => (
                      <li key={point}>
                        <span className="ck">
                          <IconCheck width={12} height={12} />
                        </span>
                        {point}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href={hrefFor(path.audience)}
                    className="btn btn-primary btn-lg"
                  >
                    {user ? homeLabel : path.cta} <Arrow />
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section" aria-labelledby="why-title">
          <div className="lp-section-head">
            <p className="eyebrow">Why AlignMD</p>
            <h2 id="why-title">
              Credential-aware matching, not a recruiter’s memory
            </h2>
            <p className="lead">
              What a traditional staffing desk holds in someone’s head,
              AlignMD keeps on the record.
            </p>
          </div>
          <div className="why-wrap">
          <table className="why">
            <caption>How AlignMD differs from a traditional staffing desk</caption>
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Traditional staffing desk</th>
                <th scope="col">AlignMD</th>
              </tr>
            </thead>
            <tbody>
              {WHY.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td data-label="Typical desk">{row.agency}</td>
                  <td className="why-align" data-label="AlignMD">
                    {row.align}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>

        <section className="lp-section alt" id="how" aria-labelledby="how-title">
          <div>
            <div className="lp-section-head">
              <p className="eyebrow">How it works</p>
              <h2 id="how-title">Three steps. Then you can see the fit.</h2>
              <p className="lead">
                Credentials in. Requirements in. Then the score.
              </p>
            </div>
            <ol className="steps">
              {STEPS.map((step) => (
                <li className="step" key={step.n}>
                  <div className="step-n">{step.n}</div>
                  <h3>{step.t}</h3>
                  <p>{step.d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-section" aria-labelledby="start-title">
          <div className="cta-band">
            <h2 id="start-title">
              {user ? "Your workspace is ready" : "Create your workspace"}
            </h2>
            <p>
              {user
                ? "Continue in your workspace."
                : "Name, email, and a password. That’s the whole form."}
            </p>
            <Link href={hrefFor()} className="btn btn-primary btn-lg">
              {homeLabel} <Arrow />
            </Link>
            {!user && (
              <p className="cta-side">
                <Link href="/login">Already have an account? Sign in</Link>
              </p>
            )}
          </div>
        </section>
      </main>

      <footer>
        <div className="lp-foot">
          <div className="lp-foot-brand">
            <Wordmark size={22} />
          </div>
          <nav className="lp-foot-links" aria-label="Footer">
            <a href="#clinicians">Clinicians</a>
            <a href="#facilities">Facilities</a>
            <a href="#how">How it works</a>
            {user ? (
              <Link href={home}>{homeLabel}</Link>
            ) : (
              <Link href="/login">Sign in</Link>
            )}
          </nav>
          <p className="lp-foot-legal">
            © {new Date().getFullYear()} AlignMD · Precision Matching for Modern
            Healthcare · A Day14 company
          </p>
        </div>
      </footer>
    </div>
  );
}
