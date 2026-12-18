"use client"

import Link from "next/link"
import type { LucideIcon } from "lucide-react"
import {
  BarChart3,
  CalendarPlus,
  Check,
  ChevronRight,
  ClipboardList,
  Cookie,
  Copy,
  LayoutGrid,
  Loader2,
  Mail,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  UtensilsCrossed,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { NutritionTrackingPanel } from "@/components/coach/nutrition/nutrition-tracking-panel"
import { TraineeAIInsightPanel } from "@/components/coach/trainee-ai-insight-panel"
import { TraineeOverview } from "@/components/coach/trainee-hub/trainee-overview"
import { TraineeProgressOverview } from "@/components/coach/trainee-hub/trainee-progress-overview"
import { deriveTraineeStatus, getInitials, TRAINEE_STATUS_DOT, traineeStatusLabel } from "@/components/coach/trainee-hub/trainee-status"
import { TraineeMealPlanPanel } from "@/components/coach/trainee-meal-plan-panel"
import { TraineeWorkoutLogsPanel } from "@/components/coach/trainee-workout-logs-panel"
import { useLocale } from "@/components/providers/locale-provider"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { fetchCoachPrograms, fetchCoachTraineeDetail } from "@/lib/fitness/api"
import type { CoachProgram, CoachTraineeDetail } from "@/lib/fitness/types"
import { coachInsightMessages } from "@/lib/i18n/messages/coach-insight"
import { useAssignCoachProgram, useUnassignCoachProgram } from "@/lib/queries/coach"
import { useCoachData } from "@/lib/queries/coach-data"
import { queryKeys } from "@/lib/queries/keys"
import { formatDateKey } from "@/lib/time-zone"
import type { MealType } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Same meal order and icons as the trainee meals screen. */
const MEAL_SECTIONS: Array<{ icon: LucideIcon; type: MealType }> = [
  { icon: Sunrise, type: "breakfast" },
  { icon: Sun, type: "lunch" },
  { icon: Sunset, type: "dinner" },
  { icon: Cookie, type: "snack" },
]

type CoachTraineeDetailClientProps = {
  coachPrograms: CoachProgram[]
  headerFacts?: string[]
  initialDetail: CoachTraineeDetail
}

function formatNumber(value?: number, suffix = "") {
  return value != null ? `${value}${suffix}` : "--"
}

/** Overview day keys are UTC, like the backend week and the trainee's schedule. */
function parseDayKey(dateKey: string) {
  return new Date(`${dateKey}T00:00:00.000Z`)
}

/* ─── Main export ────────────────────────────────────────────────────────── */
export function CoachTraineeDetailClient({
  coachPrograms: initialCoachPrograms,
  headerFacts = [],
  initialDetail,
}: CoachTraineeDetailClientProps) {
  const { data: coachPrograms = initialCoachPrograms } = useCoachData(
    queryKeys.coach.programs(),
    fetchCoachPrograms,
    initialCoachPrograms,
  )
  const { locale, messages } = useLocale()
  const copy = messages.traineeHub
  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"
  const integerFormatter = useMemo(() => new Intl.NumberFormat(dateLocale, { maximumFractionDigits: 0 }), [dateLocale])
  const assignProgram = useAssignCoachProgram()
  const unassignProgram = useUnassignCoachProgram()
  const detailQuery = useCoachData(
    queryKeys.coach.traineeDetail(initialDetail.trainee.id),
    (token) => fetchCoachTraineeDetail(token, initialDetail.trainee.id),
    initialDetail,
    true,
    30_000,
  )
  const { data: detail = initialDetail, setData: setDetail } = detailQuery

  const [assignDialogOpen, setAssignDialogOpen] = useState(false)
  const [selectedProgramId, setSelectedProgramId] = useState("")
  const [assignError, setAssignError] = useState<string | null>(null)
  const [assignNotice, setAssignNotice] = useState<string | null>(null)
  const [isAssigning, setIsAssigning] = useState(false)
  const [removingProgramId, setRemovingProgramId] = useState<string | null>(null)
  const [selectedNutritionDate, setSelectedNutritionDate] = useState<string | null>(null)
  const [emailCopied, setEmailCopied] = useState(false)
  // Controlled, so Overview shortcuts can jump straight to Logs or Progress.
  const [tab, setTab] = useState("overview")

  // Sentinel above the sticky bar: once scrolled past on desktop, compact the
  // sticky header so charts and tables keep maximum vertical breathing room.
  const stickySentinelRef = useRef<HTMLDivElement | null>(null)
  const [isStuck, setIsStuck] = useState(false)

  useEffect(() => {
    const sentinel = stickySentinelRef.current
    if (!sentinel || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      ([entry]) => setIsStuck(!entry.isIntersecting),
      { threshold: 0 },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [])

  const { trainee } = detail
  const status = deriveTraineeStatus(trainee)
  const activeProgram = detail.programs.find((program) => !program.archivedAt) ?? detail.programs[0]
  const assignedProgramIds = new Set(detail.programs.map((program) => program.id))
  const assignablePrograms = coachPrograms.filter((program) => !assignedProgramIds.has(program.id))
  const dayKeyFormatter = useMemo(
    () => new Intl.DateTimeFormat(dateLocale, { day: "numeric", month: "short", timeZone: "UTC" }),
    [dateLocale],
  )
  const formatDayKey = (dateKey: string) => dayKeyFormatter.format(parseDayKey(dateKey))

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(trainee.email)
      setEmailCopied(true)
      window.setTimeout(() => setEmailCopied(false), 1800)
    } catch {
      // Clipboard API may be unavailable on non-HTTPS origins; mailto button still works.
    }
  }

  async function handleAssignProgram() {
    if (!selectedProgramId) return

    setIsAssigning(true)
    setAssignError(null)
    setAssignNotice(null)

    try {
      await assignProgram.mutateAsync({ programId: selectedProgramId, traineeId: detail.trainee.id })
      const assignedProgram = coachPrograms.find((program) => program.id === selectedProgramId)

      if (assignedProgram) {
        setDetail((current) => ({
          ...current,
          programs: [assignedProgram, ...current.programs],
        }))
        setAssignNotice(messages.coach.assignProgramSuccess(assignedProgram.name))
      }

      setSelectedProgramId("")
      setAssignDialogOpen(false)
    } catch (error) {
      setAssignError(error instanceof Error ? error.message : messages.coach.assignProgramError)
    } finally {
      setIsAssigning(false)
    }
  }

  async function handleUnassignProgram(programId: string) {
    setRemovingProgramId(programId)
    setAssignError(null)
    setAssignNotice(null)

    try {
      await unassignProgram.mutateAsync({ programId, traineeId: detail.trainee.id })
      setDetail((current) => ({
        ...current,
        programs: current.programs.filter((program) => program.id !== programId),
      }))
    } catch (error) {
      setAssignError(error instanceof Error ? error.message : messages.coach.unassignProgramError)
    } finally {
      setRemovingProgramId(null)
    }
  }

  const nutritionSummary = detail.nutritionSummary
  const selectedNutritionLog = nutritionSummary?.dailyLogs.find((row) => row.date === selectedNutritionDate) ?? null
  const selectedDayGoal = selectedNutritionLog?.targetCalories ?? nutritionSummary?.traineeCalorieGoal
  const bodyMetricsByDate = useMemo(() => {
    const map = new Map<string, CoachTraineeDetail["bodyMetrics"][number]>()
    for (const entry of detail.bodyMetrics) {
      const dateKey = formatDateKey(entry.recordedAt)
      if (!map.has(dateKey)) map.set(dateKey, entry)
    }
    return map
  }, [detail.bodyMetrics])

  const nutritionChartData = useMemo(() => {
    if (!nutritionSummary) return []
    return nutritionSummary.dailyLogs
      .slice(0, 14)
      .reverse()
      .map((row) => ({
        calories: Math.round(row.calories),
        date: row.date,
        label: `${row.date.slice(8, 10)}/${row.date.slice(5, 7)}`,
        protein: Math.round(row.protein),
        targetCalories: row.targetCalories,
      }))
  }, [nutritionSummary])

  const mealTypeLabels: Record<MealType, string> = {
    breakfast: messages.meals.breakfast,
    dinner: messages.meals.dinner,
    lunch: messages.meals.lunch,
    snack: messages.meals.snack,
  }

  const macroCards = nutritionSummary
    ? [
        {
          label: messages.coach.avgCaloriesLabel,
          sub: nutritionSummary.traineeCalorieGoal
            ? messages.coach.calorieGoalLabel(nutritionSummary.traineeCalorieGoal)
            : undefined,
          value: `${integerFormatter.format(nutritionSummary.avgCalories)} kcal`,
        },
        { label: messages.coach.avgProteinLabel, value: `${nutritionSummary.avgProtein} g` },
        { label: messages.coach.avgCarbsLabel, value: `${nutritionSummary.avgCarbs} g` },
        { label: messages.coach.avgFatLabel, value: `${nutritionSummary.avgFat} g` },
      ]
    : []

  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      <div ref={stickySentinelRef} className="h-px w-full" aria-hidden="true" />

      {/* Sticky from md only: on phones the app header is itself sticky and
          sits over anything pinned at top-0. Once scrolled past the sentinel on
          desktop, the profile header compacts to one row so charts/tables stay
          generous. */}
      <div className="z-20 bg-background pt-1 md:sticky md:top-0 md:pt-3">
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-shadow">
          <section
            key={trainee.id}
            className={cn(
              "transition-all duration-200",
              isStuck ? "p-4 md:px-4 md:py-2.5" : "p-4 @lg:p-5",
            )}
          >
            <div className="flex flex-col gap-3 @3xl:flex-row @3xl:items-center @3xl:justify-between">
              <div className="flex min-w-0 items-center gap-3 @lg:gap-4">
                <span className="relative shrink-0">
                  <Avatar
                    className={cn(
                      "transition-all duration-200",
                      isStuck ? "size-14 md:size-10" : "size-14 @lg:size-16",
                    )}
                  >
                    <AvatarImage src={trainee.avatar ?? undefined} alt="" />
                    <AvatarFallback className="bg-primary-soft text-base font-semibold text-primary">
                      {getInitials(trainee.name)}
                    </AvatarFallback>
                  </Avatar>
                  <span
                    className={cn(
                      "absolute bottom-0 right-0 rounded-full border-2 border-card",
                      isStuck ? "size-3.5 md:size-2.5" : "size-3.5",
                      TRAINEE_STATUS_DOT[status],
                    )}
                    title={traineeStatusLabel(status, messages)}
                  />
                </span>

                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <h1
                      className={cn(
                        "truncate font-semibold tracking-tight text-foreground transition-all",
                        isStuck ? "text-xl md:text-base" : "text-xl @lg:text-2xl",
                      )}
                    >
                      {trainee.name}
                    </h1>
                    {isStuck ? (
                      <span
                        className={cn(
                          "hidden shrink-0 rounded-full px-2 py-0.5 text-micro font-medium md:inline-flex",
                          status === "on-track"
                            ? "bg-success-soft text-success-text"
                            : status === "behind"
                              ? "bg-warning-soft text-warning-text"
                              : "bg-muted text-muted-foreground",
                        )}
                      >
                        {traineeStatusLabel(status, messages)}
                      </span>
                    ) : null}
                  </div>
                  <div className={cn("mt-0.5 space-y-0.5", isStuck && "md:hidden")}>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <p className="truncate text-sm text-muted-foreground">{trainee.email}</p>
                      <button
                        type="button"
                        onClick={() => void handleCopyEmail()}
                        aria-label={emailCopied ? copy.emailCopied : copy.copyEmail}
                        title={emailCopied ? copy.emailCopied : copy.copyEmail}
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {emailCopied ? (
                          <Check className="size-3.5 text-success-text" aria-hidden="true" />
                        ) : (
                          <Copy className="size-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground @lg:text-sm">
                      <span
                        className={cn(
                          "mr-2 inline-block font-medium",
                          status === "on-track"
                            ? "text-success-text"
                            : status === "behind"
                              ? "text-warning-text"
                              : "",
                        )}
                      >
                        {traineeStatusLabel(status, messages)}
                      </span>
                      {headerFacts.join(" · ")}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 @md:flex @md:flex-wrap @3xl:shrink-0 @3xl:justify-end">
                <Button
                  asChild
                  variant="outline"
                  size={isStuck ? "sm" : "default"}
                  className={cn("rounded-xl", isStuck && "md:hidden")}
                >
                  <a href={`mailto:${trainee.email}`}>
                    <Mail />
                    {copy.message}
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size={isStuck ? "sm" : "default"}
                  className="rounded-xl"
                  onClick={() => {
                    setAssignError(null)
                    setAssignDialogOpen(true)
                  }}
                >
                  <CalendarPlus />
                  {copy.assignProgram}
                </Button>
                {activeProgram ? (
                  <Button
                    asChild
                    size={isStuck ? "sm" : "default"}
                    className="col-span-2 rounded-xl @md:col-span-1"
                  >
                    <Link href={`/coach/programs/${activeProgram.id}?adjustTrainee=${trainee.id}`}>
                      {copy.adjustPlan}
                      <ChevronRight />
                    </Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </section>

          <div className="border-t border-border p-1.5 sm:p-2">
            <TabsList
              data-tour="coach-client-tabs"
              className={cn(
                "grid h-auto w-full grid-cols-5 gap-1 rounded-xl bg-transparent p-0",
                "sm:flex sm:justify-start sm:overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
              )}
            >
              {([
                ["overview", messages.coach.tabOverview, LayoutGrid],
                ["progress", messages.coach.tabProgress, BarChart3],
                ["nutrition", messages.coach.tabNutrition, UtensilsCrossed],
                ["logs", messages.coach.tabWorkoutLogs, ClipboardList],
                ["ai", coachInsightMessages[locale].tab, Sparkles],
              ] as const).map(([value, label, Icon]) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className={cn(
                    "min-w-0 flex-col gap-1 rounded-xl border border-transparent bg-transparent px-1 py-2 text-[0.65rem] leading-tight font-medium text-muted-foreground shadow-none transition-colors",
                    "sm:flex-none sm:flex-row sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-sm",
                    "hover:text-foreground",
                    "data-[state=active]:border-primary/25 data-[state=active]:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary-foreground data-[state=active]:shadow-md data-[state=active]:shadow-primary/20",
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span className="w-full truncate text-center sm:w-auto">{label}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </div>
      </div>

      {/* ── Overview (actionable cockpit) ─────────────────────────────────── */}
      <TabsContent value="overview" className="space-y-4">
        <TraineeOverview
          assignError={assignError}
          assignNotice={assignNotice}
          detail={detail}
          onNotesChange={(notes) => setDetail((current) => ({ ...current, notes }))}
          onOpenAssignProgram={() => {
            setAssignError(null)
            setAssignDialogOpen(true)
          }}
          onRemoveProgram={(programId) => void handleUnassignProgram(programId)}
          onViewLogs={() => setTab("logs")}
          onViewProgress={() => setTab("progress")}
          removingProgramId={removingProgramId}
        />
      </TabsContent>

      {/* ── Progress & analytics ──────────────────────────────────────────── */}
      <TabsContent value="progress" className="space-y-4">
        <TraineeProgressOverview traineeId={detail.trainee.id} />
      </TabsContent>

      {/* ── Nutrition ─────────────────────────────────────────────────────── */}
      <TabsContent value="nutrition" className="min-w-0 max-w-full space-y-4 overflow-x-hidden">
        <NutritionTrackingPanel
          latestWeightKg={detail.bodyMetrics.find((entry) => entry.weightKg != null)?.weightKg ?? undefined}
          traineeId={detail.trainee.id}
        />
        <div className="grid min-w-0 max-w-full gap-4 xl:grid-cols-[minmax(340px,0.82fr)_minmax(0,1.18fr)]">
          <div className="min-w-0 space-y-4">
            <TraineeMealPlanPanel traineeId={detail.trainee.id} />
          </div>

          <section className="min-w-0 max-w-full rounded-2xl border border-border bg-card p-4 shadow-sm @lg:p-5">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground">{messages.coach.nutrition30DaysTitle}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {nutritionSummary
                    ? messages.coach.daysTrackedLabel(nutritionSummary.daysTracked)
                    : messages.coach.nutritionDesc}
                </p>
              </div>
            </div>

            {!nutritionSummary ? (
              <p className="mt-4 text-sm text-muted-foreground">{messages.coach.nutritionUnavailable}</p>
            ) : nutritionSummary.daysTracked === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                {messages.coach.noMealsLogged30Days}
              </p>
            ) : (
              <>
                {/* Single responsive 4-card average summary (no mobile/tablet duplication). */}
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {macroCards.map((card) => (
                    <div key={card.label} className="rounded-xl border border-border bg-surface-subtle px-3 py-2.5">
                      <p className="label-micro text-muted-foreground">{card.label}</p>
                      <p className="mt-1 font-mono text-sm font-semibold tnum text-foreground sm:text-base">{card.value}</p>
                      {card.sub ? (
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{card.sub}</p>
                      ) : null}
                    </div>
                  ))}
                </div>

                {/* Calorie trend bar chart vs daily target */}
                {nutritionChartData.length > 1 ? (
                  <div className="mt-4 rounded-xl border border-border bg-surface-subtle/60 p-3">
                    <p className="label-micro mb-2 text-muted-foreground">{messages.coach.nutritionChartTitle}</p>
                    <div className="h-36 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={nutritionChartData} margin={{ bottom: 0, left: -14, right: 4, top: 6 }}>
                          <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="var(--border)" />
                          <XAxis
                            dataKey="label"
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                            minTickGap={12}
                          />
                          <YAxis
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                          />
                          {nutritionSummary.traineeCalorieGoal > 0 ? (
                            <ReferenceLine
                              y={nutritionSummary.traineeCalorieGoal}
                              stroke="var(--primary)"
                              strokeDasharray="4 4"
                            />
                          ) : null}
                          <Tooltip
                            cursor={{ fill: "var(--muted)" }}
                            formatter={(value: number, _name, item) => {
                              const payload = item.payload as { protein?: number } | undefined
                              const proteinText = payload?.protein != null ? ` · P ${payload.protein}g` : ""
                              return [`${integerFormatter.format(value)} kcal${proteinText}`, messages.coach.caloriesCol]
                            }}
                            contentStyle={{
                              background: "var(--card)",
                              border: "1px solid var(--border)",
                              borderRadius: 12,
                              color: "var(--foreground)",
                              fontSize: 12,
                            }}
                            itemStyle={{ color: "var(--foreground)" }}
                            labelStyle={{ color: "var(--muted-foreground)", fontWeight: 600 }}
                          />
                          <Bar dataKey="calories" radius={[4, 4, 0, 0]} maxBarSize={22}>
                            {nutritionChartData.map((point) => {
                              const goal = point.targetCalories ?? nutritionSummary.traineeCalorieGoal
                              const pct = goal > 0 ? (point.calories / goal) * 100 : null
                              const fill =
                                goal > 0 && point.calories > goal * 1.1
                                  ? "var(--warning)"
                                  : pct != null && pct >= 90 && pct <= 110
                                    ? "var(--success)"
                                    : "var(--primary)"
                              return <Cell key={point.date} fill={fill} />
                            })}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : null}

                {/* Daily log list — tapping a day opens the single meal-breakdown dialog. */}
                <div className="mt-4 flex max-h-[460px] min-w-0 max-w-full flex-col gap-2 overflow-x-hidden overflow-y-auto pr-1">
                  {nutritionSummary.dailyLogs.map((row) => {
                    const goal = row.targetCalories ?? nutritionSummary.traineeCalorieGoal
                    const goalPct = goal > 0 ? Math.round((row.calories / goal) * 100) : null
                    const over = goal > 0 && row.calories > goal * 1.1
                    const onTrack = goalPct != null && goalPct >= 90 && goalPct <= 110
                    const bodyMetric = bodyMetricsByDate.get(row.date)
                    const barWidth = goalPct != null ? Math.min(100, Math.max(4, goalPct)) : 0

                    return (
                      <button
                        key={row.date}
                        type="button"
                        onClick={() => setSelectedNutritionDate(row.date)}
                        className="group shrink-0 rounded-xl border border-border bg-card px-3 py-2.5 text-left transition-colors hover:border-primary/30 hover:bg-surface-hover"
                      >
                        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                          <span
                            title={row.date}
                            className="shrink-0 whitespace-nowrap font-mono text-micro uppercase tracking-[0.08em] text-muted-foreground"
                          >
                            {`${row.date.slice(8, 10)}/${row.date.slice(5, 7)}`}
                          </span>
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate font-mono text-sm tabular-nums",
                              over ? "text-warning-text" : "text-foreground",
                            )}
                          >
                            {integerFormatter.format(row.calories)}{" "}
                            {goal > 0 ? (
                              <span className="text-muted-foreground">/ {integerFormatter.format(goal)} kcal</span>
                            ) : (
                              <span className="text-muted-foreground">kcal</span>
                            )}
                          </span>
                          <span className="hidden font-mono text-xs tabular-nums text-muted-foreground sm:inline">
                            P {Math.round(row.protein)}g
                          </span>
                          <span className="max-w-[5.5rem] shrink-0 truncate font-mono text-xs tabular-nums text-muted-foreground sm:max-w-none">
                            {bodyMetric?.weightKg != null ? `${formatNumber(bodyMetric.weightKg, " kg")}` : "—"}
                          </span>
                          {goal > 0 ? (
                            <Badge
                              variant="micro"
                              className={cn(
                                "shrink-0",
                                over
                                  ? "border-warning/20 bg-warning-soft text-warning-text"
                                  : onTrack
                                    ? "border-success/20 bg-success-soft text-success-text"
                                    : "border-border bg-muted text-muted-foreground",
                              )}
                            >
                              {over ? messages.coach.statusOver : onTrack ? messages.coach.statusOnTrack : messages.coach.statusUnder}
                            </Badge>
                          ) : null}
                          <ChevronRight
                            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                            aria-hidden="true"
                          />
                        </div>
                        {goal > 0 ? (
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                            <div
                              className={cn(
                                "h-full rounded-full transition-[width]",
                                over ? "bg-warning" : onTrack ? "bg-success" : "bg-primary",
                              )}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </section>
        </div>
      </TabsContent>

      {/* ── Workout logs ──────────────────────────────────────────────────── */}
      <TabsContent value="logs" className="space-y-6">
        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm @lg:p-5">
          <div>
            <h2 className="text-base font-semibold text-foreground">{messages.coach.workoutLogHistoryTitle}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{messages.coach.workoutLogHistoryDesc}</p>
          </div>

          <div className="mt-4">
            <TraineeWorkoutLogsPanel
              traineeId={detail.trainee.id}
              traineeName={detail.trainee.name}
              initialLogs={detail.recentLogs}
            />
          </div>
        </section>
      </TabsContent>

      {/* ── AI analysis ───────────────────────────────────────────────────── */}
      <TabsContent value="ai" className="space-y-4">
        <TraineeAIInsightPanel traineeId={detail.trainee.id} />
      </TabsContent>

      {/* ── Assign Program Dialog (accessible from header on every tab) ──── */}
      <Dialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}>
        <DialogContent className="max-w-[min(94vw,460px)]">
          <DialogHeader className="text-left">
            <DialogTitle>{messages.coach.assignProgram}</DialogTitle>
            <DialogDescription>{messages.coach.assignedProgramsDesc}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {assignablePrograms.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                {messages.coach.allProgramsAssigned}
              </p>
            ) : (
              <Select value={selectedProgramId} onValueChange={setSelectedProgramId}>
                <SelectTrigger className="w-full rounded-xl">
                  <SelectValue placeholder={messages.coach.selectProgramPlaceholder} />
                </SelectTrigger>
                <SelectContent>
                  {assignablePrograms.map((program) => (
                    <SelectItem key={program.id} value={program.id}>
                      {program.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {assignError ? (
              <div className="rounded-xl border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm text-destructive-text">
                {assignError}
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-xl" onClick={() => setAssignDialogOpen(false)}>
              {messages.common.cancel}
            </Button>
            <Button
              type="button"
              className="rounded-xl"
              onClick={() => void handleAssignProgram()}
              disabled={!selectedProgramId || isAssigning || assignablePrograms.length === 0}
            >
              {isAssigning ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
              {messages.coach.assignProgram}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Single Meal Breakdown Dialog for selected nutrition day ───────── */}
      <Dialog open={Boolean(selectedNutritionLog)} onOpenChange={(open) => !open && setSelectedNutritionDate(null)}>
        <DialogContent className="max-h-[86dvh] max-w-[min(94vw,560px)] overflow-hidden p-0">
          {selectedNutritionLog ? (
            <>
              <DialogHeader className="border-b border-border px-4 py-4 text-left">
                <DialogTitle>{formatDayKey(selectedNutritionLog.date)}</DialogTitle>
                <DialogDescription>
                  {integerFormatter.format(selectedNutritionLog.calories)} kcal
                  {selectedDayGoal
                    ? ` / ${integerFormatter.format(selectedDayGoal)} kcal`
                    : ""}
                  {bodyMetricsByDate.get(selectedNutritionLog.date)?.weightKg != null
                    ? ` · ${formatNumber(bodyMetricsByDate.get(selectedNutritionLog.date)?.weightKg, " kg")}`
                    : ""}
                </DialogDescription>
              </DialogHeader>
              <div className="max-h-[calc(86dvh-92px)] overflow-y-auto px-4 py-4">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      [messages.coach.proteinCol, selectedNutritionLog.protein],
                      [messages.coach.carbsCol, selectedNutritionLog.carbs],
                      [messages.coach.fatCol, selectedNutritionLog.fat],
                    ] as [string, number][]
                  ).map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-border bg-surface-subtle px-3 py-2">
                      <p className="font-mono text-micro uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
                      <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">{Math.round(value)}g</p>
                    </div>
                  ))}
                </div>

                <div className="mt-4 space-y-3">
                  {MEAL_SECTIONS.map(({ icon: Icon, type }) => {
                    const items = selectedNutritionLog.items.filter((item) => item.mealType === type)
                    if (items.length === 0) return null
                    const mealCalories = items.reduce((sum, item) => sum + item.calories, 0)
                    return (
                      <section key={type} className="overflow-hidden rounded-xl border border-border">
                        <div className="flex items-center gap-2.5 bg-surface-subtle px-3 py-2">
                          <Icon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">{mealTypeLabels[type]}</span>
                          <span className="font-mono text-micro tabular-nums text-muted-foreground">{Math.round(mealCalories)} kcal</span>
                        </div>
                        {items.map((item) => (
                          <div key={item.id} className="flex items-start gap-3 border-t border-border/40 px-3 py-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-foreground">
                                {item.name}
                                {item.amountLabel ? <span className="text-muted-foreground"> {item.amountLabel}</span> : null}
                              </p>
                              <p className="mt-0.5 font-mono text-micro tabular-nums text-muted-foreground">
                                P{Math.round(item.protein ?? 0)} · C{Math.round(item.carbs ?? 0)} · F{Math.round(item.fat ?? 0)}
                              </p>
                            </div>
                            <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{Math.round(item.calories)} kcal</span>
                          </div>
                        ))}
                      </section>
                    )
                  })}
                </div>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </Tabs>
  )
}
