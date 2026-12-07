import Link from "next/link";
import type { Metadata } from "next";
import { Wordmark } from "@/components/brand";
import { signIn, signUp } from "./actions";

export const dynamic = "force-dynamic";

type LoginSearch = {
  mode?: string;
  error?: string;
  notice?: string;
  next?: string;
  audience?: string;
};

function audienceOf(value?: string): "" | "clinician" | "facility" {
  return value === "clinician" || value === "facility" ? value : "";
}

/** A real in-app return path. The bare dashboard default is not one. */
function isDeepLink(next: string): boolean {
  return (
    next.startsWith("/") &&
    !next.startsWith("//") &&
    !next.startsWith("/\\") &&
    next !== "/dashboard"
  );
}

export function generateMetadata({
  searchParams,
}: {
  searchParams: LoginSearch;
}): Metadata {
  if (searchParams.notice === "confirm-email") {
    return { title: "Check your email" };
  }
  if (searchParams.mode === "signup") {
    const audience = audienceOf(searchParams.audience);
    if (audience === "clinician") return { title: "Get started as a clinician" };
    if (audience === "facility") return { title: "Get started as a facility" };
    return { title: "Create your workspace" };
  }
  return { title: "Sign in" };
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: LoginSearch;
}) {
  const isSignup = searchParams.mode === "signup";
  const next = searchParams.next || "/dashboard";
  const audience = audienceOf(searchParams.audience);
  const continuing = !isSignup && isDeepLink(next);

  if (searchParams.notice === "confirm-email") {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <div className="auth-head">
            <Link href="/" aria-label="AlignMD home">
              <Wordmark size={30} />
            </Link>
            <h1>Check your email</h1>
            <p>
              We sent a confirmation link. Open it and you land in your
              workspace.
            </p>
          </div>
          <Link href="/login" className="btn btn-primary btn-block">
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  const signupTitle =
    audience === "clinician"
      ? "Get started as a clinician"
      : audience === "facility"
        ? "Get started as a facility"
        : "Create your workspace";
  const audienceQuery = audience ? `&audience=${audience}` : "";

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-head">
          <Link href="/" aria-label="AlignMD home">
            <Wordmark size={30} />
          </Link>
          <h1>{isSignup ? signupTitle : "Sign in"}</h1>
          {!searchParams.error && (
            <p>
              {isSignup
                ? audience === "facility"
                  ? "Name your facility. You’ll open the facility portal — not the staff desk."
                  : "You’ll open the clinician portal — not the staff desk."
                : continuing
                  ? "Sign in to continue."
                  : "You’ll open the workspace for your role."}
            </p>
          )}
        </div>

        <div className="card">
          {searchParams.error && (
            <div className="alert alert-danger" role="alert">
              {searchParams.error}
            </div>
          )}

          <form action={isSignup ? signUp : signIn}>
            <input type="hidden" name="next" value={next} />
            {audience ? (
              <input type="hidden" name="audience" value={audience} />
            ) : null}

            {isSignup && audience === "facility" && (
              <div className="field">
                <label htmlFor="facility_name">Facility name</label>
                <input
                  className="input"
                  id="facility_name"
                  name="facility_name"
                  type="text"
                  required
                  maxLength={200}
                  placeholder="Northside Clinic"
                  autoComplete="organization"
                  autoFocus
                />
              </div>
            )}

            {isSignup && (
              <div className="field">
                <label htmlFor="full_name">Full name</label>
                <span className="hint">Optional</span>
                <input
                  className="input"
                  id="full_name"
                  name="full_name"
                  type="text"
                  placeholder="Your name"
                  autoComplete="name"
                  autoFocus={audience !== "facility"}
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="email">Work email</label>
              <input
                className="input"
                id="email"
                name="email"
                type="email"
                required
                placeholder="you@clinic.com"
                autoComplete="email"
                autoFocus={!isSignup}
              />
            </div>

            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                className="input"
                id="password"
                name="password"
                type="password"
                required
                minLength={isSignup ? 8 : undefined}
                placeholder={isSignup ? "At least 8 characters" : "Your password"}
                autoComplete={isSignup ? "new-password" : "current-password"}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-block">
              {isSignup
                ? audience === "facility"
                  ? "Create facility account"
                  : "Create clinician account"
                : "Sign in"}
            </button>
          </form>
        </div>

        <div className="auth-foot">
          {isSignup ? (
            <>
              Already have an account?{" "}
              <Link href={audience ? `/login?audience=${audience}` : "/login"}>
                Sign in
              </Link>
            </>
          ) : (
            <>
              New to AlignMD?{" "}
              <Link href={`/login?mode=signup${audienceQuery}`}>
                Create a workspace
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
