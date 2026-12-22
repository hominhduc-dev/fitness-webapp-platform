import type { BodyMetricQueryOptions, ExerciseQueryOptions } from "@/lib/queries/types"
import type { VariationHistoryPage } from "@/lib/fitness/exercise-pool"

/**
 * Every query key in the app, in one place.
 *
 * Rules this file exists to enforce:
 *
 * - **No access token in a key.** Supabase rotates it roughly hourly; keying on
 *   it would evict the entire cache each time. Query functions resolve the token
 *   themselves via `lib/queries/token.ts`.
 * - Private read hooks append profile.id using userQueryKey / useUserQuery.
 *   These factories return base keys so invalidation still matches all variants.
 *   AuthProvider also clears the cache on logout and account changes.
 * - **Every domain exposes an `all` prefix** so a mutation can invalidate a whole
 *   family without listing each variant.
 *
 * Option objects are spread into the key rather than passed by reference, so two
 * callers building an equivalent object hit the same cache entry.
 */

/**
 * Mirrors `buildExerciseQuery` in lib/fitness/api.ts: trim strings, drop empty
 * ones. Without this, `{ search: "bench " }` and `{ search: "bench" }` build the
 * same request URL but two different cache entries — a silent double fetch.
 */
function normalizeExerciseOptions(options?: ExerciseQueryOptions) {
  return {
    activityType: options?.activityType ?? null,
    equipment: options?.equipment?.trim() || null,
    muscle: options?.muscle ?? null,
    muscleGroup: options?.muscleGroup?.trim() || null,
    search: options?.search?.trim() || null,
  }
}

function normalizeBodyMetricOptions(options?: number | BodyMetricQueryOptions) {
  if (typeof options === "number") {
    return { days: options, from: null, to: null }
  }

  return {
    days: options?.days ?? null,
    from: options?.from ?? null,
    to: options?.to ?? null,
  }
}

