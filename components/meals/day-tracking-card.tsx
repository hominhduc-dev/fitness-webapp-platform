"use client"

import { Footprints, HeartPulse, X, type LucideIcon } from "lucide-react"
import { useState, type FormEvent } from "react"

import { SingleChoice } from "@/components/ai/choice-controls"
import { useLocale } from "@/components/providers/locale-provider"
import { BottomSheet, BottomSheetBody, BottomSheetFooter, BottomSheetHeader } from "@/components/ui/bottom-sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { CardioIntensity, DayTracking, DayTrackingInput, DayType } from "@/lib/fitness/api"
import { useSaveDayTracking } from "@/lib/queries/meals"
import { cn } from "@/lib/utils"

const DAY_TYPES: DayType[] = ["training", "rest"]
const INTENSITIES: CardioIntensity[] = ["low", "moderate", "high"]
const MAX_STEPS = 100_000
const MAX_CARDIO_MINUTES = 600

/** The part of a day the coach follows besides food: training or rest, steps and cardio. */
export function DayTrackingCard({
  className,
  dateKey,
  dayType,
  isFuture,
  tracking,
}: {
  className?: string
  dateKey: string
  /** Null when no coach targets apply, so both kinds of day have the same goal. */
  dayType: DayType | null
  /** A day to come can be planned as training or rest, but nothing was done on it yet. */
  isFuture: boolean
  tracking: DayTracking
}) {
  const { messages } = useLocale()
  const copy = messages.meals.dayTracking
  const saveDayType = useSaveDayTracking(dateKey)
  const [editing, setEditing] = useState(false)
  const { cardio, steps, stepsSource } = tracking

  if (!dayType && isFuture) return null

  // The choice shows at once; the targets above follow when the server answers.
  const shownDayType = (saveDayType.isPending && saveDayType.variables?.dayType) || dayType

  return (
    <section className={cn("space-y-3 rounded-lg border border-border bg-card p-4", className)}>
      {shownDayType ? (
        <SingleChoice
          ariaLabel={copy.dayType}
          options={DAY_TYPES.map((value) => ({ label: copy.dayTypes[value], value }))}
          value={shownDayType}
          onChange={(value) => {
            if (value !== shownDayType && !saveDayType.isPending) saveDayType.mutate({ dayType: value })
          }}
        />
      ) : null}
      {saveDayType.isError ? (
        <p className="text-sm text-destructive-text" role="alert">{saveDayType.error.message || copy.saveError}</p>
      ) : null}

      {isFuture ? null : (
        <button
          className="relative grid w-full grid-cols-2 gap-2 rounded-2xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          type="button"
          onClick={() => setEditing(true)}
        >
          <span className="sr-only">{copy.edit}.</span>
          <Figure
            empty={copy.notEntered}
            icon={Footprints}
            label={copy.steps}
            note={stepsSource === "watch" ? copy.fromWatch : undefined}
            value={steps?.toLocaleString()}
          />
          <Figure
            empty={copy.notEntered}
            icon={HeartPulse}
            label={copy.cardio}
            note={cardio?.intensity ? copy.intensities[cardio.intensity] : undefined}
            value={cardio ? copy.minutes(cardio.minutes) : undefined}
          />
        </button>
      )}

      {editing ? <ActivitySheet dateKey={dateKey} tracking={tracking} onClose={() => setEditing(false)} /> : null}
    </section>
  )
}

function Figure({ empty, icon: Icon, label, note, value }: { empty: string; icon: LucideIcon; label: string; note?: string; value?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-muted/60 px-3 py-2.5 transition-colors hover:bg-surface-hover">
      <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
      <span className="min-w-0">
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
        <span className="block truncate text-sm text-muted-foreground">
          {value ? <span className="font-semibold text-foreground tnum">{value}</span> : empty}
          {note ? <span className="text-xs"> · {note}</span> : null}
        </span>
      </span>
    </span>
  )
}

/** Blank reads as "nothing entered"; undefined means it is not a number in range. */
function parseWhole(text: string, min: number, max: number) {
  if (text.trim() === "") return null
  const value = Number(text)
  return Number.isInteger(value) && value >= min && value <= max ? value : undefined
}

