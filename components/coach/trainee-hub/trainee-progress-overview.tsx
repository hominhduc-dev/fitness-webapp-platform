"use client"

import { Activity, BellRing, CheckCircle2, ChevronRight, Dumbbell, Gauge, ListChecks, TrendingUp } from "lucide-react"
import Link from "next/link"
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { ConsistencyCard } from "@/components/progress/overview/consistency-card"
import { MuscleZoneCard } from "@/components/progress/overview/muscle-zone-card"
import { Sparkline } from "@/components/progress/overview/sparkline"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { FilterChip } from "@/components/ui/filter-chip"
import { Skeleton } from "@/components/ui/skeleton"
import type { CoachTraineeProgressOverview } from "@/lib/fitness/api"
import { buildConsistencyGrid, buildStrengthCards } from "@/lib/fitness/progress-overview"
import { traineeActivityMessages } from "@/lib/i18n/messages/trainee-activity"
import { useCoachTraineeProgress } from "@/lib/queries/coach"
import { cn } from "@/lib/utils"

/**
 * A trainee's progress as their coach reads it, most actionable first: what
 * needs attention, whether the program is producing strength, which muscles
 * are under- or over-dosed, how recovery is trending, whether the trainee
 * follows the engine, and how consistent they are.
 */

type Messages = ReturnType<typeof useLocale>["messages"]
type Data = CoachTraineeProgressOverview

const LOW_READINESS = 50
const STRENGTH_LIFTS = 6

function subscribeToNothing() {
  return () => {}
}

/** Today on the client only, so the consistency grid never renders a day the browser disagrees with. */
function useClientToday() {
  return useSyncExternalStore(subscribeToNothing, () => new Date().toDateString(), () => null)
}

function Block({ children, className, hint, icon, title }: { children: ReactNode; className?: string; hint?: string; icon: ReactNode; title: string }) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-sm @lg:p-5", className)}>
      <div className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary [&_svg]:size-4" aria-hidden="true">
          {icon}
        </span>
        <h2 className="min-w-0 [overflow-wrap:anywhere] text-base font-semibold text-foreground">{title}</h2>
      </div>
      {hint ? <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p> : null}
      <div className="mt-3 min-w-0">{children}</div>
    </section>
  )
}

function alertHref(traineeId: string, alert: Data["alerts"][number]) {
  return `/coach/trainees/${traineeId}/alerts/${alert.kind}?week=${alert.weekStart}`
}

function describeAlert(alert: Data["alerts"][number], messages: Messages) {
  const describe = messages.notificationCenter.copy.coachTraineeAlert
  if (alert.kind === "plateau") return describe.plateau(alert.exercises.join(", "))
  if (alert.kind === "missed_workouts") return describe.missedWorkouts(alert.completed ?? 0, alert.planned ?? 0)
  return describe.lowReadiness(alert.days ?? 0, alert.averageReadiness ?? 0)
}

/**
 * Compact alert strip for the Overview tab: stays a quiet one-line bar when
 * there are no open alerts, and expands into the full actionable list only when
 * something needs the coach's attention.
 */
