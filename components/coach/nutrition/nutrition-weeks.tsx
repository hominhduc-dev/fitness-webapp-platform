"use client"

import { ChevronDown } from "lucide-react"
import { useId, useState } from "react"

import { SingleChoice } from "@/components/ai/choice-controls"
import { useNutritionFormat } from "@/components/coach/nutrition/nutrition-format"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { CoachNutritionDay, CoachNutritionSettings, CoachNutritionWeek, DayType, NutritionReviewStatus } from "@/lib/fitness/api"
import { useSaveCoachNutritionNote, useSaveCoachTraineeDayType } from "@/lib/queries/coach-nutrition"
import { cn } from "@/lib/utils"

const DAY_TYPES: DayType[] = ["training", "rest"]
const WEEK_COLUMNS = "@4xl:grid-cols-[minmax(9rem,1.5fr)_1.2fr_0.8fr_0.8fr_0.8fr_0.9fr_0.9fr_minmax(8.5rem,1fr)_1rem]"

const REVIEW_TONE: Record<NutritionReviewStatus, string> = {
  NEED_MORE_NUTRITION_LOGS: "bg-muted text-muted-foreground",
  NEED_MORE_WEIGH_INS: "bg-muted text-muted-foreground",
  PHASE_ENDED: "bg-warning-soft text-warning-text",
  REVIEW_TREND_VS_TARGET: "bg-warning-soft text-warning-text",
  TREND_NEAR_TARGET: "bg-success-soft text-success-text",
  WAIT_FOR_2_WEEK_TREND: "bg-muted text-muted-foreground",
  WAIT_FOR_WEIGHT_TREND: "bg-muted text-muted-foreground",
}

/**
 * One grid for phone and desktop, newest week first: each week is a button whose
 * figures carry their own label until the column headings take over from `@4xl`.
 * Every number is computed by the API.
 */
export function NutritionWeeks({
  onAdjust,
  settings,
  traineeId,
  weeks,
}: {
  onAdjust: (kcalStep: number) => void
  settings: CoachNutritionSettings
  traineeId: string
  weeks: CoachNutritionWeek[]
}) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const newestFirst = [...weeks].reverse()
  // Advice about an older week has been overtaken by the weeks since.
  const advised = newestFirst.find((week) => week.status === "done")?.weekStart

  return (
    <>
      <div aria-hidden="true" className={cn("hidden gap-3 border-b border-border px-2 pb-2 text-xs text-muted-foreground @4xl:grid", WEEK_COLUMNS)}>
        {[copy.week, copy.averageWeight, copy.averageKcal, copy.averageProtein, copy.adherence, copy.averageSteps, copy.cardio, copy.review]
          .map((heading) => <span key={heading}>{heading}</span>)}
      </div>
      <ul className="divide-y divide-border">
        {newestFirst.map((week) => (
          <WeekRow
            key={week.weekStart}
            isAdvised={week.weekStart === advised}
            settings={settings}
            traineeId={traineeId}
            week={week}
            onAdjust={onAdjust}
          />
        ))}
      </ul>
    </>
  )
}

