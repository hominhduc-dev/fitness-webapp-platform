"use client"

import { Activity, CalendarDays, ChevronRight, Flame, TrendingUp } from "lucide-react"
import Link from "next/link"

import { DayVolumeBars } from "@/components/progress/overview/day-volume-bars"
import { useLocale } from "@/components/providers/locale-provider"
import { Skeleton } from "@/components/ui/skeleton"
import type { fetchProgressAnalytics } from "@/lib/fitness/api"
import { convertWeightFromKg, type WeightUnit } from "@/lib/fitness/weight"
import { shortWeekday } from "@/lib/i18n/weekday"
import { useHydrationSafeQuery } from "@/lib/queries/hydration"
import { useProgressAnalytics } from "@/lib/queries/progress"
import { cn } from "@/lib/utils"

/** Monday to Sunday of `today`'s week. `lastSevenDays` ends today, so days still to come have none. */
function calendarWeek(lastSevenDays: ReadonlyArray<{ volume: number }>, today: Date) {
  const todayIndex = (today.getDay() + 6) % 7
  return Array.from({ length: 7 }, (_, index) => ({
    date: new Date(today.getFullYear(), today.getMonth(), today.getDate() - todayIndex + index),
    isToday: index === todayIndex,
    volume: index > todayIndex ? 0 : lastSevenDays[lastSevenDays.length - 1 - (todayIndex - index)]?.volume ?? 0,
  }))
}

/** The week so far: volume per day over four headline numbers. Detail lives on /progress. */
export function WeeklyProgressCard({
  activeDays,
  completedWorkouts,
  nextWorkout,
  scheduledWorkouts,
  seed,
  today,
  unit,
}: {
  activeDays: number
  completedWorkouts: number
  nextWorkout: { name: string; when: string }
  scheduledWorkouts: number
  /** The server-rendered analytics, shown until hydration. */
  seed?: Awaited<ReturnType<typeof fetchProgressAnalytics>>
  today: Date
  unit: WeightUnit
}) {
  const { locale, messages } = useLocale()
  const copy = messages.dashboard
  const query = useHydrationSafeQuery(useProgressAnalytics(), seed)
  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"
  const number = new Intl.NumberFormat(dateLocale, { maximumFractionDigits: 0 })
  const formatVolume = (volumeKg: number) => `${number.format(convertWeightFromKg(volumeKg, unit))} ${unit}`

  const week = calendarWeek(query.data?.weeklyVolume ?? [], today)
  const total = week.reduce((sum, day) => sum + day.volume, 0)

  const stats = [
    { icon: Activity, label: copy.completed, value: `${completedWorkouts}/${scheduledWorkouts}`, wraps: false },
    { icon: Flame, label: copy.activeDays, value: String(activeDays), wraps: false },
    { icon: TrendingUp, label: copy.volume, value: query.data ? formatVolume(total) : "—", wraps: false },
    { icon: CalendarDays, label: nextWorkout.when, value: nextWorkout.name, wraps: true },
  ]

  return (
    <section className="min-w-0 rounded-3xl border border-border bg-card p-4 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-foreground">{copy.weeklyProgress}</h2>
        <Link href="/progress" className="-my-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline">
          {copy.viewDetails}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 md:items-end md:gap-8">
        {query.isPending ? (
          <Skeleton className="h-28 rounded-xl" />
        ) : (
          <DayVolumeBars
            chartClassName="h-20 md:h-32"
            days={week.map((day) => ({
              className: day.isToday ? "bg-chart-3" : "bg-primary",
              emptyClassName: day.isToday ? "bg-chart-3" : undefined,
              key: String(day.date.getDate()),
              label: shortWeekday(day.date, dateLocale),
              valueLabel: formatVolume(day.volume),
              volume: day.volume,
            }))}
          />
        )}

        <dl className="grid min-w-0 grid-cols-2 gap-2">
          {stats.map((stat) => (
            <div key={stat.label} className="flex min-w-0 flex-col rounded-2xl bg-surface-subtle p-3">
              <stat.icon className="size-4 text-primary" aria-hidden="true" />
              <dt className="order-last truncate text-xs text-muted-foreground">{stat.label}</dt>
              <dd className={cn("mt-1.5 font-bold leading-tight tnum text-foreground", stat.wraps && stat.value.length > 12 ? "line-clamp-2 text-sm md:text-base" : "truncate text-lg")}>{stat.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
