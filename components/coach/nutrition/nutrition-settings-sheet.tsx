"use client"

import { useState } from "react"

import { parseDecimal, parseWhole, useNutritionFormat } from "@/components/coach/nutrition/nutrition-format"
import { NutritionSheet, SheetField } from "@/components/coach/nutrition/nutrition-sheet"
import { useLocale } from "@/components/providers/locale-provider"
import type { CoachNutritionSettings } from "@/lib/fitness/api"
import { useSaveCoachNutritionSettings } from "@/lib/queries/coach-nutrition"

type Field = keyof CoachNutritionSettings

/** The same limits as `nutritionSettingsBodySchema`; the two with `scale` are typed in other units than stored. */
const FIELDS: Array<{ decimal?: boolean; field: Field; max: number; min: number; optional?: boolean; scale?: number }> = [
  { field: "minWeighInsPerWeek", max: 7, min: 1 },
  { field: "minNutritionLogsPerWeek", max: 7, min: 1 },
  { decimal: true, field: "calorieTolerancePct", max: 50, min: 1, scale: 100 },
  { decimal: true, field: "weightTrendToleranceKg", max: 2, min: 0.01 },
  { field: "calorieStepKcal", max: 1000, min: 50 },
  { field: "maintenanceKcal", max: 10000, min: 1200, optional: true },
  { field: "targetSteps", max: 100000, min: 0 },
  { field: "targetCardioSessions", max: 21, min: 0 },
  { field: "targetCardioMinutes", max: 3000, min: 0 },
]

/** What the weekly review counts as enough data and close enough, for this trainee. */
export function NutritionSettingsSheet({ onClose, settings, traineeId }: { onClose: () => void; settings: CoachNutritionSettings; traineeId: string }) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition.settingsForm
  const format = useNutritionFormat()
  const save = useSaveCoachNutritionSettings(traineeId)
  const [values, setValues] = useState(() =>
    Object.fromEntries(FIELDS.map(({ field, scale = 1 }) => {
      const saved = settings[field]
      // Six digits hide the rounding left by the scale, as in 0.07 × 100.
      return [field, saved === null ? "" : String(Number((saved * scale).toPrecision(6)))]
    })) as Record<Field, string>)

  const parsed = FIELDS.map(({ decimal, field, max, min, optional, scale = 1 }) => {
    if (optional && values[field].trim() === "") return [field, null] as const
    const value = (decimal ? parseDecimal : parseWhole)(values[field], min, max)
    return [field, value === undefined ? undefined : value / scale] as const
  })
  const isValid = parsed.every(([, value]) => value !== undefined)

  async function submit() {
    if (!isValid) return
    try {
      await save.mutateAsync(Object.fromEntries(parsed) as CoachNutritionSettings)
      onClose()
    } catch {
      // Shown under the fields.
    }
  }

  return (
    <NutritionSheet description={copy.copy} error={save.error} pending={save.isPending} title={copy.title} onClose={onClose} onSubmit={() => void submit()}>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        {FIELDS.map(({ decimal, field, max, min }, index) => (
          <SheetField
            key={field}
            error={parsed[index][1] === undefined ? copy.range(decimal ? String(min) : format.whole(min), format.whole(max)) : null}
            label={copy.fields[field]}
            mode={decimal ? "decimal" : "numeric"}
            value={values[field]}
            onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
          />
        ))}
      </div>
    </NutritionSheet>
  )
}
