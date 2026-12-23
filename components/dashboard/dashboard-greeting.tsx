"use client"

import Link from "next/link"
import { CircleCheck, Flame, Scale, Sparkles, User } from "lucide-react"
import { useSyncExternalStore } from "react"

import { NotificationBell } from "@/components/layout/notification-bell"
import { SyncStatusBadge } from "@/components/offline/sync-status-badge"
import { useLocale } from "@/components/providers/locale-provider"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import type { fetchDashboard } from "@/lib/fitness/api"
import { WeekDayCellContent, weekDayCellClass } from "@/components/layout/week-day-cell"
import { WEEK_STRIP_GRID_CLASS } from "@/components/layout/week-strip-layout"
import { inferRoutineTag, TAG_DOT_COLOR } from "@/lib/fitness/routine-tag"
import { shortWeekday } from "@/lib/i18n/weekday"
import { cn } from "@/lib/utils"

const subscribeNever = () => () => {}

function todayKey() {
  const today = new Date()
  return `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`
}

function useTodayKey() {
  return useSyncExternalStore<string | null>(subscribeNever, todayKey, () => null)
}

function mobileWeek(today: string | null, locale: string) {
  if (!today) return null

  const [year, month, day] = today.split("-").map(Number)
  const current = new Date(year, month - 1, day)
  const monday = new Date(current)
  monday.setDate(current.getDate() - ((current.getDay() + 6) % 7))

  return Array.from({ length: 7 }, (_value, index) => {
    const date = new Date(monday)
    date.setDate(monday.getDate() + index)
    return {
      date,
      isFuture: date.getTime() > current.getTime(),
      isToday: date.getTime() === current.getTime(),
      weekday: shortWeekday(date, locale),
    }
  })
}

type ScheduleEntry = Awaited<ReturnType<typeof fetchDashboard>>["scheduleEntries"][number]
type DayStatus = "done" | "missed" | "planned" | "rest"

/**
 * What a day of the week strip says: trained, planned but missed (a past day
 * whose session never got logged), planned, or rest.
 */
function dayStatus(entry: ScheduleEntry | undefined, day: { isFuture: boolean; isToday: boolean }): DayStatus {
  if (entry?.isCompleted) return "done"
  if (!entry?.workout) return "rest"
  if (entry.isMissed || (!day.isToday && !day.isFuture)) return "missed"
  return "planned"
}

/** ✓ trained, a dash for missed, a dot in the session's split colour for planned. */
function WorkoutDayIndicator({ entry, isToday, status }: { entry: ScheduleEntry | undefined; isToday: boolean; status: DayStatus | null }) {
  if (status === "done") {
    return <CircleCheck className={cn("size-4", isToday ? "text-primary-foreground" : "text-success-text")} strokeWidth={2.25} />
  }
  if (status === "missed") return <span className="h-0.5 w-3 rounded-full bg-muted-foreground/60" />
  if (status === "planned" && entry?.workout) {
    return (
      <span
        className="size-2 rounded-full"
        style={{ background: isToday ? "var(--primary-foreground)" : TAG_DOT_COLOR[inferRoutineTag(entry.workout)] }}
      />
    )
  }
  return null
}

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase()
}

/** Vietnamese names end with the given name; most others start with it. */
function givenName(fullName: string, locale: string) {
  const parts = fullName.trim().split(/\s+/)
  return (locale === "vi" ? parts.at(-1) : parts[0]) ?? ""
}

function openMobileMoreMenu() {
  window.dispatchEvent(new CustomEvent("yeahbuddy:open-mobile-more"))
}

