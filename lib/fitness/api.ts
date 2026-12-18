import { ApiError } from "@/lib/auth/api"
import { buildExerciseDisplayName } from "@/lib/exercise-display"
import { getApiBaseUrl } from "@/lib/supabase/config"
import { getTimeZoneHeaders } from "@/lib/time-zone"
import { DEFAULT_VARIATION_HISTORY_PAGE, type ExercisePool, type VariationHistory, type VariationHistoryPage, type VariationPerformanceProfile } from "@/lib/fitness/exercise-pool"
import { muscleGroupToSlugs } from "@/lib/fitness/muscle-map"
import type { IntensityTag, SetIntensityAssignment } from "@/lib/workout/intensity-tag"
import type { ActiveWorkoutSession, StoredWorkoutSession } from "@/lib/workout/session-storage"
import type {
  DailyNutrition,
  ExerciseBase,
  ExerciseLibraryExercise,
  ExerciseActivityType,
  ExerciseProgression,
  ExerciseSet,
  ExerciseVariation,
  ExerciseVariationOption,
  FoodCategory,
  MovementPattern,
  MuscleSlug,
  Meal,
  NutritionFood,
  Program,
  Workout,
  WorkoutLog,
  WorkoutScheduleEntry,
} from "@/lib/types"

import type {
  AssignedTrainee,
  BodyMetricEntry,
  CoachCheckIn,
  CoachDashboardActivityPoint,
  CoachDashboardData,
  CoachDashboardRecentWorkoutLog,
  CoachDashboardSummary,
  CoachExercise,
  CoachExerciseImportRequest,
  CoachExerciseImportRow,
  CoachExerciseInput,
  CoachNutritionSummary,
  CoachProgressSummary,
  CoachProgram,
  ProgramTemplate,
  CoachNote,
  CoachTrainee,
  CoachTraineeDetail,
  CoachTraineeOverview,
  CoachTraineeRecovery,
  CoachWorkoutLogPage,
  CreateCoachProgramInput,
  CreateWorkoutInput,
  CoachInvite,
  CoachRequestInitiator,
  DiscoverableCoach,
  DashboardAnalytics,
  NotificationList,
  NotificationPreferences,
  NotificationPreferencesInput,
  ProgressAnalytics,
  ProgressAnalyticsSummary,
  ProgressCalendar,
  ProgressMuscleGroupPoint,
  ProgressPersonalRecord,
  ProgressStrengthPoint,
  ProgressStrengthSeries,
  ProgressWeeklyVolumePoint,
  ProgressYearView,
  RecoveryCheckIn,
  RecoveryCheckInInput,
  RecoveryHistory,
  TrainingRecommendation,
  TraineeDashboardData,
  WorkoutCollection,
  WorkoutLogInput,
  VolumeRecoveryData,
  VolumeRecoveryMuscle,
  AppNotification,
} from "./types"

type SerializedExerciseBase = ExerciseBase

export type AgentApproval = { id: string; kind: string; status: string; payloadHash: string; expiresAt: string;
  payload: { programName?: string; reason?: string; body?: string; setCountChanges?: Array<{ workoutExerciseId: string; label: string; beforeCount: number; afterCount: number }>; changes?: Array<{ setId: string; label: string; before: { targetReps: number; weight: number | null; rir: number | null }; after: { targetReps: number; weight: number | null; rir: number | null } }> } }
export type AgentRun = { id: string; conversationId: string; status: string; reply: string | null; steps: number; toolCalls: number; tokenUsage: number; approvals: AgentApproval[] }
export type AgentConversationSummary = { id: string; title: string; updatedAt: string }
export type AgentConversation = AgentConversationSummary & { messages: Array<{ id: string; role: string; content: string }>; runs: Array<{ id: string; status: string }> }
export type AgentMemory = { id: string; key: "report_format" | "training_preferences" | "equipment" | "weekly_review_enabled"; content: string; updatedAt: string }
export async function fetchAgentConversations(token: string) { return (await request<ApiEnvelope<AgentConversationSummary[]>>("/api/agent/conversations", token, { cache: "no-store" })).data }
export async function fetchAgentConversation(token: string, id: string) { return (await request<ApiEnvelope<AgentConversation>>(`/api/agent/conversations/${id}`, token, { cache: "no-store" })).data }
export type AgentRunContextInput = { subjectId?: string; programId?: string }
export type AgentContextOptions = { subjects: Array<{ id: string; name: string | null }>; programs: Array<{ id: string; name: string }> }
export async function fetchAgentContextOptions(token: string, subjectId?: string) { return (await request<ApiEnvelope<AgentContextOptions>>(`/api/agent/context-options${subjectId ? `?subjectId=${encodeURIComponent(subjectId)}` : ""}`, token, { cache: "no-store" })).data }
export async function createAgentRun(token: string, input: { message: string; conversationId?: string; requestKey: string; context?: AgentRunContextInput }) { return (await request<ApiEnvelope<Pick<AgentRun, "id" | "conversationId" | "status">>>("/api/agent/runs", token, { method: "POST", body: JSON.stringify(input) })).data }
export async function fetchAgentRun(token: string, id: string) { return (await request<ApiEnvelope<AgentRun>>(`/api/agent/runs/${id}`, token, { cache: "no-store" })).data }
export async function cancelAgentRun(token: string, id: string) { return (await request<ApiEnvelope<{ status: string }>>(`/api/agent/runs/${id}/cancel`, token, { method: "POST" })).data }
export async function decideAgentApproval(token: string, id: string, payloadHash: string, approve: boolean) { return (await request<ApiEnvelope<{ status: string }>>(`/api/agent/approvals/${id}/decide`, token, { method: "POST", body: JSON.stringify({ payloadHash, approve }) })).data }
export async function fetchAgentMemories(token: string) { return (await request<ApiEnvelope<AgentMemory[]>>("/api/agent/memories", token, { cache: "no-store" })).data }
export async function saveAgentMemory(token: string, key: AgentMemory["key"], content: string) { return (await request<ApiEnvelope<AgentMemory>>("/api/agent/memories", token, { method: "PUT", body: JSON.stringify({ key, content }) })).data }
export async function deleteAgentMemory(token: string, id: string) { return (await request<ApiEnvelope<{ deleted: boolean }>>(`/api/agent/memories/${id}`, token, { method: "DELETE" })).data }

/** Fetch streaming supports Authorization headers; native EventSource does not. */
export async function streamAgentEvents(token: string, id: string, signal: AbortSignal, onEvent: (event: { id: number; type: string; tool?: string; status: string }) => void, after = 0) {
  const response = await fetch(`${getApiBaseUrl()}/api/agent/runs/${id}/events?after=${after}`, { headers: { Authorization: `Bearer ${token}` }, signal, cache: "no-store" })
  if (!response.ok || !response.body) throw new ApiError("Unable to stream agent progress.", response.status)
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let buffer = ""
  try {
    while (!signal.aborted) {
      const chunk = await reader.read()
      if (chunk.done) break
      buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n")
      let end: number
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2)
        const line = frame.split("\n").find(value => value.startsWith("data: "))
        if (line) onEvent(JSON.parse(line.slice(6)).data)
      }
    }
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
}

type SerializedExerciseVariation = ExerciseVariation

type SerializedExerciseVariationOption = ExerciseVariationOption

type SerializedExerciseSet = {
  actualReps?: number
  completed: boolean
  id: string
  intensityTag?: IntensityTag
  tempo?: string
  notes?: string
  previousPerformance?: {
    completedAt: string
    reps?: number
    rir?: number
    source: "most_recent" | "same_weekday_last_week" | "other_program"
    weight?: number
  }
  rir?: number
  setNumber: number
  targetRepsMin?: number
  targetReps: number
  weight?: number
}

type SerializedWorkoutExercise = {
  coachUpdate?: {
    field?: "weight" | "rir" | "sets" | "reps" | "exercise" | "notes" | "intensityTag"
    newValue?: number | string
    oldValue?: number | string
    text: string
    type: "weight_up" | "weight_down" | "rir_down" | "rir_up" | "edit"
  }
  exercise: SerializedExerciseBase & {
    equipment?: string
  }
  id: string
  notes?: string
  progression?: ExerciseProgression
  restTime?: number
  sets: SerializedExerciseSet[]
  variation?: SerializedExerciseVariation | null
}

type SerializedWorkout = {
  duration?: number
  exercises: SerializedWorkoutExercise[]
  hasCoachUpdate?: boolean
  id: string
  isPersonal?: boolean
  kind?: string
  lockedUntil?: string
  name: string
  notes?: string
  programId?: string | null
  scheduledDay?: number
  scheduledDate?: string
  weekIndex?: number
}

type SerializedWorkoutLogComment = {
  authorAvatar?: string
  authorId: string
  authorName: string
  content: string
  createdAt: string
  id: string
  updatedAt: string
}

type SerializedWorkoutLog = {
  comments: SerializedWorkoutLogComment[]
  completedAt?: string | null
  exercises: SerializedWorkoutExercise[]
  id: string
  notes?: string
  plannedDate?: string | null
  programId?: string | null
  startedAt: string
  totalVolume?: number
  workout: SerializedWorkout
}

type SerializedWorkoutScheduleEntry = {
  date: string
  durationLabel?: string
  isCatchUp?: boolean
  isCompleted: boolean
  isMissed: boolean
  isRolledOver?: boolean
  isToday: boolean
  log: SerializedWorkoutLog | null
  source: "coach" | "self"
  weekday: number
  workout: SerializedWorkout | null
}

type SerializedWorkoutSessionDraft = StoredWorkoutSession & {
  updatedAt: string
  workoutId: string
}

export type WorkoutSessionDraftInput = Omit<StoredWorkoutSession, "syncedAt"> & {
  /** Server `updatedAt` this client last synced; lets the API refuse to recreate a draft discarded elsewhere. */
  baseUpdatedAt?: string
}

type SerializedActiveWorkoutSession = ActiveWorkoutSession & {
  updatedAt?: string
}

type SerializedMeal = {
  calories: number
  carbs?: number
  fat?: number
  fiber?: number
  id?: string
  items?: SerializedMealItem[]
  loggedDate?: string
  name: string
  protein?: number
  sodium?: number
  sugar?: number
  time?: string
  coachNote?: string
  coachReviewedAt?: string
  type: Meal["type"]
  status?: Meal["status"]
}

type SerializedMealItem = {
  amountLabel?: string
  amountUnit: string
  amountValue: number
  calories: number
  carbs?: number
  fat?: number
  fiber?: number
  foodId: string
  id: string
  name: string
  protein?: number
  sodium?: number
  sugar?: number
  weightGrams?: number
}

type SerializedNutritionFood = NutritionFood

type ApiEnvelope<T> = {
  data: T
  error: null
  meta: unknown
}

export type GoogleConnectionStatus = { configured: boolean; connected: boolean; email: string | null }
export type GoogleImportResult = {
  rows: import("@/components/coach/program-import-rows").ProgramImportRow[]
  spreadsheetId: string
  sheetName: string
  existingProgram: { id: string; name: string; archivedAt: string | null; assignedTraineeCount: number } | null
}
/** A program read from photos by AI; exercises without a library match carry `variationId: null`. */
export type ProgramImageDraft = {
  programName: string | null
  unmatchedCount: number
  workouts: Array<{
    name: string
    scheduledDay: number
    exercises: Array<{
      sourceName: string
      variationId: string | null
      sets: number
      reps: string
      rir: number | null
      /** Seconds; optional for older stored import drafts. */
      restTime?: number | null
      weight: number | null
      /** Methods read from the sheet's set scheme; absent on older stored drafts. */
      setIntensityTags?: SetIntensityAssignment[]
      /** The back-off sets' reps and weight under a top set, when the sheet gives them. */
      backOff?: { reps: string; weight: number | null } | null
      notes: string
    }>
  }>
}

export type GoogleTemplateResult = {
  exerciseCount: number
  folderId?: string
  /** Set only when the app filed the template in its own folder. */
  folderName?: string
  sheetName: string
  spreadsheetId: string
  spreadsheetUrl: string
  title: string
}
export async function createGoogleProgramTemplate(token: string, input?: { folder?: string; title?: string }) {
  return (await request<ApiEnvelope<GoogleTemplateResult>>("/api/coach/google/program-template", token, { method: "POST", body: JSON.stringify(input ?? {}) })).data
}
// The Google connection is per user (coach or trainee); only the program sheet
// features below are coach-only.
export async function fetchGoogleConnection(token: string) {
  return (await request<ApiEnvelope<GoogleConnectionStatus>>("/api/google/connection", token, { cache: "no-store" })).data
}
export async function authorizeGoogle(token: string) {
  return (await request<ApiEnvelope<{ url: string }>>("/api/google/authorize", token, { method: "POST", credentials: "include" })).data
}
export async function disconnectGoogle(token: string) {
  return request("/api/google/connection", token, { method: "DELETE" })
}

export type HuaweiConnectionStatus = {
  configured: boolean
  connected: boolean
  lastSyncedAt: string | null
  latestSummary: {
    activeCalories: number | null
    date: string
    hrvRmssd: number | null
    restingHeartRate: number | null
    sleepMinutes: number | null
    steps: number | null
    stressAvg: number | null
  } | null
  scopes: string[]
}

export type HuaweiHealthSyncResult = {
  daysRequested: number
  lastSyncedAt: string
  summariesSynced: number
  workoutsSynced: number
}

export async function fetchHuaweiConnection(token: string) {
  return (
    await request<ApiEnvelope<HuaweiConnectionStatus>>(
      "/api/integrations/huawei/connection",
      token,
      { cache: "no-store" },
    )
  ).data
}

export async function authorizeHuawei(token: string) {
  return (
    await request<ApiEnvelope<{ url: string }>>(
      "/api/integrations/huawei/authorize",
      token,
      { credentials: "include", method: "POST" },
    )
  ).data
}

export async function syncHuaweiHealth(
  token: string,
  input?: { days?: number; timezoneOffset?: string },
) {
  return (
    await request<ApiEnvelope<HuaweiHealthSyncResult>>(
      "/api/integrations/huawei/sync",
      token,
      { body: JSON.stringify(input ?? {}), method: "POST" },
    )
  ).data
}

export async function disconnectHuawei(token: string) {
  return (
    await request<ApiEnvelope<{ connected: boolean }>>(
      "/api/integrations/huawei/connection",
      token,
      { method: "DELETE" },
    )
  ).data
}

