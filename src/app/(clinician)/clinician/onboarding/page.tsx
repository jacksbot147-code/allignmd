import type { Metadata } from "next";
import { requireProvider, getMyProvider } from "@/lib/auth";
import { EmptyState } from "@/components/ui";
import { OnboardingWizard } from "@/components/onboarding-wizard";
import { updateMyProfile } from "../../actions";

export const metadata: Metadata = { title: "Get started" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  await requireProvider();
  const provider = await getMyProvider();

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Welcome to AlignMD</h2>
          <p>Let&apos;s get your clinician profile ready in a few quick steps.</p>
        </div>
      </div>

      {provider ? (
        <OnboardingWizard provider={provider} saveAction={updateMyProfile} />
      ) : (
        <div className="card">
          <EmptyState
            title="Your profile isn't linked yet"
            hint="An administrator still needs to connect your account to your clinician profile. Reach out to your AlignMD recruiter, then come back to finish onboarding."
          />
        </div>
      )}
    </>
  );
}
