"use client"

import { Pencil, Plus } from "lucide-react"

import type { RoutineExercise, ScheduleSlot } from "@/components/coach/program-draft-storage"
import { Button } from "@/components/ui/button"
import { programSteps } from "@/lib/i18n/messages/program-steps"
import { cn } from "@/lib/utils"

type SheetCopy = (typeof programSteps)["en"]

function joinTargets(top: string, backOff: string | undefined) {
  const main = top.trim()
  const second = backOff?.trim()
  if (!second || second === main) return main || "—"
  return `${main || "—"} / ${second}`
}

function variationLabel(exercise: RoutineExercise) {
  const name = exercise.fallbackVariationName?.trim()
  if (!name || exercise.fallbackIsDefault || name.toLowerCase() === "default") return "—"
  return name
}

function setsLabel(exercise: RoutineExercise) {
  return exercise.backOff && exercise.sets > 1 ? `1 + ${exercise.sets - 1}` : String(exercise.sets)
}

/**
 * The exercises step of the program editor laid out like the coach's Excel
 * report: one row per exercise, the day cell merged down its session's rows.
 */
export function ProgramWeekSheet({
  copy,
  dayLabels,
  disabled,
  onAdd,
  onEdit,
  slots,
}: {
  copy: SheetCopy
  dayLabels: string[]
  disabled?: boolean
  onAdd: (dayIndex: number) => void
  onEdit: (dayIndex: number) => void
  slots: ScheduleSlot[]
}) {
  const headers = [
    copy.sheet.day,
    copy.sheet.muscleGroup,
    copy.sheet.exercise,
    copy.sheet.variation,
    copy.sheet.sets,
    copy.sheet.reps,
    copy.sheet.weight,
    copy.sheet.rir,
    copy.sheet.rest,
  ]
  const days = slots.flatMap((slot, index) => (slot ? [{ index, routine: slot.routine }] : []))

  if (days.length === 0) return <p className="text-sm text-muted-foreground">{copy.emptyWeek}</p>

  // Switch on available sheet width, including inside the narrower sidebar layout.
  const cell = "min-w-0 border-export-border [overflow-wrap:anywhere] @4xl:border-b @4xl:border-r @4xl:px-3 @4xl:py-2.5 @4xl:last:border-r-0"
  const metrics = [copy.sheet.sets, copy.sheet.reps, copy.sheet.shortWeight, copy.sheet.rir, copy.sheet.shortRest]

  return (
    <div className="@container min-w-0 rounded-xl border border-export-border bg-export-background text-export-foreground">
      <table aria-label={copy.steps[2]} className="block w-full border-separate border-spacing-0 text-sm @4xl:table @4xl:table-fixed">
        <thead className="@max-4xl:sr-only @4xl:sticky @4xl:top-0 @4xl:z-10">
          <tr>
            {headers.map((header, column) => (
              <th key={header} scope="col" className={cn(
                cell, "bg-export-heading text-xs font-semibold text-export-muted first:rounded-tl-xl last:rounded-tr-xl",
                column < 4 ? "text-left" : "text-right",
                ["w-[16%]", "w-[12%]", "w-[21%]", "w-[12%]", "w-[7%]", "w-[8%]", "w-[10%]", "w-[6%]", "w-[8%]"][column],
              )}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        {days.map(({ index, routine }) => {
          const exercises = routine?.exercises ?? []
          const action = routine ? copy.editSession : copy.addSession
          const dayCell = (
            <th scope="rowgroup" rowSpan={Math.max(1, exercises.length)}
              className={cn(cell, "col-span-full bg-export-heading text-left align-top font-normal @max-4xl:border-b @max-4xl:px-3 @max-4xl:py-2", index === days[0].index && "@max-4xl:rounded-t-xl")}>
              <div className="flex items-center justify-between gap-2 @4xl:sticky @4xl:top-14 @4xl:flex-col @4xl:items-start">
                <div className="min-w-0">
                  <span className="block text-xs font-semibold uppercase tracking-wide text-export-muted">{dayLabels[index]}</span>
                  {routine?.name && <span className="mt-0.5 block font-semibold">{routine.name}</span>}
                </div>
                {!disabled && (
                  <Button type="button" variant="outline" size="sm" aria-label={`${action} ${dayLabels[index]}`}
                    className="shrink-0 rounded-lg border-export-border bg-export-background px-2 text-xs text-export-foreground hover:bg-export-heading hover:text-export-foreground @max-4xl:h-11"
                    onClick={() => (routine ? onEdit(index) : onAdd(index))}>
                    {routine ? <Pencil /> : <Plus />}
                    {action}
                  </Button>
                )}
              </div>
            </th>
          )

          return (
            <tbody key={index} className="block @4xl:table-row-group">
              {exercises.length === 0 ? (
                <tr className="grid grid-cols-5 @4xl:table-row">
                  {dayCell}
                  <td colSpan={headers.length - 1} className={cn(cell, "text-export-muted @max-4xl:hidden")}>—</td>
                </tr>
              ) : exercises.map((exercise, row) => {
                const name = exercise.fallbackExerciseName || copy.fallbackExercise
                const variation = variationLabel(exercise)
                const values = [
                  setsLabel(exercise),
                  joinTargets(exercise.reps, exercise.backOff?.reps),
                  joinTargets(exercise.weight, exercise.backOff?.weight),
                  joinTargets(exercise.rir != null ? String(exercise.rir) : "", exercise.backOff?.rir),
                  exercise.restTime?.trim() || "—",
                ]
                return (
                  <tr key={exercise.id} className="grid grid-cols-5 border-export-border hover:bg-export-heading/60 @max-4xl:border-b @lg:grid-cols-[minmax(0,2.5fr)_repeat(5,minmax(0,1fr))] @4xl:table-row">
                    {row === 0 ? dayCell : null}
                    <td className={cn(cell, "text-export-muted @max-4xl:sr-only")}>{exercise.fallbackMuscleGroup || "—"}</td>
                    <td className={cn(cell, "col-span-full font-semibold @max-4xl:px-3 @max-4xl:py-2 @lg:col-span-1")}>
                      {name}
                      <span aria-hidden className="mt-0.5 block text-xs font-normal text-export-muted @4xl:hidden">
                        {[exercise.fallbackMuscleGroup, variation !== "—" && variation].filter(Boolean).join(" · ")}
                      </span>
                    </td>
                    <td className={cn(cell, "text-export-muted @max-4xl:sr-only")}>{variation}</td>
                    {values.map((value, i) => (
                      <td key={metrics[i]} className={cn(cell, "text-center text-xs font-medium tnum @max-4xl:border-r @max-4xl:border-t @max-4xl:border-export-border/60 @max-4xl:px-0.5 @max-4xl:py-1.5 @max-4xl:last:border-r-0 @sm:text-sm @4xl:text-right")}>
                        <span aria-hidden className="mb-0.5 block text-micro font-medium text-export-muted @4xl:hidden">{metrics[i]}</span>
                        {value}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          )
        })}
      </table>
    </div>
  )
}