/** One Google Sheets file a log export wrote into. */
export type SheetsExportFile = { created?: boolean; name: string; url: string; weeks?: number[] }
export type SheetsExportResult = {
  exported: boolean
  files?: SheetsExportFile[]
  logCount: number
  rowCount: number
  skippedExerciseCount?: number
  skippedLogCount?: number
  /** The results were written but the "Program Summary" tab was not. */
  summaryFailed?: boolean
  spreadsheetUrl?: string
  webhookStatusCode?: number
}
export async function fetchGoogleSpreadsheet(token: string, spreadsheet: string) {
  return (await request<ApiEnvelope<{ spreadsheetId: string; title: string; sheets: string[] }>>("/api/coach/google/spreadsheet", token, { method: "POST", body: JSON.stringify({ spreadsheet }) })).data
}
export async function importGoogleProgram(token: string, spreadsheet: string, sheetName: string) {
  return (await request<ApiEnvelope<GoogleImportResult>>("/api/coach/google/program-import", token, { method: "POST", body: JSON.stringify({ spreadsheet, sheetName }) })).data
}
/** Sends downsized photos of a program to be read by AI; nothing is saved. */
export async function importProgramFromImages(
  token: string,
  input: { images: Array<{ data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }>; locale: "vi" | "en" },
) {
  return (
    await request<ApiEnvelope<{ draft: ProgramImageDraft }>>("/api/coach/programs/import-image", token, {
      body: JSON.stringify(input),
      method: "POST",
    })
  ).data.draft
}
export async function overwriteGoogleProgram(token: string, programId: string, input: CreateCoachProgramInput) {
  const response = await request<ApiEnvelope<{ program: SerializedCoachProgram }>>(`/api/coach/google/program-import/${programId}`, token, { method: "PUT", body: JSON.stringify(input) })
  return mapCoachProgram(response.data.program)
}

type NutritionTargets = {
  calories: number
  carbs: number
  fat: number
  /** Derived from the calorie goal (14 g per 1000 kcal). */
  fiber?: number
  protein: number
}

/** One line of the Nutrition Details panel. `amount` is null when no logged food reports it. */
export type MicronutrientLine = {
  code: string
  nameVi: string
  nameEn: string
  unit: string
  kind: "macro_detail" | "mineral" | "vitamin"
  isLimit: boolean
  amount: number | null
  target: { amount: number; kind: "reach" | "limit" } | null
}

/** How many of the day's logged items carry nutrient data, and whether any of it is an AI estimate. */
export type NutrientCoverage = { items: number; itemsWithData: number; aiEstimated: boolean }

export type NutritionInsight = {
  date: string
  /** The language the insight was written in; may differ from the viewer's. */
  locale: "vi" | "en"
  generatedAt: string
  stale: boolean
  summary: string
  points: Array<{ tone: "good" | "warn" | "info"; text: string }>
  suggestedFoods: Array<{ id: string; name: string; nameEn?: string }>
}

export type CoachInsightWindow = 7 | 14 | 28
export type CoachInsightArea = "training" | "progression" | "weight" | "nutrition" | "recovery"

type CoachInsightPeriod = {
  start: string
  end: string
  training: {
    planned: number
    completed: number
    adherencePct: number | null
    extraSessions: number
    setsCompleted: number
    setsTotal: number
    volumeKg: number
  }
  nutrition: { loggedDays: number; avgCalories: number | null; avgProtein: number | null; caloriePct: number | null; proteinPct: number | null }
  weight: { entries: number; first: number | null; last: number | null; change: number | null }
  recovery: { checkIns: number; avgReadiness: number | null; avgSleepHours: number | null; avgStress: number | null; avgFatigue: number | null }
  wearable: { days: number; avgSteps: number | null; avgRestingHeartRate: number | null }
}

/** A saved AI report on one trainee for their coach. Every number is computed by the backend. */
export type CoachAlertKind = "low_readiness" | "missed_workouts" | "plateau"
export type CoachAlertSuggestion =
  | "change_stimulus"
  | "check_schedule"
  | "lighter_session"
  | "message_trainee"
  | "read_notes"
  | "reduce_volume"
  | "resolved"
  | "review_recovery"
export type CoachAlertExposureStatus = "deload" | "earlier" | "intentional" | "judged" | "not_comparable"
export type CoachAlertVolumeZone = "above_mrv" | "below_mev" | "insufficient_data" | "mav" | "mev_to_mav" | "near_mrv"

/** One coach alert with the evidence it was raised on (see the backend's coach-alert-detail). */
export type CoachAlertDetail = {
  kind: CoachAlertKind
  lowReadiness?: {
    checkIns: Array<{
      date: string
      fatigue: number
      maxSoreness: number | null
      note: string | null
      readiness: number | null
      sinceAlert: boolean
      sleepMinutes: number | null
      sleepQuality: number | null
      stress: number | null
    }>
    threshold: number
  }
  missedWorkouts?: {
    planned: number
    sessions: Array<{ date: string; workoutName: string | null }>
    sinceAlert: number
    weeks: Array<{ completed: number; weeksAgo: number }>
  }
  notificationId: string
  plateau?: {
    judgedSessions: number
    lifts: Array<{
      /** Oldest first. */
      exposures: Array<{
        bestE1rm: number
        date: string
        prescription: { repMax: number | null; repMin: number | null; targetRir: number | null }
        status: CoachAlertExposureStatus
        topReps: number | null
        topWeight: number | null
      }>
      key: string
      name: string
      notes: Array<{ date: string; note: string }>
      primaryMuscles: string[]
      sinceAlert: { bestE1rm: number | null; progressed: boolean; sessions: number; topWeight: number | null }
    }>
    muscles: Array<{
      landmarks: { mavMaxSets: number; mavMinSets: number; mevSets: number; mrvSets: number; source: "coach" | "learned" | "system" }
      muscleSlug: string
      weeks: Array<{ averageRir: number | null; effectiveSets: number; weekStart: string; zone: CoachAlertVolumeZone }>
    }>
    readinessAverage: number | null
  }
  program: { id: string; name: string; workoutsPerWeek: number } | null
  raisedAt: string
  suggestions: CoachAlertSuggestion[]
  trainee: { id: string; name: string }
  weekStart: string
}

export type CoachTraineeLiftStatus = "insufficient_data" | "progressing" | "stalled"

/** A program a trainee has a report for (GET /coach/trainees/:id/program-reports). */
export type ProgramReportOption = {
  archived: boolean
  /** Whether the trainee is still on it; a report outlives the assignment. */
  assigned: boolean
  id: string
  lastTrainedAt: string | null
  logCount: number
  name: string
}

export type ProgramReportMuscleGroup = { completedSets: number; name: string; plannedSets: number }

type ProgramReportSessions = { completed: number; due: number; extra: number; planned: number }

/** Planned sets and volume cover the sessions already due, so they compare with what was trained. */
export type ProgramReportWeek = {
  averageWeightKg: number | null
  muscleGroups: ProgramReportMuscleGroup[]
  sessions: ProgramReportSessions
  sets: { completed: number; planned: number }
  status: "after_program" | "current" | "done" | "upcoming"
  volumeKg: { changePct: number | null; completed: number; planned: number }
  weekNumber: number
  /** `YYYY-MM-DD`, a Monday. */
  weekStart: string
}

/** One program week by week (GET /coach/trainees/:id/program-reports/:programId). */
export type ProgramReport = {
  excluded: { beforeProgram: number; unfinished: number }
  lifts: Array<{ name: string; status: "insufficient_data" | "progressing" | "stalled" }>
  program: { archived: boolean; assigned: boolean; durationWeeks: number; goal: string | null; id: string; name: string }
  /** First and last day of the program, both included. */
  range: { from: string; to: string }
  totals: {
    muscleGroups: ProgramReportMuscleGroup[]
    sessions: ProgramReportSessions
    sets: { completed: number; planned: number }
    volumeKg: { completed: number; planned: number }
    weightKg: { first: number | null; last: number | null }
  }
  weeks: ProgramReportWeek[]
}

/** One trainee's progress for their coach (GET /coach/trainees/:id/progress-overview). */
export type CoachTraineeProgressOverview = {
  /** Coach alerts about this trainee over the last three weeks, newest first. */
  alerts: Array<{
    averageReadiness: number | null
    completed: number | null
    days: number | null
    exercises: string[]
    id: string
    kind: CoachAlertKind
    planned: number | null
    raisedAt: string
    read: boolean
    weekStart: string
  }>
  bodyMetrics: BodyMetricEntry[]
  consistencyDays: ProgressYearView["days"]
  dashboard: DashboardAnalytics
  /** By exercise name, from the comparable-session plateau rule. */
  liftStatuses: Record<string, CoachTraineeLiftStatus>
  recovery: RecoveryHistory
  targetWeightKg: number | null
  /** How closely the trainee followed the engine's suggestions over the last four weeks, per action. */
  telemetry: Array<{
    action: string
    algorithmVersion: string
    compliance: { followed: number; modified: number; not_attempted: number; partial: number }
    outcomes: { insufficient_data: number; maintained: number; regressed: number; rolled_back: number; successful: number }
    rates: {
      followedPct: number | null
      modifiedPct: number | null
      notAttemptedPct: number | null
      partialPct: number | null
      rollbackAfterFollowedPct: number | null
      rollbackPct: number | null
      successAfterFollowedPct: number | null
    }
    shown: number
  }>
  volume: VolumeRecoveryData | null
}

export type CoachTraineeInsight = {
  id: string
  days: CoachInsightWindow
  /** The language the commentary was written in; may differ from the viewer's. */
  locale: "vi" | "en"
  generatedAt: string
  /** The trainee's data has changed, or a day has passed, since it was written. */
  stale: boolean
  summary: string
  sections: Array<{ area: CoachInsightArea; tone: "good" | "warn" | "info"; text: string }>
  suggestions: string[]
  programNames: string[]
  findings: {
    days: CoachInsightWindow
    current: CoachInsightPeriod
    previous: CoachInsightPeriod
    lifts: Array<{
      name: string
      sets: number
      best: { weight: number; reps: number; e1rm: number }
      previousBest: { weight: number; reps: number; e1rm: number } | null
      changePct: number | null
    }>
    goals: { calories: number; protein: number; targetWeightKg: number | null }
    toTargetKg: number | null
  }
}

type NutritionTotals = {
  calories: number
  carbs: number
  fat: number
  fiber?: number
  protein: number
  sodium?: number
  sugar?: number
}

/** How much of a food the trainee logged last time, keyed by food id. */
export type LastFoodPortions = Record<string, { amountUnit: string; amountValue: number }>

export type DayType = "rest" | "training"
export type CardioIntensity = "high" | "low" | "moderate"

/** What a trainee records about a day besides food. */
export type DayTracking = {
  cardio: { intensity: CardioIntensity | null; minutes: number } | null
  steps: number | null
  /** A number typed in wins over the watch. */
  stepsSource: "manual" | "watch" | null
}

/** A field left out keeps its value; null clears it. */
export type DayTrackingInput = {
  cardio?: DayTracking["cardio"]
  dayType?: DayType
  steps?: number | null
}

export type NutritionPhase = "bulking" | "cutting" | "maintenance"

export type NutritionDailyTargets = { fatG: number; proteinG: number; restKcal: number; trainingKcal: number }

export type NutritionPhaseProgress = {
  lengthWeeks: number
  phase: NutritionPhase
  /** `YYYY-MM-DD`, a Monday. */
  startDate: string
  /** Signed fraction of body weight a week: -0.005 loses 0.5%. */
  targetChange: number
  weekInPhase: number
}

type NutritionTargetRow = { effectiveDate: string } & (
  | ({ kind: "phase_start"; phase: NutritionPhase; phaseLengthWeeks: number; targetWeeklyChangePct: number } & NutritionDailyTargets)
  | ({ kind: "adjustment" } & NutritionDailyTargets)
  | { kind: "end" }
)

export type CoachNutritionTargetInput = NutritionTargetRow & { reason?: string }

export type CoachNutritionTarget = NutritionTargetRow & {
  createdAt: string
  createdByName: string | null
  id: string
  /** In force since before today, so it can no longer be removed. */
  locked: boolean
  reason: string | null
}

/** A trainee's dated targets, newest first (GET /coach/trainees/:id/nutrition/targets). */
export type CoachNutritionTargets = {
  /** In force today; null before the first one starts and after the last one ends. */
  current: (NutritionDailyTargets & { phase: NutritionPhaseProgress | null }) | null
  targets: CoachNutritionTarget[]
}

export type CoachNutritionSettings = {
  calorieStepKcal: number
  /** A fraction: 0.1 counts a day within 10% of its target. */
  calorieTolerancePct: number
  maintenanceKcal: number | null
  minNutritionLogsPerWeek: number
  minWeighInsPerWeek: number
  targetCardioMinutes: number
  targetCardioSessions: number
  targetSteps: number
  weightTrendToleranceKg: number
}

export type NutritionReviewStatus =
  | "NEED_MORE_NUTRITION_LOGS"
  | "NEED_MORE_WEIGH_INS"
  | "PHASE_ENDED"
  | "REVIEW_TREND_VS_TARGET"
  | "TREND_NEAR_TARGET"
  | "WAIT_FOR_2_WEEK_TREND"
  | "WAIT_FOR_WEIGHT_TREND"

export type CoachNutritionDay = {
  cardioMinutes: number | null
  day: string
  dayType: DayType
  kcal: number | null
  /** Null for a day without a log or a coach target, and for today, which is not over. */
  onTarget: boolean | null
  proteinG: number | null
  steps: number | null
  targetKcal: number | null
  weightKg: number | null
}

/** One week of a trainee's nutrition (GET /coach/trainees/:id/nutrition/weeks). Changes are fractions. */
export type CoachNutritionWeek = {
  adherence: { countedDays: number; onTargetDays: number; pct: number | null }
  averageKcal: number | null
  averageProteinG: number | null
  averageSteps: number | null
  averageWeightKg: number | null
  cardioMinutes: number
  /** Days with any cardio. */
  cardioSessions: number
  changeKg: number | null
  changePct: number | null
  days: CoachNutritionDay[]
  energyBalanceKcal: number | null
  loggedDays: number
  note: string | null
  phase: NutritionPhaseProgress | null
  review: NutritionReviewStatus | null
  status: "current" | "done" | "upcoming"
  suggestion: { kcal: number; type: "calorie_step" } | { type: "improve_adherence" } | null
  targets: NutritionDailyTargets | null
  trainingDays: number
  twoWeekChange: number | null
  weekEnd: string
  weekStart: string
  weighIns: number
}

type NutritionDay = {
  date: Date
  /** Only set while a coach's targets apply to the day. */
  dayType?: DayType | null
  lastPortions?: LastFoodPortions
  meals: Meal[]
  micronutrients?: MicronutrientLine[]
  nutrientCoverage?: NutrientCoverage
  plannedMeals?: Meal[]
  recentFoods: NutritionFood[]
  targets: NutritionTargets
  totals: NutritionTotals
  tracking?: DayTracking
}

type SerializedExerciseLibraryExercise = SerializedExerciseBase & {
  canManage?: boolean
  createdById?: string
  createdByName?: string
  source?: "coach" | "system"
  variations: SerializedExerciseVariation[]
}

type SerializedAssignedTrainee = {
  assignedAt: string
  avatar?: string | null
  email: string
  fitnessGoals: string[]
  id: string
  name: string
}

type SerializedCoachProgram = Omit<Program, "archivedAt" | "createdAt" | "workouts"> & {
  archivedAt?: string | null
  assignedTrainees: SerializedAssignedTrainee[]
  createdAt: string
  googleSheetConflict?: { conflictingCount: number; conflictingNames: string[] } | null
  workouts: SerializedWorkout[]
}

type SerializedCoachTrainee = {
  activeProgramName?: string
  assignedProgramIds?: string[]
  avatar?: string | null
  completionRate?: number
  createdAt: string
  email: string
  fitnessGoals: string[]
  id: string
  lastCheckInAt?: string | null
  latestWeightKg?: number | null
  name: string
  plannedSessionsPerWeek?: number
  phone?: string | null
  programCount: number
  thisWeekWorkouts: number
  totalWorkoutLogs: number
}

