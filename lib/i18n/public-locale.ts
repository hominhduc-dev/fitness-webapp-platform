import { isAppLocale, type AppLocale } from "@/lib/i18n/config"

export const publicLocaleHeader = "x-yeahbuddy-public-locale"

export function resolvePublicLocale(lang: string | null, saved?: string): AppLocale {
  if (isAppLocale(lang)) return lang
  return isAppLocale(saved) ? saved : "vi"
}
