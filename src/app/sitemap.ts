import type { MetadataRoute } from "next";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://alignmd.vercel.app";

/**
 * The public, indexable surface. The app itself is authenticated and
 * intentionally excluded from the sitemap — only the marketing landing and
 * its in-page sections are here. Add public marketing routes (e.g. /tour,
 * /pricing) as they ship.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: SITE_URL,
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
