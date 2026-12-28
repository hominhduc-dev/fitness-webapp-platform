import Link from "next/link"
import { Suspense } from "react"
import type { LucideIcon } from "lucide-react"
import { ArrowRight, CalendarPlus, CheckCheck, Dumbbell, Sparkles, TrendingUp, Users, AlertTriangle } from "lucide-react"

import { PendingRequestsPanel } from "@/components/coach/pending-requests-panel"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { requireAppSession, requireAppUser } from "@/lib/auth/server"
import { fetchCoachDashboard } from "@/lib/fitness/api"
import { agentMessages } from "@/lib/i18n/messages/agent"
import { coachDashboardMessages } from "@/lib/i18n/messages/coach-dashboard"
import { getServerLocale, getServerMessages } from "@/lib/i18n/server"
import { formatDateKey } from "@/lib/time-zone"
import { getServerTimeZone } from "@/lib/time-zone-server"
import { cn } from "@/lib/utils"
import { CoachDashboardLoading } from "./loading"

export const revalidate = 30

type Dashboard = Awaited<ReturnType<typeof fetchCoachDashboard>>
type Trainee = Dashboard["trainees"][number]
type Locale = Awaited<ReturnType<typeof getServerLocale>>

function getInitials(name: string) {
  return name.split(" ").filter(Boolean).map((part) => part[0]).join("").slice(0, 2)
}

function formatPercent(value: number) {
  return `${Math.max(0, Math.round(value))}%`
}

/** How many trainees the roster shows before deferring to the "view all" link. */
const ROSTER_LIMIT = 5

/**
 * Which trainees the dashboard roster shows: the ones furthest behind first.
 * The full list lives behind the "view all" link, so this only decides what is
 * worth a coach's first glance.
 *
 * A trainee with no completion rate yet sorts to the front rather than the
 * back — newly assigned or not logging at all is the case a coach most needs
 * to see, not one to hide. Ties break on name so the order stays put between
 * the page's 30-second revalidations instead of cards swapping for no reason.
 */
function selectRosterTrainees(trainees: readonly Trainee[]): Trainee[] {
  return [...trainees]
    .sort((left, right) => {
      const byCompletion = (left.completionRate ?? 0) - (right.completionRate ?? 0)
      return byCompletion !== 0 ? byCompletion : left.name.localeCompare(right.name)
    })
    .slice(0, ROSTER_LIMIT)
}

function getAdjustHref(trainee: Trainee) {
  const programId = trainee.assignedProgramIds?.[0]
  return programId ? `/coach/programs/${programId}?adjustTrainee=${trainee.id}` : `/coach/trainees/${trainee.id}`
}

function formatDateTime(value: Date, locale: Locale, timeZone: string | undefined) {
  return value.toLocaleString(locale === "vi" ? "vi-VN" : "en-US", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone,
  })
}

