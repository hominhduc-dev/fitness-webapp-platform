"use client"

import { History, Trash2 } from "lucide-react"
import { useState, type ReactNode } from "react"

import { useNutritionFormat, type NutritionFormat } from "@/components/coach/nutrition/nutrition-format"
import { NutritionSettingsSheet } from "@/components/coach/nutrition/nutrition-settings-sheet"
import { NutritionTargetSheet, type TargetForm } from "@/components/coach/nutrition/nutrition-target-sheet"
import { NutritionWeeks } from "@/components/coach/nutrition/nutrition-weeks"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { DisclosureCard } from "@/components/ui/disclosure-card"
import { Skeleton } from "@/components/ui/skeleton"
import type { CoachNutritionSettings, CoachNutritionTarget, CoachNutritionTargets } from "@/lib/fitness/api"
import { addDaysToKey, carbsFor, mondayOf } from "@/lib/fitness/nutrition-plan"
import {
  useCoachNutritionSettings,
  useCoachNutritionTargets,
  useCoachNutritionWeeks,
  useDeleteCoachNutritionTarget,
} from "@/lib/queries/coach-nutrition"
import { formatDateKey } from "@/lib/time-zone"
import { cn } from "@/lib/utils"

const CARD = "min-w-0 max-w-full rounded-2xl border border-border bg-card p-4 shadow-sm @3xl:p-5"
const WEEKS_PER_PAGE = 8
/** The most one request may ask for. */
const MAX_WEEKS = 52

/** A coach's plan for one trainee's nutrition: the phase running, its weeks and how the targets got there. */
export function NutritionTrackingPanel({ latestWeightKg, traineeId }: { latestWeightKg?: number; traineeId: string }) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const targets = useCoachNutritionTargets(traineeId)
  const settings = useCoachNutritionSettings(traineeId)
  const [form, setForm] = useState<TargetForm | null>(null)
  const [editingSettings, setEditingSettings] = useState(false)
  const today = formatDateKey(new Date())

  if (!targets.data || !settings.data) {
    return targets.isError || settings.isError
      ? <LoadError onRetry={() => void Promise.all([targets.refetch(), settings.refetch()])} />
      : <Skeleton className="h-52 rounded-2xl" data-testid="nutrition-plan-loading" />
  }

  const history = targets.data.targets
  const firstDay = history.at(-1)?.effectiveDate

  return (
    <>
      <div className="@container space-y-4">
        <PhaseCard targets={targets.data} today={today} onEditSettings={() => setEditingSettings(true)} onOpenForm={setForm} />
        {firstDay ? (
          <section className={CARD}>
            <h3 className="text-sm font-semibold text-foreground">{copy.weeksTitle}</h3>
            {mondayOf(firstDay) > today
              ? <WeeksLater day={firstDay} />
              : (
                <WeeksSection
                  firstWeek={mondayOf(firstDay)}
                  settings={settings.data}
                  thisWeek={mondayOf(today)}
                  traineeId={traineeId}
                  onAdjust={(kcalStep) => setForm({ kcalStep, kind: "adjustment" })}
                />
              )}
          </section>
        ) : null}
        {history.length > 0 ? <TargetHistory history={history} traineeId={traineeId} /> : null}
      </div>

      {form ? (
        <NutritionTargetSheet
          form={form}
          latestWeightKg={latestWeightKg}
          settings={settings.data}
          targets={targets.data}
          today={today}
          traineeId={traineeId}
          onClose={() => setForm(null)}
        />
      ) : null}
      {editingSettings ? <NutritionSettingsSheet settings={settings.data} traineeId={traineeId} onClose={() => setEditingSettings(false)} /> : null}
    </>
  )
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive-text" role="alert">
      {copy.loadError}
      <Button size="sm" type="button" variant="outline" onClick={onRetry}>{copy.retry}</Button>
    </div>
  )
}

