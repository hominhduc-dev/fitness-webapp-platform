"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowRight, Loader2, Sparkles, WandSparkles } from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"

import { ChoiceCard, ChoiceRow, SingleChoice } from "@/components/ai/choice-controls"
import { useLocale } from "@/components/providers/locale-provider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { FilterChip } from "@/components/workout/filter-chip"
import { WorkoutPlanPreview } from "@/components/workout/workout-log-review"
import {
  DEFAULT_QUIZ_ANSWERS,
  recommendTemplate,
  type TemplateQuizAnswers,
} from "@/lib/fitness/template-recommendation"
import type { ProgramTemplate } from "@/lib/fitness/types"
import { shortWeekday } from "@/lib/i18n/weekday"
import { useHydrationSafeQuery } from "@/lib/queries/hydration"
import { useAdoptProgramTemplate, useProgramTemplates } from "@/lib/queries/workouts"
import { TRAINING_GOAL_OPTIONS } from "@/lib/training-goals"
import type { Workout } from "@/lib/types"
import { cn } from "@/lib/utils"

type Level = ProgramTemplate["difficulty"]
type LevelFilter = Level | "all"

const LEVELS: Level[] = ["beginner", "intermediate", "advanced"]
/** Monday first, as gyms and the schedule screen count a week. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
// 2026-11-30 is a Monday; only the weekday of each date matters.
const WEEKDAY_DATES = Object.fromEntries(WEEK_ORDER.map((day, index) => [day, new Date(2026, 10, 30 + index)]))

/**
 * Sessions of the first week, in weekday order. A template's later weeks
 * repeat the first (bar a deload), so week 1 is what the plan feels like.
 */
function firstWeekSessions(workouts: Workout[]) {
  if (workouts.length === 0) return workouts
  const firstWeek = Math.min(...workouts.map((workout) => workout.weekIndex ?? 0))
  // Unscheduled sessions go last.
  const position = (workout: Workout) => {
    const index = WEEK_ORDER.indexOf(workout.scheduledDay ?? -1)
    return index === -1 ? WEEK_ORDER.length : index
  }
  return workouts.filter((workout) => (workout.weekIndex ?? 0) === firstWeek).sort((left, right) => position(left) - position(right))
}

function useWeekdayLabel() {
  const { locale } = useLocale()
  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"
  return (day: number) => shortWeekday(WEEKDAY_DATES[day], dateLocale)
}

/** Seven cells, the training days filled: the shape of the week at a glance. */
function WeekStrip({ sessions }: { sessions: Workout[] }) {
  const { messages } = useLocale()
  const weekdayLabel = useWeekdayLabel()
  const byDay = new Map(sessions.map((workout) => [workout.scheduledDay, workout.name]))

  return (
    <ol aria-label={messages.programTemplates.trainingDays} className="grid grid-cols-7 gap-1">
      {WEEK_ORDER.map((day) => {
        const session = byDay.get(day)
        return (
          <li
            key={day}
            title={session}
            data-active={session ? "true" : undefined}
            className={cn(
              "rounded-md py-1.5 text-center font-mono text-micro font-semibold",
              session ? "bg-primary text-primary-foreground" : "bg-muted/60 text-muted-foreground/70",
            )}
          >
            {weekdayLabel(day)}
            {session ? <span className="sr-only">: {session}</span> : null}
          </li>
        )
      })}
    </ol>
  )
}