type SerializedCoachRequest = {
  coachId: string
  createdAt: string
  id: string
  initiatedBy: CoachRequestInitiator
  status: "pending" | "approved" | "rejected"
  trainee: SerializedAssignedTrainee
  traineeId: string
}

type SerializedDiscoverableCoach = {
  activeTrainees: number
  avatar?: string | null
  createdAt: string
  email: string
  fitnessGoals: string[]
  id: string
  name: string
  requestId?: string
  requestInitiatedBy?: CoachRequestInitiator
  requestStatus: DiscoverableCoach["requestStatus"]
}

type SerializedCoachInvite = Omit<CoachInvite, "createdAt"> & { createdAt: string }

type SerializedCoachRequestCreate = {
  request: {
    coachId: string
    createdAt: string
    id: string
    requestStatus: "pending" | "approved" | "rejected"
    traineeId: string
  }
}

type SerializedBodyMetricEntry = {
  armCm?: number | null
  bodyFatPct?: number | null
  chestCm?: number | null
  coachId?: string | null
  coachName?: string | null
  createdAt: string
  hipsCm?: number | null
  id: string
  note?: string | null
  recordedAt: string
  source?: "huawei" | null
  thighCm?: number | null
  waistCm?: number | null
  weightKg?: number | null
}

type SerializedCoachCheckIn = {
  adherenceScore?: number | null
  checkInDate: string
  coachId: string
  coachName: string
  createdAt: string
  energyScore?: number | null
  feedback: string
  id: string
  moodScore?: number | null
  nextFocus?: string | null
  recoveryScore?: number | null
  summary?: string | null
}

type SerializedCoachProgressSummary = {
  completionRate: number
  latestWorkoutAt?: string | null
  plannedSessionsPerWeek: number
  totalVolumeLast30Days: number
  workoutsLast30Days: number
  workoutsLast7Days: number
}

type SerializedCoachNutritionDailyLog = {
  calories: number
  carbs: number
  date: string
  fat: number
  items?: Array<{
    amountLabel?: string | null
    calories: number
    carbs?: number | null
    fat?: number | null
    id: string
    mealType: Meal["type"]
    name: string
    protein?: number | null
  }>
  protein: number
}

type SerializedCoachNutritionSummary = {
  avgCalories: number
  avgCarbs: number
  avgFat: number
  avgProtein: number
  dailyLogs: SerializedCoachNutritionDailyLog[]
  daysTracked: number
  traineeCalorieGoal: number
}

type SerializedCoachDashboardSummary = {
  atRiskTraineeCount: number
  averageCompletionRate: number
  totalPlannedSessions: number
  totalTrainees: number
  unreadNotificationCount: number
  workoutsThisWeek: number
}

type SerializedCoachDashboardActivityPoint = {
  date: string
  label: string
  totalVolume: number
  workouts: number
}

type SerializedCoachDashboardRecentWorkoutLog = {
  commentCount: number
  completedAt?: string | null
  id: string
  startedAt: string
  totalVolume?: number
  trainee: SerializedAssignedTrainee
  workout: {
    id: string
    name: string
  }
}

type SerializedCoachExercise = Omit<CoachExercise, "createdAt" | "updatedAt"> & {
  createdAt: string
  updatedAt: string
}

type SerializedCoachExerciseImportRequest = Omit<CoachExerciseImportRequest, "createdAt" | "reviewedAt" | "updatedAt"> & {
  createdAt: string
  reviewedAt?: string
  updatedAt: string
}

type SerializedNotification = {
  createdAt: string
  id: string
  message: string
  metadata?: Record<string, unknown>
  readAt?: string | null
  relatedEntityId?: string | null
  relatedEntityType?: string | null
  scheduledFor: string
  status: AppNotification["status"]
  title: string
  type: AppNotification["type"]
}

type SerializedProgressAnalytics = {
  muscleGroupDistribution: ProgressMuscleGroupPoint[]
  personalRecords: Array<Omit<ProgressPersonalRecord, "date"> & { date: string }>
  strengthProgression: {
    points: ProgressStrengthPoint[]
    series: ProgressStrengthSeries[]
  }
  summary: ProgressAnalyticsSummary
  weeklyVolume: ProgressWeeklyVolumePoint[]
}

type SerializedDailyNutrition = Omit<DailyNutrition, "date" | "meals"> & {
  date: string
  meals: SerializedMeal[]
}

async function parseJson<T>(response: Response) {
  const payload = (await response.json().catch(() => null)) as
    | T
    | { error?: string | { message?: string }; message?: string }
    | null

  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && ("error" in payload || "message" in payload)
        ? typeof payload.error === "string"
          ? payload.error
          : payload.error && typeof payload.error === "object" && "message" in payload.error
            ? String(payload.error.message)
            : payload.message ?? "Request failed"
        : "Request failed"

    throw new ApiError(message, response.status)
  }

  return payload as T
}

async function request<T>(path: string, accessToken: string, init?: RequestInit & { next?: { revalidate?: number; tags?: string[] } }) {
  let response: Response

  const fetchOptions: RequestInit & { next?: { revalidate?: number; tags?: string[] } } = {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      // The backend computes "today" and week boundaries in this zone.
      ...(await getTimeZoneHeaders()),
      ...(init?.headers ?? {}),
    },
  }

  // Default GET requests to short revalidation; mutations stay uncached
  if (!fetchOptions.next?.revalidate && fetchOptions.cache === undefined) {
    const method = (fetchOptions.method ?? "GET").toUpperCase()
    if (method === "GET") {
      fetchOptions.next = { ...fetchOptions.next, revalidate: 30 }
    } else {
      fetchOptions.cache = "no-store"
    }
  }

  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, fetchOptions)
  } catch {
    throw new ApiError("Unable to reach the API server. Make sure the backend is running.", 503, { isNetworkError: true })
  }

  return parseJson<T>(response)
}

function toDate(value?: string | null) {
  return value ? new Date(value) : undefined
}

function buildExerciseQuery(options?: {
  activityType?: ExerciseActivityType
  equipment?: string
  muscle?: MuscleSlug
  muscleGroup?: string
  search?: string
}) {
  const searchParams = new URLSearchParams()

  if (options?.equipment?.trim()) {
    searchParams.set("equipment", options.equipment.trim())
  }

  if (options?.muscleGroup?.trim()) {
    searchParams.set("muscleGroup", options.muscleGroup.trim())
  }

  if (options?.muscle) {
    searchParams.set("muscle", options.muscle)
  }

  if (options?.activityType) {
    searchParams.set("activityType", options.activityType)
  }

  if (options?.search?.trim()) {
    searchParams.set("search", options.search.trim())
  }

  return searchParams.size > 0 ? `?${searchParams.toString()}` : ""
}

function buildSearchQuery(search?: string) {
  const normalizedSearch = search?.trim()

  if (!normalizedSearch) {
    return ""
  }

  const searchParams = new URLSearchParams()
  searchParams.set("search", normalizedSearch)
  return `?${searchParams.toString()}`
}

function mapExerciseSet(set: SerializedExerciseSet): ExerciseSet {
  return {
    actualReps: set.actualReps,
    completed: set.completed,
    id: set.id,
    intensityTag: set.intensityTag,
    tempo: set.tempo,
    notes: set.notes,
    previousPerformance: set.previousPerformance
      ? {
          completedAt: new Date(set.previousPerformance.completedAt),
          reps: set.previousPerformance.reps,
          rir: set.previousPerformance.rir,
          source: set.previousPerformance.source,
          weight: set.previousPerformance.weight,
        }
      : undefined,
    rir: set.rir,
    setNumber: set.setNumber,
    targetRepsMin: set.targetRepsMin,
    targetReps: set.targetReps,
    weight: set.weight,
  }
}

function mapExerciseVariation(variation: SerializedExerciseVariation): ExerciseVariation {
  return {
    activityType: variation.activityType,
    canManage: variation.canManage,
    createdById: variation.createdById,
    displayName: variation.displayName,
    equipment: variation.equipment,
    id: variation.id,
    isDefault: variation.isDefault,
    media: variation.media,
    name: variation.name,
    source: variation.source,
    sortOrder: variation.sortOrder,
    primaryMuscles: variation.primaryMuscles,
    secondaryMuscles: variation.secondaryMuscles,
  }
}

function synthesizeExerciseVariation(exercise: SerializedWorkoutExercise): ExerciseVariation {
  return {
    displayName: exercise.exercise.name,
    equipment: exercise.exercise.equipment,
    id: exercise.exercise.id,
    isDefault: true,
    name: "Default",
    sortOrder: 0,
    primaryMuscles: [...muscleGroupToSlugs(exercise.exercise.muscleGroup)] as MuscleSlug[],
    secondaryMuscles: [],
  }
}

function parseScheduledDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined
  }

  const [year, month, day] = value.split("-").map(Number)

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return undefined
  }

  const parsedDate = new Date(year, month - 1, day)

  if (
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== day
  ) {
    return undefined
  }

  return parsedDate
}

function mapWorkoutExercise(exercise: SerializedWorkoutExercise): Workout["exercises"][number] {
  return {
    coachUpdate: exercise.coachUpdate,
    exercise: {
      id: exercise.exercise.id,
      muscleGroup: exercise.exercise.muscleGroup,
      name: exercise.exercise.name,
    },
    id: exercise.id,
    notes: exercise.notes,
    progression: exercise.progression,
    restTime: exercise.restTime,
    sets: exercise.sets.map(mapExerciseSet),
    variation: exercise.variation ? mapExerciseVariation(exercise.variation) : synthesizeExerciseVariation(exercise),
  }
}

function mapWorkout(workout: SerializedWorkout): Workout {
  return {
    duration: workout.duration,
    exercises: workout.exercises.map(mapWorkoutExercise),
    hasCoachUpdate: workout.hasCoachUpdate,
    id: workout.id,
    isPersonal: workout.isPersonal,
    kind: workout.kind as Workout["kind"],
    lockedUntil: workout.lockedUntil,
    name: workout.name,
    notes: workout.notes,
    programId: workout.programId ?? undefined,
    scheduledDay: workout.scheduledDay,
    scheduledDate: parseScheduledDate(workout.scheduledDate),
    weekIndex: workout.weekIndex,
  }
}

function mapWorkoutLog(log: SerializedWorkoutLog): WorkoutLog {
  return {
    comments: (log.comments ?? []).map((comment) => ({
      authorAvatar: comment.authorAvatar,
      authorId: comment.authorId,
      authorName: comment.authorName,
      content: comment.content,
      createdAt: new Date(comment.createdAt),
      id: comment.id,
      updatedAt: new Date(comment.updatedAt),
    })),
    completedAt: toDate(log.completedAt),
    exercises: log.exercises.map(mapWorkoutExercise),
    id: log.id,
    notes: log.notes,
    plannedDate: parseScheduledDate(log.plannedDate ?? undefined),
    programId: log.programId ?? undefined,
    startedAt: new Date(log.startedAt),
    totalVolume: log.totalVolume,
    workout: mapWorkout(log.workout),
  }
}

function mapWorkoutScheduleEntry(entry: SerializedWorkoutScheduleEntry): WorkoutScheduleEntry {
  return {
    date: parseScheduledDate(entry.date) ?? new Date(entry.date),
    durationLabel: entry.durationLabel,
    isCatchUp: entry.isCatchUp ?? false,
    isCompleted: entry.isCompleted,
    isMissed: entry.isMissed,
    isRolledOver: entry.isRolledOver ?? false,
    isToday: entry.isToday,
    log: entry.log ? mapWorkoutLog(entry.log) : null,
    source: entry.source,
    weekday: entry.weekday,
    workout: entry.workout ? mapWorkout(entry.workout) : null,
  }
}

function mapMeal(meal: SerializedMeal): Meal {
  return {
    calories: meal.calories,
    carbs: meal.carbs,
    fat: meal.fat,
    fiber: meal.fiber,
    id: meal.id,
    items: (meal.items ?? []).map((item) => ({
      amountLabel: item.amountLabel,
      amountUnit: item.amountUnit,
      amountValue: item.amountValue,
      calories: item.calories,
      carbs: item.carbs,
      fat: item.fat,
      fiber: item.fiber,
      foodId: item.foodId,
      id: item.id,
      name: item.name,
      protein: item.protein,
      sodium: item.sodium,
      sugar: item.sugar,
      weightGrams: item.weightGrams,
    })),
    loggedDate: toDate(meal.loggedDate),
    name: meal.name,
    protein: meal.protein,
    sodium: meal.sodium,
    sugar: meal.sugar,
    time: toDate(meal.time),
    coachNote: meal.coachNote,
    coachReviewedAt: toDate(meal.coachReviewedAt),
    type: meal.type,
    status: meal.status ?? "consumed",
  }
}

function mapAssignedTrainee(t: SerializedAssignedTrainee): AssignedTrainee {
  return { ...t, assignedAt: new Date(t.assignedAt) }
}

function mapCoachProgram(program: SerializedCoachProgram): CoachProgram {
  return {
    archivedAt: program.archivedAt ? new Date(program.archivedAt) : null,
    assignedTo: program.assignedTo,
    assignedTrainees: program.assignedTrainees.map(mapAssignedTrainee),
    createdAt: new Date(program.createdAt),
    createdBy: program.createdBy,
    description: program.description,
    difficulty: program.difficulty,
    duration: program.duration,
    forkedFromProgramId: program.forkedFromProgramId,
    googleSpreadsheetId: program.googleSpreadsheetId,
    googleSheetName: program.googleSheetName,
    googleSheetConflict: program.googleSheetConflict,
    goal: program.goal,
    id: program.id,
    name: program.name,
    startDate: program.startDate,
    workouts: program.workouts.map(mapWorkout),
    workoutsPerWeek: program.workoutsPerWeek,
  }
}

function mapCoachTrainee(trainee: SerializedCoachTrainee): CoachTrainee {
  return {
    activeProgramName: trainee.activeProgramName,
    assignedProgramIds: trainee.assignedProgramIds,
    avatar: trainee.avatar,
    completionRate: trainee.completionRate ?? undefined,
    createdAt: new Date(trainee.createdAt),
    email: trainee.email,
    fitnessGoals: trainee.fitnessGoals,
    id: trainee.id,
    lastCheckInAt: toDate(trainee.lastCheckInAt),
    latestWeightKg: trainee.latestWeightKg ?? undefined,
    name: trainee.name,
    plannedSessionsPerWeek: trainee.plannedSessionsPerWeek ?? undefined,
    phone: trainee.phone ?? undefined,
    programCount: trainee.programCount,
    thisWeekWorkouts: trainee.thisWeekWorkouts,
    totalWorkoutLogs: trainee.totalWorkoutLogs,
  }
}

function mapBodyMetricEntry(entry: SerializedBodyMetricEntry): BodyMetricEntry {
  return {
    armCm: entry.armCm ?? undefined,
    bodyFatPct: entry.bodyFatPct ?? undefined,
    chestCm: entry.chestCm ?? undefined,
    coachId: entry.coachId ?? undefined,
    coachName: entry.coachName ?? undefined,
    createdAt: new Date(entry.createdAt),
    hipsCm: entry.hipsCm ?? undefined,
    id: entry.id,
    note: entry.note ?? undefined,
    recordedAt: new Date(entry.recordedAt),
    source: entry.source ?? undefined,
    thighCm: entry.thighCm ?? undefined,
    waistCm: entry.waistCm ?? undefined,
    weightKg: entry.weightKg ?? undefined,
  }
}

