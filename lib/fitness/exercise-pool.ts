/** Wire models for the trainee's derived exercise pool. Dates are ISO strings. */
export type PoolSet = {
  classification: "unknown" | "warmup" | "working"
  eligibleForRecords: boolean
  eligibleForWorkingRange: boolean
  intensityTag: string | null
  performed: boolean
  reps: number | null
  rir: number | null
  setNumber: number
  tempo: string | null
  weight: number | null
}

export type PoolSession = {
  bestE1RM: number | null
  maxWeight: number | null
  programId: string | null
  sets: PoolSet[]
  startedAt: string
  volume: number
  workoutName: string | null
}

export type VariationPerformanceProfile = {
  bestEstimated1RM: number | null
  classificationCoverage: number | null
  dataStatus: "active" | "stale" | "unknown"
  exerciseId: string | null
  historicalMaxWeight: number | null
  historicalMinWeight: number | null
  lastPerformance: { performedAt: string; reps: number; rir: number | null; weight: number } | null
  lastPerformedAt: string | null
  lastSessionSets: PoolSet[]
  maxWeightAchievedAt: string | null
  maxWeightReps: number | null
  name: string
  hasRecentLoadEvidence: boolean
  recentEstimated1RM: number | null
  recentWorkingMaxWeight: number | null
  recentWorkingMinWeight: number | null
  recentWindowDays: number
  totalSessions: number
  variationId: string | null
  workingRangeConfirmed: boolean
}

export type ExercisePool = { exercises: VariationPerformanceProfile[] }

export type VariationHistory = {
  name: string
  sessions: PoolSession[]
  total: number
  variationId: string
}

export type VariationHistoryPage = { limit: number; offset: number }

export const EXERCISE_POOL_HISTORY_PAGE_SIZE = 20
export const DEFAULT_VARIATION_HISTORY_PAGE: VariationHistoryPage = { limit: EXERCISE_POOL_HISTORY_PAGE_SIZE, offset: 0 }
