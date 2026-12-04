"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowRight, Loader2, Sparkles } from "lucide-react"
import { useMemo, useState } from "react"

import { useLocale } from "@/components/providers/locale-provider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FilterChip } from "@/components/workout/filter-chip"
import { WorkoutPreviewDialog } from "@/components/workout/workout-preview-dialog"
import type { ProgramTemplate } from "@/lib/fitness/types"
import { useHydrationSafeQuery } from "@/lib/queries/hydration"
import { useAdoptProgramTemplate, useProgramTemplates } from "@/lib/queries/workouts"
import { TRAINING_GOAL_OPTIONS } from "@/lib/training-goals"
import type { Workout } from "@/lib/types"

type Level = ProgramTemplate["difficulty"]
type LevelFilter = Level | "all"

const LEVELS: Level[] = ["beginner", "intermediate", "advanced"]
const PREVIEW_SESSION_LIMIT = 4

/**
 * Sessions of the first week. A template's later weeks usually repeat the
 * first with progressed targets, so week 1 is what tells a trainee what the
 * plan feels like.
 */
function firstWeekSessions(workouts: Workout[]) {
  if (workouts.length === 0) return workouts
  const firstWeek = Math.min(...workouts.map((workout) => workout.weekIndex ?? 0))
  return workouts.filter((workout) => (workout.weekIndex ?? 0) === firstWeek)
}

function TemplateCard({ template }: { template: ProgramTemplate }) {
  const { locale, messages } = useLocale()
  const copy = messages.programTemplates
  const router = useRouter()
  const adopt = useAdoptProgramTemplate()
  const [failed, setFailed] = useState(false)
  const sessions = useMemo(() => firstWeekSessions(template.workouts), [template.workouts])
  const goal = TRAINING_GOAL_OPTIONS.find((option) => option.value === template.goal)

  const handleAdopt = () => {
    setFailed(false)
    adopt.mutate(template.id, {
      onError: () => setFailed(true),
      onSuccess: (program) => router.push(`/workout/programs/${program.id}`),
    })
  }

  return (
    <article className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-4 sm:p-5" data-slot="program-template-card">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="micro">{copy.levels[template.difficulty]}</Badge>
        {goal ? <Badge variant="outline" className="text-micro">{goal[locale]}</Badge> : null}
      </div>
      <h3 className="mt-2.5 text-lg font-semibold leading-snug tracking-[-0.01em] text-foreground">{template.name}</h3>
      <p className="mt-1 font-mono text-xs text-muted-foreground">
        {copy.weeks(template.duration)} · {copy.sessionsPerWeek(template.workoutsPerWeek)}
      </p>
      {template.description ? (
        <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{template.description}</p>
      ) : null}

      {sessions.length > 0 ? (
        <div className="mt-4">
          <p className="label-micro mb-2 text-muted-foreground">{copy.sessionsHeading}</p>
          <ul className="space-y-1.5">
            {sessions.slice(0, PREVIEW_SESSION_LIMIT).map((workout) => (
              <li key={workout.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/60 py-1.5 pl-3 pr-1.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">{workout.name}</span>
                  <span className="block font-mono text-micro text-muted-foreground">{copy.exercises(workout.exercises.length)}</span>
                </span>
                <WorkoutPreviewDialog
                  workout={workout}
                  className="h-8 shrink-0 gap-1.5 rounded-md bg-transparent px-2.5 text-xs font-medium"
                />
              </li>
            ))}
          </ul>
          {sessions.length > PREVIEW_SESSION_LIMIT ? (
            <p className="mt-1.5 text-xs text-muted-foreground">{copy.moreSessions(sessions.length - PREVIEW_SESSION_LIMIT)}</p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-auto pt-5">
        {template.adoptedProgramId ? (
          <Button asChild variant="outline" className="h-10 w-full gap-2 rounded-lg text-sm font-semibold">
            <Link href={`/workout/programs/${template.adoptedProgramId}`}>
              {copy.inUse}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        ) : (
          <Button
            type="button"
            className="h-10 w-full gap-2 rounded-lg text-sm font-semibold"
            disabled={adopt.isPending}
            onClick={handleAdopt}
          >
            {adopt.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {adopt.isPending ? copy.using : copy.use}
          </Button>
        )}
        {failed ? <p role="alert" className="mt-2 text-xs text-destructive-text">{copy.useFailed}</p> : null}
      </div>
    </article>
  )
}

export function ProgramTemplatesBrowser({ initialData }: { initialData?: ProgramTemplate[] }) {
  const { messages } = useLocale()
  const copy = messages.programTemplates
  const templatesQuery = useProgramTemplates(initialData)
  const { data, isPending } = useHydrationSafeQuery(templatesQuery, initialData)
  const [filter, setFilter] = useState<LevelFilter>("all")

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
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {messages.workoutPage.backToRoutines}
      </Link>

      <header className="mb-5 sm:mb-7">
        <Badge variant="micro" className="mb-2">{copy.eyebrow}</Badge>
        <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-4xl">{copy.title}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{copy.subtitle}</p>
      </header>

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
          <p className="mx-auto max-w-md text-sm text-muted-foreground">{copy.empty}</p>
          <Button asChild variant="outline" className="mt-5 h-10 gap-2 rounded-lg px-4 text-sm font-semibold">
            <Link href="/workout/ai-generate">
              <Sparkles className="h-4 w-4" />
              {copy.aiAlternative}
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-9">
          {visibleLevels.map((level) => {
            const levelTemplates = templates.filter((template) => template.difficulty === level)

            return (
              <section key={level} aria-labelledby={`template-level-${level}`}>
                <div className="mb-3.5">
                  <h2 id={`template-level-${level}`} className="text-lg font-semibold tracking-[-0.01em] text-foreground">
                    {copy.levels[level]}
                  </h2>
                  <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">{copy.levelHints[level]}</p>
                </div>
                {levelTemplates.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                    {levelTemplates.map((template) => (
                      <TemplateCard key={template.id} template={template} />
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