export function DashboardGreeting({
  avatar,
  fullName,
  scheduleEntries,
  streakWeeks,
}: {
  avatar?: string | null
  fullName: string
  scheduleEntries: Awaited<ReturnType<typeof fetchDashboard>>["scheduleEntries"]
  streakWeeks: number
}) {
  const { locale, messages } = useLocale()
  const copy = messages.dashboard
  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"
  const currentWeek = mobileWeek(useTodayKey(), dateLocale)
  const today = currentWeek?.find((day) => day.isToday)?.date
  // Blank on the server, which does not know the viewer's date.
  const dateLabel = today?.toLocaleDateString(dateLocale, { day: "numeric", month: "long", weekday: "long" }) ?? "\u00a0"
  const greeting = `${copy.hello} ${givenName(fullName, locale)}`
  const entryFor = (date: Date) =>
    scheduleEntries.find(
      (item) =>
        item.date.getFullYear() === date.getFullYear() && item.date.getMonth() === date.getMonth() && item.date.getDate() === date.getDate(),
    )

  return (
    <section className="min-w-0">
      <div className="min-w-0 md:hidden">
        <div className="fixed inset-x-0 top-0 z-50 flex items-center justify-between gap-2 bg-background pb-2 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[calc(0.45rem+env(safe-area-inset-top))]">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex shrink-0 flex-col items-center">
              <button
                type="button"
                aria-label={messages.common.openNavigation}
                onClick={openMobileMoreMenu}
                className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Avatar className="size-11 border border-border bg-muted">
                  {avatar ? <AvatarImage src={avatar} alt={fullName} className="object-cover" /> : null}
                  <AvatarFallback className="bg-muted text-sm font-semibold text-foreground">
                    {initials(fullName) || <User className="size-5" aria-hidden="true" />}
                  </AvatarFallback>
                </Avatar>
              </button>
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs leading-tight text-muted-foreground first-letter:uppercase">{dateLabel}</p>
              <h1 className="mt-0.5 truncate text-xl font-bold leading-tight tracking-[-0.02em] text-foreground">{greeting}</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <SyncStatusBadge />
            <Link
              href="/progress"
              className="inline-flex h-8 items-center gap-1 rounded-full bg-primary-soft px-3 text-xs font-semibold leading-none text-primary"
            >
              <Flame className="size-3.5 max-[359px]:hidden" aria-hidden="true" />
              {copy.weekStreak(streakWeeks)}
            </Link>
            <NotificationBell
              className="size-10 bg-transparent text-foreground hover:bg-muted/40 [&_svg]:size-6"
              side="bottom"
            />
          </div>
        </div>
        {/* Exactly the fixed bar's height (0.45rem top + 2.75rem avatar + 0.5rem
            bottom), so the strip below sits the same `pt-page` gap under the
            greeting as every other page's content sits under its title. */}
        <div aria-hidden="true" className="h-[calc(3.7rem+env(safe-area-inset-top))]" />

        <nav
          aria-label={copy.thisWeekDays}
          className={WEEK_STRIP_GRID_CLASS}
        >
          {(currentWeek ?? Array.from({ length: 7 }, () => null)).map((day, index) => {
            const entry = day ? entryFor(day.date) : undefined
            const status = day ? dayStatus(entry, day) : null
            const statusLabel =
              status === "done" ? copy.dayDone : status === "missed" ? copy.dayMissed : status === "planned" ? copy.dayPlanned : copy.rest

            return (
              <Link
                key={day ? day.date.toISOString() : index}
                href="/schedule"
                aria-current={day?.isToday ? "date" : undefined}
                aria-label={day ? `${day.weekday} ${day.date.getDate()}, ${statusLabel}${entry?.workout ? `: ${entry.workout.name}` : ""}` : undefined}
                title={entry?.workout?.name ?? copy.rest}
                className={weekDayCellClass({ future: Boolean(day?.isFuture), isToday: Boolean(day?.isToday) })}
              >
                <WeekDayCellContent
                  weekday={day?.weekday ?? null}
                  date={day?.date.getDate() ?? null}
                  isToday={Boolean(day?.isToday)}
                  indicator={<WorkoutDayIndicator entry={entry} isToday={Boolean(day?.isToday)} status={status} />}
                />
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="hidden items-center justify-between gap-4 md:flex">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground first-letter:uppercase">{dateLabel}</p>
          <h1 className="mt-0.5 text-3xl font-bold leading-tight tracking-[-0.02em] text-foreground">{greeting}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <SyncStatusBadge />
          {/* Phones reach these two from the + button; the sidebar has neither. */}
          <Button asChild variant="ghost" size="sm" className="gap-2">
            <Link href="/trackweight?log=1">
              <Scale className="size-4" aria-hidden="true" />
              {copy.quickLogWeight}
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="gap-2">
            <Link href="/chat">
              <Sparkles className="size-4" aria-hidden="true" />
              {copy.aiCoach}
            </Link>
          </Button>
          <Link
            href="/progress"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary-soft px-4 text-sm font-semibold leading-none text-primary transition-colors hover:bg-primary/15"
          >
            <Flame className="size-4" aria-hidden="true" />
            {copy.weekStreak(streakWeeks)}
          </Link>
        </div>
      </div>
    </section>
  )
}
