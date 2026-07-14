import type { MetadataRoute } from "next";

/**
 * Web app manifest — lets AlignMD be installed as a PWA and gives mobile
 * browsers a proper name, theme color and icon. The theme color matches the
 * brand teal used in the wordmark (#0d9488).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AlignMD — Precision Matching for Modern Healthcare",
    short_name: "AlignMD",
    description:
      "A credential-aware healthcare staffing platform matching clinicians to facility jobs.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0d9488",
    categories: ["medical", "business", "productivity"],
  };
}
