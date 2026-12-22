import type { MetadataRoute } from "next"
import { locales } from "@/lib/i18n/config"
import { languageUrls, publicPaths } from "@/lib/seo"

export default function sitemap(): MetadataRoute.Sitemap {
  return publicPaths.flatMap((path) => {
    const languages = languageUrls(path)
    return locales.map((locale) => ({ url: languages[locale], alternates: { languages } }))
  })
}
