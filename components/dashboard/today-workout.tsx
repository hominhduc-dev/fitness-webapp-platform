"use client"

import Link from "next/link"
import type { ActiveWorkoutSession } from "@/lib/workout/session-storage"
import { useActiveWorkoutSessionList } from "@/lib/workout/use-active-workout-sessions"
import { ChevronRight, Eye, Minus, Play, TrendingDown, TrendingUp } from "lucide-react"

import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { WorkoutPlanPreview } from "@/components/workout/workout-log-review"
import { WorkoutSessionLink } from "@/components/workout/workout-session-link"
import { formatExerciseVariationLabel } from "@/lib/exercise-display"
import type { TrainingRecommendation } from "@/lib/fitness/types"
import { useTrainingRecommendation } from "@/lib/queries/progress"
import type { Workout } from "@/lib/types"
import { cn } from "@/lib/utils"
import { formatRepTarget } from "@/lib/workout-reps"

import { WorkoutFigure, workoutTargetMuscles } from "./workout-figure"

// A soft light behind the figure; the text side stays on the plain primary.
const HERO_CLASS =
  "bg-primary bg-[radial-gradient(circle_at_85%_30%,color-mix(in_srgb,var(--primary)_84%,var(--primary-foreground)),var(--primary)_60%)] text-primary-foreground"

type ExerciseRecommendation = NonNullable<TrainingRecommendation["workout"]>["exercises"][number]

const DAY_TONE: Record<TrainingRecommendation["day"]["action"], string> = {
  light_session: "bg-warning-soft text-warning-text",
  proceed: "bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-success-text",
  reduce_volume: "bg-warning-soft text-warning-text",
  rest: "bg-destructive/10 text-destructive-text",
}

function direction(action: ExerciseRecommendation["action"]) {
  if (action === "add_load" || action === "add_reps") return "up" as const
  if (action === "reduce_load") return "down" as const
  return "hold" as const
}

/** Today's adjusted target for an exercise: "82.5×8", or the first set's with "…" when sets differ. */
function adjustedTarget(recommendation: ExerciseRecommendation) {
  const [first] = recommendation.sets
  if (!first) return null
  const label = first.weight != null ? `${first.weight}×${first.reps}` : `${first.reps}`
  return recommendation.sets.every((set) => set.weight === first.weight && set.reps === first.reps) ? label : `${label}…`
}

interface TodayWorkoutProps {
  workout: Workout | null
  completed?: boolean
  activeSessions?: ActiveWorkoutSession[]
  preferActiveSession?: boolean
  workouts?: Workout[]
}

