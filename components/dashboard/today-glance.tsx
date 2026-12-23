"use client"

import { Activity, ChevronRight, Heart, Moon, Zap, type LucideIcon } from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"

import { useLocale } from "@/components/providers/locale-provider"
import { ProgressRing } from "@/components/ui/progress-ring"
import { Skeleton } from "@/components/ui/skeleton"
import type { fetchVolumeRecovery } from "@/lib/fitness/api"
import { formatReadinessScore, readinessRingProgress } from "@/lib/fitness/readiness"
import { compactSleep } from "@/lib/fitness/sleep"
import { useHydrationSafeQuery } from "@/lib/queries/hydration"
import { useVolumeRecovery } from "@/lib/queries/progress"
import type { DailyNutrition } from "@/lib/types"
import { cn } from "@/lib/utils"

const READINESS_LABELS = ["ready", "moderate", "low"] as const

/** Ring and label share the level's colour, so the state reads before the number. */
const READINESS_TONE = {
  insufficient: "text-muted-foreground",
  low: "text-destructive-text",
  moderate: "text-warning-text",
  ready: "text-success-text",
} as const

const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const

type Reading = {
  key: string
  /** Shown instead of the label, which is then only read out. */
  icon?: LucideIcon
  label: string
  value: string
}

function GlanceTile({
  children,
  href,
  readings,
  ring,
  title,
  tour,
}: {
  /** The reading, beside the ring. */
  children: ReactNode
  href: string
  /** The four numbers behind it. */
  readings: Reading[]
  /** `share` is how full the ring is, 0–1; `null` leaves the ring out. */
  ring: { className?: string; label: string; share: number } | null
  title: string
  tour: string
}) {
  return (
    <Link
      href={href}
      data-tour={tour}
      className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-3 transition-colors hover:bg-surface-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-ring lg:justify-center lg:rounded-3xl lg:p-5"
    >
      <span className="flex items-center justify-between gap-1">
        <h2 className="truncate text-sm font-semibold text-foreground lg:text-base">{title}</h2>
        <ChevronRight className="size-4 shrink-0 text-foreground max-[359px]:hidden" aria-hidden="true" />
      </span>
      <div className="mt-2.5 flex min-h-16 items-center gap-2.5 max-[359px]:gap-2 lg:gap-4">
        {ring ? (
          <ProgressRing value={ring.share} strokeWidth={11} className={cn("size-16 max-[359px]:size-13", ring.className)}>
            <span className={cn("font-bold tnum text-foreground", ring.label.length > 2 ? "text-sm max-[359px]:text-[11px]" : "text-xl max-[359px]:text-base")}>{ring.label}</span>
          </ProgressRing>
        ) : null}
        <div className="min-w-0">{children}</div>
      </div>
      <ul className="mt-2.5 grid grid-cols-2 gap-1.5">
        {readings.map(({ icon: Icon, key, label, value }) => (
          <li
            key={key}
            title={`${label}: ${value}`}
            className="flex min-h-8 min-w-0 items-center justify-between gap-1 rounded-[10px] bg-surface-subtle px-1.5 py-1 lg:px-2.5 max-[359px]:flex-col max-[359px]:items-start max-[359px]:gap-0"
          >
            {Icon ? <Icon className="size-3.5 shrink-0 text-primary" aria-hidden="true" /> : null}
            <span className={Icon ? "sr-only" : "min-w-0 truncate text-[11px] tracking-tight text-muted-foreground lg:text-xs"}>{label}</span>
            <span className={cn("shrink-0 text-xs font-bold tnum lg:text-sm", value === "—" ? "text-muted-foreground" : "text-foreground")}>{value}</span>
          </li>
        ))}
      </ul>
    </Link>
  )
}

/**
 * Readiness and calories side by side: a ring, its verdict and the four numbers
 * behind it. Each tile opens the page that explains it, Recovery and Meals.
 */
