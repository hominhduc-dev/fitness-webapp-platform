"use client"

import { createContext, useContext } from "react"

import type { AppLocale } from "@/lib/i18n/config"
import type { AppMessages } from "@/lib/i18n/messages"

export type LocaleContextValue = {
  locale: AppLocale
  messages: AppMessages
  setLocale: (nextLocale: AppLocale) => void
}

export const LocaleContext = createContext<LocaleContextValue | undefined>(undefined)

/**
 * For `components/ui` primitives, which must also render without a provider.
 * Screens use `useLocale()`, which throws when the provider is missing.
 */
export function useOptionalLocale() {
  return useContext(LocaleContext)
}