function CoachStatCard({ icon: Icon, title, value, subtitle, href, warning = false }: {
  icon: LucideIcon; title: string; value: number | string; subtitle?: string; href?: string; warning?: boolean
}) {
  const className = "min-w-0 rounded-2xl border border-border bg-card p-3 md:p-4"
  const content = (
    <>
      <div className="flex items-center gap-2">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl", warning ? "bg-warning-soft text-warning-text" : "bg-primary-soft text-primary")}>
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <p className="text-xs font-medium text-muted-foreground sm:text-sm">{title}</p>
        {href && <ArrowRight aria-hidden="true" className="ml-auto hidden size-4 text-muted-foreground sm:block" />}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3">
        <span className={cn("text-3xl font-bold tracking-tight tnum", warning && "text-warning-text")}>{value}</span>
        {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
      </div>
    </>
  )

  return href ? (
    <a href={href} className={cn(className, "block transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
      {content}
    </a>
  ) : <article className={className}>{content}</article>
}

async function CoachDashboardContent() {
  const [{ accessToken }, locale, messages, timeZone] = await Promise.all([
    requireAppSession({ role: "coach" }), getServerLocale(), getServerMessages(), getServerTimeZone(),
  ])
  const dashboard = await fetchCoachDashboard(accessToken)
  const copy = coachDashboardMessages[locale]
  const coach = messages.coach
  const todayKey = formatDateKey(new Date(), timeZone)
  const maxWorkouts = Math.max(...dashboard.activityByDay.map((day) => day.workouts), 1)
  const weekStart = dashboard.activityByDay[0]?.label
  const weekEnd = dashboard.activityByDay.at(-1)?.label

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 pb-6 pt-page md:px-6 md:pb-8">
      <section aria-labelledby="coach-week-title">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            {/* ShellPageTitle owns the page's h1, so this stays an h2: the
                first section's label, not a second top-level heading. */}
            <h2 id="coach-week-title" className="text-xl font-semibold tracking-tight">{copy.week}</h2>
            {weekStart && weekEnd ? <p className="mt-0.5 font-mono text-xs text-muted-foreground tnum">{weekStart} – {weekEnd}</p> : null}
          </div>
          <nav className="flex flex-wrap items-center gap-2" aria-label={coach.quickActionsTitle}>
            <Button asChild className="min-h-11 rounded-xl">
              <Link href="/coach/programs/new"><CalendarPlus aria-hidden="true" />{coach.createProgram}</Link>
            </Button>
            {[
              { href: "/coach/trainees", label: coach.clients, icon: Users },
              { href: "/coach/exercises", label: coach.exerciseLibraryTitle, icon: Dumbbell },
              { href: "/chat", label: agentMessages[locale].title, icon: Sparkles },
            ].map(({ href, label, icon: Icon }) => (
              <Button key={href} asChild variant="outline" size="icon" className="size-11 rounded-xl bg-card">
                <Link href={href} aria-label={label} title={label}><Icon aria-hidden="true" /></Link>
              </Button>
            ))}
          </nav>
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <CoachStatCard title={coach.totalTrainees} value={dashboard.summary.totalTrainees} subtitle={copy.plannedSessions(dashboard.summary.totalPlannedSessions)} icon={Users} />
          <CoachStatCard title={coach.workoutsLogged} value={dashboard.summary.workoutsThisWeek} icon={Dumbbell} />
          <CoachStatCard title={coach.averageCompletion} value={formatPercent(dashboard.summary.averageCompletionRate)} subtitle={copy.assignedWorkload} icon={TrendingUp} />
          <CoachStatCard title={coach.needAttention} value={dashboard.atRiskTrainees.length} icon={AlertTriangle} warning={dashboard.atRiskTrainees.length > 0} href="#coach-attention-title" />
        </div>
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
          <section className="order-2 rounded-2xl bg-primary p-4 text-primary-foreground md:p-5">
            {/* The week's workout count is already the second stat card above,
                so the chart carries its title alone rather than repeating it. */}
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{copy.activity}</h2>
              <p className="mt-1 text-xs leading-relaxed text-primary-foreground/85">{copy.activityCopy}</p>
            </div>
            <div className="mt-4 grid grid-cols-7 gap-1 sm:gap-5">
              {dashboard.activityByDay.map((point) => {
                const isToday = point.date.toISOString().slice(0, 10) === todayKey
                return (
                  <div key={point.date.toISOString()} className="flex min-w-0 flex-col items-center gap-2" role="img" aria-label={copy.chartDay(point.label, point.workouts)}>
                    <span className="text-sm font-semibold tnum">{point.workouts}</span>
                    <div className="flex h-24 w-full max-w-12 items-end overflow-hidden rounded-lg bg-primary-foreground/15">
                      <div className="w-full rounded-lg bg-primary-foreground" style={{ height: point.workouts ? `${Math.max(4, point.workouts / maxWorkouts * 100)}%` : 0 }} />
                    </div>
                    <span className={cn("rounded-md py-1 text-xs tnum", isToday && "w-full max-w-12 bg-primary-foreground text-center font-bold text-primary")}>{point.label}</span>
                  </div>
                )
              })}
            </div>
          </section>

            <section className="order-4 overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex items-start justify-between gap-3 p-5 md:p-6">
              <div><h2 className="text-lg font-semibold tracking-tight">{copy.roster}</h2><p className="mt-1 text-xs text-muted-foreground">{copy.rosterCopy}</p></div>
              <Link href="/coach/trainees" className="flex min-h-11 shrink-0 items-center gap-1 text-xs font-medium text-primary">{coach.viewAll}<ArrowRight className="size-3.5" aria-hidden="true" /></Link>
            </div>
            {dashboard.trainees.length === 0 ? <p className="px-5 pb-6 text-sm text-muted-foreground">{coach.noTraineesAssignedToCoach}</p> : (
              <div className="divide-y divide-border">
                {selectRosterTrainees(dashboard.trainees).map((trainee) => (
                  <div key={trainee.id} className="space-y-3 px-5 py-4 md:px-6">
                    <div className="flex items-center gap-3">
                      <Avatar className="size-10 shrink-0 border border-border">
                        <AvatarImage src={trainee.avatar || undefined} alt="" />
                        <AvatarFallback className="bg-primary-soft text-xs font-medium text-primary">{getInitials(trainee.name)}</AvatarFallback>
                      </Avatar>
                      <Link href={`/coach/trainees/${trainee.id}`} className="min-w-0 flex-1 hover:underline"><p className="truncate text-sm font-semibold">{trainee.name}</p><p className="mt-1 truncate text-xs text-muted-foreground">{trainee.email}</p></Link>
                      <span className="shrink-0 font-mono text-sm font-semibold tnum">{formatPercent(trainee.completionRate ?? 0)}</span>
                    </div>
                    <Progress value={Math.max(0, Math.min(100, trainee.completionRate ?? 0))} className="h-1.5" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground"><span className="font-mono tnum">{trainee.thisWeekWorkouts}/{trainee.plannedSessionsPerWeek ?? 0}</span> {coach.sessionsThisWeek}</p>
                      <Button asChild variant="ghost" size="sm" className="text-primary"><Link href={getAdjustHref(trainee)}>{coach.adjustPlan}<ArrowRight className="size-3.5" aria-hidden="true" /></Link></Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

        </div>
        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
          <PendingRequestsPanel initialRequests={dashboard.pendingRequests} />
          <section aria-labelledby="coach-attention-title" className="order-3 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="coach-attention-title" className="scroll-mt-24 text-lg font-semibold tracking-tight">{coach.needAttention}</h2>
              <span className={cn("flex size-8 items-center justify-center rounded-xl", dashboard.atRiskTrainees.length > 0 ? "bg-warning-soft text-warning-text" : "bg-success-soft text-success-text")}>
                {dashboard.atRiskTrainees.length > 0 ? <AlertTriangle className="size-4" aria-hidden="true" /> : <CheckCheck className="size-4" aria-hidden="true" />}
              </span>
            </div>
            {dashboard.atRiskTrainees.length === 0 ? (
              <div className="mt-4 rounded-xl bg-success-soft p-4">
                <p className="text-sm font-medium text-success-text">{copy.onTrack}</p>
                <p className="mt-1 text-xs leading-relaxed text-success-text">{copy.onTrackCopy}</p>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-border">
                {dashboard.atRiskTrainees.map((trainee) => (
                  <div key={trainee.id} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <Link href={`/coach/trainees/${trainee.id}`} className="flex min-h-11 min-w-0 items-center text-sm font-semibold hover:underline">
                        <span className="truncate">{trainee.name}</span>
                      </Link>
                      <span className="text-right font-mono text-xs text-muted-foreground tnum">{trainee.thisWeekWorkouts}/{trainee.plannedSessionsPerWeek ?? 0} {coach.workouts}</span>
                    </div>
                    <Progress value={Math.max(0, Math.min(100, trainee.completionRate ?? 0))} className="h-1.5 bg-muted [&_[data-slot=progress-indicator]]:bg-warning" />
                    <div className="mt-1 flex justify-end">
                      <Button asChild variant="ghost" size="sm" className="min-h-11 text-primary"><Link href={getAdjustHref(trainee)}>{coach.adjustPlan}</Link></Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="order-5 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold tracking-tight">{copy.latest}</h2>
              <Link href="/coach/trainees" className="flex min-h-11 shrink-0 items-center gap-1 text-xs font-medium text-primary">{copy.chooseClient}<ArrowRight className="size-3.5" aria-hidden="true" /></Link>
            </div>
            <div className="mt-2 divide-y divide-border">
              {dashboard.recentWorkoutLogs.length === 0 ? <p className="py-6 text-sm text-muted-foreground">{coach.noRecentWorkoutLogs}</p> : dashboard.recentWorkoutLogs.map((log) => (
                <Link key={log.id} href={`/coach/trainees/${log.trainee.id}`} className="flex min-h-11 items-start gap-3 rounded-lg py-3 transition-colors hover:bg-muted/40">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{log.trainee.name}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{log.workout.name}</p>
                    {log.commentCount > 0 ? <p className="mt-1 text-xs text-primary">{coach.feedbackCount(log.commentCount)}</p> : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-xs font-medium tnum">{(log.totalVolume ?? 0).toLocaleString(locale === "vi" ? "vi-VN" : "en-US")} kg</p>
                    <time dateTime={log.startedAt.toISOString()} className="mt-0.5 block font-mono text-micro text-muted-foreground tnum">{formatDateTime(log.startedAt, locale, timeZone)}</time>
                    {!log.completedAt ? <p className="mt-1 text-xs text-muted-foreground">{coach.inProgress}</p> : null}
                  </div>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

export default async function CoachDashboardPage() {
  await requireAppUser({ role: "coach" })
  return <Suspense fallback={<CoachDashboardLoading />}><CoachDashboardContent /></Suspense>
}
