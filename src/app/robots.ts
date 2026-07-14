import type { MetadataRoute } from "next";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://alignmd.vercel.app";

/**
 * Only the public marketing surface (`/`) should be crawled. Everything else
 * is behind auth (staff CRM, clinician & facility portals) or is an internal
 * endpoint — disallow those prefixes so they never surface in search results.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/auth/",
        "/login",
        "/dashboard",
        "/providers",
        "/jobs",
        "/facilities",
        "/credentials",
        "/licensing",
        "/monitoring",
        "/outreach",
        "/pipeline",
        "/placements",
        "/readiness",
        "/redeploy",
        "/reports",
        "/team",
        "/today",
        "/worklist",
        "/opportunities",
        "/compliance",
        "/import",
        "/clinician/",
        "/facility/",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
