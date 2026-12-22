import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { CoachSignupPanel } from "@/components/auth/coach-signup-panel"
import { AppProviders } from "@/components/providers/app-providers"
import { getRoleLandingPath } from "@/lib/auth/roles"
import { getServerAuthState } from "@/lib/auth/server"
import { getDocumentLocale } from "@/lib/i18n/public-server"
import { seoMessages } from "@/lib/i18n/messages/seo"
import { publicMetadata } from "@/lib/seo"

export async function generateMetadata({ searchParams }: PageProps<"/coach-signup">): Promise<Metadata> {
  const [locale, params] = await Promise.all([getDocumentLocale(), searchParams])
  return publicMetadata("/coach-signup", locale, seoMessages[locale].coach, {
    index: params.status === undefined && params.error === undefined,
  })
}

export default async function CoachSignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; status?: string }>
}) {
  const [{ profile }, locale, params] = await Promise.all([
    getServerAuthState(),
    getDocumentLocale(),
    searchParams,
  ])
  const { status, error } = params
  const notice = status === "pending" || status === "email-return" || status === "email-confirmed" || status === "email-failed"
    ? status
    : error === "oauth_claim_failed" ? "oauth-failed" : null

  // Someone already signed in has no use for a signup form.
  if (profile) {
    redirect(getRoleLandingPath(profile.role))
  }

  return (
    <AppProviders initialLocale={locale} initialTheme="light" withAuth={false}>
      <main lang={locale} className="min-h-[100dvh] bg-background text-foreground">
        <div className="mx-auto w-full max-w-5xl px-4 py-10 md:px-6 md:py-16">
          <Link href={`/?lang=${locale}`} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
            YeahBuddy<span className="text-primary">.</span>
          </Link>

          <CoachSignupPanel notice={notice} />
        </div>
      </main>
    </AppProviders>
  )
}