/** Adopt, or open the copy already made: shared by the card and its dialog. */
function AdoptAction({ adopt, className, template }: {
  adopt: { failed: boolean; pending: boolean; run: () => void }
  className?: string
  template: ProgramTemplate
}) {
  const { messages } = useLocale()
  const copy = messages.programTemplates

  if (template.adoptedProgramId) {
    return (
      <Button asChild variant="outline" className={cn("h-10 gap-1.5 rounded-lg text-sm font-semibold", className)}>
        <Link href={`/workout/programs/${template.adoptedProgramId}`}>
          {copy.inUse}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </Button>
    )
  }

  return (
    <Button
      type="button"
      className={cn("h-10 gap-1.5 rounded-lg text-sm font-semibold", className)}
      disabled={adopt.pending}
      onClick={adopt.run}
    >
      {adopt.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {adopt.pending ? copy.using : copy.use}
    </Button>
  )
}

function TemplateDetailsDialog({ action, sessions, template }: {
  action: ReactNode
  sessions: Workout[]
  template: ProgramTemplate
}) {
  const { messages } = useLocale()
  const weekdayLabel = useWeekdayLabel()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = sessions.find((workout) => workout.id === selectedId) ?? sessions[0]

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="h-10 rounded-lg bg-transparent text-sm font-medium">
          {messages.programTemplates.details}
        </Button>
      </DialogTrigger>
      <DialogContent className="z-[95] flex h-[calc(100svh-2rem)] max-h-[calc(100svh-2rem)] min-h-0 flex-col gap-0 overflow-hidden rounded-xl border-border p-0 sm:h-[86svh] sm:max-w-[820px]">
        <DialogHeader className="shrink-0 space-y-2 border-b border-border px-4 pb-3 pr-12 pt-5 text-left sm:px-6 sm:pr-12">
          <DialogTitle className="text-xl font-semibold leading-tight tracking-[0] text-foreground">{template.name}</DialogTitle>
          {template.description ? (
            <DialogDescription className="text-sm leading-relaxed">{template.description}</DialogDescription>
          ) : null}
          {sessions.length > 1 ? (
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pt-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 [&::-webkit-scrollbar]:hidden">
              {sessions.map((workout) => (
                <FilterChip
                  key={workout.id}
                  active={workout.id === selected?.id}
                  className="shrink-0 whitespace-nowrap"
                  onClick={() => setSelectedId(workout.id)}
                >
                  {workout.scheduledDay !== undefined ? `${weekdayLabel(workout.scheduledDay)} · ` : ""}
                  {workout.name}
                </FilterChip>
              ))}
            </div>
          ) : null}
        </DialogHeader>
        {selected ? <WorkoutPlanPreview workout={selected} /> : <div className="flex-1" />}
        <DialogFooter className="shrink-0 border-t border-border px-4 py-3 sm:px-6">{action}</DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Three taps to a starting point for someone who does not know their level.
 * Answers start on the most cautious choice, so "Show my plan" right away
 * still lands on a safe beginner plan.
 */
function TemplateQuizDialog({ onResult, templates }: {
  onResult: (result: ReturnType<typeof recommendTemplate>) => void
  templates: ProgramTemplate[]
}) {
  const { messages } = useLocale()
  const quiz = messages.programTemplates.quiz
  const [open, setOpen] = useState(false)
  const [answers, setAnswers] = useState<TemplateQuizAnswers>(DEFAULT_QUIZ_ANSWERS)
  const set = <K extends keyof TemplateQuizAnswers>(key: K, value: TemplateQuizAnswers[K]) =>
    setAnswers((current) => ({ ...current, [key]: value }))

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="h-9 shrink-0 gap-1.5 rounded-full bg-transparent px-3.5 text-sm font-medium">
          <WandSparkles className="h-4 w-4" />
          {quiz.open}
        </Button>
      </DialogTrigger>
      <DialogContent className="z-[95] gap-4 rounded-xl border-border p-4 sm:max-w-md sm:p-5">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="text-lg font-semibold tracking-[0] text-foreground">{quiz.title}</DialogTitle>
          <DialogDescription className="sr-only">{quiz.title}</DialogDescription>
        </DialogHeader>
        <ChoiceCard>
          <ChoiceRow label={quiz.experience}>
            <SingleChoice
              ariaLabel={quiz.experience}
              options={(["new", "some", "long"] as const).map((value) => ({ label: quiz.experienceOptions[value], value }))}
              value={answers.experience}
              onChange={(value) => set("experience", value)}
            />
          </ChoiceRow>
          <ChoiceRow label={quiz.daysPerWeek}>
            <SingleChoice
              mono
              ariaLabel={quiz.daysPerWeek}
              options={([3, 4, 6] as const).map((value) => ({ label: quiz.daysOptions[value], value }))}
              value={answers.daysPerWeek}
              onChange={(value) => set("daysPerWeek", value)}
            />
          </ChoiceRow>
          <ChoiceRow label={quiz.technique}>
            <SingleChoice
              ariaLabel={quiz.technique}
              options={(["unsure", "ok", "solid"] as const).map((value) => ({ label: quiz.techniqueOptions[value], value }))}
              value={answers.technique}
              onChange={(value) => set("technique", value)}
            />
          </ChoiceRow>
        </ChoiceCard>
        <DialogFooter>
          <Button
            type="button"
            className="h-10 w-full rounded-lg text-sm font-semibold"
            onClick={() => {
              onResult(recommendTemplate(answers, templates))
              setOpen(false)
            }}
          >
            {quiz.submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TemplateCard({ recommended = false, template }: { recommended?: boolean; template: ProgramTemplate }) {
  const { locale, messages } = useLocale()
  const copy = messages.programTemplates
  const router = useRouter()
  const mutation = useAdoptProgramTemplate()
  const [failed, setFailed] = useState(false)
  const sessions = useMemo(() => firstWeekSessions(template.workouts), [template.workouts])
  const goal = TRAINING_GOAL_OPTIONS.find((option) => option.value === template.goal)

  const adopt = {
    failed,
    pending: mutation.isPending,
    run: () => {
      setFailed(false)
      mutation.mutate(template.id, {
        onError: () => setFailed(true),
        onSuccess: (program) => router.push(`/workout/programs/${program.id}`),
      })
    },
  }

  return (
    <article
      id={`program-template-${template.id}`}
      className={cn(
        "flex min-w-0 scroll-mt-24 flex-col gap-3 rounded-lg border bg-card p-4",
        recommended ? "border-primary ring-2 ring-primary/25" : "border-border",
      )}
      data-recommended={recommended ? "true" : undefined}
      data-slot="program-template-card"
    >
      <div className="min-w-0">
        {recommended ? (
          <Badge className="mb-2 gap-1 text-micro">
            <WandSparkles className="h-3 w-3" />
            {copy.quiz.recommended}
          </Badge>
        ) : null}
        <h3 className="text-base font-semibold leading-snug tracking-[-0.01em] text-foreground">{template.name}</h3>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge variant="micro">{copy.sessionsPerWeek(template.workoutsPerWeek)}</Badge>
          <Badge variant="micro">{copy.weeks(template.duration)}</Badge>
          {goal ? <Badge variant="outline" className="text-micro">{goal[locale]}</Badge> : null}
        </div>
      </div>

      {sessions.length > 0 ? <WeekStrip sessions={sessions} /> : null}

      <div className="mt-auto grid grid-cols-2 gap-2 pt-1">
        <TemplateDetailsDialog
          action={<AdoptAction adopt={adopt} className="w-full sm:w-auto sm:min-w-32" template={template} />}
          sessions={sessions}
          template={template}
        />
        <AdoptAction adopt={adopt} template={template} />
      </div>
      {failed ? <p role="alert" className="text-xs text-destructive-text">{copy.useFailed}</p> : null}
    </article>
  )
}

export function ProgramTemplatesBrowser({ initialData }: { initialData?: ProgramTemplate[] }) {
  const { messages } = useLocale()
  const copy = messages.programTemplates
  const templatesQuery = useProgramTemplates(initialData)
  const { data, isPending } = useHydrationSafeQuery(templatesQuery, initialData)
  const [filter, setFilter] = useState<LevelFilter>("all")
  const [recommendedId, setRecommendedId] = useState<string | null>(null)

  // Bring the suggested plan into view once the filter has re-rendered the grid.
  useEffect(() => {
    if (!recommendedId) return
    document.getElementById(`program-template-${recommendedId}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" })
  }, [recommendedId])

  const templates = useMemo(() => data ?? [], [data])
  const countByLevel = useMemo(
    () => Object.fromEntries(LEVELS.map((level) => [level, templates.filter((template) => template.difficulty === level).length])) as Record<Level, number>,
    [templates],
  )
  const visibleLevels = filter === "all" ? LEVELS.filter((level) => countByLevel[level] > 0) : [filter]

  return (
    <>
      <Link
        href="/workout"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {messages.workoutPage.backToRoutines}
      </Link>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-4xl">{copy.title}</h1>
        {templates.length > 0 ? (
          <TemplateQuizDialog
            templates={templates}
            onResult={({ level, templateId }) => {
              setFilter(level)
              setRecommendedId(templateId)
            }}
          />
        ) : null}
      </div>

      {templates.length > 0 ? (
        <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden">
          <FilterChip active={filter === "all"} onClick={() => setFilter("all")}>
            {copy.allLevels}
          </FilterChip>
          {LEVELS.map((level) => (
            <FilterChip key={level} active={filter === level} onClick={() => setFilter(level)}>
              {copy.levels[level]}
            </FilterChip>
          ))}
        </div>
      ) : null}

      {isPending && !data ? (
        <div className="flex min-h-48 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : templatesQuery.isError && !data ? (
        <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-lg border border-destructive/30 bg-destructive-soft px-4 text-center">
          <p className="text-sm text-destructive-text">{copy.loadFailed}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void templatesQuery.refetch()}>
            {messages.common.tryAgain}
          </Button>
        </div>
      ) : templates.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-6 py-14 text-center">
          <p className="text-sm text-muted-foreground">{copy.empty}</p>
          <Button asChild variant="outline" className="mt-4 h-10 gap-2 rounded-lg px-4 text-sm font-semibold">
            <Link href="/workout/ai-generate">
              <Sparkles className="h-4 w-4" />
              {copy.aiAlternative}
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-8">
          {visibleLevels.map((level) => {
            const levelTemplates = templates.filter((template) => template.difficulty === level)

            return (
              <section key={level} aria-labelledby={`template-level-${level}`}>
                <h2 id={`template-level-${level}`} className="mb-3 text-lg font-semibold tracking-[-0.01em] text-foreground">
                  {copy.levels[level]}
                </h2>
                {levelTemplates.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {levelTemplates.map((template) => (
                      <TemplateCard key={template.id} recommended={template.id === recommendedId} template={template} />
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    {copy.emptyLevel}
                  </p>
                )}
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}
