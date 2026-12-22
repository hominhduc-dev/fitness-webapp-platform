import { NextResponse, type NextRequest } from "next/server"
import { localeCookieName } from "@/lib/i18n/config"
import { publicLocaleHeader, resolvePublicLocale } from "@/lib/i18n/public-locale"

// Root layouts do not receive searchParams. Pass the same locale to html, metadata and page.
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers)
  const lang = request.nextUrl.searchParams.get("lang")
  headers.set(publicLocaleHeader, resolvePublicLocale(lang, request.cookies.get(localeCookieName)?.value))
  return NextResponse.next({ request: { headers } })
}

export const config = {
  matcher: ["/", "/coach-signup", "/install", "/privacy-policy", "/terms-of-service"],
}
