"use client"

import { ChevronRight, ClipboardList, Dumbbell, Users } from "lucide-react"
import Link from "next/link"

import { getInitials, weekPercent } from "@/components/coach/trainee-hub/trainee-status"
import { useLocale } from "@/components/providers/locale-provider"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { MetricCard } from "@/components/ui/metric-card"
import { Progress } from "@/components/ui/progress"
import { ProgressRing } from "@/components/ui/progress-ring"
import { Skeleton } from "@/components/ui/skeleton"
import { fetchCoachTrainees } from "@/lib/fitness/api"
import { coachDashboardMessages } from "@/lib/i18n/messages/coach-dashboard"
import { useCoachData, useCoachNavCounts } from "@/lib/queries/coach-data"
import { queryKeys } from "@/lib/queries/keys"

export function CoachStatsCards() {
  const { locale, messages } = useLocale()
  const { coach, shell, common } = messages
  const copy = coachDashboardMessages[locale]
  const counts = useCoachNavCounts()
  const roster = useCoachData(queryKeys.coach.trainees(), fetchCoachTrainees)
  const trainees = roster.data
  const workouts = trainees?.reduce((sum, trainee) => sum + trainee.thisWeekWorkouts, 0)
  const planned = trainees?.reduce((sum, trainee) => sum + (trainee.plannedSessionsPerWeek ?? 0), 0)
  // Match the dashboard's team-wide mean, including clients without scheduled sessions.
  const average = trainees?.length
    ? Math.round(trainees.reduce((sum, trainee) => sum + (trainee.completionRate ?? 0), 0) / trainees.length)
    : trainees ? 0 : null
  const metrics = [
    { title: shell.clients, value: counts.data?.trainees ?? trainees?.length, icon: Users, href: "/coach/trainees" },
    { title: shell.programs, value: counts.data?.programs, icon: ClipboardList, href: "/coach/programs" },
    { title: coach.workoutsThisWeek, value: workouts, icon: Dumbbell, href: "#weekly-activity" },
  ]

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {metrics.map(({ title, value, icon, href }) => (
          <Link key={href} href={href} className="min-w-0 rounded-2xl last:col-span-2 focus-visible:ring-2 focus-visible:ring-ring sm:last:col-span-1">
            <MetricCard
              className="h-full rounded-2xl border-border bg-card px-2.5 py-3 transition-colors hover:border-primary/50 sm:p-4"
              variant="glass"
              title={title}
              icon={icon}
              value={value ?? "—"}
              tone="primary"
            />
          </Link>
        ))}
      </div>
      {(counts.isError || roster.isError) && (
        <Button variant="outline" className="justify-self-center" onClick={() => {
          if (counts.isError) void counts.refetch()
          if (roster.isError) void roster.refetch()
        }}>
          {common.tryAgain}
        </Button>
      )}
      <section id="weekly-activity" className="grid scroll-mt-24 items-start gap-4 lg:grid-cols-[minmax(14rem,1fr)_2fr]">
        <Card className="flex items-center gap-4 rounded-2xl p-4 lg:flex-col lg:py-8 lg:text-center">
          <ProgressRing value={(average ?? 0) / 100} className="size-20 lg:size-36">
            <span className="text-xl font-bold tabular-nums tracking-tight text-foreground lg:text-3xl">
              {average === null ? "—" : `${average}%`}
            </span>
          </ProgressRing>
          <div>
            <h2 className="font-semibold tracking-tight">{coach.averageCompletion}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{coach.basedOnAssignedWorkload}</p>
            {planned !== undefined && <p className="mt-2 text-sm font-medium text-primary">{copy.plannedSessions(planned)}</p>}
          </div>
        </Card>
        <Card className="min-w-0 rounded-2xl">
          <h2 className="border-b border-border p-4 font-semibold tracking-tight">{coach.weeklyActivity}</h2>
          {roster.isPending && <Skeleton className="m-4 h-24" aria-label={common.loading} />}
          {trainees?.length === 0 && <p className="p-5 text-sm text-muted-foreground">{coach.noTrainees}</p>}
          <ul className="divide-y divide-border">
            {trainees?.map((trainee) => {
              const percent = weekPercent(trainee)
              return (
                <li key={trainee.id}>
                  <Link
                    href={`/coach/trainees/${trainee.id}`}
                    prefetch={false}
                    className="flex items-center gap-3 p-4 transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <Avatar className="size-9">
                      <AvatarImage alt="" src={trainee.avatar ?? undefined} />
                      <AvatarFallback className="bg-primary-soft text-xs text-primary">{getInitials(trainee.name)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate font-semibold">{trainee.name}</span>
                        <span className="shrink-0 font-medium tabular-nums">
                          {trainee.thisWeekWorkouts}
                          {percent !== null && <span className="text-muted-foreground"> / {trainee.plannedSessionsPerWeek}</span>}
                        </span>
                      </div>
                      {percent === null ? (
                        <p className="text-xs text-muted-foreground">{copy.plannedSessions(0)}</p>
                      ) : (
                        <Progress className="mt-2 h-1.5" value={percent} aria-label={messages.traineeHub.percentThisWeek(percent)} />
                      )}
                    </div>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              )
            })}
          </ul>
        </Card>
      </section>
    </div>
  )
}
