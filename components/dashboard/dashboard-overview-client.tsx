"use client"

import { WorkoutCelebration } from "@/components/workout/workout-celebration"
import { useLocale } from "@/components/providers/locale-provider"
import type { fetchProgressAnalytics, fetchVolumeRecovery } from "@/lib/fitness/api"
import { fetchDashboard } from "@/lib/fitness/api"
import type { WeightUnit } from "@/lib/fitness/weight"
import type { AppMessages } from "@/lib/i18n/messages"
import { useHasHydrated } from "@/lib/queries/hydration"
import { useNutritionDay } from "@/lib/queries/meals"
import { useProgressAnalytics, useVolumeRecovery } from "@/lib/queries/progress"
import { useUserQuery } from "@/lib/queries/scoped"
import { requireAccessToken } from "@/lib/queries/token"
import { CoachFeedback } from "./coach-feedback"
import { CoachInviteCard } from "./coach-invite-card"
import { TodayGlance } from "./today-glance"
import { TodayTasks } from "./today-tasks"
import { TodayWorkout } from "./today-workout"
import { WeekStrip } from "./week-strip"
import { WeeklyProgressCard } from "./weekly-progress-card"

type DashboardData = Awaited<ReturnType<typeof fetchDashboard>>

function formatDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function isSameCalendarDate(left: Date, right: Date) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

/** The first session after today; today's own is already the page's main card. */
function resolveNextWorkout(entries: DashboardData["scheduleEntries"], today: Date, messages: AppMessages) {
  const dayNumber = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  const next = entries
    .filter((entry) => entry.workout && !entry.isCompleted && dayNumber(entry.date) > dayNumber(today))
    .sort((left, right) => left.date.getTime() - right.date.getTime())[0]
  if (!next?.workout) return { name: "—", when: messages.dashboard.noWorkoutScheduled }
  const offset = dayNumber(next.date) - dayNumber(today)
  return { name: next.workout.name, when: offset === 1 ? messages.dashboard.tomorrow : messages.dashboard.inDays(offset) }
}

/**
 * What should I do today, then how the week is going. Muscle volume and past
 * sessions live on /progress.
 */
export function DashboardOverviewClient({
  analyticsSeed,
  initialData,
  preferredWeightUnit = "kg",
  volumeRecoverySeed,
}: {
  analyticsSeed?: Awaited<ReturnType<typeof fetchProgressAnalytics>>
  initialData: DashboardData
  preferredWeightUnit?: WeightUnit
  volumeRecoverySeed?: Awaited<ReturnType<typeof fetchVolumeRecovery>>
}) {
  const { messages } = useLocale()
  const hasHydrated = useHasHydrated()
  const dashboardQuery = useUserQuery({
    queryKey: ["workouts", "dashboard"],
    queryFn: async () => fetchDashboard(await requireAccessToken()),
    initialData,
  })
  const dashboard = hasHydrated && dashboardQuery.data ? dashboardQuery.data : initialData
  // The dashboard payload uses targetCalories/totalCalories while NutritionDay
  // uses targets/totals. Read the shared meals query so dashboard reflects a
  // meal logged from /meals instead of a stale ISR snapshot.
  const todayNutritionQuery = useNutritionDay(formatDateKey(dashboard.dailyNutrition.date))
  const nutrition =
    hasHydrated && todayNutritionQuery.data
      ? {
          meals: todayNutritionQuery.data.meals,
          targetCalories: todayNutritionQuery.data.targets.calories,
          totalCalories: todayNutritionQuery.data.totals.calories,
        }
      : dashboard.dailyNutrition
  // Seeded before the cards below render, so they read this key from the cache
  // instead of fetching it after hydration.
  useVolumeRecovery({ initialData: volumeRecoverySeed })
  useProgressAnalytics({ initialData: analyticsSeed })

  return (
    <div className="space-y-4">
      {/* Renders nothing until a finished session left a flag behind. */}
      <WorkoutCelebration />

      <div className="hidden md:block">
        <WeekStrip
          getDayPlan={(date) => {
            const entry = dashboard.scheduleEntries.find((item) => isSameCalendarDate(item.date, date))
            return {
              completed: entry?.isCompleted ?? false,
              missed: entry?.isMissed ?? false,
              workout: entry?.workout ?? null,
              workoutName: entry?.workout?.name ?? null,
            }
          }}
        />
      </div>

      {/* A coach's invitation waits here, above everything, until it is answered. */}
      <CoachInviteCard />

      <TodayTasks seed={volumeRecoverySeed} />

      <div className="grid min-w-0 gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2" data-tour="dashboard-today-workout">
          <TodayWorkout
            activeSessions={dashboard.activeSessions}
            preferActiveSession={hasHydrated}
            workout={dashboard.todayWorkout}
            workouts={dashboard.workouts}
            completed={dashboard.scheduleEntries.some((entry) => entry.isToday && entry.isCompleted)}
          />
        </div>
        <TodayGlance nutrition={nutrition} seed={volumeRecoverySeed} />
      </div>

      <WeeklyProgressCard
        activeDays={dashboard.weekStats.activeDaysThisWeek}
        completedWorkouts={dashboard.weekStats.workoutsThisWeek}
        nextWorkout={resolveNextWorkout(dashboard.scheduleEntries, dashboard.dailyNutrition.date, messages)}
        scheduledWorkouts={dashboard.scheduleEntries.filter((entry) => entry.workout).length}
        seed={analyticsSeed}
        today={dashboard.dailyNutrition.date}
        unit={preferredWeightUnit}
      />

      <CoachFeedback logs={dashboard.recentLogs} />
    </div>
  )
}
