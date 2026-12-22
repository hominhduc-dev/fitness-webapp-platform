import Link from "next/link"
import type { Metadata } from "next"

import { InstallGuide } from "@/components/pwa/install-guide"
import { installMessages } from "@/lib/i18n/messages/install"
import { getDocumentLocale } from "@/lib/i18n/public-server"
import { seoMessages } from "@/lib/i18n/messages/seo"
import { publicMetadata } from "@/lib/seo"

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getDocumentLocale()
  return publicMetadata("/install", locale, {
    title: seoMessages[locale].install,
    description: installMessages[locale].description,
  })
}

/** Public, so a coach can send the link to a client who has not signed in yet. */
export default async function InstallPage() {
  const locale = await getDocumentLocale()
  const copy = installMessages[locale]
  const linkClass =
    "inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"

  return (
    <div lang={locale} className="min-h-svh bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4 px-4 py-5 md:px-6">
          <Link href={`/?lang=${locale}`} className="text-xl font-semibold tracking-tight">YeahBuddy Fitness</Link>
          <nav aria-label="Language" className="flex gap-4">
            <a href="/install?lang=vi" hrefLang="vi" lang="vi" aria-current={locale === "vi" ? "page" : undefined} className={linkClass}>Tiếng Việt</a>
            <a href="/install?lang=en" hrefLang="en" lang="en" aria-current={locale === "en" ? "page" : undefined} className={linkClass}>English</a>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] md:px-6 md:py-12">
        <Link href={`/?lang=${locale}`} className={linkClass}>← {copy.home}</Link>
        <div className="mb-8 mt-4">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{copy.title}</h1>
          <p className="mt-3 text-lg leading-relaxed text-muted-foreground">{copy.description}</p>
        </div>
        <InstallGuide copy={copy} locale={locale} />
      </main>
    </div>
  )
}
