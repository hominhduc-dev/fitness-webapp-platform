"use client"

import { useLocale } from "@/components/providers/locale-provider"
import { Skeleton } from "@/components/ui/skeleton"
import { useProgressAnalytics } from "@/lib/queries/progress"

import { DayVolumeBars } from "./day-volume-bars"

// The API labels days in English; any week with known weekdays localizes them.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

function weekdayLabel(day: string, dateLocale: string) {
  const index = WEEKDAYS.indexOf(day)
  // 2023-01-01 was a Sunday.
  return index < 0 ? day : new Date(Date.UTC(2023, 0, 1 + index)).toLocaleDateString(dateLocale, { timeZone: "UTC", weekday: "short" })
}

/** Volume lifted on each of the last seven days, ending today. */
export function WeekVolumeBars() {
  const { locale, messages } = useLocale()
  const query = useProgressAnalytics()
  const days = query.data?.weeklyVolume ?? []

  if (query.isPending) return <Skeleton className="mt-5 h-28 rounded-xl" />
  if (days.length === 0) return null

  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"
  const number = new Intl.NumberFormat(dateLocale, { maximumFractionDigits: 0 })
  const total = days.reduce((sum, day) => sum + day.volume, 0)

  return (
    <div className="mt-5 border-t border-border pt-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm text-muted-foreground">{messages.progressPage.overview.weekVolume}</h3>
        <p className="text-sm font-semibold tnum text-foreground">{number.format(total)} kg</p>
      </div>
      <div className="mt-3">
        <DayVolumeBars
          days={days.map((day, index) => ({
            // Today stands out; the days before it recede.
            className: index === days.length - 1 ? "bg-primary" : "bg-primary/35",
            key: `${day.day}-${index}`,
            label: weekdayLabel(day.day, dateLocale),
            valueLabel: `${number.format(day.volume)} kg`,
            volume: day.volume,
          }))}
        />
      </div>
    </div>
  )
}