function PhaseCard({
  onEditSettings,
  onOpenForm,
  targets: { current, targets },
  today,
}: {
  onEditSettings: () => void
  onOpenForm: (form: TargetForm) => void
  targets: CoachNutritionTargets
  today: string
}) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const format = useNutritionFormat()
  const phase = current?.phase
  // Newest first, so the next change is the last one still ahead.
  const next = targets.filter((target) => target.effectiveDate > today).at(-1)
  const isOver = phase ? phase.weekInPhase > phase.lengthWeeks : false

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground">{copy.title}</h2>
          {phase ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {[
                copy.phases[phase.phase],
                phase.phase === "maintenance" ? copy.holdWeight : copy.perWeek(format.percent(phase.targetChange)),
                `${format.day(phase.startDate)} – ${format.day(addDaysToKey(phase.startDate, phase.lengthWeeks * 7 - 1))}`,
              ].join(" · ")}
            </p>
          ) : null}
        </div>
        {phase ? (
          <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", isOver ? "bg-warning-soft text-warning-text" : "bg-primary-soft text-primary")}>
            {isOver ? copy.phaseOver(phase.lengthWeeks) : copy.weekOf(phase.weekInPhase, phase.lengthWeeks)}
          </span>
        ) : null}
      </div>

      {current ? (
        <div className="mt-4 grid grid-cols-2 gap-2 @3xl:grid-cols-4">
          <Figure detail={copy.carbsOn(format.whole(carbsFor(current.trainingKcal, current)))} label={copy.trainingDay} value={`${format.whole(current.trainingKcal)} kcal`} />
          <Figure detail={copy.carbsOn(format.whole(carbsFor(current.restKcal, current)))} label={copy.restDay} value={`${format.whole(current.restKcal)} kcal`} />
          <Figure label={copy.protein} value={`${format.whole(current.proteinG)} g`} />
          <Figure label={copy.fat} value={`${format.whole(current.fatG)} g`} />
        </div>
      ) : targets.length > 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{copy.notRunning}</p>
      ) : (
        <div className="mt-3 rounded-xl border border-dashed border-border px-4 py-5">
          <p className="text-sm font-medium text-foreground">{copy.emptyTitle}</p>
          <p className="mt-1 text-sm text-muted-foreground">{copy.emptyCopy}</p>
        </div>
      )}
      {next ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {copy.upcoming(format.day(next.effectiveDate))}: {describeTarget(next, copy, format)}
        </p>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2 @xl:flex @xl:flex-wrap">
        {current ? <ActionButton onClick={() => onOpenForm({ kind: "adjustment" })}>{copy.adjust}</ActionButton> : null}
        <ActionButton primary={!current || isOver} onClick={() => onOpenForm({ kind: "phase_start" })}>
          {targets.length > 0 ? copy.newPhase : copy.startPhase}
        </ActionButton>
        <ActionButton onClick={onEditSettings}>{copy.settings}</ActionButton>
        {current ? <ActionButton onClick={() => onOpenForm({ kind: "end" })}>{copy.endPhase}</ActionButton> : null}
      </div>
    </section>
  )
}

function ActionButton({ children, onClick, primary = false }: { children: ReactNode; onClick: () => void; primary?: boolean }) {
  return (
    <Button className="pointer-coarse:h-11" type="button" variant={primary ? "default" : "outline"} onClick={onClick}>{children}</Button>
  )
}

function Figure({ detail, label, value }: { detail?: string; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface-subtle px-3 py-2.5">
      <p className="label-micro text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-sm font-semibold text-foreground tnum sm:text-base">{value}</p>
      {detail ? <p className="mt-0.5 text-[11px] text-muted-foreground tnum">{detail}</p> : null}
    </div>
  )
}

function WeeksLater({ day }: { day: string }) {
  const { messages } = useLocale()
  const format = useNutritionFormat()
  return <p className="mt-2 text-sm text-muted-foreground">{messages.coachNutrition.weeksLater(format.day(day))}</p>
}

