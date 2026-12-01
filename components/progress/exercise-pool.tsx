"use client"

import { useId, useState } from "react"
import { ChartNoAxesCombined, X } from "lucide-react"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { useLocale } from "@/components/providers/locale-provider"
import { Badge } from "@/components/ui/badge"
import { BottomSheet, BottomSheetBody, BottomSheetHeader } from "@/components/ui/bottom-sheet"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/auth/api"
import {
  EXERCISE_POOL_HISTORY_PAGE_SIZE,
  type VariationHistory,
  type VariationPerformanceProfile,
} from "@/lib/fitness/exercise-pool"
import { convertWeightFromKg, type WeightUnit } from "@/lib/fitness/weight"
import { useVariationHistory, useVariationProfile } from "@/lib/queries/exercise-pool"
import { getBrowserTimeZone } from "@/lib/time-zone"
import { cn } from "@/lib/utils"

const missing = "—"

function usePoolFormat(unit: WeightUnit, timeZone: string) {
  const { locale, messages } = useLocale()
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone })

  return {
    copy: messages.exercisePool,
    date: (value: string | null) => value ? date.format(new Date(value)) : missing,
    weight: (value: number | null) => value == null ? missing : `${number.format(convertWeightFromKg(value, unit))} ${unit}`,
  }
}

/**
 * Empty, loading and error states for the pool.
 *
 * `hint` is what turns "there is nothing here" into something the trainee can
 * act on: the pool fills itself from logged sets, so an empty panel should say
 * which action fills it rather than leaving a dead end.
 */
function PoolState({ hint, loading, message, retry }: {
  hint?: string
  loading?: boolean
  message: string
  retry?: () => void
}) {
  const { messages } = useLocale()

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-5" role={retry ? "alert" : "status"}>
      <p className="text-sm text-muted-foreground">{message}</p>
      {hint && <p className="text-sm text-foreground">{hint}</p>}
      {loading && <Skeleton className="h-16 w-full" />}
      {retry && <Button variant="outline" className="min-h-11" onClick={retry}>{messages.exercisePool.retry}</Button>}
    </div>
  )
}

function ProfileStats({ profile, unit, timeZone }: {
  profile: VariationPerformanceProfile
  timeZone: string
  unit: WeightUnit
}) {
  const { copy, date, weight } = usePoolFormat(unit, timeZone)
  const min = profile.recentWorkingMinWeight
  const max = profile.recentWorkingMaxWeight
  const range = min == null || max == null ? missing : min === max ? weight(min) : `${weight(min)} – ${weight(max)}`
  const maxWeight = weight(profile.historicalMaxWeight)
  const stats = [
    [copy.lastTrained, date(profile.lastPerformedAt)],
    [copy.sessions, profile.totalSessions],
    [copy.workingRange, range],
    [copy.maxLoad, profile.historicalMaxWeight != null && profile.maxWeightReps != null
      ? copy.loadWithReps(maxWeight, profile.maxWeightReps)
      : maxWeight],
    [copy.bestE1RM, weight(profile.bestEstimated1RM)],
  ]

  return (
    <>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <Badge variant="secondary">{copy[profile.dataStatus]}</Badge>
        <Badge variant="outline">{profile.hasRecentLoadEvidence ? copy.recentEvidence : copy.noRecentEvidence}</Badge>
        {min != null && max != null && (
          <Badge variant="outline">{profile.workingRangeConfirmed ? copy.confirmed : copy.unconfirmed}</Badge>
        )}
      </div>
    </>
  )
}

