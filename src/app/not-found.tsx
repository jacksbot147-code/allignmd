import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/brand";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-head">
          <Link href="/" aria-label="AlignMD home">
            <Wordmark size={30} />
          </Link>
          <h1>That page isn’t here</h1>
          <p>
            The homepage and sign-in are public. Everything else opens after
            you sign in.
          </p>
        </div>
        <Link href="/" className="btn btn-primary btn-block">
          Back to the homepage
        </Link>
        <div className="auth-foot">
          <Link href="/login">Sign in</Link>
        </div>
      </div>
    </div>
  );
}
