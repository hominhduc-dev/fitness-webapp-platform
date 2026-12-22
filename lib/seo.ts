import type { Metadata } from "next"
import type { AppLocale } from "@/lib/i18n/config"

export const siteOrigin = new URL(process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://www.hominhduc.me").origin
export const publicPaths = ["/", "/coach-signup", "/install", "/privacy-policy", "/terms-of-service"] as const
type PublicPath = (typeof publicPaths)[number]

export function languageUrls(path: PublicPath) {
  const vi = new URL(path, siteOrigin).href
  return { vi, en: vi + "?lang=en", "x-default": vi }
}

export function publicMetadata(
  path: PublicPath,
  locale: AppLocale,
  copy: { title: string; description: string },
  { index = true } = {},
): Metadata {
  const languages = languageUrls(path)
  const canonical = languages[locale]
  const { title, description } = copy
  const image = { url: siteOrigin + "/og-image.png", width: 1536, height: 1024, alt: "YeahBuddy Fitness" }

  return {
    title: { absolute: title },
    description,
    robots: { index, follow: true, "max-image-preview": "large" },
    alternates: { canonical, languages },
    openGraph: {
      type: "website",
      siteName: "YeahBuddy Fitness",
      url: canonical,
      locale: locale === "vi" ? "vi_VN" : "en_US",
      alternateLocale: locale === "vi" ? "en_US" : "vi_VN",
      title,
      description,
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}