function History({ data, offset, unit, timeZone, onPage }: {
  data: VariationHistory
  offset: number
  timeZone: string
  unit: WeightUnit
  onPage: (offset: number) => void
}) {
  const { copy, date, weight } = usePoolFormat(unit, timeZone)
  const chartData = [...data.sessions].reverse().map((session) => ({
    date: date(session.startedAt),
    load: session.maxWeight == null ? null : Number(convertWeightFromKg(session.maxWeight, unit).toFixed(1)),
  }))
  const canChart = chartData.some(({ load }) => load != null)
  const end = offset + data.sessions.length

  return (
    <Card>
      <CardHeader><CardTitle><h2>{copy.history}</h2></CardTitle></CardHeader>
      <CardContent className="min-w-0 space-y-4">
        {data.sessions.length > 0 ? (
          <>
            <h3 className="text-sm font-medium">{copy.chart} ({unit})</h3>
            {canChart ? (
              <div className="h-56 w-full min-w-0" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} minTickGap={24} />
                    <YAxis width={44} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                    <Tooltip contentStyle={{ backgroundColor: "var(--card)", borderColor: "var(--border)", color: "var(--foreground)" }} />
                    <Line dataKey="load" name={copy.maxLoad} stroke="var(--chart-1)" strokeWidth={2} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">{copy.noChart}</p>
                <p className="text-sm text-foreground">{copy.noChartHint}</p>
              </div>
            )}
            <ul className="divide-y divide-border">
              {data.sessions.map((session, index) => (
                <li key={`${session.startedAt}-${index}`} className="space-y-2 py-3 text-sm">
                  <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    {session.workoutName && <p className="font-medium">{session.workoutName}</p>}
                    <time dateTime={session.startedAt} className="text-muted-foreground">{date(session.startedAt)}</time>
                  </div>
                  <dl className="shrink-0 text-right tabular-nums">
                    <dt className="text-muted-foreground">{copy.maxLoad}</dt>
                    <dd className="font-medium">{weight(session.maxWeight)}</dd>
                  </dl>
                  </div>
                  {session.sets.length > 0 && (
                    <details>
                      <summary className="min-h-11 w-fit cursor-pointer py-3 font-medium">{copy.sets}</summary>
                      <table className="w-full text-left tabular-nums">
                        <thead className="text-muted-foreground">
                          <tr>
                            <th scope="col" className="pb-2 font-medium">{copy.set}</th>
                            <th scope="col" className="pb-2 font-medium">{copy.load}</th>
                            <th scope="col" className="pb-2 font-medium">{copy.reps}</th>
                            <th scope="col" className="pb-2 font-medium">RIR</th>
                          </tr>
                        </thead>
                        <tbody>
                          {session.sets.map((set, setIndex) => (
                            <tr key={`${set.setNumber}-${setIndex}`} className="border-t border-border">
                              <th scope="row" className="py-2 font-medium">{set.setNumber}</th>
                              {set.performed ? (
                                <>
                                  <td>{weight(set.weight)}</td>
                                  <td>{set.reps ?? missing}</td>
                                  <td>{set.rir ?? missing}</td>
                                </>
                              ) : <td colSpan={3} className="text-muted-foreground">{copy.skipped}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : <PoolState message={copy.noHistory} hint={copy.noHistoryHint} />}
        {(offset > 0 || end < data.total) && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" className="min-h-11" disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - EXERCISE_POOL_HISTORY_PAGE_SIZE))}>
              {copy.previous}
            </Button>
            <Button variant="outline" className="min-h-11" disabled={end >= data.total || !data.sessions.length} onClick={() => onPage(offset + EXERCISE_POOL_HISTORY_PAGE_SIZE)}>
              {copy.next}
            </Button>
            {data.sessions.length > 0 && <p className="text-sm text-muted-foreground">{copy.page(offset + 1, end, data.total)}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ExerciseStats({ variationId, unit, timeZone }: {
  variationId: string
  unit: WeightUnit
  timeZone: string
}) {
  const { messages } = useLocale()
  const copy = messages.exercisePool
  const [offset, setOffset] = useState(0)
  const profile = useVariationProfile(variationId)
  const history = useVariationHistory(variationId, { limit: EXERCISE_POOL_HISTORY_PAGE_SIZE, offset })
  const missingProfile = profile.error instanceof ApiError && profile.error.status === 404

  if (missingProfile) return <PoolState message={copy.noDetail} hint={copy.noDetailHint} />

  return (
    <>
      {profile.isPending && <PoolState loading message={copy.loading} />}
      {profile.isError && <PoolState message={copy.error} retry={() => void profile.refetch()} />}
      {profile.data && <ProfileStats profile={profile.data} unit={unit} timeZone={timeZone} />}
      {history.isPending && !profile.isPending && <PoolState loading message={copy.loading} />}
      {history.isError && profile.data && <PoolState message={copy.error} retry={() => void history.refetch()} />}
      {history.data && <History data={history.data} offset={offset} unit={unit} timeZone={timeZone} onPage={setOffset} />}
    </>
  )
}

export function ExerciseStatsButton({ variationId, name, unit, profile, className }: {
  variationId: string
  name: string
  unit: WeightUnit
  profile?: VariationPerformanceProfile | null
  className?: string
}) {
  const { messages } = useLocale()
  const copy = messages.exercisePool
  const [open, setOpen] = useState(false)
  const titleId = useId()

  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(variationId)) return null

  const timeZone = getBrowserTimeZone() ?? "UTC"
  const close = () => setOpen(false)

  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className={cn("size-11 shrink-0", className)}
        aria-label={copy.statsFor(name)}
        title={copy.stats}
        onClick={() => setOpen(true)}
      >
        <ChartNoAxesCombined aria-hidden="true" className="size-5" />
      </Button>
      {open && (
        // A sheet rather than a centred dialog: the panel is read-mostly and
        // long, and on a phone it should rise from the thumb rather than land in
        // the middle. `BottomSheet` becomes a centred dialog from `sm` anyway,
        // and owns the dvh sizing, home-indicator inset and scroll lock.
        <BottomSheet onClose={close} labelledBy={titleId} overlayClassName="z-[100]">
          <BottomSheetHeader>
            <div className="min-w-0">
              <h2 id={titleId} className="truncate text-base font-semibold">{name}</h2>
              <p className="text-sm text-muted-foreground">{copy.stats}</p>
            </div>
            <Button type="button" size="icon" variant="ghost" className="size-11 shrink-0" aria-label={copy.close} onClick={close}>
              <X aria-hidden="true" className="size-5" />
            </Button>
          </BottomSheetHeader>
          <BottomSheetBody className="space-y-4">
            {profile === undefined ? (
              <ExerciseStats variationId={variationId} unit={unit} timeZone={timeZone} />
            ) : profile ? (
              <ProfileStats profile={profile} unit={unit} timeZone={timeZone} />
            ) : <PoolState message={copy.noDetail} hint={copy.noDetailHint} />}
          </BottomSheetBody>
        </BottomSheet>
      )}
    </>
  )
}