function mapCoachCheckIn(entry: SerializedCoachCheckIn): CoachCheckIn {
  return {
    adherenceScore: entry.adherenceScore ?? undefined,
    checkInDate: new Date(entry.checkInDate),
    coachId: entry.coachId,
    coachName: entry.coachName,
    createdAt: new Date(entry.createdAt),
    energyScore: entry.energyScore ?? undefined,
    feedback: entry.feedback,
    id: entry.id,
    moodScore: entry.moodScore ?? undefined,
    nextFocus: entry.nextFocus ?? undefined,
    recoveryScore: entry.recoveryScore ?? undefined,
    summary: entry.summary ?? undefined,
  }
}

function mapCoachProgressSummary(summary: SerializedCoachProgressSummary): CoachProgressSummary {
  return {
    completionRate: summary.completionRate,
    latestWorkoutAt: toDate(summary.latestWorkoutAt),
    plannedSessionsPerWeek: summary.plannedSessionsPerWeek,
    totalVolumeLast30Days: summary.totalVolumeLast30Days,
    workoutsLast30Days: summary.workoutsLast30Days,
    workoutsLast7Days: summary.workoutsLast7Days,
  }
}

function mapCoachNutritionSummary(summary: SerializedCoachNutritionSummary): CoachNutritionSummary {
  return {
    avgCalories: summary.avgCalories,
    avgCarbs: summary.avgCarbs,
    avgFat: summary.avgFat,
    avgProtein: summary.avgProtein,
    dailyLogs: (summary.dailyLogs ?? []).map((log) => ({
      calories: log.calories,
      carbs: log.carbs,
      date: log.date,
      fat: log.fat,
      items: (log.items ?? []).map((item) => ({
        amountLabel: item.amountLabel ?? undefined,
        calories: item.calories,
        carbs: item.carbs ?? undefined,
        fat: item.fat ?? undefined,
        id: item.id,
        mealType: item.mealType,
        name: item.name,
        protein: item.protein ?? undefined,
      })),
      protein: log.protein,
    })),
    daysTracked: summary.daysTracked,
    traineeCalorieGoal: summary.traineeCalorieGoal,
  }
}

function mapProgressAnalytics(analytics: SerializedProgressAnalytics): ProgressAnalytics {
  return {
    muscleGroupDistribution: analytics.muscleGroupDistribution,
    personalRecords: analytics.personalRecords.map((record) => ({
      ...record,
      date: new Date(record.date),
    })),
    strengthProgression: analytics.strengthProgression,
    summary: analytics.summary,
    weeklyVolume: analytics.weeklyVolume,
  }
}

function mapDiscoverableCoach(coach: SerializedDiscoverableCoach): DiscoverableCoach {
  return {
    activeTrainees: coach.activeTrainees,
    avatar: coach.avatar,
    createdAt: new Date(coach.createdAt),
    email: coach.email,
    fitnessGoals: coach.fitnessGoals,
    id: coach.id,
    name: coach.name,
    requestId: coach.requestId,
    requestInitiatedBy: coach.requestInitiatedBy,
    requestStatus: coach.requestStatus,
  }
}

function mapExerciseLibraryExercise(exercise: SerializedExerciseLibraryExercise): ExerciseLibraryExercise {
  return {
    canManage: exercise.canManage,
    createdById: exercise.createdById,
    createdByName: exercise.createdByName,
    id: exercise.id,
    muscleGroup: exercise.muscleGroup,
    name: exercise.name,
    source: exercise.source,
    variations: exercise.variations.map(mapExerciseVariation),
  }
}

function flattenExerciseLibraryToVariationOptions(
  exercises: ExerciseLibraryExercise[],
): ExerciseVariationOption[] {
  return exercises.flatMap((exercise) =>
    exercise.variations.map((variation) => {
      // Composed the same way the workout log composes it, so the name a trainee
      // picks in the library is the name they then read on every set row.
      const displayName = buildExerciseDisplayName({
        displayName: variation.displayName,
        exerciseName: exercise.name,
        isDefault: variation.isDefault,
        variationName: variation.name,
      })

      return {
        canManage: variation.canManage ?? exercise.canManage,
        createdById: variation.createdById ?? exercise.createdById,
        displayName,
        equipment: variation.equipment,
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        id: variation.id,
        isDefault: variation.isDefault,
        media: variation.media,
        muscleGroup: exercise.muscleGroup,
        name: displayName,
        source: variation.source ?? exercise.source,
        sortOrder: variation.sortOrder,
        variationName: variation.name,
        activityType: variation.activityType,
        primaryMuscles: variation.primaryMuscles,
        secondaryMuscles: variation.secondaryMuscles,
      }
    }),
  )
}

function mapCoachDashboardSummary(summary?: Partial<SerializedCoachDashboardSummary> | null): CoachDashboardSummary {
  return {
    atRiskTraineeCount: summary?.atRiskTraineeCount ?? 0,
    averageCompletionRate: summary?.averageCompletionRate ?? 0,
    totalPlannedSessions: summary?.totalPlannedSessions ?? 0,
    totalTrainees: summary?.totalTrainees ?? 0,
    unreadNotificationCount: summary?.unreadNotificationCount ?? 0,
    workoutsThisWeek: summary?.workoutsThisWeek ?? 0,
  }
}

function mapCoachDashboardActivityPoint(point: SerializedCoachDashboardActivityPoint): CoachDashboardActivityPoint {
  return {
    date: new Date(point.date),
    label: point.label,
    totalVolume: point.totalVolume,
    workouts: point.workouts,
  }
}

function mapCoachDashboardRecentWorkoutLog(
  log: SerializedCoachDashboardRecentWorkoutLog,
): CoachDashboardRecentWorkoutLog {
  return {
    commentCount: log.commentCount,
    completedAt: toDate(log.completedAt),
    id: log.id,
    startedAt: new Date(log.startedAt),
    totalVolume: log.totalVolume,
    trainee: mapAssignedTrainee(log.trainee),
    workout: log.workout,
  }
}

function mapCoachExercise(exercise: SerializedCoachExercise): CoachExercise {
  return {
    activityType: exercise.activityType,
    canManage: exercise.canManage,
    createdAt: new Date(exercise.createdAt),
    createdById: exercise.createdById,
    createdByName: exercise.createdByName,
    equipment: exercise.equipment,
    id: exercise.id,
    media: exercise.media,
    movementPattern: exercise.movementPattern,
    muscleGroup: exercise.muscleGroup,
    name: exercise.name,
    shareReviewNote: exercise.shareReviewNote,
    shareSkippedDuplicateOf: exercise.shareSkippedDuplicateOf,
    shareStatus: exercise.shareStatus ?? "private",
    source: exercise.source,
    updatedAt: new Date(exercise.updatedAt),
    usageCount: exercise.usageCount,
    variationId: exercise.variationId,
    variationName: exercise.variationName,
    primaryMuscles: exercise.primaryMuscles,
    secondaryMuscles: exercise.secondaryMuscles,
  }
}

function mapCoachExerciseImportRequest(request: SerializedCoachExerciseImportRequest): CoachExerciseImportRequest {
  return {
    ...request,
    createdAt: new Date(request.createdAt),
    reviewedAt: request.reviewedAt ? new Date(request.reviewedAt) : undefined,
    updatedAt: new Date(request.updatedAt),
  }
}

function mapNotification(notification: SerializedNotification): AppNotification {
  return {
    createdAt: new Date(notification.createdAt),
    id: notification.id,
    message: notification.message,
    metadata: notification.metadata,
    readAt: toDate(notification.readAt),
    relatedEntityId: notification.relatedEntityId ?? undefined,
    relatedEntityType: notification.relatedEntityType ?? undefined,
    scheduledFor: new Date(notification.scheduledFor),
    status: notification.status,
    title: notification.title,
    type: notification.type,
  }
}

function mapDailyNutrition(nutrition: SerializedDailyNutrition): DailyNutrition {
  return {
    date: new Date(nutrition.date),
    meals: nutrition.meals.map(mapMeal),
    targetCalories: nutrition.targetCalories,
    totalCalories: nutrition.totalCalories,
  }
}

function mapNutritionDay(day: {
  date: string
  dayType?: DayType | null
  lastPortions?: LastFoodPortions
  meals: SerializedMeal[]
  micronutrients?: MicronutrientLine[]
  nutrientCoverage?: NutrientCoverage
  plannedMeals?: SerializedMeal[]
  recentFoods?: SerializedNutritionFood[]
  targets: NutritionTargets
  totals: NutritionTotals
  tracking?: DayTracking
}): NutritionDay {
  return {
    date: new Date(`${day.date}T00:00:00`),
    dayType: day.dayType ?? null,
    lastPortions: day.lastPortions ?? {},
    meals: day.meals.map(mapMeal),
    micronutrients: day.micronutrients ?? [],
    nutrientCoverage: day.nutrientCoverage,
    plannedMeals: (day.plannedMeals ?? []).map(mapMeal),
    recentFoods: day.recentFoods ?? [],
    targets: day.targets,
    totals: day.totals,
    tracking: day.tracking,
  }
}

async function fetchNutritionDay(accessToken: string, date?: string): Promise<NutritionDay> {
  const query = date ? `?date=${encodeURIComponent(date)}` : ""
  const response = await request<ApiEnvelope<SerializedNutritionDay>>(`/api/meals${query}`, accessToken, {
    cache: "no-store",
  })

  return mapNutritionDay(response.data)
}

async function fetchDashboard(accessToken: string): Promise<TraineeDashboardData> {
  const response = await request<{
    dashboard: {
      activeSessions?: SerializedActiveWorkoutSession[]
      dailyNutrition: SerializedDailyNutrition
      recentLogs: SerializedWorkoutLog[]
      schedule: Record<number, SerializedWorkout | null>
      scheduleEntries?: SerializedWorkoutScheduleEntry[]
      todayWorkout: SerializedWorkout | null
      weekStats: TraineeDashboardData["weekStats"]
      workouts: SerializedWorkout[]
    }
  }>("/api/dashboard", accessToken)

  return {
    activeSessions: response.dashboard.activeSessions ?? [],
    dailyNutrition: mapDailyNutrition(response.dashboard.dailyNutrition),
    recentLogs: response.dashboard.recentLogs.map(mapWorkoutLog),
    schedule: Object.fromEntries(
      Object.entries(response.dashboard.schedule).map(([day, workout]) => [Number(day), workout ? mapWorkout(workout) : null]),
    ) as Record<number, Workout | null>,
    scheduleEntries: (response.dashboard.scheduleEntries ?? []).map(mapWorkoutScheduleEntry),
    todayWorkout: response.dashboard.todayWorkout ? mapWorkout(response.dashboard.todayWorkout) : null,
    weekStats: response.dashboard.weekStats,
    workouts: response.dashboard.workouts.map(mapWorkout),
  }
}

async function fetchFoods(
  accessToken: string,
  options?: { category?: string; query?: string },
): Promise<NutritionFood[]> {
  const searchParams = new URLSearchParams()

  if (options?.category && options.category !== "all") {
    searchParams.set("category", options.category)
  }

  if (options?.query?.trim()) {
    searchParams.set("query", options.query.trim())
  }

  const query = searchParams.size > 0 ? `?${searchParams.toString()}` : ""
  const response = await request<ApiEnvelope<{ foods: SerializedNutritionFood[] }>>(
    `/api/foods${query}`,
    accessToken,
    { cache: "no-store" },
  )

  return response.data.foods
}

async function createCustomFood(
  accessToken: string,
  input: {
    calories: number
    carbs?: number
    category: string
    fat?: number
    name: string
    nameEn?: string
    protein?: number
    servingLabel: string
  },
): Promise<NutritionFood> {
  const response = await request<ApiEnvelope<{ food: SerializedNutritionFood }>>("/api/foods", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })

  return response.data.food
}

/** AI nutrition estimate used to pre-fill the create-food form; nothing is saved. */
export type FoodNutritionLookup =
  | {
      found: true
      name: string
      nameEn: string
      category: FoodCategory
      servingLabel: string
      servingGrams: number
      calories: number
      protein: number
      carbs: number
      fat: number
      confidence: "high" | "medium" | "low"
      note: string
    }
  | { found: false; note: string }

async function lookupFoodNutrition(accessToken: string, input: { query: string; locale?: "vi" | "en" }): Promise<FoodNutritionLookup> {
  const response = await request<ApiEnvelope<FoodNutritionLookup>>("/api/ai/food-nutrition", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })

  return response.data
}

/** AI draft used to pre-fill the new-exercise form; nothing is saved. */
export type ExerciseAIDraft =
  | {
      found: true
      name: string
      variationName: string
      activityType: ExerciseActivityType
      equipment: string
      movementPattern: MovementPattern
      muscleGroup: string
      primaryMuscles: MuscleSlug[]
      secondaryMuscles: MuscleSlug[]
      confidence: "high" | "medium" | "low"
      note: string
      /** A library exercise with the same name the coach can use instead. */
      existingExercise: { id: string; name: string } | null
    }
  | { found: false; note: string }

async function draftExerciseWithAI(accessToken: string, input: { query: string; locale?: "vi" | "en" }): Promise<ExerciseAIDraft> {
  const response = await request<ApiEnvelope<ExerciseAIDraft>>("/api/ai/exercise-draft", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })

  return response.data
}

export type NutritionWeek = {
  /** `targetCalories` is missing only from a backend that predates targets per day. */
  days: Array<{ date: string; calories: number; targetCalories?: number }>
  targetCalories: number
}

/** Calories per day for the Monday–Sunday week containing `date`. */
async function fetchNutritionWeek(accessToken: string, date: string): Promise<NutritionWeek> {
  const response = await request<ApiEnvelope<NutritionWeek>>(`/api/meals/week?date=${encodeURIComponent(date)}`, accessToken, { cache: "no-store" })
  return response.data
}

/** The insight already written for `date`, or null. Free — no AI call. */
async function fetchNutritionInsight(accessToken: string, date: string, locale: "vi" | "en"): Promise<NutritionInsight | null> {
  const response = await request<ApiEnvelope<NutritionInsight | null>>(`/api/ai/nutrition-insight?date=${encodeURIComponent(date)}&locale=${locale}`, accessToken, {
    cache: "no-store",
  })
  return response.data
}

async function createNutritionInsight(accessToken: string, input: { date: string; locale?: "vi" | "en" }): Promise<NutritionInsight> {
  const response = await request<ApiEnvelope<NutritionInsight>>("/api/ai/nutrition-insight", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })
  return response.data
}

/** The owner correcting a food they created; it goes back into review. */
async function updateCustomFood(accessToken: string, foodId: string, input: Parameters<typeof createCustomFood>[1]): Promise<NutritionFood> {
  const response = await request<ApiEnvelope<{ food: SerializedNutritionFood }>>(`/api/foods/${foodId}`, accessToken, {
    body: JSON.stringify(input),
    method: "PATCH",
  })

  return response.data.food
}

