"use client"

import { useId, useState } from "react"

import { SingleChoice } from "@/components/ai/choice-controls"
import { parseDecimal, parseWhole, useNutritionFormat } from "@/components/coach/nutrition/nutrition-format"
import { NutritionSheet, SheetField } from "@/components/coach/nutrition/nutrition-sheet"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { CoachNutritionSettings, CoachNutritionTargetInput, CoachNutritionTargets, NutritionPhase } from "@/lib/fitness/api"
import { addDaysToKey, carbsFor, MAX_WEEKLY_CHANGE_PERCENT, MIN_SAFE_DAILY_CALORIES, mondayOf, suggestDailyKcal } from "@/lib/fitness/nutrition-plan"
import { useSaveCoachNutritionTarget } from "@/lib/queries/coach-nutrition"

export type TargetForm = { kind: "phase_start" } | { kcalStep?: number; kind: "adjustment" } | { kind: "end" }

const PHASES: NutritionPhase[] = ["cutting", "maintenance", "bulking"]
const MAX_KCAL = 10_000
const MAX_MACRO_G = 1000
const MAX_PHASE_WEEKS = 104
const WEEKS_AHEAD = 12
/** How far back a phase already running can be entered, while there is no history to rewrite. */
const WEEKS_BACK = 8

/** Starts a phase, changes its calories or ends the targets: each saves one dated row. */
export function NutritionTargetSheet({
  form,
  latestWeightKg,
  onClose,
  settings,
  targets: { current, targets },
  today,
  traineeId,
}: {
  form: TargetForm
  latestWeightKg?: number
  onClose: () => void
  settings: CoachNutritionSettings
  targets: CoachNutritionTargets
  today: string
  traineeId: string
}) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const formCopy = copy.form
  const format = useNutritionFormat()
  const save = useSaveCoachNutritionTarget(traineeId)
  const reasonId = useId()
  const startId = useId()

  const isPhase = form.kind === "phase_start"
  const hasNumbers = form.kind !== "end"
  const thisMonday = mondayOf(today)
  const firstWeek = targets.length === 0 ? -WEEKS_BACK : today === thisMonday ? 0 : 1
  const mondays = Array.from({ length: WEEKS_AHEAD - firstWeek + 1 }, (_, index) => firstWeek + index)

  const step = form.kind === "adjustment" ? form.kcalStep ?? 0 : 0
  const [values, setValues] = useState({
    date: isPhase && today !== thisMonday ? addDaysToKey(thisMonday, 7) : today,
    fatG: current?.fatG.toString() ?? "",
    maintenance: settings.maintenanceKcal?.toString() ?? "",
    proteinG: current?.proteinG.toString() ?? "",
    rate: "0.5",
    reason: "",
    restKcal: current ? (current.restKcal + step).toString() : "",
    trainingKcal: current ? (current.trainingKcal + step).toString() : "",
    weeks: "8",
    weight: latestWeightKg?.toString() ?? "",
  })
  const [phase, setPhase] = useState<NutritionPhase>("cutting")
  const [showErrors, setShowErrors] = useState(false)
  const set = (field: keyof typeof values) => (value: string) => setValues((currentValues) => ({ ...currentValues, [field]: value }))

  const trainingKcal = parseWhole(values.trainingKcal, MIN_SAFE_DAILY_CALORIES, MAX_KCAL)
  const restKcal = parseWhole(values.restKcal, MIN_SAFE_DAILY_CALORIES, MAX_KCAL)
  const proteinG = parseWhole(values.proteinG, 0, MAX_MACRO_G)
  const fatG = parseWhole(values.fatG, 0, MAX_MACRO_G)
  const weeks = parseWhole(values.weeks, 1, MAX_PHASE_WEEKS)
  const rate = phase === "maintenance" ? 0 : parseDecimal(values.rate, 0, MAX_WEEKLY_CHANGE_PERCENT)
  const maintenanceKcal = parseWhole(values.maintenance, MIN_SAFE_DAILY_CALORIES, MAX_KCAL)
  const weightKg = parseDecimal(values.weight, 20, 500)

  const carbs = proteinG !== undefined && fatG !== undefined && trainingKcal !== undefined && restKcal !== undefined
    ? { rest: carbsFor(restKcal, { fatG, proteinG }), training: carbsFor(trainingKcal, { fatG, proteinG }) }
    : null
  const suggestion = maintenanceKcal !== undefined && weightKg !== undefined && rate !== undefined
    ? suggestDailyKcal({ maintenanceKcal, phase, weeklyChangePercent: rate, weightKg })
    : null

  /** What is wrong with a field: while typing only once it has text, and for every field after a save was tried. */
  const problem = (text: string, isWrong: boolean, message: string) => (isWrong && (showErrors || text.trim() !== "") ? message : null)
  const kcalMessage = formCopy.invalidKcal(format.whole(MIN_SAFE_DAILY_CALORIES), format.whole(MAX_KCAL))
  const isPastDay = !isPhase && !(values.date >= today)
  const maintenanceIsWrong = isPhase && values.maintenance.trim() !== "" && maintenanceKcal === undefined
  const replaces = targets.some((target) => target.effectiveDate === values.date)

  function buildTarget(): CoachNutritionTargetInput | null {
    const base = { effectiveDate: values.date, reason: values.reason.trim() || undefined }
    if (isPastDay) return null
    if (form.kind === "end") return { ...base, kind: "end" }
    if (trainingKcal === undefined || restKcal === undefined || proteinG === undefined || fatG === undefined) return null
    if (!carbs || carbs.training < 0 || carbs.rest < 0) return null
    const daily = { fatG, proteinG, restKcal, trainingKcal }
    if (form.kind === "adjustment") return { ...base, ...daily, kind: "adjustment" }
    if (weeks === undefined || rate === undefined || maintenanceIsWrong) return null
    // Rounded, so 0.7% is sent as 0.007 and not as 0.006999….
    return { ...base, ...daily, kind: "phase_start", phase, phaseLengthWeeks: weeks, targetWeeklyChangePct: Number((rate / 100).toFixed(6)) }
  }

  async function submit() {
    const target = buildTarget()
    if (!target) return setShowErrors(true)
    const learned = isPhase && maintenanceKcal !== undefined && maintenanceKcal !== settings.maintenanceKcal
    try {
      await save.mutateAsync({ settings: learned ? { ...settings, maintenanceKcal } : undefined, target })
      onClose()
    } catch {
      // Shown under the fields.
    }
  }

  const heading = {
    adjustment: { description: formCopy.adjustCopy, title: formCopy.adjustTitle },
    end: { description: formCopy.endCopy, title: formCopy.endTitle },
    phase_start: { description: formCopy.phaseCopy, title: formCopy.phaseTitle },
  }[form.kind]

  return (
    <NutritionSheet
      {...heading}
      error={save.error}
      pending={save.isPending}
      submitLabel={form.kind === "end" ? copy.endPhase : undefined}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      {isPhase ? (
        <>
          <SingleChoice
            ariaLabel={formCopy.phase}
            options={PHASES.map((value) => ({ label: copy.phases[value], value }))}
            value={phase}
            onChange={setPhase}
          />
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={startId}>{formCopy.start}</Label>
              <Select value={values.date} onValueChange={set("date")}>
                <SelectTrigger className="w-full data-[size=default]:h-11" id={startId}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {mondays.map((week) => {
                    const monday = addDaysToKey(thisMonday, week * 7)
                    const when = week < 0 ? formCopy.alreadyRunning : week === 0 ? formCopy.thisWeek : week === 1 ? formCopy.nextWeek : null
                    return <SelectItem key={monday} value={monday}>{when ? `${format.day(monday)}, ${when}` : format.day(monday)}</SelectItem>
                  })}
                </SelectContent>
              </Select>
            </div>
            <SheetField
              error={problem(values.weeks, weeks === undefined, formCopy.invalidWeeks)}
              label={formCopy.weeks}
              value={values.weeks}
              onChange={set("weeks")}
            />
          </div>
          {phase === "maintenance" ? null : (
            <SheetField
              error={problem(values.rate, rate === undefined, formCopy.invalidRate(MAX_WEEKLY_CHANGE_PERCENT))}
              label={formCopy.rate}
              mode="decimal"
              value={values.rate}
              onChange={set("rate")}
            />
          )}
          <fieldset className="min-w-0 space-y-3 rounded-xl border border-border bg-surface-subtle p-3">
            <legend className="px-1 text-sm font-medium text-foreground">{formCopy.helperTitle}</legend>
            <div className="grid grid-cols-2 gap-3">
              <SheetField
                error={maintenanceIsWrong ? formCopy.invalidMaintenance(format.whole(MIN_SAFE_DAILY_CALORIES), format.whole(MAX_KCAL)) : null}
                label={formCopy.maintenance}
                value={values.maintenance}
                onChange={set("maintenance")}
              />
              <SheetField label={formCopy.weight} mode="decimal" value={values.weight} onChange={set("weight")} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {suggestion === null
                  ? formCopy.suggestionEmpty
                  : formCopy.suggestion(format.whole(suggestion), format.signed(suggestion - (maintenanceKcal ?? 0)))}
              </p>
              {suggestion === null ? null : (
                <Button
                  className="pointer-coarse:h-11"
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={() => setValues((currentValues) => ({ ...currentValues, restKcal: String(suggestion), trainingKcal: String(suggestion) }))}
                >
                  {formCopy.useSuggestion}
                </Button>
              )}
            </div>
          </fieldset>
        </>
      ) : (
        <SheetField
          error={isPastDay ? formCopy.pastDay : null}
          label={formCopy.from}
          min={today}
          type="date"
          value={values.date}
          onChange={set("date")}
        />
      )}

      {hasNumbers ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 items-start gap-3">
            <SheetField
              error={problem(values.trainingKcal, trainingKcal === undefined, kcalMessage)}
              label={formCopy.trainingKcal}
              value={values.trainingKcal}
              onChange={set("trainingKcal")}
            />
            <SheetField
              error={problem(values.restKcal, restKcal === undefined, kcalMessage)}
              label={formCopy.restKcal}
              value={values.restKcal}
              onChange={set("restKcal")}
            />
            <SheetField
              error={problem(values.proteinG, proteinG === undefined, formCopy.invalidMacros)}
              label={formCopy.protein}
              value={values.proteinG}
              onChange={set("proteinG")}
            />
            <SheetField
              error={problem(values.fatG, fatG === undefined, formCopy.invalidMacros)}
              label={formCopy.fat}
              value={values.fatG}
              onChange={set("fatG")}
            />
          </div>
          {carbs ? (
            Math.min(carbs.training, carbs.rest) < 0
              ? <p className="text-sm text-destructive-text" role="alert">{formCopy.noCarbs}</p>
              : <p className="text-sm text-muted-foreground">{formCopy.carbsLeft(format.whole(carbs.training), format.whole(carbs.rest))}</p>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor={reasonId}>{formCopy.reason}</Label>
        <Textarea
          aria-describedby={`${reasonId}-hint`}
          id={reasonId}
          maxLength={500}
          value={values.reason}
          onChange={(event) => set("reason")(event.target.value)}
        />
        <p className="text-xs text-muted-foreground" id={`${reasonId}-hint`}>{formCopy.reasonHint}</p>
      </div>
      <p className="text-sm text-muted-foreground">{replaces ? `${formCopy.replaces} ${formCopy.notify}` : formCopy.notify}</p>
    </NutritionSheet>
  )
}
