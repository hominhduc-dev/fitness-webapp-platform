"use client"

import { useMemo } from "react"

import { useLocale } from "@/components/providers/locale-provider"
import { formatDisplayDate } from "@/lib/fitness/date-range"

const EMPTY = "—"

/** Number and date formats shared by the coach's nutrition screens; a missing number reads as a dash. */
export function useNutritionFormat() {
  const { locale } = useLocale()
  return useMemo(() => {
    const tag = locale === "vi" ? "vi-VN" : "en-US"
    const number = (options: Intl.NumberFormatOptions) => {
      const formatter = new Intl.NumberFormat(tag, options)
      return (value: number | null | undefined) => (value == null ? EMPTY : formatter.format(value))
    }
    const signedPercent = number({ maximumFractionDigits: 2, signDisplay: "exceptZero" })
    const weekday = new Intl.DateTimeFormat(tag, { timeZone: "UTC", weekday: "short" })
    /** `YYYY-MM-DD` as "11/01", as the program report writes it. */
    const shortDay = (day: string) => formatDisplayDate(day).slice(0, 5)
    return {
      day: formatDisplayDate,
      decimal: number({ maximumFractionDigits: 1 }),
      /** From a fraction, without the sign for "%": -0.005 reads "-0.5". */
      percent: (fraction: number | null | undefined) => signedPercent(fraction == null ? null : fraction * 100),
      shortDay,
      signed: number({ maximumFractionDigits: 0, signDisplay: "exceptZero" }),
      weekday: (day: string) => `${weekday.format(new Date(`${day}T00:00:00.000Z`))} ${shortDay(day)}`,
      whole: number({ maximumFractionDigits: 0 }),
    }
  }, [locale])
}

export type NutritionFormat = ReturnType<typeof useNutritionFormat>

/** Accepts "0,5" as well as "0.5". Undefined when blank, not a number or out of range. */
export function parseDecimal(text: string, min: number, max: number) {
  if (text.trim() === "") return undefined
  const value = Number(text.trim().replace(",", "."))
  return Number.isFinite(value) && value >= min && value <= max ? value : undefined
}

/** As `parseDecimal` for whole numbers, where "2.500" and "2,500" mean 2500. */
export function parseWhole(text: string, min: number, max: number) {
  const trimmed = text.trim()
  const value = parseDecimal(/^\d{1,3}([.,]\d{3})+$/.test(trimmed) ? trimmed.replace(/[.,]/g, "") : trimmed, min, max)
  return Number.isInteger(value) ? value : undefined
}
