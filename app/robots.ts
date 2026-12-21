import type { MetadataRoute } from "next";
import { SITE_URL } from "@/app/lib/siteMetadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: ["*", "GPTBot", "PerplexityBot", "ClaudeBot", "Googlebot", "Yeti"],
      allow: "/",
      disallow: "/admin/",
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