export function TraineeAlertsBanner({
  onViewProgress,
  traineeId,
}: {
  onViewProgress?: () => void
  traineeId: string
}) {
  const { messages } = useLocale()
  const query = useCoachTraineeProgress(traineeId)
  const copy = messages.coachProgress.alerts
  const hubCopy = messages.traineeHub

  if (query.isPending) {
    return <Skeleton className="h-11 rounded-2xl" />
  }
  if (query.isError || !query.data) {
    return null
  }

  const alerts = query.data.alerts

  if (alerts.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 shadow-sm">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground sm:text-sm">
          <CheckCircle2 className="size-4 shrink-0 text-success-text" aria-hidden="true" />
          <span>{hubCopy.alertsAllClear}</span>
        </div>
        {onViewProgress ? (
          <button
            type="button"
            onClick={onViewProgress}
            className="inline-flex min-h-9 items-center gap-1 text-xs font-medium text-primary hover:underline pointer-coarse:min-h-11 sm:text-sm"
          >
            {hubCopy.viewProgress}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    )
  }

  return (
    <Block icon={<BellRing />} title={copy.title}>
      <ul className="divide-y divide-border">
        {alerts.map((alert) => (
          <li key={alert.id}>
            <Link
              href={alertHref(traineeId, alert)}
              className="grid grid-cols-[1fr_auto] items-center gap-2 py-3 @xl:grid-cols-[auto_1fr_auto] @xl:gap-3"
            >
              <span className="justify-self-start rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-text">
                {messages.coachAlert.kind[alert.kind]}
              </span>
              <span className="col-span-full min-w-0 text-sm text-foreground [overflow-wrap:anywhere] @xl:col-auto">
                {describeAlert(alert, messages)}
                {!alert.read ? <span className="ml-1.5 text-[11px] font-semibold text-primary">{copy.unread}</span> : null}
              </span>
              <span className="col-start-2 row-start-1 flex items-center text-xs text-primary @xl:col-start-3">
                {copy.open}
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Block>
  )
}

function StrengthBlock({ data, locale, messages, traineeId }: { data: Data; locale: string; messages: Messages; traineeId: string }) {
  const copy = messages.coachProgress.strength
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const cards = useMemo(
    () => buildStrengthCards(data.dashboard.strengthProgress, data.dashboard.recentPRs.map((pr) => pr.exerciseName), STRENGTH_LIFTS)
      .filter((card) => card.values.length > 0),
    [data.dashboard],
  )
  const plateauAlert = (name: string) => data.alerts.find((alert) => alert.kind === "plateau" && alert.exercises.includes(name))

  return (
    <Block icon={<TrendingUp />} title={copy.title} hint={copy.hint}>
      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {cards.map((card) => {
            const status = data.liftStatuses[card.exerciseName] ?? "insufficient_data"
            const alert = status === "stalled" ? plateauAlert(card.exerciseName) : undefined
            const chip = (
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-px text-[10.5px] font-semibold",
                  status === "progressing" && "bg-success-soft text-success-text",
                  status === "stalled" && "bg-warning-soft text-warning-text",
                  status === "insufficient_data" && "bg-muted text-muted-foreground",
                )}
              >
                {copy.status[status]}
                {alert ? <ChevronRight className="size-3" aria-hidden="true" /> : null}
              </span>
            )
            return (
              <li key={card.key} className="flex min-w-0 items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="min-w-0 text-sm font-medium text-foreground [overflow-wrap:anywhere]">{card.exerciseName}</span>
                    {alert ? <Link href={alertHref(traineeId, alert)}>{chip}</Link> : chip}
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-foreground">
                    {card.current == null ? "—" : number.format(card.current)}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">kg</span>
                    {card.changePct != null ? (
                      <span
                        className={cn(
                          "ml-2 text-xs font-semibold tnum",
                          card.changePct > 0 ? "text-success-text" : card.changePct < 0 ? "text-destructive-text" : "text-muted-foreground",
                        )}
                      >
                        {card.changePct > 0 ? "▲ +" : card.changePct < 0 ? "▼ " : ""}{card.changePct}%
                      </span>
                    ) : null}
                  </p>
                </div>
                <Sparkline values={card.values} className="h-8 w-20 shrink-0 text-primary" />
              </li>
            )
          })}
        </ul>
      )}
    </Block>
  )
}