async function addMealItem(
  accessToken: string,
  input: {
    amountUnit: "g" | "ml" | "serving"
    amountValue: number
    date: string
    foodId: string
    mealType: Meal["type"]
  },
): Promise<Meal> {
  const response = await request<ApiEnvelope<{ meal: SerializedMeal }>>("/api/meals/items", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })

  return mapMeal(response.data.meal)
}

export async function consumePlannedMeals(accessToken: string, date: string, mealType?: Meal["type"]) {
  const response = await request<ApiEnvelope<{ date: string; meals: SerializedMeal[]; plannedMeals?: SerializedMeal[]; recentFoods?: SerializedNutritionFood[]; targets: NutritionTargets; totals: NutritionTotals }>>("/api/meals/plans/consume", accessToken, { method: "POST", body: JSON.stringify({ date, mealType }) })
  return mapNutritionDay(response.data)
}

type SerializedNutritionDay = Parameters<typeof mapNutritionDay>[0]

/** Saves the day type, steps or cardio of one day, and answers with the targets it now has. */
export async function saveDayTracking(accessToken: string, date: string, input: DayTrackingInput) {
  const response = await request<ApiEnvelope<{ dayType: DayType | null; targets: NutritionTargets; tracking: DayTracking }>>(
    `/api/meals/days/${date}`,
    accessToken,
    { method: "PUT", body: JSON.stringify(input) },
  )
  return response.data
}

export async function updateMealItemAmount(accessToken: string, itemId: string, amountValue: number) {
  const response = await request<ApiEnvelope<{ meal: SerializedMeal }>>(`/api/meals/items/${itemId}`, accessToken, {
    method: "PATCH",
    body: JSON.stringify({ amountValue }),
  })
  return mapMeal(response.data.meal)
}

export async function fetchCoachTraineeMealPlan(accessToken: string, traineeId: string, date: string) {
  const response = await request<ApiEnvelope<SerializedNutritionDay>>(
    `/api/coach/trainees/${traineeId}/meal-plans?date=${encodeURIComponent(date)}`,
    accessToken,
    { cache: "no-store" },
  )
  return mapNutritionDay(response.data)
}

export async function updateCoachTraineeMealItem(accessToken: string, traineeId: string, itemId: string, amountValue: number) {
  const response = await request<ApiEnvelope<{ meal: SerializedMeal }>>(`/api/coach/trainees/${traineeId}/meal-plans/items/${itemId}`, accessToken, {
    method: "PATCH",
    body: JSON.stringify({ amountValue }),
  })
  return mapMeal(response.data.meal)
}

export async function deleteCoachTraineeMealItem(accessToken: string, traineeId: string, itemId: string) {
  const response = await request<ApiEnvelope<{ meal: SerializedMeal }>>(`/api/coach/trainees/${traineeId}/meal-plans/items/${itemId}`, accessToken, {
    method: "DELETE",
  })
  return mapMeal(response.data.meal)
}

export async function reviewCoachTraineeMealPlan(accessToken: string, traineeId: string, input: { date: string; note?: string }) {
  const response = await request<ApiEnvelope<SerializedNutritionDay>>(`/api/coach/trainees/${traineeId}/meal-plans/review`, accessToken, {
    method: "POST",
    body: JSON.stringify(input),
  })
  return mapNutritionDay(response.data)
}

async function deleteMealItem(accessToken: string, itemId: string): Promise<Meal> {
  const response = await request<ApiEnvelope<{ meal: SerializedMeal }>>(`/api/meals/items/${itemId}`, accessToken, {
    method: "DELETE",
  })

  return mapMeal(response.data.meal)
}

type BodyMetricQueryOptions = {
  days?: number
  from?: string
  to?: string
}

function buildBodyMetricQuery(options: BodyMetricQueryOptions) {
  const searchParams = new URLSearchParams()
  if (Number.isFinite(options.days)) {
    searchParams.set("days", String(options.days))
  }
  if (options.from) {
    searchParams.set("from", options.from)
  }
  if (options.to) {
    searchParams.set("to", options.to)
  }

  return searchParams.size > 0 ? `?${searchParams.toString()}` : ""
}

async function fetchWeightEntries(
  accessToken: string,
  options: number | BodyMetricQueryOptions = 30,
): Promise<BodyMetricEntry[]> {
  const queryOptions = typeof options === "number" ? { days: options } : options
  const query = buildBodyMetricQuery(queryOptions)
  const response = await request<{ bodyMetrics: SerializedBodyMetricEntry[] }>(`/api/progress/weight${query}`, accessToken)
  return response.bodyMetrics.map(mapBodyMetricEntry)
}

async function createWeightEntry(
  accessToken: string,
  input: {
    note?: string
    recordedAt?: string
    weightKg: number
  },
) {
  const response = await request<{ bodyMetric: SerializedBodyMetricEntry }>("/api/progress/weight", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })

  return mapBodyMetricEntry(response.bodyMetric)
}

async function fetchProgressAnalytics(accessToken: string): Promise<ProgressAnalytics> {
  const response = await request<{ analytics: SerializedProgressAnalytics }>("/api/progress/analytics", accessToken)
  return mapProgressAnalytics(response.analytics)
}

async function fetchVolumeRecovery(
  accessToken: string,
  options?: { programId?: string | null; weekStart?: string },
): Promise<VolumeRecoveryData> {
  const searchParams = new URLSearchParams()
  if (options?.weekStart) searchParams.set("weekStart", options.weekStart)
  if (options?.programId) searchParams.set("programId", options.programId)
  const suffix = searchParams.size > 0 ? `?${searchParams.toString()}` : ""
  const response = await request<ApiEnvelope<VolumeRecoveryData>>(
    `/api/progress/volume-recovery${suffix}`,
    accessToken,
  )
  return response.data
}

async function fetchTrainingRecommendation(accessToken: string): Promise<TrainingRecommendation> {
  const response = await request<ApiEnvelope<TrainingRecommendation>>("/api/progress/training-recommendation", accessToken)
  return response.data
}

async function fetchRecoveryHistory(accessToken: string, days = 30): Promise<RecoveryHistory> {
  const response = await request<ApiEnvelope<RecoveryHistory>>(
    `/api/progress/recovery-history?days=${days}`,
    accessToken,
  )
  return response.data
}

async function setVolumeRecommendationStatus(
  accessToken: string,
  input: {
    /** The action the trainee was shown; the server answers 409 once it has changed. */
    action: VolumeRecoveryMuscle["recommendation"]["action"]
    muscleSlug: string
    programId?: string
    status: "accepted" | "applied" | "dismissed"
    weekStart?: string
  },
) {
  const response = await request<ApiEnvelope<{ muscleSlug: string | null; status: string; weekStart: string }>>(
    "/api/progress/volume-recommendation",
    accessToken,
    { body: JSON.stringify(input), method: "PUT" },
  )
  return response.data
}

async function saveVolumeLandmarks(
  accessToken: string,
  input: { mavMaxSets: number; mavMinSets: number; mevSets: number; mrvSets: number; muscleSlug: string },
) {
  const response = await request<ApiEnvelope<VolumeRecoveryMuscle["landmarks"] & { muscleSlug: string }>>(
    "/api/progress/volume-landmarks",
    accessToken,
    { body: JSON.stringify(input), method: "PUT" },
  )
  return response.data
}

async function resetVolumeLandmarks(accessToken: string, muscleSlug: string) {
  const response = await request<ApiEnvelope<VolumeRecoveryMuscle["landmarks"] & { muscleSlug: string }>>(
    "/api/progress/volume-landmarks",
    accessToken,
    { body: JSON.stringify({ muscleSlug }), method: "DELETE" },
  )
  return response.data
}

async function upsertRecoveryCheckIn(accessToken: string, input: RecoveryCheckInInput) {
  const response = await request<ApiEnvelope<RecoveryCheckIn>>(
    "/api/progress/recovery-check-in",
    accessToken,
    { body: JSON.stringify(input), method: "PUT" },
  )
  return response.data
}

async function fetchDashboardAnalytics(
  accessToken: string,
  startDate: Date,
  endDate: Date,
): Promise<DashboardAnalytics> {
  const searchParams = new URLSearchParams({
    endDate: endDate.toISOString().slice(0, 10),
    startDate: startDate.toISOString().slice(0, 10),
  })
  const response = await request<{ data: DashboardAnalytics }>(`/api/progress/dashboard?${searchParams.toString()}`, accessToken)
  return response.data
}


async function fetchProgressCalendar(
  accessToken: string,
  year: number,
  month: number,
  options?: { summaryOnly?: boolean },
): Promise<ProgressCalendar> {
  const searchParams = new URLSearchParams({
    month: String(month),
    year: String(year),
  })
  if (options?.summaryOnly) {
    searchParams.set("summaryOnly", "true")
  }

  return request<ProgressCalendar>(
    `/api/progress/calendar?${searchParams.toString()}`,
    accessToken,
    { cache: "no-store" },
  )
}

async function fetchProgressYearView(accessToken: string, year: number): Promise<ProgressYearView> {
  return request<ProgressYearView>(
    `/api/progress/year-view?year=${year}`,
    accessToken,
    { cache: "no-store" },
  )
}

async function fetchWorkoutLogDetail(accessToken: string, logId: string): Promise<WorkoutLog> {
  const response = await request<{ log: SerializedWorkoutLog }>(
    `/api/progress/workout-log/${logId}`,
    accessToken,
    { cache: "no-store" },
  )
  return mapWorkoutLog(response.log)
}

export async function fetchExercisePool(accessToken: string, traineeId?: string): Promise<ExercisePool> {
  const query = traineeId ? `?${new URLSearchParams({ traineeId })}` : ""
  const response = await request<ApiEnvelope<ExercisePool>>(`/api/exercise-pool${query}`, accessToken, { cache: "no-store" })
  return response.data
}

export async function fetchVariationProfile(accessToken: string, variationId: string): Promise<VariationPerformanceProfile> {
  const response = await request<ApiEnvelope<VariationPerformanceProfile>>(
    `/api/exercise-pool/${encodeURIComponent(variationId)}`,
    accessToken,
    { cache: "no-store" },
  )
  return response.data
}

export async function fetchVariationHistory(
  accessToken: string,
  variationId: string,
  page: VariationHistoryPage = DEFAULT_VARIATION_HISTORY_PAGE,
): Promise<VariationHistory> {
  const params = new URLSearchParams({ limit: String(page.limit), offset: String(page.offset) })
  const response = await request<ApiEnvelope<VariationHistory>>(
    `/api/exercise-pool/${encodeURIComponent(variationId)}/history?${params}`,
    accessToken,
    { cache: "no-store" },
  )
  return response.data
}

async function fetchWorkouts(accessToken: string): Promise<WorkoutCollection> {
  const response = await request<{
    activeSessions?: SerializedActiveWorkoutSession[]
    archivedPrograms?: Array<{
      archivedAt: string
      duration: number
      id: string
      name: string
    }>
    historyLogs: SerializedWorkoutLog[]
    programs: Array<{
      assignedAt: string
      duration: number
      id: string
      isPersonal?: boolean
      isStandaloneRoutine?: boolean
      name: string
      startDate?: string
    }>
    recentLogs: SerializedWorkoutLog[]
    schedule: Record<number, SerializedWorkout | null>
    scheduleEntries?: SerializedWorkoutScheduleEntry[]
    todayWorkout: SerializedWorkout | null
    weekLogs: SerializedWorkoutLog[]
    weekStats: {
      activeDaysThisWeek: number
      todayVolume: number
      workoutsThisWeek: number
    }
    workouts: SerializedWorkout[]
  }>("/api/workouts", accessToken, { cache: "no-store" })

  return {
    activeSessions: response.activeSessions ?? [],
    archivedPrograms: (response.archivedPrograms ?? []).map((p) => ({ ...p, archivedAt: new Date(p.archivedAt) })),
    historyLogs: (response.historyLogs ?? []).map(mapWorkoutLog),
    programs: (response.programs ?? []).map((p) => ({ ...p, assignedAt: new Date(p.assignedAt) })),
    recentLogs: response.recentLogs.map(mapWorkoutLog),
    schedule: Object.fromEntries(
      Object.entries(response.schedule).map(([day, workout]) => [Number(day), workout ? mapWorkout(workout) : null]),
    ) as Record<number, Workout | null>,
    scheduleEntries: (response.scheduleEntries ?? []).map(mapWorkoutScheduleEntry),
    todayWorkout: response.todayWorkout ? mapWorkout(response.todayWorkout) : null,
    weekLogs: (response.weekLogs ?? []).map(mapWorkoutLog),
    weekStats: response.weekStats ?? { activeDaysThisWeek: 0, todayVolume: 0, workoutsThisWeek: 0 },
    workouts: response.workouts.map(mapWorkout),
  }
}

async function fetchWorkoutLogsForExport(
  accessToken: string,
  options: { from: string; programId?: string; to: string },
): Promise<WorkoutLog[]> {
  const params = new URLSearchParams({ from: options.from, to: options.to })
  if (options.programId) params.set("programId", options.programId)
  const response = await request<{ data: SerializedWorkoutLog[] }>(
    `/api/workouts/logs?${params.toString()}`,
    accessToken,
    { cache: "no-store" },
  )
  return response.data.map(mapWorkoutLog)
}

async function exportWorkoutLogsToGoogleSheets(
  accessToken: string,
  options: { from: string; label?: string; programId?: string; to: string },
) {
  const response = await request<{ data: SheetsExportResult }>(
    "/api/workouts/logs/export/google-sheets",
    accessToken,
    {
      body: JSON.stringify(options),
      method: "POST",
    },
  )

  return response.data
}

async function fetchWorkoutDetail(accessToken: string, workoutId: string) {
  const response = await request<{ workout: SerializedWorkout }>(`/api/workouts/${workoutId}`, accessToken)
  return mapWorkout(response.workout)
}

/** Copies a day out of an assigned program into the trainee's own routines. */
async function duplicateWorkoutToRoutine(accessToken: string, workoutId: string) {
  const response = await request<{ workout: SerializedWorkout }>(
    `/api/workouts/${workoutId}/duplicate-to-routine`,
    accessToken,
    { method: "POST" },
  )
  return mapWorkout(response.workout)
}

async function fetchActiveWorkoutSessions(accessToken: string): Promise<ActiveWorkoutSession[]> {
  const response = await request<ApiEnvelope<SerializedActiveWorkoutSession[]>>(
    "/api/workouts/session-drafts/active",
    accessToken,
    { cache: "no-store" },
  )
  return response.data
}

async function fetchWorkoutSessionDraft(accessToken: string, workoutId: string): Promise<SerializedWorkoutSessionDraft | null> {
  const response = await request<ApiEnvelope<SerializedWorkoutSessionDraft | null>>(
    `/api/workouts/${workoutId}/session-draft`,
    accessToken,
    { cache: "no-store" },
  )
  return response.data
}

async function upsertWorkoutSessionDraft(
  accessToken: string,
  workoutId: string,
  input: WorkoutSessionDraftInput,
): Promise<SerializedWorkoutSessionDraft> {
  const response = await request<ApiEnvelope<SerializedWorkoutSessionDraft>>(
    `/api/workouts/${workoutId}/session-draft`,
    accessToken,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  )
  return response.data
}

