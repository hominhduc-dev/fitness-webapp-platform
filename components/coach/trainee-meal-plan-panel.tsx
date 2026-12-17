"use client"

import { format } from "date-fns"
import { Loader2 } from "lucide-react"
import { useState } from "react"

import { PlannedMealsList } from "@/components/meals/planned-meals-list"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  useCoachTraineeMealPlan,
  useDeleteCoachTraineeMealItem,
  useReviewCoachTraineeMealPlan,
  useUpdateCoachTraineeMealItem,
} from "@/lib/queries/coach-meal-plan"
import type { MealType } from "@/lib/types"

/** Lets a coach adjust and approve a trainee's planned meals before they are eaten. */
export function TraineeMealPlanPanel({ traineeId }: { traineeId: string }) {
  const { messages } = useLocale()
  const copy = messages.coach.mealPlan
  const [date, setDate] = useState(() => format(new Date(), "yyyy-MM-dd"))
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const planQuery = useCoachTraineeMealPlan(traineeId, date)
  const updateItem = useUpdateCoachTraineeMealItem()
  const deleteItem = useDeleteCoachTraineeMealItem()
  const review = useReviewCoachTraineeMealPlan()

  const plannedMeals = planQuery.data?.plannedMeals ?? []
  const busy = updateItem.isPending || deleteItem.isPending || review.isPending
  const reviewedAt = plannedMeals.find((meal) => meal.coachReviewedAt)?.coachReviewedAt
  const plannedCalories = plannedMeals.reduce((sum, meal) => sum + meal.calories, 0)
  const mealLabels: Record<MealType, string> = {
    breakfast: messages.meals.breakfast,
    dinner: messages.meals.dinner,
    lunch: messages.meals.lunch,
    snack: messages.meals.snack,
  }

  const run = async (action: () => Promise<unknown>) => {
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.updateError)
    }
  }

  const submitReview = () =>
    run(async () => {
      await review.mutateAsync([traineeId, { date, note: note.trim() || undefined }])
      setSent(true)
      setNote("")
    })

  return (
    <section className="min-w-0 max-w-full rounded-2xl border border-border bg-card p-4 shadow-sm @lg:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-foreground">{copy.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{copy.description}</p>
        </div>
        <div className="w-full sm:w-44">
          <Label htmlFor="trainee-meal-plan-date" className="label-micro">
            {copy.dateLabel}
          </Label>
          <Input
            id="trainee-meal-plan-date"
            type="date"
            className="mt-1 rounded-xl"
            value={date}
            onChange={(event) => {
              setDate(event.target.value)
              setSent(false)
            }}
          />
        </div>
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm text-destructive-text">
          {error}
        </div>
      ) : null}

      {planQuery.isPending ? (
        <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {copy.loading}
        </p>
      ) : plannedMeals.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          {copy.empty}
        </p>
      ) : (
        <>
          <p className="mt-4 font-mono text-xs text-muted-foreground tnum">
            {Math.round(plannedCalories)} / {planQuery.data?.targets.calories ?? 0} kcal
            {reviewedAt ? ` · ${copy.reviewedAt(format(reviewedAt, "HH:mm dd/MM"))}` : ""}
          </p>
          <div className="mt-3">
            <PlannedMealsList
              meals={plannedMeals}
              getMealLabel={(type) => mealLabels[type]}
              disabled={busy}
              onChangeAmount={(itemId, amountValue) => void run(() => updateItem.mutateAsync([traineeId, itemId, amountValue]))}
              onDeleteItem={(itemId) => void run(() => deleteItem.mutateAsync([traineeId, itemId]))}
            />
          </div>

          <div className="mt-4 space-y-2">
            <Label htmlFor="trainee-meal-plan-note">{copy.noteLabel}</Label>
            <Textarea
              id="trainee-meal-plan-note"
              maxLength={500}
              placeholder={copy.notePlaceholder}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <div className="flex items-center justify-end gap-3">
              {sent ? <span className="text-xs text-success-text">{copy.approvedNotice}</span> : null}
              <Button disabled={busy} className="rounded-xl" onClick={() => void submitReview()}>
                {review.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {copy.approveAction}
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
