"use client"

import Link from "next/link"
import { Activity, ChevronRight, Heart, Moon, Zap } from "lucide-react"

import { useLocale } from "@/components/providers/locale-provider"
import { Skeleton } from "@/components/ui/skeleton"
import { formatReadinessScore, readinessRingProgress } from "@/lib/fitness/readiness"
import { formatSleepDuration } from "@/lib/fitness/sleep"
import { formatStress } from "@/lib/fitness/stress"
import type { fetchVolumeRecovery } from "@/lib/fitness/api"
import { useHydrationSafeQuery } from "@/lib/queries/hydration"
import { useVolumeRecovery } from "@/lib/queries/progress"

const READINESS_LABELS = ["ready", "moderate", "low"] as const

function ReadinessRing({ label, score }: { label: string; score: number | null }) {
  const circumference = 2 * Math.PI * 42

  return (
    <div className="relative size-[4.25rem] shrink-0 self-center text-primary sm:size-20 sm:self-auto lg:size-24 xl:size-26">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r="42"
          fill="none"
          stroke="currentColor"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - readinessRingProgress(score))}
          strokeLinecap="round"
          strokeWidth="8"
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-semibold leading-none tnum text-foreground sm:text-2xl">{formatReadinessScore(score)}</span>
        <span className="mt-0.5 text-[10px] leading-none text-muted-foreground sm:mt-1 sm:text-xs">{label}</span>
      </span>
    </div>
  )
}

/**
 * Phones show this card side-by-side with nutrition: centered ring over a
 * legible 2×2 grid of short-labelled metrics (no rigid aspect-square squeeze).
 * From `sm` up the ring sits left of the full-labelled breakdown.
 */
export function ReadinessCard({ seed }: { seed?: Awaited<ReturnType<typeof fetchVolumeRecovery>> }) {
  const { messages } = useLocale()
  const copy = messages.dashboard
  const query = useHydrationSafeQuery(useVolumeRecovery(), seed)
  const data = query.data

  if (query.isPending) {
    return <Skeleton className="min-h-48 rounded-2xl sm:min-h-40" />
  }

  const labelKey = READINESS_LABELS.find((label) => label === data?.readiness.label) ?? "insufficient"
  const checkIn = data?.checkIn ?? null
  const maxSoreness = checkIn?.muscles.length ? Math.max(...checkIn.muscles.map((muscle) => muscle.soreness)) : null
  const shortLabels = copy.readinessMetricsShort

  const metrics: Array<{ icon: typeof Moon; label: string; shortLabel: string; shortValue?: string; value: string }> = [
    {
      icon: Moon,
      label: messages.volumeRecovery.sleep,
      shortLabel: shortLabels.sleep,
      value: checkIn?.sleepMinutes == null ? "—" : formatSleepDuration(checkIn.sleepMinutes),
    },
    {
      icon: Zap,
      label: messages.volumeRecovery.fatigue,
      shortLabel: shortLabels.fatigue,
      value: checkIn?.fatigue == null ? "—" : `${checkIn.fatigue}/5`,
    },
    {
      icon: Heart,
      label: messages.volumeRecovery.stress,
      shortLabel: shortLabels.stress,
      shortValue: checkIn?.stress == null ? undefined : `${checkIn.stress}/5`,
      value: checkIn?.stress == null ? "—" : formatStress(checkIn.stress, messages.volumeRecovery.stressLevels),
    },
    {
      icon: Activity,
      label: messages.volumeRecovery.soreness,
      shortLabel: shortLabels.soreness,
      value: maxSoreness == null ? "—" : `${maxSoreness}/5`,
    },
  ]

  return (
    <section className="glass-card flex h-full min-w-0 flex-col rounded-2xl border border-border bg-card p-3 sm:p-4">
      <Link
        href="/progress?tab=volume"
        className="-m-1 flex items-center justify-between gap-2 rounded-xl p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <h2 className="min-w-0 truncate text-sm font-semibold text-foreground sm:text-base">
          <span className="sm:hidden">{messages.volumeRecovery.readiness}</span>
          <span className="hidden sm:inline">{copy.todaysReadiness}</span>
        </h2>
        <ChevronRight className="size-4 shrink-0 text-foreground" aria-hidden="true" />
        <span className="sr-only">{copy.viewDetails}</span>
      </Link>

      <div className="mt-2.5 flex min-h-0 flex-1 flex-col justify-between gap-2.5 sm:flex-none sm:flex-row sm:items-center sm:justify-start sm:gap-3">
        <ReadinessRing label={copy.readinessShort[labelKey]} score={data?.readiness.score ?? null} />

        <ul className="grid grid-cols-2 gap-1.5 sm:block sm:min-w-0 sm:flex-1 sm:space-y-1.5">
          {metrics.map((metric) => (
            <li
              key={metric.label}
              title={`${metric.label}: ${metric.value}`}
              className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-surface-subtle px-2 py-1.5 sm:flex-row sm:items-center sm:gap-2 sm:rounded-none sm:bg-transparent sm:p-0 sm:text-sm"
            >
              <span className="flex min-w-0 items-center gap-1 sm:flex-1 sm:gap-2">
                <metric.icon className="size-3 shrink-0 text-primary sm:size-4" strokeWidth={2} aria-hidden="true" />
                <span className="truncate text-[10px] leading-none text-muted-foreground sm:hidden">{metric.shortLabel}</span>
                <span className="hidden min-w-0 flex-1 truncate text-muted-foreground sm:inline">{metric.label}</span>
              </span>
              <span className="truncate font-mono text-[11px] font-semibold leading-tight tnum text-foreground sm:max-w-[60%] sm:text-xs">
                {metric.shortValue ? (
                  <>
                    <span className="sm:hidden">{metric.shortValue}</span>
                    <span className="hidden sm:inline">{metric.value}</span>
                  </>
                ) : metric.value}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