export function TodayWorkout({ activeSessions, workout: scheduledWorkout, completed = false, preferActiveSession = true, workouts = [] }: TodayWorkoutProps) {
  const activeSessionList = useActiveWorkoutSessionList(activeSessions)
  const activeId = preferActiveSession ? activeSessionList.sessions[0]?.workoutId ?? null : null
  const activeWorkout = workouts.find((item) => item.id === activeId)
  const workout = activeWorkout ?? scheduledWorkout
  const isCompleted = !activeWorkout && completed
  const today = new Date()
  const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const { messages } = useLocale()
  const copy = messages.dashboard
  const recommendationQuery = useTrainingRecommendation()
  const recommendation = recommendationQuery.data
  const planCopy = messages.trainingRecommendation

  const planHref = workout?.programId ? `/workout/programs/${workout.programId}` : "/workout"
  const planLink = (
    <Link href={planHref} className="inline-flex min-h-9 w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">
      {copy.viewPlan}
      <ChevronRight className="size-4" aria-hidden="true" />
    </Link>
  )

  if (!workout) {
    return (
      <section className="flex h-full min-w-0 items-center justify-between gap-3 rounded-3xl bg-primary-soft p-5">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-foreground">{copy.restDay}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{copy.restDayCopy}</p>
        </div>
        <div className="shrink-0">{planLink}</div>
      </section>
    )
  }

  const totalSets = workout.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0)
  const stats = [
    workout.duration ? `${workout.duration} ${copy.min}` : null,
    `${workout.exercises.length} ${copy.exercises}`,
    `${totalSets} ${copy.sets}`,
  ].filter(Boolean).join(" · ")
  // The coach's plan, adjusted: the server reconciles today's readiness, the
  // week's muscle volume and each exercise's history into one target per
  // exercise. Only applied to the workout it was computed for — an active
  // session on another workout shows its plan as programmed.
  const plan = recommendation?.workout?.id === workout.id ? recommendation.workout : null
  const adjustments = new Map(
    (plan?.exercises ?? []).flatMap((exercise) =>
      exercise.workoutExerciseId && exercise.action !== "establish_baseline" ? [[exercise.workoutExerciseId, exercise] as const] : [],
    ),
  )
  const muscleLabels = messages.volumeRecovery.muscleLabels
  const describeAdjustment = (adjustment: ExerciseRecommendation) => {
    const muscleLabel = adjustment.muscleSlug
      ? muscleLabels[adjustment.muscleSlug as keyof typeof muscleLabels] ?? adjustment.muscleSlug
      : null
    const reason = adjustment.heldBy === "phase"
      ? planCopy.heldByPhase
      : adjustment.heldBy === "day"
        ? planCopy.heldByDay
        : muscleLabel && (adjustment.heldBy === "muscle" || adjustment.setDelta !== 0)
          ? planCopy.heldByMuscle(muscleLabel.toLowerCase())
          : null
    return [planCopy.exercise[adjustment.action], reason].filter(Boolean).join(" · ")
  }
  const phase = recommendation?.intensity.phase ? planCopy.phase[recommendation.intensity.phase] ?? recommendation.intensity.phase : null

  const intensityLabel = recommendation
    ? [phase, recommendation.intensity.targetRir != null ? planCopy.targetRir(recommendation.intensity.targetRir) : null].filter(Boolean).join(" · ")
    : ""

  const dayAdvice = (tone?: string) => recommendation && !isCompleted ? (
    <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", tone ?? DAY_TONE[recommendation.day.action])}>
      {planCopy.day[recommendation.day.action]}
      {recommendation.day.setAdjustmentPct !== 0 && recommendation.day.action !== "rest"
        ? ` · ${planCopy.setAdjustment(recommendation.day.setAdjustmentPct)}`
        : ""}
    </span>
  ) : null

  const targetMuscles = workoutTargetMuscles(workout)
  const hasFigure = targetMuscles.length > 0
  // Text keeps clear of the figure on its right.
  const besideFigure = hasFigure && "pr-[40%] md:pr-64"
  const targetLabel = targetMuscles
    .slice(0, 3)
    .map((slug) => muscleLabels[slug as keyof typeof muscleLabels] ?? slug)
    .map((label, index) => (index === 0 ? label : label.toLowerCase()))
    .join(", ")

  // The page's one block of accent colour, until the session is done. Small text
  // on it stays at full strength: palettes only guarantee AA for the solid pair.
  const muted = isCompleted ? "text-muted-foreground" : "text-primary-foreground"

  return (
    <section className={cn(
      "relative flex h-full min-w-0 flex-col overflow-hidden rounded-3xl p-5 md:p-6",
      isCompleted ? "border border-border bg-card" : HERO_CLASS,
    )}>
      {hasFigure ? <WorkoutFigure muscles={targetMuscles} onPrimary={!isCompleted} workout={workout} /> : null}
      <p className={cn("text-sm", besideFigure, muted)}>
        {copy.todaysWorkout}
        {isCompleted ? <span className="font-medium text-success-text"> · {copy.dayDone}</span> : null}
      </p>

      <h2 className={cn("mt-1 line-clamp-2 text-[1.75rem] font-bold leading-tight tracking-[-0.02em] md:text-4xl", besideFigure)}>{workout.name}</h2>
      {targetLabel ? <p className={cn("mt-2 text-sm font-semibold", besideFigure)}>{targetLabel}</p> : null}
      <p className={cn("mt-1 text-sm tnum", besideFigure, muted)}>{stats}</p>

      {/* "Train as planned" needs no badge; anything else changes the session. */}
      {!isCompleted && recommendation && ((plan && intensityLabel) || recommendation.day.action !== "proceed") ? (
        <div className={cn("mt-3 flex flex-wrap gap-1.5", besideFigure)}>
          {recommendation.day.action !== "proceed" ? dayAdvice("bg-primary-foreground text-primary") : null}
          {plan && intensityLabel ? (
            <span className="rounded-full border border-primary-foreground/40 px-2.5 py-1 text-xs font-semibold">{intensityLabel}</span>
          ) : null}
        </div>
      ) : null}

      <ul className={cn("mt-5 hidden min-w-0 space-y-2 md:block", besideFigure)}>
        {workout.exercises.slice(0, 4).map((exercise) => {
          const adjustment = isCompleted ? undefined : adjustments.get(exercise.id)
          const target = adjustment ? adjustedTarget(adjustment) : null
          const trend = adjustment ? direction(adjustment.action) : null
          const TrendIcon = trend === "up" ? TrendingUp : trend === "down" ? TrendingDown : Minus

          return (
            <li key={exercise.id} className="flex min-w-0 items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block truncate text-sm leading-5">
                  {formatExerciseVariationLabel({
                    displayName: exercise.variation.displayName,
                    exerciseName: exercise.exercise.name,
                    isDefault: exercise.variation.isDefault,
                    variationName: exercise.variation.name,
                  })}
                </span>
                {adjustment ? (
                  <span className={cn("block truncate text-xs", muted)}>
                    {describeAdjustment(adjustment)}
                  </span>
                ) : null}
              </span>
              {adjustment && target ? (
                <span className="flex shrink-0 items-center gap-1.5">
                  {adjustment.setDelta !== 0 ? (
                    <span
                      className="rounded-full bg-primary-foreground px-1.5 py-px font-mono text-[10px] font-semibold tnum text-primary"
                    >
                      {planCopy.setDelta(adjustment.setDelta)}
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1 font-mono text-sm font-semibold tnum">
                    <TrendIcon className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
                    {target}
                  </span>
                </span>
              ) : (
                <span className={cn("shrink-0 font-mono text-xs font-medium tnum", muted)}>
                  {exercise.sets.length}×{formatRepTarget({
                    reps: exercise.sets[0]?.targetReps,
                    repsMin: exercise.sets[0]?.targetRepsMin,
                  })}
                </span>
              )}
            </li>
          )
        })}
        {workout.exercises.length > 4 ? (
          <li className={cn("pt-1 text-xs", muted)}>{copy.moreExercises(workout.exercises.length - 4)}</li>
        ) : null}
      </ul>

      <div aria-hidden="true" className="h-5 shrink-0" />
      {isCompleted ? (
        <Button asChild size="lg" variant="soft" className="mt-auto min-h-12 w-full rounded-2xl text-base font-semibold md:w-fit md:px-8">
          <Link href="/schedule" scroll>{messages.schedule.review}</Link>
        </Button>
      ) : (
        <div className="mt-auto flex gap-2">
          <Button
            asChild
            size="lg"
            className="relative z-10 min-h-12 min-w-0 flex-1 gap-2 rounded-2xl bg-primary-foreground text-base font-bold text-primary hover:bg-primary-foreground/90 focus-visible:ring-primary-foreground md:flex-none md:px-8"
          >
            <WorkoutSessionLink data-workout-resume-id={activeWorkout ? workout.id : undefined} href={`/workout/${workout.id}/start${activeWorkout ? '' : `?logDate=${dateKey}`}`} scroll>
              <Play className="size-4 fill-current" aria-hidden="true" />
              {activeWorkout ? messages.schedule.resume : copy.startWorkout}
            </WorkoutSessionLink>
          </Button>
          <Dialog>
            <DialogTrigger asChild>
              {/* Stretched over the card: tapping anywhere but the start button previews the session. */}
              <Button
                type="button"
                size="lg"
                variant="ghost"
                aria-label={`${messages.schedule.previewWorkout}: ${workout.name}`}
                className="min-h-12 shrink-0 gap-2 rounded-2xl border border-primary-foreground/40 px-4 text-sm font-semibold text-primary-foreground after:absolute after:inset-0 after:rounded-3xl hover:bg-primary-foreground/10 hover:text-primary-foreground focus-visible:ring-primary-foreground"
              >
                <Eye className="size-4" aria-hidden="true" />
                <span className="max-[359px]:sr-only">{copy.preview}</span>
              </Button>
            </DialogTrigger>
            <DialogContent className="flex max-h-[calc(100svh-2rem)] min-h-0 flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-2xl">
              <DialogHeader className="shrink-0 border-b border-border px-4 py-4 pr-12 text-left sm:px-6 sm:pr-12">
                <DialogTitle>{workout.name}</DialogTitle>
                <DialogDescription>{messages.workoutPage.previewWorkoutDescription(workout.exercises.length, totalSets)}</DialogDescription>
                {recommendation ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {dayAdvice()}
                    {intensityLabel ? (
                      <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">{intensityLabel}</span>
                    ) : null}
                  </div>
                ) : null}
                {planLink}
              </DialogHeader>
              <WorkoutPlanPreview
                workout={workout}
                suggestedRir={plan ? recommendation?.intensity.targetRir : undefined}
                adjustments={new Map(Array.from(adjustments, ([id, progression]) => [id, {
                  progression,
                  summary: [
                    describeAdjustment(progression),
                    progression.setDelta !== 0 ? planCopy.setDelta(progression.setDelta) : null,
                  ].filter(Boolean).join(" · "),
                }]))}
              />
            </DialogContent>
          </Dialog>
        </div>
      )}
    </section>
  )
}
