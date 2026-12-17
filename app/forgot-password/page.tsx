import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { ForgotPasswordForm } from "@/components/auth/forgot-password-form"
import { AppProviders } from "@/components/providers/app-providers"
import { getRoleLandingPath } from "@/lib/auth/roles"
import { getServerAuthState } from "@/lib/auth/server"
import { getServerLocale } from "@/lib/i18n/server"

export const metadata: Metadata = {
  title: "Forgot Password - YeahBuddy Fitness",
  description: "Request a password reset link for your YeahBuddy Fitness account.",
  robots: { index: false, follow: false },
}

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ identifier?: string; lang?: string }>
}) {
  const [{ profile }, savedLocale, params] = await Promise.all([
    getServerAuthState(),
    getServerLocale(),
    searchParams,
  ])

  if (profile) {
    redirect(getRoleLandingPath(profile.role))
  }

  const locale = params.lang === "en" || params.lang === "vi" ? params.lang : savedLocale
  const initialIdentifier = typeof params.identifier === "string" ? params.identifier.slice(0, 320).trim() : ""

  return (
    <AppProviders initialLocale={locale} initialTheme="light" withAuth={false}>
      <main className="flex min-h-[100dvh] flex-col justify-center bg-background px-4 py-8 text-foreground sm:py-14">
        <ForgotPasswordForm initialIdentifier={initialIdentifier} />
      </main>
    </AppProviders>
  )
}