function ActivitySheet({ dateKey, onClose, tracking }: { dateKey: string; onClose: () => void; tracking: DayTracking }) {
  const { messages } = useLocale()
  const copy = messages.meals.dayTracking
  const save = useSaveDayTracking(dateKey)
  const savedSteps = tracking.stepsSource === "manual" ? tracking.steps : null
  const savedCardio = tracking.cardio
  const [stepsText, setStepsText] = useState(savedSteps?.toString() ?? "")
  const [minutesText, setMinutesText] = useState(savedCardio?.minutes.toString() ?? "")
  const [intensity, setIntensity] = useState<CardioIntensity | null>(savedCardio?.intensity ?? null)

  const steps = parseWhole(stepsText, 0, MAX_STEPS)
  const minutes = parseWhole(minutesText, 1, MAX_CARDIO_MINUTES)
  const isValid = steps !== undefined && minutes !== undefined

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (steps === undefined || minutes === undefined || save.isPending) return
    // Only what changed, so a number from the watch is never saved as if it was typed.
    const changes: DayTrackingInput = {}
    if (steps !== savedSteps) changes.steps = steps
    if (minutes !== (savedCardio?.minutes ?? null) || (minutes && intensity !== (savedCardio?.intensity ?? null))) {
      changes.cardio = minutes ? { intensity, minutes } : null
    }
    try {
      if (Object.keys(changes).length > 0) await save.mutateAsync(changes)
      onClose()
    } catch {
      // Shown under the fields.
    }
  }

  return (
    <BottomSheet labelledBy="day-tracking-title" variant="flush" onClose={onClose}>
      <form className="contents" noValidate onSubmit={(event) => void submit(event)}>
        <BottomSheetHeader>
          <div>
            <h2 className="text-lg font-semibold text-foreground" id="day-tracking-title">{copy.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{copy.description}</p>
          </div>
          <Button aria-label={messages.common.cancel} className="size-11 shrink-0" size="icon" type="button" variant="ghost" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </BottomSheetHeader>

        <BottomSheetBody className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="day-tracking-steps">{copy.steps}</Label>
            <Input
              aria-describedby="day-tracking-steps-hint"
              aria-invalid={steps === undefined}
              autoComplete="off"
              className="h-11"
              id="day-tracking-steps"
              inputMode="numeric"
              placeholder={tracking.stepsSource === "watch" ? tracking.steps?.toString() : undefined}
              value={stepsText}
              onChange={(event) => setStepsText(event.target.value)}
            />
            <p className={cn("text-xs", steps === undefined ? "text-destructive-text" : "text-muted-foreground")} id="day-tracking-steps-hint">
              {steps === undefined
                ? copy.invalidSteps
                : tracking.stepsSource === "watch"
                  ? copy.watchHint((tracking.steps ?? 0).toLocaleString())
                  : null}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="day-tracking-cardio">{copy.cardioMinutes}</Label>
            <Input
              aria-describedby="day-tracking-cardio-hint"
              aria-invalid={minutes === undefined}
              autoComplete="off"
              className="h-11"
              id="day-tracking-cardio"
              inputMode="numeric"
              value={minutesText}
              onChange={(event) => setMinutesText(event.target.value)}
            />
            <p className="text-xs text-destructive-text" id="day-tracking-cardio-hint">{minutes === undefined ? copy.invalidCardio : null}</p>
          </div>

          {minutes ? (
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-foreground">{copy.intensity}</p>
              <SingleChoice<CardioIntensity | "">
                ariaLabel={copy.intensity}
                options={INTENSITIES.map((value) => ({ label: copy.intensities[value], value }))}
                value={intensity ?? ""}
                onChange={(value) => setIntensity(value || null)}
              />
            </div>
          ) : null}

          {save.isError ? <p className="text-sm text-destructive-text" role="alert">{save.error.message || copy.saveError}</p> : null}
        </BottomSheetBody>

        <BottomSheetFooter>
          <Button className="flex-1" type="button" variant="outline" onClick={onClose}>{messages.common.cancel}</Button>
          <Button className="flex-1" disabled={!isValid || save.isPending} type="submit">
            {save.isPending ? messages.common.saving : messages.meals.saveChanges}
          </Button>
        </BottomSheetFooter>
      </form>
    </BottomSheet>
  )
}