async function deleteWorkoutSessionDraft(accessToken: string, workoutId: string) {
  await request<ApiEnvelope<{ deleted: boolean; workoutId: string }>>(
    `/api/workouts/${workoutId}/session-draft`,
    accessToken,
    { method: "DELETE" },
  )
}

async function createWorkout(accessToken: string, input: CreateWorkoutInput) {
  const response = await request<{ workout: SerializedWorkout }>("/api/workouts", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })

  return mapWorkout(response.workout)
}

async function updateWorkout(accessToken: string, workoutId: string, input: CreateWorkoutInput) {
  const response = await request<{ workout: SerializedWorkout }>(`/api/workouts/${workoutId}`, accessToken, {
    body: JSON.stringify(input),
    method: "PATCH",
  })

  return mapWorkout(response.workout)
}

async function deleteWorkout(accessToken: string, workoutId: string) {
  await request<{ deleted: boolean; id: string }>(`/api/workouts/${workoutId}`, accessToken, {
    method: "DELETE",
  })
}

async function addWorkoutToProgram(
  accessToken: string,
  programId: string,
  input: CreateWorkoutInput & { weekIndex: number },
) {
  const response = await request<{ workout: SerializedWorkout }>(
    `/api/workouts/programs/${programId}/workouts`,
    accessToken,
    { body: JSON.stringify(input), method: "POST" },
  )

  return mapWorkout(response.workout)
}

async function copyProgramWeek(accessToken: string, programId: string, fromWeekIndex: number) {
  const response = await request<{ result: { copiedTo: number[]; fromWeekIndex: number; sessionCount: number } }>(
    `/api/workouts/programs/${programId}/copy-week`,
    accessToken,
    { body: JSON.stringify({ fromWeekIndex }), method: "POST" },
  )

  return response.result
}

async function updateTraineeProgram(
  accessToken: string,
  programId: string,
  input: { description?: string | null; name?: string; startDate?: string | null },
) {
  const response = await request<{ program: SerializedCoachProgram }>(
    `/api/workouts/programs/${programId}`,
    accessToken,
    { body: JSON.stringify(input), method: "PATCH" },
  )

  return mapCoachProgram(response.program)
}

async function archiveTraineeProgram(accessToken: string, programId: string) {
  const response = await request<{ program: SerializedCoachProgram }>(
    `/api/workouts/programs/${programId}/archive`,
    accessToken,
    { method: "POST" },
  )

  return mapCoachProgram(response.program)
}

async function restoreTraineeProgram(accessToken: string, programId: string) {
  const response = await request<{ program: SerializedCoachProgram }>(
    `/api/workouts/programs/${programId}/restore`,
    accessToken,
    { method: "POST" },
  )

  return mapCoachProgram(response.program)
}

async function deleteTraineeProgram(accessToken: string, programId: string) {
  return request<{ deleted: boolean; id: string }>(`/api/workouts/programs/${programId}`, accessToken, {
    method: "DELETE",
  })
}

async function createWorkoutLog(accessToken: string, workoutId: string, input: WorkoutLogInput) {
  const response = await request<{ log: SerializedWorkoutLog }>(`/api/workouts/${workoutId}/logs`, accessToken, {
    body: JSON.stringify({
      ...input,
      exercises: input.exercises.map((exercise) => ({
        ...exercise,
        // `previousPerformance` is display-only history and `intensityTag` is the
        // coach's, re-read from the plan server-side — neither belongs in a log.
        sets: exercise.sets.map(({ intensityTag, previousPerformance, ...set }) => set),
      })),
    }),
    method: "POST",
  })

  return mapWorkoutLog(response.log)
}

async function deleteWorkoutLog(accessToken: string, workoutId: string, logId: string) {
  await request<{ deleted: boolean; id: string }>(`/api/workouts/${workoutId}/logs/${logId}`, accessToken, {
    method: "DELETE",
  })
}

async function fetchExercises(
  accessToken: string,
  options?: {
    activityType?: ExerciseActivityType
    equipment?: string
    muscle?: MuscleSlug
    muscleGroup?: string
    search?: string
  },
): Promise<ExerciseVariationOption[]> {
  const response = await request<{ exercises: SerializedExerciseVariationOption[] }>(
    `/api/exercises${buildExerciseQuery(options)}`,
    accessToken,
    // Revalidate the browser's copy: an unchanged catalogue comes back as a 304.
    {
      cache: "no-cache",
    },
  )

  if (response.exercises.length > 0) {
    return response.exercises
  }

  const libraryExercises = await fetchExerciseLibrary(accessToken, options)
  return flattenExerciseLibraryToVariationOptions(libraryExercises)
}

async function fetchExerciseLibrary(
  accessToken: string,
  options?: {
    activityType?: ExerciseActivityType
    equipment?: string
    muscle?: MuscleSlug
    muscleGroup?: string
    search?: string
  },
): Promise<ExerciseLibraryExercise[]> {
  const response = await request<{ exercises: SerializedExerciseLibraryExercise[] }>(
    `/api/exercises/library${buildExerciseQuery(options)}`,
    accessToken,
    // Revalidate the browser's copy: an unchanged catalogue comes back as a 304.
    {
      cache: "no-cache",
    },
  )
  return response.exercises.map(mapExerciseLibraryExercise)
}

async function fetchCoachPrograms(
  accessToken: string,
  options?: { includeArchived?: boolean; includePersonalized?: boolean },
): Promise<CoachProgram[]> {
  const params = new URLSearchParams()
  if (options?.includeArchived) params.set("includeArchived", "1")
  if (options?.includePersonalized) params.set("includePersonalized", "1")
  const query = params.toString() ? `?${params.toString()}` : ""
  const response = await request<{ programs: SerializedCoachProgram[] }>(
    `/api/coach/programs${query}`,
    accessToken,
  )
  return response.programs.map(mapCoachProgram)
}

async function fetchCoachNavCounts(accessToken: string): Promise<{ programs: number; trainees: number }> {
  return request<{ programs: number; trainees: number }>("/api/coach/nav-counts", accessToken)
}

async function createCoachProgram(accessToken: string, input: CreateCoachProgramInput) {
  const response = await request<{ program: SerializedCoachProgram }>("/api/coach/programs", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })

  return mapCoachProgram(response.program)
}

async function fetchCoachProgram(accessToken: string, programId: string): Promise<CoachProgram> {
  const response = await request<{ program: SerializedCoachProgram }>(`/api/coach/programs/${programId}`, accessToken)
  return mapCoachProgram(response.program)
}

async function fetchTraineeProgram(accessToken: string, programId: string): Promise<CoachProgram> {
  const response = await request<{ program: SerializedCoachProgram }>(`/api/workouts/programs/${programId}`, accessToken)
  return mapCoachProgram(response.program)
}

async function fetchProgramTemplates(accessToken: string): Promise<ProgramTemplate[]> {
  const response = await request<ApiEnvelope<Array<SerializedCoachProgram & { adoptedProgramId: string | null }>>>(
    "/api/workouts/templates",
    accessToken,
  )

  return response.data.map((template) => ({
    ...mapCoachProgram(template),
    adoptedProgramId: template.adoptedProgramId,
  }))
}

/** Clones a template into a program of the trainee's own; resolves to that copy. */
async function adoptProgramTemplate(accessToken: string, templateId: string): Promise<CoachProgram> {
  const response = await request<ApiEnvelope<SerializedCoachProgram>>(
    `/api/workouts/templates/${templateId}/adopt`,
    accessToken,
    { method: "POST" },
  )

  return mapCoachProgram(response.data)
}

async function updateCoachProgram(accessToken: string, programId: string, input: CreateCoachProgramInput) {
  const response = await request<{ program: SerializedCoachProgram }>(`/api/coach/programs/${programId}`, accessToken, {
    body: JSON.stringify(input),
    method: "PATCH",
  })

  return mapCoachProgram(response.program)
}

async function deleteCoachProgram(accessToken: string, programId: string) {
  await request<{ deleted: boolean; id: string }>(`/api/coach/programs/${programId}`, accessToken, {
    method: "DELETE",
  })
}

async function archiveCoachProgram(accessToken: string, programId: string): Promise<CoachProgram> {
  const response = await request<{ program: SerializedCoachProgram }>(
    `/api/coach/programs/${programId}/archive`,
    accessToken,
    { method: "POST" },
  )
  return mapCoachProgram(response.program)
}

async function restoreCoachProgram(accessToken: string, programId: string): Promise<CoachProgram> {
  const response = await request<{ program: SerializedCoachProgram }>(
    `/api/coach/programs/${programId}/restore`,
    accessToken,
    { method: "POST" },
  )
  return mapCoachProgram(response.program)
}

async function unlinkGoogleSheetFromCoachProgram(accessToken: string, programId: string): Promise<CoachProgram> {
  const response = await request<{ program: SerializedCoachProgram }>(
    `/api/coach/programs/${programId}/unlink-google-sheet`,
    accessToken,
    { method: "POST" },
  )
  return mapCoachProgram(response.program)
}

async function fetchCoachTrainees(accessToken: string, options?: { phone?: string }): Promise<CoachTrainee[]> {
  const searchParams = new URLSearchParams()

  if (options?.phone?.trim()) {
    searchParams.set("phone", options.phone.trim())
  }

  const query = searchParams.size > 0 ? `?${searchParams.toString()}` : ""
  const response = await request<{ trainees: SerializedCoachTrainee[] }>(`/api/coach/trainees${query}`, accessToken)
  return response.trainees.map(mapCoachTrainee)
}

async function fetchCoachTraineeDetail(accessToken: string, traineeId: string): Promise<CoachTraineeDetail> {
  const response = await request<{
    // about, notes, overview and recovery are strings and numbers only, so they need no date revival.
    about?: CoachTraineeDetail["about"]
    bodyMetrics: SerializedBodyMetricEntry[]
    checkIns: SerializedCoachCheckIn[]
    notes?: CoachNote[]
    nutritionSummary?: SerializedCoachNutritionSummary
    overview: CoachTraineeOverview
    programs: SerializedCoachProgram[]
    progressSummary: SerializedCoachProgressSummary
    recentLogs: SerializedWorkoutLog[]
    recovery?: CoachTraineeRecovery | null
    trainee: SerializedCoachTrainee
  }>(`/api/coach/trainees/${traineeId}`, accessToken)

  return {
    about: response.about ?? { birthDate: null, targetWeightKg: null },
    bodyMetrics: response.bodyMetrics.map(mapBodyMetricEntry),
    checkIns: response.checkIns.map(mapCoachCheckIn),
    notes: response.notes ?? [],
    nutritionSummary: response.nutritionSummary ? mapCoachNutritionSummary(response.nutritionSummary) : undefined,
    overview: response.overview,
    programs: response.programs.map(mapCoachProgram),
    progressSummary: mapCoachProgressSummary(response.progressSummary),
    recentLogs: response.recentLogs.map(mapWorkoutLog),
    recovery: response.recovery ?? null,
    trainee: mapCoachTrainee(response.trainee),
  }
}

async function createCoachNote(accessToken: string, traineeId: string, body: string) {
  return (await request<ApiEnvelope<{ note: CoachNote }>>(`/api/coach/trainees/${traineeId}/notes`, accessToken, {
    body: JSON.stringify({ body }),
    method: "POST",
  })).data.note
}

async function updateCoachNote(accessToken: string, traineeId: string, noteId: string, body: string) {
  return (await request<ApiEnvelope<{ note: CoachNote }>>(`/api/coach/trainees/${traineeId}/notes/${noteId}`, accessToken, {
    body: JSON.stringify({ body }),
    method: "PATCH",
  })).data.note
}

async function deleteCoachNote(accessToken: string, traineeId: string, noteId: string) {
  await request<ApiEnvelope<{ deleted: boolean }>>(`/api/coach/trainees/${traineeId}/notes/${noteId}`, accessToken, { method: "DELETE" })
}

async function fetchCoachDashboard(accessToken: string): Promise<CoachDashboardData> {
  const response = await request<{
    activityByDay: SerializedCoachDashboardActivityPoint[]
    atRiskTrainees: SerializedCoachTrainee[]
    pendingRequests: SerializedCoachRequest[]
    recentWorkoutLogs: SerializedCoachDashboardRecentWorkoutLog[]
    summary: SerializedCoachDashboardSummary
    trainees: SerializedCoachTrainee[]
  }>("/api/coach/dashboard", accessToken)

  return {
    activityByDay: (response.activityByDay ?? []).map(mapCoachDashboardActivityPoint),
    atRiskTrainees: (response.atRiskTrainees ?? []).map(mapCoachTrainee),
    pendingRequests: (response.pendingRequests ?? []).map((requestItem) => ({
      coachId: requestItem.coachId,
      createdAt: new Date(requestItem.createdAt),
      id: requestItem.id,
      initiatedBy: requestItem.initiatedBy ?? "trainee",
      status: requestItem.status,
      trainee: mapAssignedTrainee(requestItem.trainee),
      traineeId: requestItem.traineeId,
    })),
    recentWorkoutLogs: (response.recentWorkoutLogs ?? []).map(mapCoachDashboardRecentWorkoutLog),
    summary: mapCoachDashboardSummary(response.summary),
    trainees: (response.trainees ?? []).map(mapCoachTrainee),
  }
}

async function fetchDiscoverableCoaches(accessToken: string): Promise<DiscoverableCoach[]> {
  const response = await request<{ coaches: SerializedDiscoverableCoach[] }>("/api/coach/discover", accessToken)
  return response.coaches.map(mapDiscoverableCoach)
}

async function createCoachRequest(accessToken: string, coachId: string) {
  const response = await request<SerializedCoachRequestCreate>("/api/coach/requests", accessToken, {
    body: JSON.stringify({
      coachId,
    }),
    method: "POST",
  })

  return {
    coachId: response.request.coachId,
    createdAt: new Date(response.request.createdAt),
    id: response.request.id,
    status: response.request.requestStatus,
    traineeId: response.request.traineeId,
  }
}

async function inviteTrainee(accessToken: string, identifier: string) {
  const response = await request<{ request: SerializedCoachRequest }>("/api/coach/trainee-invites", accessToken, {
    body: JSON.stringify({ identifier }),
    method: "POST",
  })

  return {
    coachId: response.request.coachId,
    createdAt: new Date(response.request.createdAt),
    id: response.request.id,
    status: response.request.status,
    trainee: response.request.trainee,
    traineeId: response.request.traineeId,
  }
}

async function updateCoachRequestStatus(
  accessToken: string,
  requestId: string,
  status: "approved" | "rejected",
) {
  const response = await request<{ request: SerializedCoachRequest }>(`/api/coach/requests/${requestId}`, accessToken, {
    body: JSON.stringify({
      status,
    }),
    method: "PATCH",
  })

  return {
    coachId: response.request.coachId,
    createdAt: new Date(response.request.createdAt),
    id: response.request.id,
    status: response.request.status,
    trainee: response.request.trainee,
    traineeId: response.request.traineeId,
  }
}

/** Coaches' invitations waiting on the signed-in trainee. */
async function fetchCoachInvites(accessToken: string): Promise<CoachInvite[]> {
  const response = await request<ApiEnvelope<{ invites: SerializedCoachInvite[] }>>("/api/coach/invites", accessToken)
  return response.data.invites.map((invite) => ({ ...invite, createdAt: new Date(invite.createdAt) }))
}

