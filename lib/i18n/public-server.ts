import { headers } from "next/headers"
import { defaultLocale, isAppLocale } from "@/lib/i18n/config"
import { publicLocaleHeader } from "@/lib/i18n/public-locale"

export async function getDocumentLocale() {
  const locale = (await headers()).get(publicLocaleHeader)
  return isAppLocale(locale) ? locale : defaultLocale
}
