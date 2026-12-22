import { describe, expect, it } from "vitest"
import robots from "@/app/robots"
import sitemap from "@/app/sitemap"
import { locales } from "@/lib/i18n/config"
import { resolvePublicLocale } from "@/lib/i18n/public-locale"
import { languageUrls, publicMetadata, publicPaths, siteOrigin } from "@/lib/seo"
import { config } from "@/proxy"

describe("public SEO", () => {
  it("defaults to Vietnamese and gives explicit links precedence over saved language", () => {
    expect(resolvePublicLocale(null)).toBe("vi")
    expect(resolvePublicLocale("invalid", "en")).toBe("en")
    expect(resolvePublicLocale("vi", "en")).toBe("vi")
    expect(resolvePublicLocale("en", "vi")).toBe("en")
    expect(config.matcher).toEqual(publicPaths)
  })

  it("lists only canonical public pages and permits crawling every entry", () => {
    const entries = sitemap()
    const urls = entries.map(({ url }) => url)
    expect(new Set(urls).size).toBe(10)
    expect(urls).toHaveLength(10)
    expect(urls).toContain(siteOrigin + "/coach-signup")
    expect(urls.join(" ")).not.toMatch(/password|dashboard|onboarding|auth=/)
    const { rules, sitemap: location } = robots()
    expect(location).toBe(siteOrigin + "/sitemap.xml")
    const { disallow } = Array.isArray(rules) ? rules[0] : rules
    for (const { url, alternates } of entries) {
      const blocked = [disallow].flat().some((prefix) => prefix && new URL(url).pathname.startsWith(prefix))
      expect(blocked).toBe(false)
      expect(Object.values(alternates!.languages!)).toContain(url)
    }
  })

  it.each(publicPaths)("keeps canonical, hreflang and social URLs aligned for %s", (path) => {
    const languages = languageUrls(path)
    expect(languages.vi).toBe(siteOrigin + path)
    expect(languages["x-default"]).toBe(languages.vi)
    expect(languages.en).toBe(languages.vi + "?lang=en")
    for (const locale of locales) {
      const data = publicMetadata(path, locale, { title: "Title", description: "Description" })
      expect(data.alternates).toEqual({ canonical: languages[locale], languages })
      expect(data.robots).toMatchObject({ index: true, follow: true })
      expect(data.openGraph).toMatchObject({ url: languages[locale], locale: locale === "vi" ? "vi_VN" : "en_US" })
      expect(data.twitter?.images).toEqual(data.openGraph?.images)
    }
  })
})