export function TodayGlance({
  nutrition,
  seed,
}: {
  nutrition: Pick<DailyNutrition, "meals" | "targetCalories" | "totalCalories">
  /** The server-rendered recovery data, shown until hydration. */
  seed?: Awaited<ReturnType<typeof fetchVolumeRecovery>>
}) {
  const { locale, messages } = useLocale()
  const copy = messages.dashboard
  const { data, isPending } = useHydrationSafeQuery(useVolumeRecovery(), seed)
  const score = data?.readiness.score ?? null
  const labelKey = READINESS_LABELS.find((label) => label === data?.readiness.label) ?? "insufficient"

  const checkIn = data?.checkIn ?? null
  const soreness = checkIn?.muscles?.length ? Math.max(...checkIn.muscles.map((muscle) => muscle.soreness)) : checkIn ? 0 : null
  const signals: Reading[] = [
    { icon: Moon, key: "sleep", label: messages.volumeRecovery.sleep, value: checkIn?.sleepMinutes == null ? "—" : compactSleep(checkIn.sleepMinutes) },
    { icon: Zap, key: "fatigue", label: messages.volumeRecovery.fatigue, value: checkIn?.fatigue == null ? "—" : `${checkIn.fatigue}/5` },
    // Scored 1–99, unlike the answers around it.
    { icon: Heart, key: "stress", label: messages.volumeRecovery.stress, value: checkIn?.stress == null ? "—" : String(checkIn.stress) },
    { icon: Activity, key: "soreness", label: messages.volumeRecovery.soreness, value: soreness === null ? "—" : `${soreness}/5` },
  ]

  const { meals, targetCalories, totalCalories } = nutrition
  const formatCalories = (value: number) => Math.round(value).toLocaleString(locale === "vi" ? "vi-VN" : "en-US")
  const mealReadings: Reading[] = MEAL_TYPES.map((type) => {
    const eaten = meals.filter((meal) => meal.type === type)
    return { key: type, label: copy[type], value: eaten.length ? formatCalories(eaten.reduce((sum, meal) => sum + meal.calories, 0)) : "—" }
  })
  const hasTarget = targetCalories > 0
  const remaining = Math.round(targetCalories - totalCalories)
  const over = hasTarget && remaining < 0
  const calorieTone = over ? "text-warning-text" : "text-info-text"

  return (
    <section className="grid min-w-0 grid-cols-2 gap-3 lg:h-full lg:grid-cols-1 lg:gap-4">
      {isPending ? (
        <Skeleton className="h-full min-h-32 rounded-2xl lg:rounded-3xl" />
      ) : (
        <GlanceTile
          href="/progress?tab=volume"
          readings={signals}
          ring={{ className: READINESS_TONE[labelKey], label: formatReadinessScore(score), share: readinessRingProgress(score) }}
          title={messages.volumeRecovery.readiness}
          tour="dashboard-readiness"
        >
          <p className={cn("font-bold leading-tight", score === null ? "text-sm lg:text-base" : "text-lg lg:text-2xl", READINESS_TONE[labelKey])}>{copy.readinessShort[labelKey]}</p>
          {score === null ? null : (
            <p className="text-[11px] leading-snug text-muted-foreground max-[359px]:sr-only lg:text-sm">{copy.readyVerdict[labelKey]}</p>
          )}
        </GlanceTile>
      )}
      <GlanceTile
        href="/meals"
        readings={mealReadings}
        ring={hasTarget ? { className: calorieTone, label: formatCalories(totalCalories), share: totalCalories / targetCalories } : null}
        title={messages.shell.nutrition}
        tour="dashboard-nutrition"
      >
        <p className="text-[11px] text-muted-foreground lg:text-sm">{!hasTarget ? copy.consumed : over ? copy.overTarget : copy.remaining}</p>
        {/* Without a target there is nothing left to count down from. */}
        <p className={cn("text-base font-bold leading-tight tnum lg:text-2xl", calorieTone)}>
          {formatCalories(hasTarget ? Math.abs(remaining) : totalCalories)}
          <span className="text-[11px] text-muted-foreground max-[359px]:sr-only lg:text-sm"> kcal</span>
        </p>
      </GlanceTile>
    </section>
  )
}