function WeeksSection({
  firstWeek,
  onAdjust,
  settings,
  thisWeek,
  traineeId,
}: {
  firstWeek: string
  onAdjust: (kcalStep: number) => void
  settings: CoachNutritionSettings
  thisWeek: string
  traineeId: string
}) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const [count, setCount] = useState(WEEKS_PER_PAGE)
  const wanted = addDaysToKey(thisWeek, -7 * (count - 1))
  const from = wanted < firstWeek ? firstWeek : wanted
  const weeks = useCoachNutritionWeeks(traineeId, from, thisWeek)

  return (
    <>
      <p className="mt-0.5 text-xs text-muted-foreground">{copy.weeksHint}</p>
      <div className="mt-3">
        {weeks.data ? <NutritionWeeks settings={settings} traineeId={traineeId} weeks={weeks.data} onAdjust={onAdjust} />
          : weeks.isError ? <LoadError onRetry={() => void weeks.refetch()} />
            : <Skeleton className="h-40 rounded-xl" />}
      </div>
      {from > firstWeek && count < MAX_WEEKS ? (
        <Button
          className="mt-2 w-full pointer-coarse:h-11"
          disabled={weeks.isFetching}
          type="button"
          variant="ghost"
          onClick={() => setCount((value) => Math.min(MAX_WEEKS, value + WEEKS_PER_PAGE))}
        >
          {copy.olderWeeks}
        </Button>
      ) : null}
    </>
  )
}

type Copy = ReturnType<typeof useLocale>["messages"]["coachNutrition"]

/** One row of the history in words: what changed and the numbers from then on. */
function describeTarget(target: CoachNutritionTarget, copy: Copy, format: NutritionFormat) {
  if (target.kind === "end") return copy.historyEnd
  const title = target.kind === "adjustment" ? copy.historyAdjustment : copy.historyPhase(copy.phases[target.phase], target.phaseLengthWeeks)
  return `${title}, ${copy.historyNumbers(format.whole(target.trainingKcal), format.whole(target.restKcal), format.whole(target.proteinG), format.whole(target.fatG))}`
}

function TargetHistory({ history, traineeId }: { history: CoachNutritionTarget[]; traineeId: string }) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const format = useNutritionFormat()
  const remove = useDeleteCoachNutritionTarget(traineeId)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)

  return (
    <DisclosureCard
      className="rounded-2xl shadow-sm"
      description={copy.historyHint}
      icon={<History aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
      title={copy.historyTitle(history.length)}
    >
      <ul className="divide-y divide-border border-t border-border">
        {history.map((target) => (
          <li key={target.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <span className="w-20 shrink-0 text-xs text-muted-foreground tnum">{format.day(target.effectiveDate)}</span>
            <div className="min-w-0 flex-1 basis-48 text-sm">
              <p className="text-foreground tnum">{describeTarget(target, copy, format)}</p>
              {target.reason || target.createdByName ? (
                <p className="text-xs break-words text-muted-foreground">
                  {[target.reason, target.createdByName ? copy.setBy(target.createdByName) : null].filter(Boolean).join(" · ")}
                </p>
              ) : null}
            </div>
            {target.locked ? null : confirmingId === target.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-foreground">{copy.removeConfirm}</span>
                <Button className="pointer-coarse:h-11" disabled={remove.isPending} size="sm" type="button" variant="outline" onClick={() => setConfirmingId(null)}>{copy.cancel}</Button>
                <Button className="pointer-coarse:h-11" disabled={remove.isPending} size="sm" type="button" variant="destructive" onClick={() => remove.mutate(target.id, { onSettled: () => setConfirmingId(null) })}>
                  {remove.isPending ? copy.removing : copy.remove}
                </Button>
              </div>
            ) : (
              <Button
                aria-label={copy.removeLabel(format.day(target.effectiveDate))}
                className="text-muted-foreground"
                size="icon"
                type="button"
                variant="ghost"
                onClick={() => {
                  remove.reset()
                  setConfirmingId(target.id)
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {remove.isError ? <p className="mt-2 text-sm text-destructive-text" role="alert">{remove.error.message || copy.saveError}</p> : null}
    </DisclosureCard>
  )
}