function VolumeBlock({ data, messages }: { data: Data; messages: Messages }) {
  const copy = messages.coachProgress.volume
  const labels = messages.volumeRecovery.muscleLabels as Record<string, string>
  const muscles = data.volume?.muscles ?? []
  const changes = muscles.filter((muscle) => muscle.recommendation.action !== "maintain")

  return (
    <Block icon={<Dumbbell />} title={copy.title} hint={copy.hint}>
      {muscles.every((muscle) => muscle.effectiveSets <= 0) ? (
        <p className="text-sm text-muted-foreground">{copy.empty}</p>
      ) : (
        <MuscleZoneCard muscles={muscles} />
      )}
      <div className="mt-4 border-t border-border pt-3">
        <p className="text-xs font-medium text-foreground">{copy.changesTitle}</p>
        {changes.length === 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">{copy.noChanges}</p>
        ) : (
          <ul className="mt-1.5 space-y-1.5">
            {changes.map((muscle) => (
              <li key={muscle.muscleSlug} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs">
                <span className="min-w-0 text-foreground">
                  <span className="font-medium">{labels[muscle.muscleSlug] ?? muscle.muscleSlug}</span>
                  <span className="ml-1.5 text-muted-foreground">
                    {messages.trainingRecommendation.muscle[muscle.recommendation.action]} ·{" "}
                    {copy.sets(muscle.recommendation.currentSets, muscle.recommendation.recommendedSets)}
                  </span>
                </span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-px text-[10.5px] font-semibold",
                    muscle.recommendation.status === "dismissed" ? "bg-warning-soft text-warning-text"
                      : muscle.recommendation.status === "pending" ? "bg-muted text-muted-foreground"
                        : "bg-success-soft text-success-text",
                  )}
                >
                  {copy.status[muscle.recommendation.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Block>
  )
}

function ReadinessBlock({ data, locale, messages }: { data: Data; locale: string; messages: Messages }) {
  const copy = messages.coachProgress.readiness
  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"
  const day = useMemo(() => new Intl.DateTimeFormat(dateLocale, { day: "numeric", month: "short", timeZone: "UTC" }), [dateLocale])
  const entries = useMemo(
    () =>
      data.recovery.entries
        .slice()
        .sort((left, right) => left.checkInDate.localeCompare(right.checkInDate))
        .map((entry) => ({
          dateLabel: day.format(new Date(`${entry.checkInDate}T00:00:00Z`)),
          score: entry.readinessScore ?? 0,
          hasScore: entry.readinessScore != null,
          sleepHours: entry.sleepMinutes != null ? Math.round((entry.sleepMinutes / 60) * 10) / 10 : null,
        })),
    [data.recovery.entries, day],
  )
  const average = data.recovery.averages.readinessScore
  const sleep = data.recovery.averages.sleepMinutes

  return (
    <Block icon={<Gauge />} title={copy.title}>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.empty}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-sm">
            {average != null ? <span className="rounded-xl bg-primary-soft px-3 py-2 font-semibold text-primary">{copy.average(Math.round(average))}</span> : null}
            {sleep != null ? <span className="rounded-xl bg-surface-subtle px-3 py-2 font-medium text-foreground">{copy.sleep(Math.round((sleep / 60) * 10) / 10)}</span> : null}
          </div>
          <div className="mt-3 h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={entries} margin={{ bottom: 0, left: -24, right: 4, top: 8 }}>
                <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="dateLabel"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  minTickGap={16}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 50, 100]}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                />
                <ReferenceLine y={LOW_READINESS} stroke="var(--warning)" strokeDasharray="4 4" />
                <Tooltip
                  cursor={{ fill: "var(--muted)" }}
                  formatter={(value: number, _name, item) => {
                    const payload = item.payload as { hasScore?: boolean; sleepHours?: number | null } | undefined
                    if (!payload?.hasScore) return ["—", messages.traineeHub.readiness]
                    const sleepText = payload.sleepHours != null ? ` · ${copy.sleep(payload.sleepHours)}` : ""
                    return [`${value}/100${sleepText}`, messages.traineeHub.readiness]
                  }}
                  contentStyle={{
                    background: "var(--card)",
                    border: "1px solid var(--border)",
                    borderRadius: 12,
                    color: "var(--foreground)",
                    fontSize: 12,
                  }}
                  itemStyle={{ color: "var(--foreground)" }}
                  labelStyle={{ color: "var(--muted-foreground)", fontWeight: 600 }}
                />
                <Bar dataKey="score" radius={[4, 4, 0, 0]} maxBarSize={24}>
                  {entries.map((entry, index) => (
                    <Cell
                      key={`${entry.dateLabel}-${index}`}
                      fill={!entry.hasScore ? "transparent" : entry.score < LOW_READINESS ? "var(--warning)" : "var(--success)"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">{copy.threshold}</p>
        </>
      )}
    </Block>
  )
}

function ComplianceBlock({ data, messages }: { data: Data; messages: Messages }) {
  const copy = messages.coachProgress.compliance
  // Versions are summed: the coach asks how the trainee follows, not which engine build.
  const rows = useMemo(() => {
    const byAction = new Map<string, { followed: number; modified: number; notAttempted: number; partial: number; rolledBack: number; judged: number; shown: number }>()
    for (const row of data.telemetry) {
      const entry = byAction.get(row.action) ?? { followed: 0, judged: 0, modified: 0, notAttempted: 0, partial: 0, rolledBack: 0, shown: 0 }
      entry.followed += row.compliance.followed
      entry.partial += row.compliance.partial
      entry.modified += row.compliance.modified
      entry.notAttempted += row.compliance.not_attempted
      entry.rolledBack += row.outcomes.rolled_back
      entry.judged += row.outcomes.successful + row.outcomes.maintained + row.outcomes.regressed + row.outcomes.rolled_back
      entry.shown += row.shown
      byAction.set(row.action, entry)
    }
    return Array.from(byAction.entries()).sort((left, right) => right[1].shown - left[1].shown)
  }, [data.telemetry])

  const segments = [
    { className: "bg-success", key: "followed", label: copy.followed },
    { className: "bg-success/40", key: "partial", label: copy.partial },
    { className: "bg-warning", key: "modified", label: copy.modified },
    { className: "bg-muted-foreground/40", key: "notAttempted", label: copy.notAttempted },
  ] as const

  return (
    <Block icon={<ListChecks />} title={copy.title} hint={copy.hint}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.empty}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map(([action, row]) => {
            const evaluated = row.followed + row.partial + row.modified + row.notAttempted
            return (
              <li key={action}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-foreground">{copy.action[action as keyof typeof copy.action] ?? action}</span>
                  <span className="text-xs text-muted-foreground">{copy.shown(row.shown)}</span>
                </div>
                {evaluated > 0 ? (
                  <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
                    {segments.map((segment) => (
                      <div key={segment.key} className={segment.className} style={{ width: `${(row[segment.key] / evaluated) * 100}%` }} />
                    ))}
                  </div>
                ) : null}
                <p className="mt-1 text-[11px] tnum text-muted-foreground">
                  {evaluated > 0 ? segments.map((segment) => `${segment.label} ${Math.round((row[segment.key] / evaluated) * 100)}%`).join(" · ") : null}
                  {row.judged > 0 ? `${evaluated > 0 ? " · " : ""}${copy.rollback(Math.round((row.rolledBack / row.judged) * 100))}` : null}
                </p>
              </li>
            )
          })}
        </ul>
      )}
    </Block>
  )
}

