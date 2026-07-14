import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sans",
});

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://alignmd.vercel.app";
const SITE_DESCRIPTION =
  "AlignMD is a two-sided healthcare staffing platform — clinicians matched to facility jobs by a credential-aware, rule-based match score.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "AlignMD — Precision Matching for Modern Healthcare",
    template: "%s · AlignMD",
  },
  description: SITE_DESCRIPTION,
  applicationName: "AlignMD",
  keywords: [
    "healthcare staffing",
    "clinician marketplace",
    "locum tenens",
    "travel nursing",
    "credentialing",
    "nurse practitioner jobs",
    "physician assistant jobs",
    "CRNA jobs",
    "medical credentialing software",
    "provider matching",
  ],
  authors: [{ name: "AlignMD" }],
  openGraph: {
    type: "website",
    siteName: "AlignMD",
    title: "AlignMD — Precision Matching for Modern Healthcare",
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "AlignMD — Precision Matching for Modern Healthcare",
    description: SITE_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
  category: "healthcare",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