function WeekRow({
  isAdvised,
  onAdjust,
  settings,
  traineeId,
  week,
}: {
  isAdvised: boolean
  onAdjust: (kcalStep: number) => void
  settings: CoachNutritionSettings
  traineeId: string
  week: CoachNutritionWeek
}) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const format = useNutritionFormat()
  const [open, setOpen] = useState(false)
  const detailId = useId()
  const suggestion = isAdvised ? week.suggestion : null
  const { adherence } = week
  const figures = [
    {
      detail: week.changePct == null ? null : `${format.percent(week.changePct)}%`,
      label: copy.averageWeight,
      value: week.averageWeightKg == null ? "—" : `${format.decimal(week.averageWeightKg)} kg`,
    },
    { label: copy.averageKcal, value: format.whole(week.averageKcal) },
    { label: copy.averageProtein, value: week.averageProteinG == null ? "—" : `${format.whole(week.averageProteinG)} g` },
    { label: copy.adherence, value: adherence.countedDays > 0 ? `${adherence.onTargetDays}/${adherence.countedDays}` : "—" },
    { label: copy.averageSteps, value: format.whole(week.averageSteps) },
    { label: copy.cardio, value: week.cardioMinutes > 0 ? copy.minutes(format.whole(week.cardioMinutes)) : "—" },
  ]

  return (
    <li>
      <button
        type="button"
        aria-controls={detailId}
        aria-expanded={open}
        className={cn(
          "grid w-full grid-cols-3 items-start gap-x-3 gap-y-2 rounded-lg px-2 py-3 text-left transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring @4xl:min-h-11 @4xl:items-center @4xl:py-2",
          WEEK_COLUMNS,
        )}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="col-span-3 flex items-start gap-2 @4xl:col-span-1">
          <span className="min-w-0">
            <span className="block text-sm font-medium tnum">{format.shortDay(week.weekStart)} – {format.shortDay(week.weekEnd)}</span>
            {week.phase ? (
              <span className="block truncate text-xs text-muted-foreground">{copy.phaseWeek(copy.phases[week.phase.phase], week.phase.weekInPhase)}</span>
            ) : null}
          </span>
          <span className="ml-auto flex items-center gap-1 @4xl:hidden">
            <ReviewChip week={week} />
            <Chevron open={open} />
          </span>
        </span>
        {figures.map(({ detail, label, value }) => (
          <span key={label} className="min-w-0 font-mono text-xs tnum">
            <span className="block font-sans text-[11px] text-muted-foreground @4xl:sr-only">{label} </span>
            {value}
            {detail ? <span className="block text-muted-foreground">{detail}</span> : null}
          </span>
        ))}
        <span className="hidden @4xl:block"><ReviewChip week={week} /></span>
        <Chevron className="hidden @4xl:block" open={open} />
      </button>

      {suggestion ? (
        <div className="mx-2 mt-1 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-text">
          <p className="min-w-0 flex-1 basis-56">{suggestion.type === "calorie_step" ? copy.suggestStep(format.signed(suggestion.kcal)) : copy.suggestAdherence}</p>
          {suggestion.type === "calorie_step" ? (
            <Button className="pointer-coarse:h-11" size="sm" type="button" variant="outline" onClick={() => onAdjust(suggestion.kcal)}>{copy.useSuggestion}</Button>
          ) : null}
        </div>
      ) : null}
      {week.note && !open ? <p className="mx-2 mb-3 line-clamp-2 text-xs text-muted-foreground">{copy.noteTag(week.note)}</p> : null}

      <div id={detailId} hidden={!open}>
        {open ? <WeekDetail settings={settings} traineeId={traineeId} week={week} /> : null}
      </div>
    </li>
  )
}

function Chevron({ className, open }: { className?: string; open: boolean }) {
  return <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180", className)} />
}

function ReviewChip({ week }: { week: CoachNutritionWeek }) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const chip = week.status === "current"
    ? { label: copy.current, tone: "bg-primary-soft text-primary" }
    : week.review && { label: copy.reviews[week.review].label, tone: REVIEW_TONE[week.review] }
  if (!chip) return <span className="text-xs text-muted-foreground">—</span>
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", chip.tone)}>{chip.label}</span>
}

function WeekDetail({ settings, traineeId, week }: { settings: CoachNutritionSettings; traineeId: string; week: CoachNutritionWeek }) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const format = useNutritionFormat()
  const { phase, targets } = week
  const facts = [
    targets
      ? copy.weekTargets(format.whole(targets.trainingKcal), format.whole(targets.restKcal), format.whole(targets.proteinG), format.whole(targets.fatG))
      : copy.noWeekTargets,
    `${copy.weighIns(week.weighIns)} · ${copy.loggedDays(week.loggedDays)}`,
    phase && week.twoWeekChange != null ? copy.trend(format.percent(week.twoWeekChange), format.percent(phase.targetChange)) : null,
    week.energyBalanceKcal ? copy.energyBalance(format.signed(week.energyBalanceKcal)) : null,
    week.averageSteps == null ? null : copy.stepsTarget(format.whole(week.averageSteps), format.whole(settings.targetSteps)),
    week.cardioMinutes > 0
      ? copy.cardioTarget(format.whole(week.cardioMinutes), week.cardioSessions, format.whole(settings.targetCardioMinutes), settings.targetCardioSessions)
      : null,
  ].filter((fact) => fact !== null)

  return (
    <div className="space-y-4 px-2 pb-4">
      <div className="space-y-1 text-sm text-muted-foreground">
        {week.review ? <p className="text-foreground">{copy.reviews[week.review].explanation}</p> : null}
        {facts.map((fact) => <p key={fact}>{fact}</p>)}
      </div>
      <div className="grid gap-4 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          <h4 className="text-sm font-medium text-foreground">{copy.daysTitle}</h4>
          <p className="mt-0.5 text-xs text-muted-foreground">{copy.daysHint}</p>
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
            {week.days.map((day) => <DayRow key={day.day} day={day} traineeId={traineeId} />)}
          </ul>
        </div>
        <WeekNote traineeId={traineeId} week={week} />
      </div>
    </div>
  )
}