function ConsistencyBlock({ data, messages }: { data: Data; messages: Messages }) {
  const today = useClientToday()
  const grid = useMemo(() => (today ? buildConsistencyGrid(data.consistencyDays, new Date(today), 12) : null), [data.consistencyDays, today])
  return (
    <Block icon={<Activity />} title={messages.coachProgress.consistency.title} className="col-span-full">
      {grid ? <ConsistencyCard activeDays={grid.activeDays} columns={grid.columns} weekStreak={grid.weekStreak} /> : <Skeleton className="h-28 rounded-xl" />}
    </Block>
  )
}

const PROGRESS_GROUPS = ["all", "training", "recovery", "habits"] as const

export function TraineeProgressOverview({ traineeId }: { traineeId: string }) {
  const { locale, messages } = useLocale()
  const query = useCoachTraineeProgress(traineeId)
  const [group, setGroup] = useState<(typeof PROGRESS_GROUPS)[number]>("all")
  const copy = traineeActivityMessages[locale]

  if (query.isPending) {
    return (
      <div className="grid gap-4 @4xl:grid-cols-2">
        {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-48 rounded-2xl" />)}
      </div>
    )
  }
  if (!query.data) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
        {messages.coachProgress.loadError}
        <Button type="button" size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {copy.retry}
        </Button>
      </div>
    )
  }

  const data = query.data
  return (
    <div className="min-w-0 space-y-4">
      <div role="group" aria-label={copy.progressFilter} className="flex flex-wrap gap-2">
        {PROGRESS_GROUPS.map((key) => (
          <FilterChip key={key} active={group === key} aria-pressed={group === key} onClick={() => setGroup(key)}>
            {copy[key]}
          </FilterChip>
        ))}
      </div>
      <div className={cn("grid min-w-0 gap-4", (group === "all" || group === "training") && "@4xl:grid-cols-2")}>
        {group === "all" || group === "training" ? (
          <>
            <StrengthBlock data={data} locale={locale} messages={messages} traineeId={traineeId} />
            <VolumeBlock data={data} messages={messages} />
          </>
        ) : null}
        {group === "all" || group === "recovery" ? (
          <ReadinessBlock data={data} locale={locale} messages={messages} />
        ) : null}
        {group === "all" || group === "habits" ? (
          <>
            <ComplianceBlock data={data} messages={messages} />
            <ConsistencyBlock data={data} messages={messages} />
          </>
        ) : null}
      </div>
    </div>
  )
}