/** The trainee accepts or declines a coach's invitation. */
async function respondToCoachInvite(accessToken: string, requestId: string, status: "approved" | "rejected") {
  const response = await request<ApiEnvelope<{ invite: { coachId: string; id: string; status: "approved" | "rejected" } }>>(
    `/api/coach/invites/${requestId}`,
    accessToken,
    { body: JSON.stringify({ status }), method: "PATCH" },
  )
  return response.data.invite
}

/** Whoever opened a pending request (a trainee's request or a coach's invitation) withdraws it. */
async function cancelCoachRequest(accessToken: string, requestId: string) {
  const response = await request<ApiEnvelope<{ cancelled: boolean; id: string }>>(`/api/coach/requests/${requestId}`, accessToken, {
    method: "DELETE",
  })
  return response.data
}

async function assignCoachProgram(accessToken: string, programId: string, traineeId: string) {
  return request<{ assigned: boolean; programId: string; traineeId: string }>(
    `/api/coach/programs/${programId}/assignments`,
    accessToken,
    {
      body: JSON.stringify({
        traineeId,
      }),
      method: "POST",
    },
  )
}

async function adjustCoachProgram(
  accessToken: string,
  programId: string,
  traineeId: string,
  input: CreateCoachProgramInput,
) {
  const response = await request<{ program: SerializedCoachProgram }>(
    `/api/coach/programs/${programId}/adjustments`,
    accessToken,
    {
      body: JSON.stringify({
        ...input,
        traineeId,
      }),
      method: "POST",
    },
  )

  return mapCoachProgram(response.program)
}

async function approveTraineeExerciseSwap(accessToken: string, notificationId: string) {
  return request<{
    approved: boolean
    alreadyApproved: boolean
    notificationId: string
    originalProgramId?: string
    updatedExerciseCount: number
  }>(`/api/coach/notifications/${notificationId}/approve-exercise-swap`, accessToken, {
    method: "POST",
  })
}

async function unassignCoachProgram(accessToken: string, programId: string, traineeId: string) {
  return request<{ deleted: boolean; programId: string; traineeId: string }>(
    `/api/coach/programs/${programId}/assignments/${traineeId}`,
    accessToken,
    {
      method: "DELETE",
    },
  )
}

async function createCoachBodyMetric(
  accessToken: string,
  traineeId: string,
  input: {
    armCm?: number
    bodyFatPct?: number
    chestCm?: number
    hipsCm?: number
    note?: string
    recordedAt?: string
    thighCm?: number
    waistCm?: number
    weightKg?: number
  },
) {
  const response = await request<{ bodyMetric: SerializedBodyMetricEntry }>(
    `/api/coach/trainees/${traineeId}/body-metrics`,
    accessToken,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  )

  return mapBodyMetricEntry(response.bodyMetric)
}

async function fetchCoachBodyMetrics(
  accessToken: string,
  traineeId: string,
  options: BodyMetricQueryOptions = {},
): Promise<BodyMetricEntry[]> {
  const query = buildBodyMetricQuery(options)
  const response = await request<{ bodyMetrics: SerializedBodyMetricEntry[] }>(
    `/api/coach/trainees/${traineeId}/body-metrics${query}`,
    accessToken,
  )

  return response.bodyMetrics.map(mapBodyMetricEntry)
}

async function createCoachCheckIn(
  accessToken: string,
  traineeId: string,
  input: {
    adherenceScore?: number
    checkInDate?: string
    energyScore?: number
    feedback: string
    moodScore?: number
    nextFocus?: string
    recoveryScore?: number
    summary?: string
  },
) {
  const response = await request<{ checkIn: SerializedCoachCheckIn }>(
    `/api/coach/trainees/${traineeId}/check-ins`,
    accessToken,
    {
      body: JSON.stringify(input),
      method: "POST",
    },
  )

  return mapCoachCheckIn(response.checkIn)
}

async function fetchCoachWorkoutLogs(
  accessToken: string,
  traineeId: string,
  options?: { cursor?: string; from?: string; limit?: number; programId?: string; to?: string; weekStart?: string },
): Promise<CoachWorkoutLogPage> {
  const searchParams = new URLSearchParams()

  if (options?.cursor) {
    searchParams.set("cursor", options.cursor)
  }

  if (typeof options?.limit === "number" && Number.isFinite(options.limit)) {
    searchParams.set("limit", String(options.limit))
  }

  if (options?.weekStart) {
    searchParams.set("weekStart", options.weekStart)
  }

  if (options?.from) {
    searchParams.set("from", options.from)
  }

  if (options?.programId) {
    searchParams.set("programId", options.programId)
  }

  if (options?.to) {
    searchParams.set("to", options.to)
  }

  const query = searchParams.size > 0 ? `?${searchParams.toString()}` : ""
  const response = await request<{ logs: SerializedWorkoutLog[]; nextCursor?: string }>(
    `/api/coach/trainees/${traineeId}/workout-logs${query}`,
    accessToken,
    { next: { revalidate: 10 } },
  )

  return {
    logs: (response.logs ?? []).map(mapWorkoutLog),
    nextCursor: response.nextCursor,
  }
}

async function exportCoachWorkoutLogsToGoogleSheets(
  accessToken: string,
  traineeId: string,
  options?: { from?: string; label?: string; programId?: string; to?: string; weekStart?: string },
) {
  const response = await request<{ data: SheetsExportResult }>(
    `/api/coach/trainees/${traineeId}/workout-logs/export/google-sheets`,
    accessToken,
    {
      body: JSON.stringify(options ?? {}),
      method: "POST",
    },
  )

  return response.data
}

async function createCoachWorkoutLogComment(accessToken: string, workoutLogId: string, content: string) {
  const response = await request<{ comment: SerializedWorkoutLogComment }>(
    `/api/coach/workout-logs/${workoutLogId}/comments`,
    accessToken,
    {
      body: JSON.stringify({ content }),
      method: "POST",
    },
  )

  return {
    authorAvatar: response.comment.authorAvatar,
    authorId: response.comment.authorId,
    authorName: response.comment.authorName,
    content: response.comment.content,
    createdAt: new Date(response.comment.createdAt),
    id: response.comment.id,
    updatedAt: new Date(response.comment.updatedAt),
  }
}

async function updateCoachWorkoutLogComment(accessToken: string, commentId: string, content: string) {
  const response = await request<{ comment: SerializedWorkoutLogComment }>(
    `/api/coach/workout-log-comments/${commentId}`,
    accessToken,
    {
      body: JSON.stringify({ content }),
      method: "PATCH",
    },
  )

  return {
    authorAvatar: response.comment.authorAvatar,
    authorId: response.comment.authorId,
    authorName: response.comment.authorName,
    content: response.comment.content,
    createdAt: new Date(response.comment.createdAt),
    id: response.comment.id,
    updatedAt: new Date(response.comment.updatedAt),
  }
}

async function deleteCoachWorkoutLogComment(accessToken: string, commentId: string) {
  return request<{ deleted: boolean; id: string }>(`/api/coach/workout-log-comments/${commentId}`, accessToken, {
    method: "DELETE",
  })
}

async function fetchCoachExercises(accessToken: string, search?: string): Promise<CoachExercise[]> {
  const response = await request<{ exercises: SerializedCoachExercise[] }>(
    `/api/coach/exercises${buildSearchQuery(search)}`,
    accessToken,
    {
      cache: "no-store",
    },
  )

  return (response.exercises ?? []).map(mapCoachExercise)
}

async function createCoachExerciseRequest(accessToken: string, input: CoachExerciseInput) {
  const response = await request<{ exercise: SerializedCoachExercise }>("/api/coach/exercises", accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })

  return mapCoachExercise(response.exercise)
}

async function updateCoachExerciseRequest(accessToken: string, exerciseId: string, input: CoachExerciseInput) {
  const response = await request<{ exercise: SerializedCoachExercise }>(
    `/api/coach/exercises/${exerciseId}`,
    accessToken,
    {
      body: JSON.stringify(input),
      method: "PATCH",
    },
  )

  return mapCoachExercise(response.exercise)
}

/** The coach offers one of their own exercises to the shared library. */
async function requestCoachExerciseShareRequest(accessToken: string, exerciseId: string) {
  const response = await request<ApiEnvelope<{ exercise: SerializedCoachExercise }>>(
    `/api/coach/exercises/${exerciseId}/share`,
    accessToken,
    { method: "POST" },
  )
  return mapCoachExercise(response.data.exercise)
}

/** An Excel import: lands in the coach's own library now, and waits for an admin to share it. */
async function importCoachExercisesRequest(accessToken: string, rows: CoachExerciseImportRow[]) {
  const response = await request<ApiEnvelope<{ createdCount: number; skippedCount: number }>>(
    "/api/coach/exercises/import",
    accessToken,
    { body: JSON.stringify({ rows }), method: "POST" },
  )
  return response.data
}

/**
 * A coach exercise as the exercise pickers list it, so one created from a
 * picker can be picked straight away.
 */
function coachExerciseToVariationOption(exercise: CoachExercise): ExerciseVariationOption | null {
  if (!exercise.variationId) return null
  const isDefault = exercise.variationName.trim().toLowerCase() === "default"
  return {
    activityType: exercise.activityType,
    canManage: exercise.canManage,
    createdById: exercise.createdById,
    displayName: isDefault ? exercise.name : `${exercise.name} (${exercise.variationName})`,
    equipment: exercise.equipment,
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    id: exercise.variationId,
    isDefault,
    media: exercise.media,
    movementPattern: exercise.movementPattern,
    muscleGroup: exercise.muscleGroup,
    name: isDefault ? exercise.name : `${exercise.name} (${exercise.variationName})`,
    primaryMuscles: exercise.primaryMuscles,
    secondaryMuscles: exercise.secondaryMuscles,
    sortOrder: 0,
    source: exercise.source,
    variationName: exercise.variationName,
  }
}

async function deleteCoachExerciseRequest(accessToken: string, exerciseId: string) {
  return request<{ deleted: boolean; id: string }>(`/api/coach/exercises/${exerciseId}`, accessToken, {
    method: "DELETE",
  })
}

async function fetchCoachExerciseImportRequests(accessToken: string): Promise<CoachExerciseImportRequest[]> {
  const response = await request<{ requests: SerializedCoachExerciseImportRequest[] }>(
    "/api/coach/exercise-import-requests",
    accessToken,
    {
      cache: "no-store",
    },
  )

  return response.requests.map(mapCoachExerciseImportRequest)
}

async function fetchNotifications(accessToken: string, limit = 20): Promise<NotificationList> {
  let response: { notifications: SerializedNotification[]; unreadCount: number }

  try {
    response = (await request<ApiEnvelope<{ notifications: SerializedNotification[]; unreadCount: number }>>(
      `/api/notifications?limit=${encodeURIComponent(String(limit))}`,
      accessToken,
      { cache: "no-store" },
    )).data
  } catch (error) {
    // Older backend deployments may not expose notifications yet.
    if (error instanceof ApiError && error.status === 404) {
      return {
        notifications: [],
        unreadCount: 0,
      }
    }

    throw error
  }

  return {
    notifications: (response.notifications ?? []).map(mapNotification),
    unreadCount: response.unreadCount ?? 0,
  }
}

async function markNotificationRead(accessToken: string, notificationId: string) {
  const response = await request<ApiEnvelope<{ notification: SerializedNotification }>>(
    `/api/notifications/${notificationId}/read`,
    accessToken,
    {
      method: "PATCH",
    },
  )

  return mapNotification(response.data.notification)
}

async function markAllNotificationsRead(accessToken: string) {
  const response = await request<ApiEnvelope<{ updatedCount: number }>>("/api/notifications/read-all", accessToken, {
    method: "POST",
  })
  return response.data
}

async function clearNotifications(accessToken: string) {
  const response = await request<ApiEnvelope<{ deletedCount: number }>>("/api/notifications", accessToken, {
    method: "DELETE",
  })
  return response.data
}

async function fetchPushConfig(): Promise<{ enabled: boolean; publicKey: string | null }> {
  const response = await request<ApiEnvelope<{ enabled: boolean; publicKey: string | null }>>(
    "/api/notifications/push/config",
    "",
  )
  return response.data
}

async function savePushSubscription(accessToken: string, subscription: PushSubscriptionJSON, locale: "en" | "vi") {
  const response = await request<ApiEnvelope<{ endpoint: string; id: string }>>(
    "/api/notifications/push/subscriptions",
    accessToken,
    {
      body: JSON.stringify({ ...subscription, locale }),
      method: "POST",
    },
  )
  return response.data
}

async function deletePushSubscription(accessToken: string, endpoint: string) {
  const response = await request<ApiEnvelope<{ revoked: boolean }>>(
    "/api/notifications/push/subscriptions",
    accessToken,
    {
      body: JSON.stringify({ endpoint }),
      method: "DELETE",
    },
  )
  return response.data
}

async function fetchNotificationPreferences(accessToken: string) {
  const response = await request<ApiEnvelope<NotificationPreferences>>(
    "/api/notifications/preferences",
    accessToken,
    { cache: "no-store" },
  )
  return response.data
}

async function updateNotificationPreferences(accessToken: string, input: NotificationPreferencesInput) {
  const response = await request<ApiEnvelope<NotificationPreferences>>(
    "/api/notifications/preferences",
    accessToken,
    {
      body: JSON.stringify(input),
      method: "PUT",
    },
  )
  return response.data
}

async function sendTestPush(accessToken: string) {
  const response = await request<ApiEnvelope<{ failed: number; sent: number }>>(
    "/api/notifications/push/test",
    accessToken,
    { method: "POST" },
  )
  return response.data
}

// ---------------------------------------------------------------------------
// AI Generation
// ---------------------------------------------------------------------------

type AIProgramGenerationInput = {
  goal: string
  experienceLevel: string
  daysPerWeek: number
  sessionDuration: number
  availableEquipment: string
  focusAreas?: string[]
  injuries?: string
  durationWeeks: number
}

type AIProgramGenerationResult = {
  generationId: string
  program: {
    name: string
    description: string
    difficulty: string
    duration: number
    workoutsPerWeek: number
    workouts: Array<{
      name: string
      kind: string
      weekIndex: number
      scheduledDay: number
      duration: number
      exercises: Array<{
        variationId: string
        sets: number
        reps: number
        repsMin?: number
        rir?: number
        restTime?: number
        weight?: number
      }>
    }>
  }
}

async function rejectTraineeExerciseSwap(accessToken: string, notificationId: string) {
  return request<{
    rejected: boolean
    alreadyRejected: boolean
    notificationId: string
  }>(`/api/coach/notifications/${notificationId}/reject-exercise-swap`, accessToken, {
    method: "POST",
  })
}

async function generateAIProgram(accessToken: string, input: AIProgramGenerationInput) {
  const response = await request<ApiEnvelope<AIProgramGenerationResult>>("/api/ai/generate-program", accessToken, {
    method: "POST",
    body: JSON.stringify(input),
  })

  return response.data
}

async function generateCoachTraineeAIProgram(accessToken: string, traineeId: string, input: AIProgramGenerationInput) {
  const response = await request<ApiEnvelope<AIProgramGenerationResult>>(
    `/api/coach/trainees/${traineeId}/ai-program`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  )

  return response.data
}