export const queryKeys = {
  profile: {
    all: ["profile"] as const,
    current: () => ["profile", "current"] as const,
  },

  workouts: {
    all: ["workouts"] as const,
    /** The `/api/workouts` collection: schedule, entries, logs, programs, stats. */
    collection: () => ["workouts", "collection"] as const,
    detail: (workoutId: string) => ["workouts", "detail", workoutId] as const,
    sessionDraft: (workoutId: string) => ["workouts", "session-draft", workoutId] as const,
    sessionDrafts: () => ["workouts", "session-drafts"] as const,
    traineeProgram: (programId: string) => ["workouts", "trainee-program", programId] as const,
    /** Published starter templates, with the trainee's adopted copies marked. */
    templates: () => ["workouts", "templates"] as const,
  },

  exercises: {
    all: ["exercises"] as const,
    list: (options?: ExerciseQueryOptions) =>
      ["exercises", "list", normalizeExerciseOptions(options)] as const,
    library: (options?: ExerciseQueryOptions) =>
      ["exercises", "library", normalizeExerciseOptions(options)] as const,
  },

  ai: {
    all: ["ai"] as const,
    mealPlanDraft: () => ["ai", "meal-plan-draft"] as const,
  },
  meals: {
    all: ["meals"] as const,
    nutritionDay: (dateKey: string) => ["meals", "nutrition-day", dateKey] as const,
    /** Without `locale` it is the prefix for every language, which is what invalidation wants. */
    nutritionInsight: (dateKey: string, locale?: string) =>
      (locale ? ["meals", "nutrition-insight", dateKey, locale] : ["meals", "nutrition-insight", dateKey]) as readonly string[],
    /** Keyed by the week's Monday, so every day of a week shares one entry. */
    nutritionWeek: (weekStartKey: string) => ["meals", "nutrition-week", weekStartKey] as const,
    foods: (options?: { category?: string; query?: string }) =>
      [
        "meals",
        "foods",
        {
          // `fetchFoods` drops the "all" sentinel and empty queries server-side.
          category: options?.category && options.category !== "all" ? options.category : null,
          query: options?.query?.trim() || null,
        },
      ] as const,
  },

  progress: {
    all: ["progress"] as const,
    // The log mutations and offline replay already invalidate this domain.
    exercisePool: {
      all: ["progress", "exercise-pool"] as const,
      list: () => ["progress", "exercise-pool", "list"] as const,
      traineeList: (traineeId: string) => ["progress", "exercise-pool", "trainee", traineeId] as const,
      profile: (variationId: string) => ["progress", "exercise-pool", "profile", variationId] as const,
      history: (variationId: string, { limit, offset }: VariationHistoryPage) =>
        ["progress", "exercise-pool", "history", variationId, { limit, offset }] as const,
    },
    analytics: () => ["progress", "analytics"] as const,
    dashboard: (startDate: Date, endDate: Date) =>
      ["progress", "dashboard", startDate.toISOString(), endDate.toISOString()] as const,
    calendar: (year: number, month: number, options?: { summaryOnly?: boolean }) =>
      ["progress", "calendar", year, month, { summaryOnly: options?.summaryOnly ?? false }] as const,
    yearView: (year: number) => ["progress", "year-view", year] as const,
    weightEntries: (options?: number | BodyMetricQueryOptions) =>
      ["progress", "weight-entries", normalizeBodyMetricOptions(options)] as const,
    workoutLogDetail: (logId: string) => ["progress", "workout-log", logId] as const,
    // A null programId is the server-resolved read every dashboard and progress
    // view shares; only the session page names a program (see useVolumeRecovery).
    volumeRecovery: (options?: { programId?: string | null; weekStart?: string }) =>
      ["progress", "volume-recovery", options?.weekStart ?? null, options?.programId ?? null] as const,
    recoveryHistory: (days: number) => ["progress", "recovery-history", days] as const,
    trainingRecommendation: () => ["progress", "training-recommendation"] as const,
  },

  coach: {
    all: ["coach"] as const,
    dashboard: () => ["coach", "dashboard"] as const,
    // Under "coach" so accepting one refreshes everything coach-related.
    invites: () => ["coach", "invites"] as const,
    navCounts: () => ["coach", "nav-counts"] as const,
    trainees: (options?: { phone?: string }) =>
      ["coach", "trainees", { phone: options?.phone ?? null }] as const,
    traineeDetail: (traineeId: string) => ["coach", "trainee-detail", traineeId] as const,
    traineeInsight: (traineeId: string, days: number, locale: string) => ["coach", "trainee-insight", traineeId, days, locale] as const,
    traineeProgress: (traineeId: string) => ["coach", "trainee-progress", traineeId] as const,
    nutrition: {
      all: (traineeId: string) => ["coach", "nutrition", traineeId] as const,
      settings: (traineeId: string) => ["coach", "nutrition", traineeId, "settings"] as const,
      targets: (traineeId: string) => ["coach", "nutrition", traineeId, "targets"] as const,
      weeks: (traineeId: string, from: string, to: string) => ["coach", "nutrition", traineeId, "weeks", { from, to }] as const,
    },
    programReports: (traineeId: string) => ["coach", "program-reports", traineeId] as const,
    programReport: (traineeId: string, programId: string) => ["coach", "program-report", traineeId, programId] as const,
    programs: (options?: { includeArchived?: boolean; includePersonalized?: boolean }) =>
      ["coach", "programs", {
        includeArchived: options?.includeArchived ?? false,
        includePersonalized: options?.includePersonalized ?? false,
      }] as const,
    program: (programId: string) => ["coach", "program", programId] as const,
    /** Cursor-paginated; the cursor itself lives in `pageParam`, not the key. */
    workoutLogs: (traineeId: string, options?: { weekStart?: string; programId?: string; limit?: number }) =>
      [
        "coach",
        "workout-logs",
        traineeId,
        {
          limit: options?.limit ?? null,
          programId: options?.programId ?? null,
          weekStart: options?.weekStart ?? null,
        },
      ] as const,
    bodyMetrics: (traineeId: string, options?: BodyMetricQueryOptions) =>
      ["coach", "body-metrics", traineeId, normalizeBodyMetricOptions(options)] as const,
    exercises: (search?: string) => ["coach", "exercises", search ?? null] as const,
    exerciseImportRequests: () => ["coach", "exercise-import-requests"] as const,
    discover: () => ["coach", "discover"] as const,
    googleConnection: () => ["coach", "google-connection"] as const,
  },

  google: {
    /** The signed-in user's own Google link (trainee exports to their Drive). */
    connection: () => ["google", "connection"] as const,
  },

  healthIntegrations: {
    all: ["health-integrations"] as const,
    huaweiConnection: () => ["health-integrations", "huawei", "connection"] as const,
  },

  admin: {
    all: ["admin"] as const,
    dashboard: () => ["admin", "dashboard"] as const,
    broadcasts: () => ["admin", "broadcasts"] as const,
    integrations: () => ["admin", "integrations"] as const,
    exerciseShares: () => ["admin", "exercise-shares"] as const,
    broadcastAudience: () => ["admin", "broadcast-audience"] as const,
    users: (options?: { query?: string; role?: string }) =>
      ["admin", "users", { query: options?.query ?? null, role: options?.role ?? null }] as const,
    userDetail: (userId: string) => ["admin", "user-detail", userId] as const,
    coachRequests: (options?: { status?: string }) =>
      ["admin", "coach-requests", { status: options?.status ?? null }] as const,
    coachSignups: (options?: { status?: string }) =>
      ["admin", "coach-signups", { status: options?.status ?? null }] as const,
    connections: () => ["admin", "connections"] as const,
    programs: () => ["admin", "programs"] as const,
    exercises: () => ["admin", "exercises"] as const,
    foods: () => ["admin", "foods"] as const,
    exerciseImportRequests: () => ["admin", "exercise-import-requests"] as const,
    auditLogs: (options?: { limit?: number }) =>
      ["admin", "audit-logs", { limit: options?.limit ?? null }] as const,
  },

  notifications: {
    all: ["notifications"] as const,
    list: (limit?: number) => ["notifications", "list", limit ?? null] as const,
    preferences: () => ["notifications", "preferences"] as const,
  },
} as const
