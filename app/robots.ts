import type { MetadataRoute } from "next"
import { siteOrigin } from "@/lib/seo"

export default function robots(): MetadataRoute.Robots {
  return {
    // Let crawlers see noindex on non-public pages, including password recovery.
    rules: { userAgent: "*", allow: "/", disallow: ["/auth/", "/backend/", "/api/"] },
    sitemap: siteOrigin + "/sitemap.xml",
  }
}
