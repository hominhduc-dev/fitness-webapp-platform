import { MuscleMap, preferredBodySide, type MuscleSlug } from "@/components/body/muscle-map"
import { buildMuscleProfileHighlights, muscleProfilesFromWorkout, resolveMuscleProfile } from "@/lib/fitness/muscle-map"
import type { Workout } from "@/lib/types"
import { cn } from "@/lib/utils"

const LOWER_BODY: ReadonlySet<MuscleSlug> = new Set(["adductors", "calves", "gluteal", "hamstring", "quadriceps", "tibialis"])

/** The muscles a session trains directly, most sets first. */
export function workoutTargetMuscles(workout: Workout): MuscleSlug[] {
  const sets = new Map<MuscleSlug, number>()
  muscleProfilesFromWorkout(workout).forEach((profile, index) => {
    for (const slug of resolveMuscleProfile(profile).primaryMuscles) {
      sets.set(slug, (sets.get(slug) ?? 0) + workout.exercises[index].sets.length)
    }
  })
  return [...sets].sort((left, right) => right[1] - left[1]).map(([slug]) => slug)
}

/**
 * The body figure bleeding off the right edge of the workout card, framed on
 * the half of the body the session trains. Decorative: the card names the same
 * muscles in text. The card must be `relative overflow-hidden`.
 */
export function WorkoutFigure({ muscles, onPrimary, workout }: { muscles: readonly MuscleSlug[]; onPrimary: boolean; workout: Workout }) {
  const lower = muscles.filter((slug) => LOWER_BODY.has(slug)).length > muscles.length / 2
  const tint = (percent: number) => `color-mix(in srgb, var(--primary-foreground) ${percent}%, transparent)`

  return (
    // On phones it stops above the full-width button and fades out into it.
    <div
      aria-hidden="true"
      className="pointer-events-none absolute bottom-[5.25rem] right-0 top-0 w-[42%] max-w-44 overflow-hidden mask-[linear-gradient(black_70%,transparent)] md:bottom-0 md:right-4 md:w-60 md:max-w-none"
    >
      <MuscleMap
        side={preferredBodySide(muscles)}
        className={cn("block", lower ? "-translate-y-[28%]" : "-translate-y-[2%]")}
        defaultFill={onPrimary ? tint(18) : undefined}
        outline={onPrimary ? tint(35) : undefined}
        highlights={buildMuscleProfileHighlights(
          muscleProfilesFromWorkout(workout),
          onPrimary ? "var(--primary-foreground)" : "var(--primary)",
          onPrimary ? tint(50) : "color-mix(in srgb, var(--primary) 40%, var(--body-fill))",
        )}
      />
    </div>
  )
}