/** The last saved report for this trainee and window, or null. Free — no AI call. */
async function fetchCoachTraineeInsight(
  accessToken: string,
  traineeId: string,
  days: CoachInsightWindow,
  locale: "vi" | "en",
): Promise<CoachTraineeInsight | null> {
  const response = await request<ApiEnvelope<{ insight: CoachTraineeInsight | null }>>(
    `/api/coach/trainees/${traineeId}/ai-insight?days=${days}&locale=${locale}`,
    accessToken,
    { cache: "no-store" },
  )
  return response.data.insight
}

async function fetchCoachTraineeAlertDetail(
  accessToken: string,
  traineeId: string,
  kind: CoachAlertKind,
  weekStart: string,
): Promise<CoachAlertDetail> {
  const response = await request<ApiEnvelope<CoachAlertDetail>>(
    `/api/coach/trainees/${traineeId}/alerts/${kind}?week=${encodeURIComponent(weekStart)}`,
    accessToken,
    // What the trainee did since the alert is part of it, so it is read fresh.
    { cache: "no-store" },
  )
  return response.data
}

async function fetchCoachTraineeProgressOverview(accessToken: string, traineeId: string): Promise<CoachTraineeProgressOverview> {
  const response = await request<ApiEnvelope<Omit<CoachTraineeProgressOverview, "bodyMetrics"> & { bodyMetrics: SerializedBodyMetricEntry[] }>>(
    `/api/coach/trainees/${traineeId}/progress-overview`,
    accessToken,
    { cache: "no-store" },
  )
  return { ...response.data, bodyMetrics: response.data.bodyMetrics.map(mapBodyMetricEntry) }
}

async function fetchCoachProgramReports(accessToken: string, traineeId: string): Promise<ProgramReportOption[]> {
  const response = await request<ApiEnvelope<{ programs: ProgramReportOption[] }>>(
    `/api/coach/trainees/${traineeId}/program-reports`,
    accessToken,
    { cache: "no-store" },
  )
  return response.data.programs
}

async function fetchCoachProgramReport(accessToken: string, traineeId: string, programId: string): Promise<ProgramReport> {
  const response = await request<ApiEnvelope<{ report: ProgramReport }>>(
    `/api/coach/trainees/${traineeId}/program-reports/${programId}`,
    accessToken,
    { cache: "no-store" },
  )
  return response.data.report
}

const coachNutritionPath = (traineeId: string) => `/api/coach/trainees/${traineeId}/nutrition`

async function fetchCoachNutritionTargets(accessToken: string, traineeId: string) {
  return (await request<ApiEnvelope<CoachNutritionTargets>>(`${coachNutritionPath(traineeId)}/targets`, accessToken, { cache: "no-store" })).data
}

/** A row already on that date is replaced. */
async function saveCoachNutritionTarget(accessToken: string, traineeId: string, input: CoachNutritionTargetInput) {
  return (await request<ApiEnvelope<CoachNutritionTargets>>(`${coachNutritionPath(traineeId)}/targets`, accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })).data
}

async function deleteCoachNutritionTarget(accessToken: string, traineeId: string, targetId: string) {
  return (await request<ApiEnvelope<CoachNutritionTargets>>(`${coachNutritionPath(traineeId)}/targets/${targetId}`, accessToken, { method: "DELETE" })).data
}

async function fetchCoachNutritionSettings(accessToken: string, traineeId: string) {
  return (await request<ApiEnvelope<{ settings: CoachNutritionSettings }>>(`${coachNutritionPath(traineeId)}/settings`, accessToken, { cache: "no-store" })).data.settings
}

async function saveCoachNutritionSettings(accessToken: string, traineeId: string, input: CoachNutritionSettings) {
  return (await request<ApiEnvelope<{ settings: CoachNutritionSettings }>>(`${coachNutritionPath(traineeId)}/settings`, accessToken, {
    body: JSON.stringify(input),
    method: "PUT",
  })).data.settings
}

/** `from` and `to` are Mondays, the first and last week to return. */
async function fetchCoachNutritionWeeks(accessToken: string, traineeId: string, from: string, to: string) {
  return (await request<ApiEnvelope<{ weeks: CoachNutritionWeek[] }>>(
    `${coachNutritionPath(traineeId)}/weeks?${new URLSearchParams({ from, to })}`,
    accessToken,
    { cache: "no-store" },
  )).data.weeks
}

/** A blank note removes it. */
async function saveCoachNutritionNote(accessToken: string, traineeId: string, weekStart: string, body: string) {
  await request<ApiEnvelope<{ note: string | null }>>(`${coachNutritionPath(traineeId)}/weeks/${weekStart}/note`, accessToken, {
    body: JSON.stringify({ body }),
    method: "PUT",
  })
}

async function saveCoachTraineeDayType(accessToken: string, traineeId: string, date: string, dayType: DayType) {
  await request<ApiEnvelope<{ dayType: DayType | null }>>(`${coachNutritionPath(traineeId)}/days/${date}`, accessToken, {
    body: JSON.stringify({ dayType }),
    method: "PUT",
  })
}

async function createCoachTraineeInsight(
  accessToken: string,
  traineeId: string,
  input: { days: CoachInsightWindow; locale?: "vi" | "en" },
): Promise<CoachTraineeInsight> {
  const response = await request<ApiEnvelope<{ insight: CoachTraineeInsight }>>(`/api/coach/trainees/${traineeId}/ai-insight`, accessToken, {
    body: JSON.stringify(input),
    method: "POST",
  })
  return response.data.insight
}

async function acceptAIProgram(accessToken: string, generationId: string) {
  const response = await request<ApiEnvelope<unknown>>("/api/ai/accept-program", accessToken, {
    method: "POST",
    body: JSON.stringify({ generationId }),
  })

  return response.data
}

async function acceptCoachTraineeAIProgram(accessToken: string, traineeId: string, generationId: string) {
  const response = await request<ApiEnvelope<unknown>>(
    `/api/coach/trainees/${traineeId}/ai-program/accept`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ generationId }),
    },
  )

  return response.data
}

type AIDailyWorkout = {
  date: string
  name: string
  description: string
  kind: string
  duration: number
  warmup: string
  exercises: Array<{
    variationId: string
    sets: number
    reps: number
    repsMin?: number
    rir?: number
    restTime?: number
    weight?: number
  }>
}

async function generateAIDailyWorkout(accessToken: string, input: {
  date: string
  goal: string
  experienceLevel: string
  sessionDuration: number
  availableEquipment: string
  focusAreas?: string[]
  injuries?: string
  energyLevel: "low" | "normal" | "high"
}) {
  const response = await request<ApiEnvelope<{
    generationId: string
    workout: AIDailyWorkout
  }>>("/api/ai/generate-workout", accessToken, {
    method: "POST",
    body: JSON.stringify(input),
  })

  return response.data
}
export type AIMealPlanNutrients = { calories: number; protein: number; carbs: number; fat: number }

export type AIMealPlanMeal = { type: Meal["type"]; suggestion: string; items: AIMealItem[] }

export type AIMealPlanDay = {
  date: string
  /** What is left of the day's goals after meals already eaten. */
  targets: AIMealPlanNutrients
  consumed: AIMealPlanNutrients
  totals: AIMealPlanNutrients
  meals: AIMealPlanMeal[]
}

export type AIShoppingItem = {
  foodId: string
  foodName: string
  category: string
  amountValue: number
  amountUnit: string
  quantityLabel: string
}

export type AIMealPlan = {
  generationId: string
  days: AIMealPlanDay[]
  shoppingList: AIShoppingItem[]
  notes: string
}

export type AIMealPlanOverride = {
  date: string
  meals: Array<{ type: Meal["type"]; items: Array<{ foodId: string; amountValue: number; amountUnit: string }> }>
}


async function acceptAIDailyWorkout(accessToken: string, generationId: string) {
  const response = await request<ApiEnvelope<{ accepted: boolean; workoutId: string }>>(
    "/api/ai/accept-workout",
    accessToken,
    { method: "POST", body: JSON.stringify({ generationId }) },
  )

  return response.data
}

/** The plan left over from a sheet that was closed without saving, if any. */
async function fetchAIMealPlanDraft(accessToken: string) {
  const response = await request<ApiEnvelope<AIMealPlan | null>>("/api/ai/meal-plan-draft", accessToken)
  return response.data
}

async function discardAIMealPlanDraft(accessToken: string, generationId: string) {
  const response = await request<ApiEnvelope<{ discarded: boolean }>>("/api/ai/discard-meal-plan", accessToken, {
    method: "POST",
    body: JSON.stringify({ generationId }),
  })
  return response.data
}

async function generateAIMealPlan(accessToken: string, input: {
  date: string
  days?: number
  preferences?: string
  budget?: string
  cookingTime?: string
}) {
  const response = await request<ApiEnvelope<AIMealPlan>>("/api/ai/generate-meal-plan", accessToken, {
    method: "POST",
    body: JSON.stringify(input),
  })

  return response.data
}

/** `days` carries trainee edits; omit it to save the draft exactly as generated. */
async function acceptAIMealPlan(accessToken: string, generationId: string, date: string, days?: AIMealPlanOverride[]) {
  const response = await request<ApiEnvelope<{ accepted: boolean; dates: string[]; logged: number }>>("/api/ai/accept-meal-plan", accessToken, {
    method: "POST",
    body: JSON.stringify({ generationId, date, days }),
  })

  return response.data
}

async function regenerateAIMealPlanMeal(accessToken: string, input: { generationId: string; date: string; mealType: Meal["type"] }) {
  const response = await request<ApiEnvelope<AIMealPlan>>("/api/ai/regenerate-meal-plan-meal", accessToken, {
    method: "POST",
    body: JSON.stringify(input),
  })

  return response.data
}

/** A draft the chat produced in-conversation that still needs user confirmation. */
export type AIMealItem = {
  foodId: string
  foodName: string
  amountValue: number
  amountUnit: string
  /** Real weight where the library has one, the dish's own label otherwise. */
  quantityLabel?: string
  calories: number
  protein: number
  carbs: number
  fat: number
}

export type AIChatAction =
  | {
      type: "program_draft"
      generationId: string
      program: {
        name: string
        description: string
        difficulty: string
        duration: number
        workoutsPerWeek: number
        workouts: Array<{
          name: string
          kind: string
          weekIndex: number
          scheduledDay: number
          duration: number
          exercises: unknown[]
        }>
      }
    }
  | {
      type: "meal_plan_draft"
      generationId: string
      date: string
      days: AIMealPlanDay[]
      shoppingList: AIShoppingItem[]
      notes: string
    }

async function sendAIChatMessage(accessToken: string, message: string, history: Array<{ role: "user" | "assistant"; content: string }>) {
  const response = await request<ApiEnvelope<{ reply: string; action?: AIChatAction }>>("/api/ai/chat", accessToken, {
    method: "POST",
    body: JSON.stringify({ message, history }),
  })

  return response.data
}

export {
  acceptAIDailyWorkout,
  createCoachTraineeInsight,
  fetchCoachTraineeAlertDetail,
  deleteCoachNutritionTarget,
  fetchCoachNutritionSettings,
  fetchCoachNutritionTargets,
  fetchCoachNutritionWeeks,
  saveCoachNutritionNote,
  saveCoachNutritionSettings,
  saveCoachNutritionTarget,
  saveCoachTraineeDayType,
  fetchCoachProgramReport,
  fetchCoachProgramReports,
  fetchCoachTraineeProgressOverview,
  fetchCoachTraineeInsight,
  acceptAIMealPlan,
  acceptAIProgram,
  acceptCoachTraineeAIProgram,
  adjustCoachProgram,
  archiveCoachProgram,
  assignCoachProgram,
  createCoachExerciseRequest,
  coachExerciseToVariationOption,
  importCoachExercisesRequest,
  requestCoachExerciseShareRequest,
  createCoachBodyMetric,
  regenerateAIMealPlanMeal,
  createCoachCheckIn,
  createCoachRequest,
  createCoachProgram,
  createCoachWorkoutLogComment,
  createCustomFood,
  updateCustomFood,
  createWeightEntry,
  createWorkout,
  createWorkoutLog,
  addMealItem,
  deleteCoachExerciseRequest,
  deleteCoachWorkoutLogComment,
  deleteWorkout,
  deleteWorkoutSessionDraft,
  deleteWorkoutLog,
  deleteMealItem,
  deleteCoachProgram,
  exportCoachWorkoutLogsToGoogleSheets,
  exportWorkoutLogsToGoogleSheets,
  fetchFoods,
  fetchNutritionInsight,
  fetchNutritionWeek,
  createNutritionInsight,
  lookupFoodNutrition,
  draftExerciseWithAI,
  fetchCoachExercises,
  fetchDashboardAnalytics,
  fetchProgressAnalytics,
  fetchProgressCalendar,
  fetchProgressYearView,
  fetchNotificationPreferences,
  fetchPushConfig,
  fetchRecoveryHistory,
  fetchTrainingRecommendation,
  fetchVolumeRecovery,
  fetchWeightEntries,
  resetVolumeLandmarks,
  saveVolumeLandmarks,
  setVolumeRecommendationStatus,
  fetchWorkoutLogDetail,
  fetchDiscoverableCoaches,
  fetchCoachDashboard,
  fetchCoachExerciseImportRequests,
  fetchCoachNavCounts,
  fetchCoachProgram,
  fetchCoachPrograms,
  fetchCoachBodyMetrics,
  fetchCoachTraineeDetail,
  createCoachNote,
  updateCoachNote,
  deleteCoachNote,
  fetchCoachWorkoutLogs,
  fetchCoachTrainees,
  fetchExerciseLibrary,
  fetchExercises,
  fetchDashboard,
  discardAIMealPlanDraft,
  fetchAIMealPlanDraft,
  generateAIMealPlan,
  generateAIProgram,
  generateAIDailyWorkout,
  generateCoachTraineeAIProgram,
  inviteTrainee,
  sendAIChatMessage,
  fetchNutritionDay,
  fetchNotifications,
  duplicateWorkoutToRoutine,
  fetchWorkoutDetail,
  fetchWorkoutSessionDraft,
  fetchActiveWorkoutSessions,
  fetchWorkoutLogsForExport,
  fetchTraineeProgram,
  fetchProgramTemplates,
  adoptProgramTemplate,
  fetchWorkouts,
  addWorkoutToProgram,
  approveTraineeExerciseSwap,
  rejectTraineeExerciseSwap,
  copyProgramWeek,
  archiveTraineeProgram,
  deleteTraineeProgram,
  restoreTraineeProgram,
  updateTraineeProgram,
  clearNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  deletePushSubscription,
  savePushSubscription,
  sendTestPush,
  updateNotificationPreferences,
  restoreCoachProgram,
  unassignCoachProgram,
  unlinkGoogleSheetFromCoachProgram,
  updateCoachExerciseRequest,
  updateCoachProgram,
  updateCoachRequestStatus,
  cancelCoachRequest,
  fetchCoachInvites,
  respondToCoachInvite,
  updateCoachWorkoutLogComment,
  updateWorkout,
  upsertWorkoutSessionDraft,
  upsertRecoveryCheckIn,
}

export type { AIDailyWorkout, AIProgramGenerationInput, AIProgramGenerationResult }
