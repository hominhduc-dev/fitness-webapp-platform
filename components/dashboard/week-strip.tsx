"use client"

import Link from "next/link"
import { CalendarDays, ChevronRight, CircleCheck } from "lucide-react"
import { useSyncExternalStore } from "react"

import { useLocale } from "@/components/providers/locale-provider"
import { Skeleton } from "@/components/ui/skeleton"
import { inferRoutineTag, TAG_DOT_COLOR } from "@/lib/fitness/routine-tag"
import { shortWeekday } from "@/lib/i18n/weekday"
import type { Workout } from "@/lib/types"
import { cn } from "@/lib/utils"

const subscribeNever = () => () => {}

function localDateKey() {
  const today = new Date()
  return `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`
}

/**
 * Today's local date as a stable string. The server snapshot is null so the
 * markup never bakes in the server's timezone.
 */
function useTodayKey() {
  return useSyncExternalStore<string | null>(subscribeNever, localDateKey, () => null)
}

function mondayWeek(todayKey: string) {
  const [year, month, day] = todayKey.split("-").map(Number)
  const today = new Date(year, month - 1, day)
  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7))

  return Array.from({ length: 7 }, (_value, index) => {
    const date = new Date(monday)
    date.setDate(monday.getDate() + index)
    return {
      date,
      isFuture: date.getTime() > today.getTime(),
      isToday: date.getTime() === today.getTime(),
    }
  })
}

export type WeekDayPlan = {
  /** A session was logged on this day. */
  completed: boolean
  /** A past day whose scheduled session was never logged. */
  missed?: boolean
  /** Scheduled or logged workout, used to color-code the split dot like mobile. */
  workout?: Workout | null
  /** The logged session if there is one, otherwise the scheduled workout. */
  workoutName: string | null
}

type DayStatus = "done" | "missed" | "planned" | "rest"

function resolveDayStatus(plan: WeekDayPlan, day: { isFuture: boolean; isToday: boolean }): DayStatus {
  if (plan.completed) return "done"
  if (!plan.workoutName && !plan.workout) return "rest"
  if (plan.missed || (!day.isToday && !day.isFuture)) return "missed"
  return "planned"
}

// Phones: a tall pill, since seven columns leave ~44px, too tight for three
// lines in a circle. From md up there is room for true circles.
const CIRCLE_CLASS_NAME =
  "flex h-16 w-full max-w-16 min-w-0 flex-col items-center justify-center gap-0.5 justify-self-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:aspect-square md:h-auto md:max-w-[4.5rem]"

/**
 * One row of day circles on desktop, using the same visual vocabulary as the
 * mobile greeting strip: checkmark for trained, dash for missed, split-colored
 * dot for planned, and neutral for rest.
 */
export function WeekStrip({ getDayPlan }: { getDayPlan: (date: Date) => WeekDayPlan }) {
  const { locale, messages } = useLocale()
  const copy = messages.dashboard
  const todayKey = useTodayKey()

  const thisWeekButton = (
    <Link
      href="/schedule"
      className="hidden h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:inline-flex"
    >
      <CalendarDays className="size-4 text-primary" aria-hidden="true" />
      {copy.thisWeek}
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
    </Link>
  )

  if (!todayKey) {
    return (
      <div className="flex items-center gap-4 lg:gap-6" aria-hidden="true">
        <Skeleton className="hidden h-11 w-32 shrink-0 rounded-xl md:block" />
        <div className="grid min-w-0 flex-1 grid-cols-7 gap-1.5 md:gap-3">
          {Array.from({ length: 7 }, (_value, index) => (
            <Skeleton key={index} className="h-16 w-full max-w-16 justify-self-center rounded-full md:aspect-square md:h-auto md:max-w-[4.5rem]" />
          ))}
        </div>
      </div>
    )
  }

  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"

  return (
    <section className="flex items-center gap-4 lg:gap-6">
      {thisWeekButton}

      <nav aria-label={copy.thisWeekDays} className="grid min-w-0 flex-1 grid-cols-7 gap-1.5 md:gap-3">
        {mondayWeek(todayKey).map(({ date, isFuture, isToday }) => {
          const plan = getDayPlan(date)
          const status = resolveDayStatus(plan, { isFuture, isToday })
          const weekday = shortWeekday(date, dateLocale)
          const statusLabel =
            status === "done"
              ? copy.dayDone
              : status === "missed"
                ? copy.dayMissed
                : status === "planned"
                  ? copy.dayPlanned
                  : copy.rest
          const splitColor = plan.workout ? TAG_DOT_COLOR[inferRoutineTag(plan.workout)] : "var(--primary)"

          return (
            <Link
              key={date.toISOString()}
              href="/schedule"
              aria-current={isToday ? "date" : undefined}
              aria-label={`${weekday} ${date.getDate()}, ${statusLabel}${plan.workoutName ? `: ${plan.workoutName}` : ""}`}
              title={plan.workoutName ?? copy.rest}
              className={cn(
                CIRCLE_CLASS_NAME,
                isToday
                  ? "border-primary bg-primary text-primary-foreground shadow-[0_10px_28px_-12px_var(--primary)]"
                  : "day-card-glow bg-card text-foreground hover:bg-surface-hover",
              )}
            >
              <span className="flex h-3.5 items-center justify-center" aria-hidden="true">
                {status === "done" ? (
                  <CircleCheck className={cn("size-3.5", isToday ? "text-primary-foreground" : "text-success-text")} strokeWidth={2.25} />
                ) : status === "missed" ? (
                  <span className="h-0.5 w-3 rounded-full bg-muted-foreground/60" />
                ) : status === "planned" ? (
                  <span
                    className="size-2 rounded-full"
                    style={{ background: isToday ? "var(--primary-foreground)" : splitColor }}
                  />
                ) : (
                  <span className={cn("size-1.5 rounded-full", isToday ? "bg-primary-foreground/60" : "bg-muted-foreground/30")} />
                )}
              </span>
              <span
                className={cn(
                  "truncate text-[11px] font-medium leading-none md:text-xs",
                  isToday ? "text-primary-foreground/85" : "text-muted-foreground",
                )}
              >
                {weekday}
              </span>
              <span className="font-mono text-lg font-semibold leading-none tnum md:text-xl">{date.getDate()}</span>
            </Link>
          )
        })}
      </nav>
    </section>
  )
}
