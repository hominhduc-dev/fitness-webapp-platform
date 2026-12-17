"use client"

import { formatDistanceToNow } from "date-fns"
import { enUS, vi } from "date-fns/locale"
import { ChevronRight } from "lucide-react"
import { useEffect, useState } from "react"

import { useAuth } from "@/components/providers/auth-provider"
import { useLocale } from "@/components/providers/locale-provider"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { WorkoutLogReview } from "@/components/workout/workout-log-review"
import { TAG_DOT_COLOR } from "@/lib/fitness/routine-tag"
import type { WorkoutLog } from "@/lib/types"

// ---------------------------------------------------------------------------
// Kind color map — matches workout page / progress page
// ---------------------------------------------------------------------------

function kindColor(kind?: string | null) {
  return kind ? ((TAG_DOT_COLOR as Record<string, string>)[kind === "full_body" ? "full" : kind] ?? "var(--border)") : "var(--border)"
}

// ---------------------------------------------------------------------------
// Single activity row
// ---------------------------------------------------------------------------

function ActivityRow({
  locale,
  log,
  messages,
  onSelect,
  weightUnitLabel,
}: {
  locale: string
  log: WorkoutLog
  messages: ReturnType<typeof useLocale>["messages"]
  onSelect: (log: WorkoutLog) => void
  weightUnitLabel: string
}) {
  const kColor = kindColor(log.workout.kind)
  const startedAt = log.startedAt
  const completedAt = log.completedAt
  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"

  const durationMins = completedAt
    ? Math.max(1, Math.round((completedAt.getTime() - startedAt.getTime()) / 60_000))
    : null

  const [ago, setAgo] = useState("")
  useEffect(() => {
    const dateFnsLocale = locale === "vi" ? vi : enUS
    const update = () =>
      setAgo(formatDistanceToNow(completedAt ?? startedAt, { addSuffix: true, locale: dateFnsLocale }))
    update()
    const timer = setInterval(update, 60_000)
    return () => clearInterval(timer)
  }, [completedAt, startedAt, locale])

  const dayNum = startedAt.getDate()
  const monthShort = startedAt.toLocaleDateString(dateLocale, { month: "short" })

  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-0">
      <button
        type="button"
        onClick={() => onSelect(log)}
        aria-label={`${messages.dashboard.reviewWorkout}: ${log.workout.name}`}
        className="group -mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-3 rounded-lg px-1.5 py-0.5 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* Date column */}
        <div className="w-8 shrink-0 text-center">
          <div className="label-micro leading-tight">{monthShort}</div>
          <div className="font-mono text-lg font-semibold leading-tight tnum text-foreground">
            {dayNum}
          </div>
        </div>

        {/* Kind bar */}
        <div className="h-8 w-0.5 shrink-0 rounded-sm" style={{ background: kColor }} />

        {/* Content */}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{log.workout.name}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 whitespace-nowrap font-mono text-micro tnum text-muted-foreground">
            {durationMins ? (
              <span>{durationMins} {messages.dashboard.min}</span>
            ) : null}
            <span>{log.exercises.length} {messages.dashboard.exercises}</span>
            {log.totalVolume ? (
              <span>
                {log.totalVolume >= 1000
                  ? `${(log.totalVolume / 1000).toFixed(1)}k`
                  : Math.round(log.totalVolume)}{" "}
                {weightUnitLabel}
              </span>
            ) : null}
            <span className="ml-auto">{ago}</span>
          </div>
        </div>

        {/* Coach comments badge */}
        {log.comments.length > 0 ? (
          <div className="shrink-0 rounded-full border border-primary/20 bg-primary-soft px-2 py-0.5 font-mono text-micro text-primary">
            {messages.dashboard.coachNotes(log.comments.length)}
          </div>
        ) : null}

        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </button>

      {/* Inline coach comments */}
      {log.comments.length > 0 ? (
        <div className="mt-3 space-y-2 pl-[3.25rem]">
          {log.comments.slice(-2).map((comment) => (
            <div
              key={comment.id}
              className="rounded-lg border border-border bg-muted px-3 py-2.5"
            >
              <p className="label-micro text-primary">{comment.authorName}</p>
              <p className="mt-1 text-sm text-muted-foreground">{comment.content}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Section
// ---------------------------------------------------------------------------

interface RecentActivityProps {
  emptyMessage?: string
  logs: WorkoutLog[]
  title?: string
}

export function RecentActivity({ emptyMessage, logs, title }: RecentActivityProps) {
  const { locale, messages } = useLocale()
  const { profile } = useAuth()
  const [selectedLog, setSelectedLog] = useState<WorkoutLog | null>(null)
  const weightUnitLabel = profile?.preferredWeightUnit === "lbs" ? "lbs" : "kg"
  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"

  return (
    <>
      <section className="h-full lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-3.5 lg:shadow-sm">
        <div className="mb-2 flex items-baseline gap-3">
          <span className="label-micro">{title ?? messages.dashboard.recentActivity}</span>
          <span className="font-mono text-micro tnum text-muted-foreground">{logs.length}</span>
        </div>

        {logs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-6 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              {emptyMessage ?? messages.dashboard.noRecentWorkouts}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2 lg:gap-0 lg:divide-y lg:divide-border">
            {logs.map((log) => (
              <ActivityRow
                key={log.id}
                log={log}
                locale={locale}
                messages={messages}
                onSelect={setSelectedLog}
                weightUnitLabel={weightUnitLabel}
              />
            ))}
          </div>
        )}
      </section>

      <Dialog open={Boolean(selectedLog)} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="flex max-h-[calc(100svh-2rem)] min-h-0 flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-2xl">
          {selectedLog ? (
            <>
              <DialogHeader className="shrink-0 border-b border-border px-4 py-4 pr-12 text-left sm:px-6 sm:pr-12">
                <DialogTitle>{selectedLog.workout.name}</DialogTitle>
                <DialogDescription>
                  {selectedLog.startedAt.toLocaleDateString(dateLocale, {
                    day: "numeric",
                    month: "short",
                    weekday: "short",
                    year: "numeric",
                  })}
                </DialogDescription>
              </DialogHeader>
              <WorkoutLogReview log={selectedLog} />
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
