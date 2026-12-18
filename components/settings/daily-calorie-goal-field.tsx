"use client"

import { Flame, Lock } from "lucide-react"

import { useLocale } from "@/components/providers/locale-provider"
import { SettingsField } from "@/components/settings/settings-section"
import { Input } from "@/components/ui/input"
import { useNutritionDay } from "@/lib/queries/meals"
import { formatDateKey } from "@/lib/time-zone"

/**
 * The trainee's own calorie goal. While a coach's targets are in force it shows
 * today's number from them instead, read-only: the own goal is kept as it is and
 * would have no effect until the coach's targets end.
 */
export function DailyCalorieGoalField({
  max,
  min,
  onChange,
  value,
}: {
  max: number
  min: number
  onChange: (value: string) => void
  value: string
}) {
  const { messages } = useLocale()
  const today = useNutritionDay(formatDateKey(new Date()))
  // Only a coach's targets depend on the kind of day.
  const coachKcal = today.data?.dayType ? today.data.targets.calories : null
  const Icon = coachKcal === null ? Flame : Lock

  return (
    <SettingsField
      htmlFor="daily-calorie-goal"
      hint={coachKcal === null ? messages.profile.dailyCalorieGoalCopy : messages.profile.dailyCalorieGoalFromCoach(value)}
      label={messages.profile.dailyCalorieGoal}
    >
      <div className="relative">
        <Icon aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="daily-calorie-goal"
          type="number"
          min={min}
          max={max}
          step={50}
          readOnly={coachKcal !== null}
          value={coachKcal ?? value}
          onChange={(event) => onChange(event.target.value)}
          className={coachKcal === null ? "pl-9" : "bg-muted pl-9 text-muted-foreground"}
        />
      </div>
    </SettingsField>
  )
}