function DayRow({ day, traineeId }: { day: CoachNutritionDay; traineeId: string }) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const format = useNutritionFormat()
  const save = useSaveCoachTraineeDayType(traineeId, day.day)
  // The choice shows at once; the target beside it follows when the server answers.
  const dayType = (save.isPending && save.variables) || day.dayType
  const label = format.weekday(day.day)
  const extras = [
    day.weightKg == null ? null : `${format.decimal(day.weightKg)} kg`,
    day.steps == null ? null : copy.steps(format.whole(day.steps)),
    day.cardioMinutes ? `${copy.cardio} ${copy.minutes(format.whole(day.cardioMinutes))}` : null,
  ].filter(Boolean)

  return (
    <li className="px-3 py-2">
      {/* On a phone the figures take a line of their own under the day and its type. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 @xl:flex-nowrap">
        <span className="w-20 shrink-0 text-xs text-muted-foreground tnum">{label}</span>
        <span className="order-last w-full min-w-0 text-xs @xl:order-none @xl:w-auto @xl:flex-1">
          <span className="block text-foreground tnum">
            {day.kcal == null ? copy.notLogged : format.whole(day.kcal)}
            {day.targetKcal == null ? null : <span className="text-muted-foreground"> / {format.whole(day.targetKcal)} kcal</span>}
            {day.onTarget === null ? null : (
              <span className={day.onTarget ? "text-success-text" : "text-warning-text"}> · {day.onTarget ? copy.dayOnTarget : copy.dayOffTarget}</span>
            )}
          </span>
          {extras.length > 0 ? <span className="block text-muted-foreground tnum">{extras.join(" · ")}</span> : null}
        </span>
        {/* Without a coach target both kinds of day are held to the same goal. */}
        {day.targetKcal == null ? <span className="text-xs text-muted-foreground">{copy.dayTypesShort[dayType]}</span> : (
          <div className="w-28 shrink-0">
            <SingleChoice
              ariaLabel={copy.dayTypeLabel(label)}
              options={DAY_TYPES.map((value) => ({ label: copy.dayTypesShort[value], value }))}
              value={dayType}
              onChange={(value) => {
                if (value !== dayType && !save.isPending) save.mutate(value)
              }}
            />
          </div>
        )}
      </div>
      {save.isError ? <p className="mt-1 text-xs text-destructive-text" role="alert">{save.error.message || copy.saveError}</p> : null}
    </li>
  )
}

function WeekNote({ traineeId, week }: { traineeId: string; week: CoachNutritionWeek }) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const id = useId()
  const save = useSaveCoachNutritionNote(traineeId, week.weekStart)
  const [body, setBody] = useState(week.note ?? "")
  const unchanged = body.trim() === (week.note ?? "")

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{copy.noteLabel}</Label>
      <Textarea className="min-h-28" id={id} maxLength={2000} placeholder={copy.notePlaceholder} value={body} onChange={(event) => setBody(event.target.value)} />
      <div className="flex items-center gap-3">
        <Button className="pointer-coarse:h-11" disabled={unchanged || save.isPending} size="sm" type="button" variant="outline" onClick={() => save.mutate(body.trim())}>
          {save.isPending ? copy.saving : copy.saveNote}
        </Button>
        <p className="text-xs text-muted-foreground" role="status">{save.isSuccess && unchanged ? copy.noteSaved : null}</p>
      </div>
      {save.isError ? <p className="text-sm text-destructive-text" role="alert">{save.error.message || copy.saveError}</p> : null}
    </div>
  )
}
