import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { LandingPage } from "@/components/landing/landing-page"
import { getServerAuthState } from "@/lib/auth/server"
import { getRoleLandingPath } from "@/lib/auth/roles"
import { AppProviders } from "@/components/providers/app-providers"
import { getDocumentLocale } from "@/lib/i18n/public-server"
import { seoMessages } from "@/lib/i18n/messages/seo"
import { languageUrls, publicMetadata, siteOrigin } from "@/lib/seo"

export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const [locale, params] = await Promise.all([getDocumentLocale(), searchParams])
  return publicMetadata("/", locale, seoMessages[locale].home, {
    index: params.auth === undefined,
  })
}

export default async function Home() {
  const [{ profile }, locale] = await Promise.all([getServerAuthState(), getDocumentLocale()])
  if (profile) {
    redirect(getRoleLandingPath(profile.role))
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: "YeahBuddy Fitness",
        alternateName: "YeahBuddy",
        url: siteOrigin + "/",
        inLanguage: ["vi", "en"],
      },
      {
        "@type": "WebApplication",
        name: "YeahBuddy Fitness",
        url: languageUrls("/")[locale],
        inLanguage: locale,
        applicationCategory: "HealthApplication",
        operatingSystem: "Web",
        image: siteOrigin + "/og-image.png",
        description: seoMessages[locale].home.description,
        offers: { "@type": "Offer", price: "0", priceCurrency: "VND" },
      },
    ],
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      {/* The campaign styles are scoped to the landing page. Keep the public auth theme. */}
      <AppProviders initialLocale={locale} initialTheme="light" withAuth={false}>
        <LandingPage />
      </AppProviders>
    </>
  )
}
