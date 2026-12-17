"use client"

import { AlertTriangle, CheckCircle2, ChevronRight, Coffee, Users } from "lucide-react"
import Link from "next/link"

import {
  deriveTraineeStatus,
  getInitials,
  TRAINEE_STATUS_DOT,
  traineeStatusLabel,
  weekPercent,
} from "@/components/coach/trainee-hub/trainee-status"
import { useLocale } from "@/components/providers/locale-provider"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { fetchCoachTrainees } from "@/lib/fitness/api"
import { useCoachData } from "@/lib/queries/coach-data"
import { queryKeys } from "@/lib/queries/keys"
import { cn } from "@/lib/utils"

export function TraineeHubEmpty() {
  const { messages } = useLocale()
  const copy = messages.traineeHub
  const { data: trainees = [], isPending } = useCoachData(queryKeys.coach.trainees(), fetchCoachTrainees)

  if (isPending || trainees.length === 0) {
    return (
      <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/60 px-6 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
          <Users className="size-5" aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-base font-semibold text-foreground">{copy.emptyTitle}</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">{copy.emptyCopy}</p>
      </div>
    )
  }

  const onTrack = trainees.filter((trainee) => deriveTraineeStatus(trainee) === "on-track")
  const behind = trainees
    .filter((trainee) => deriveTraineeStatus(trainee) === "behind")
    .sort((left, right) => (weekPercent(left) ?? 0) - (weekPercent(right) ?? 0))
  const rest = trainees.filter((trainee) => deriveTraineeStatus(trainee) === "rest")
  const featured = behind.length > 0 ? behind.slice(0, 6) : trainees.slice(0, 6)

  const summaryCards = [
    {
      count: onTrack.length,
      icon: CheckCircle2,
      label: traineeStatusLabel("on-track", messages),
      tone: "bg-success-soft text-success-text",
    },
    {
      count: behind.length,
      icon: AlertTriangle,
      label: traineeStatusLabel("behind", messages),
      tone: "bg-warning-soft text-warning-text",
    },
    {
      count: rest.length,
      icon: Coffee,
      label: traineeStatusLabel("rest", messages),
      tone: "bg-muted text-muted-foreground",
    },
  ]

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Users className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-foreground">{copy.hubSummaryTitle}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{copy.hubSummaryCopy}</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          {summaryCards.map((item) => (
            <div key={item.label} className="rounded-xl border border-border bg-surface-subtle p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className={cn("inline-flex size-8 items-center justify-center rounded-lg", item.tone)}>
                  <item.icon className="size-4" aria-hidden="true" />
                </span>
                <span className="font-mono text-2xl font-semibold tnum text-foreground">{item.count}</span>
              </div>
              <p className="mt-2 truncate text-xs font-medium text-muted-foreground">{item.label}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-foreground">
            {behind.length > 0 ? copy.hubNeedsAttention : copy.hubActiveRoster}
          </h2>
          {behind.length === 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-medium text-success-text">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              {copy.hubAllOnTrack}
            </span>
          ) : null}
        </div>

        <ul className="mt-3 divide-y divide-border">
          {featured.map((trainee) => {
            const status = deriveTraineeStatus(trainee)
            const percent = weekPercent(trainee)
            return (
              <li key={trainee.id}>
                <Link
                  href={`/coach/trainees/${trainee.id}`}
                  prefetch
                  className="group flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-surface-hover"
                >
                  <Avatar className="size-10 shrink-0">
                    <AvatarImage src={trainee.avatar ?? undefined} alt="" />
                    <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary">
                      {getInitials(trainee.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">{trainee.name}</p>
                      <span
                        className={cn("size-2 shrink-0 rounded-full", TRAINEE_STATUS_DOT[status])}
                        title={traineeStatusLabel(status, messages)}
                      />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {trainee.activeProgramName ?? copy.noProgram}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-xs font-semibold tnum text-foreground">
                      {percent === null ? copy.noSessionsThisWeek : copy.percentThisWeek(percent)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {traineeStatusLabel(status, messages)}
                    </p>
                  </div>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
