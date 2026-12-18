import {
  $Enums,
  AIGenerationType,
  Prisma,
  type BodyMetricEntry,
  CoachApprovalStatus,
  CoachRequestInitiator,
  CoachRequestStatus,
  ExerciseShareStatus,
  type CoachCheckIn,
  MealStatus,
  NotificationStatus,
  NotificationType,
  ProgramDifficulty,
  UserRole,
  WorkoutKind,
  type Exercise,
  type ExerciseSet,
  type Meal,
  type Notification,
  type User,
  type Variation,
  type VariationMuscleTarget,
  type ExerciseImportRequest,
  type WorkoutSessionDraft,
} from "@prisma/client"
import { randomUUID } from "node:crypto"

import { AuthServiceError, invalidateProfileContextCache, type SerializedProfile } from "../auth.service"
import { claimGeneration } from "../ai/acceptance"
import { notificationCutoff } from "../notifications/notification-retention"
import { ConflictError, NotFoundError } from "../errors"
import { MEAL_WITH_FOOD_INCLUDE, serializeMealRecord } from "../meal-log.service"
import {
  CACHE_KEYS,
  EXERCISE_LIBRARY_TTL_MS,
  invalidateExerciseLibrary,
  libraryCache,
} from "../../lib/library-cache"
import { isN8nLogExportEnabled, sendWebhookPayloadToN8n } from "../n8n-log-export.service"
import { logger } from "../../lib/logger"
import { describeGoogleSpreadsheetConflict, exportGoogleProgramLogs } from "../google-program-export.service"
import { endNutritionTargets } from "../nutrition-targets.service"
import { hasGoogleConnection, isGoogleConfigured } from "../google-connection.service"
import { exportTraineeLogsToGoogleDrive } from "../google-trainee-export.service"
import { retryTransaction } from "../../lib/prisma"
import { normalizeTrainingGoal, policyForTrainingGoal } from "../../domain/training-goal-policy"
import { resolveLoadIncrement } from "../../domain/load-increment"
import { buildOverloadRecommendation, isLowerBodyExercise } from "../../domain/progressive-overload"
import type { Prescription } from "../../domain/exercise-exposure"
import { reconcileWorkoutProgressions, type DayAction, type MuscleAction } from "../../domain/training-recommendation"
import { getVolumeRecoveryForTrainee } from "../volume-recovery/volume-recovery.service"
import {
  buildCoachConnectionAcceptedDraft,
  buildCoachInviteReceivedDraft,
  buildCoachRequestReceivedDraft,
} from "../notifications/coach-connection-notifications"
import {
  buildNotificationData,
  createAndPushNotification,
  queuePushForNotifications,
  type NotificationDraft,
} from "../notifications/notification-dispatch.service"
import { buildProgramAssignedDraft, buildProgramUpdatedDraft } from "../notifications/program-notifications"
import { notifyAdminsOfExerciseShare } from "../notifications/exercise-share-notifications"
import { serializeExerciseMedia } from "../../lib/exercise-media"
import { cleanupUnreferencedExerciseMedia, serializeExerciseMediaMutation, snapshotExerciseMedia } from "../../lib/exercise-media-cleanup"
import { buildExerciseDisplayName, type ExerciseDisplayNameInput } from "../../domain/exercise-display"
import {
  buildApprovedMuscleProfileData,
  buildApprovedMuscleProfileUpdate,
  legacyMuscleGroupToSlugs,
  legacyMuscleGroupsForSlug,
  muscleProfileInputSchema,
  parseMuscleListValue,
  serializePublicMuscleProfile,
  type ExerciseActivityTypeValue,
  type MuscleProfileInput,
  type MuscleSlugValue,
} from "../../domain/muscle-profile"
import type { MovementPatternValue } from "../../domain/movement-pattern"
import { findDuplicateExercise } from "../../domain/exercise-name"
import { RECENT_PERFORMANCE_WINDOW_DAYS } from "../../domain/performance-window"
import { enrichExerciseSnapshot, type SnapshotMuscleProfile } from "../../domain/workout-muscle-snapshot"
import { collectSessionChanges } from "../../domain/workout-session-changes"
import {
  buildSetIntensityTagMap,
  normalizeSetIntensityAssignments,
  SET_INTENSITY_TAG_BADGES,
  type SetIntensityAssignment,
  type SetIntensityTag,
} from "../../domain/set-intensity-tag"
import { buildSetTargetMap, type SetTargetAssignment } from "../../domain/set-target"
import { buildSetTempoMap, parseSetTempo, type SetTempoAssignment } from "../../domain/set-tempo"
import {
  addLocalDays,
  addUtcDays,
  clientCalendarDay,
  clientDayStart,
  DAY_IN_MS,
  DAY_LABELS,
  DISPLAY_WEEKDAY_ORDER,
  formatClientDateKey,
  formatUtcDateOnly,
  getClientMonthBounds,
  parseLocalDateInput,
  parseScheduledDateInput,
  startOfUtcWeek,
  toRecentWindow,
} from "./shared/dates"
import {
  buildDashboardSummary,
  buildMuscleGroupDistribution,
  buildPersonalRecords,
  buildStrengthProgression,
  buildStrengthProgressionE1RM,
  buildTrainingVolumeByWeek,
  buildWeeklyVolume,
  buildWorkoutFrequency,
  calculateWeeklyWorkoutStreak,
  calculateWorkoutStreaks,
  calculateWorkoutVolume,
  detectRecentPRs,
  type DashboardLogRecord,
  type ProgressAnalyticsLogRecord,
} from "./shared/analytics"
import { serializeCoachNote } from "./coach-notes"
import { buildBodyMetricOverview, buildTraineeWeekOverview } from "./shared/coach-trainee-overview"
import { readExternalSourceMetadata } from "../../lib/exercise-media"
import { assertCoach, assertCoachOwnsTrainee, assertTrainee, ensurePrisma } from "./shared/guards"
import {
  getSnapshotExerciseId,
  getSnapshotVariationId,
  parseWorkoutLogSnapshotExercises,
  toFiniteNumber,
  type WorkoutLogSnapshotExercise,
} from "./shared/workout-snapshot"
import { inferWorkoutKind } from "../../lib/workout-kind"

// Narrow projections of the User relation so list queries don't drag the full
// ~20-column row (email/phone/avatar/goal arrays/timestamps) per joined record.
const MINI_USER_SELECT = {
  avatar: true,
  email: true,
  id: true,
  name: true,
} satisfies Prisma.UserSelect

const TRAINEE_SUMMARY_SELECT = {
  avatar: true,
  email: true,
  fitnessGoals: true,
  id: true,
  name: true,
} satisfies Prisma.UserSelect

const IMPORT_REVIEWER_SELECT = {
  avatar: true,
  email: true,
  id: true,
  name: true,
  role: true,
} satisfies Prisma.UserSelect

/**
 * Catalogue and workout queries omit a variation's raw `metadata` (the ~8 KB
 * import record) and read the generated `displayMetadata` instead — database
 * egress is billed per byte. Pass it as `omit` in those queries.
 */
const LEAN_VARIATION_OMIT = { metadata: true } as const

const WORKOUT_EXERCISE_INCLUDE = {
  sets: {
    orderBy: {
      setNumber: "asc",
    },
  },
  variation: {
    include: {
      exercise: true,
      muscleTargets: true,
    },
    omit: LEAN_VARIATION_OMIT,
  },
} satisfies Prisma.WorkoutExerciseInclude

const WORKOUT_INCLUDE = {
  exercises: {
    include: WORKOUT_EXERCISE_INCLUDE,
    orderBy: {
      order: "asc",
    },
  },
} satisfies Prisma.WorkoutInclude

const WORKOUT_WITH_PROGRAM_INCLUDE = {
  ...WORKOUT_INCLUDE,
  program: true,
} satisfies Prisma.WorkoutInclude

const WORKOUT_LOG_COMMENT_INCLUDE = {
  author: {
    select: {
      avatar: true,
      name: true,
    },
  },
} satisfies Prisma.WorkoutLogCommentInclude

const WORKOUT_LOG_INCLUDE = {
  comments: {
    include: WORKOUT_LOG_COMMENT_INCLUDE,
    orderBy: {
      createdAt: "asc",
    },
  },
  workout: {
    include: WORKOUT_INCLUDE,
  },
} satisfies Prisma.WorkoutLogInclude

const PROGRAM_INCLUDE = {
  assignments: {
    include: {
      user: {
        select: TRAINEE_SUMMARY_SELECT,
      },
    },
  },
  workouts: {
    include: WORKOUT_INCLUDE,
    orderBy: [{ weekIndex: "asc" }, { scheduledDay: "asc" }, { createdAt: "asc" }],
  },
} satisfies Prisma.ProgramInclude

/**
 * Load strategy for reads of the full PROGRAM_INCLUDE tree. The default issues
 * one query per relation level (program, assignments, users, workouts,
 * exercises, sets, variations, exercises, muscle targets), each a round trip to
 * the database. "join" fetches the tree in a single query with lateral joins.
 * Needs the `relationJoins` preview feature (schema.prisma).
 */
const PROGRAM_TREE_LOAD_STRATEGY = "join" as const

type WorkoutExerciseRecord = Prisma.WorkoutExerciseGetPayload<{
  include: typeof WORKOUT_EXERCISE_INCLUDE
}>

type WorkoutRecord = Prisma.WorkoutGetPayload<{
  include: typeof WORKOUT_INCLUDE
}>

type WorkoutWithProgramRecord = Prisma.WorkoutGetPayload<{
  include: typeof WORKOUT_WITH_PROGRAM_INCLUDE
}>

type WorkoutLogCommentRecord = Prisma.WorkoutLogCommentGetPayload<{
  include: typeof WORKOUT_LOG_COMMENT_INCLUDE
}>

type ProgramRecord = Prisma.ProgramGetPayload<{
  include: typeof PROGRAM_INCLUDE
}>

type TraineeProgramAssignmentWithWorkouts = Prisma.ProgramAssignmentGetPayload<{
  include: {
    program: {
      include: {
        workouts: {
          include: typeof WORKOUT_INCLUDE
        }
      }
    }
  }
}>

type CoachUpdate = {
  field?: "weight" | "rir" | "sets" | "reps" | "exercise" | "notes" | "intensityTag"
  newValue?: number | string
  oldValue?: number | string
  text: string
  type: "weight_up" | "weight_down" | "rir_down" | "rir_up" | "edit"
}

type WorkoutLogRecord = Prisma.WorkoutLogGetPayload<{
  include: typeof WORKOUT_LOG_INCLUDE
}>

type WorkoutSessionDraftRecord = WorkoutSessionDraft

type WorkoutSessionDraftInput = {
  /** `updatedAt` of the draft this client last synced; absent for a session never stored on the server. */
  baseUpdatedAt?: string
  currentExerciseIndex: number
  deletedSetIds?: string[]
  exercises: unknown[]
  schemaVersion?: number
  startedAt: string
  workoutName?: string
}

const COACH_EXERCISE_INCLUDE = {
  createdBy: { select: { name: true } },
  variations: {
    include: { _count: { select: { workoutExercises: true } }, muscleTargets: true },
    omit: LEAN_VARIATION_OMIT,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  },
} satisfies Prisma.ExerciseInclude

type CoachExerciseRecord = Prisma.ExerciseGetPayload<{ include: typeof COACH_EXERCISE_INCLUDE }>

type NotificationRecord = Notification

type ImportReviewerUser = Pick<User, "avatar" | "email" | "id" | "name" | "role">

type ExerciseImportRequestRecord = ExerciseImportRequest & {
  reviewedBy: ImportReviewerUser | null
  submittedBy: ImportReviewerUser
}

type ExerciseImportRowInput = {
  activityType?: string
  exerciseName?: string
  equipment?: string
  isDefault?: boolean
  muscleGroup?: string
  primaryMuscles?: string[] | string
  rowNumber?: number
  sortOrder?: number
  secondaryMuscles?: string[] | string
  variationName?: string
}


/**
 * Where a set's "last time" numbers came from. The first two are this program's
 * own history and drive progression; `other_program` is only a starting weight
 * carried over so week one is not blank, and the overload engine ignores it.
 */
type PreviousSetPerformanceSource = "most_recent" | "same_weekday_last_week" | "other_program"

type PreviousExerciseSetPerformance = {
  completedAt: Date
  /** What that session asked of the set, so a changed prescription is not read as a regression. */
  prescription?: Prescription
  reps?: number
  rir?: number
  source: PreviousSetPerformanceSource
  weight?: number
}



type BodyMetricRecord = BodyMetricEntry & {
  coach: Pick<User, "name"> | null
}

type BodyMetricListOptions = {
  days?: number
  from?: string
  to?: string
}

type CoachCheckInRecord = CoachCheckIn & {
  coach: Pick<User, "name">
}

type PersonalWorkoutInput = {
  duration?: number
  exercises: Array<{
    notes?: string
    repsMin?: number
    rir?: number
    setIntensityTags?: SetIntensityAssignment[]
    /** Reps, weight and RIR of the sets that differ from the exercise's own. */
    setTargets?: SetTargetAssignment[]
    setTempos?: SetTempoAssignment[]
    tempo?: string | null
    variationId: string
    reps: number
    restTime?: number
    sets: number
    weight?: number
  }>
  kind?: string | null
  name: string
  notes?: string | null
  scheduledDay?: number
  scheduledDate?: string
}

type CoachProgramInput = {
  assignToUserIds?: string[]
  description?: string | null
  difficulty: ProgramDifficulty
  duration: number
  goal?: string | null
  name: string
  /** `YYYY-MM-DD`; when set, week 1 starts here for every assigned trainee. */
  startDate?: string | null
  workouts: Array<{
    duration?: number
    exercises: Array<{
      notes?: string
      repsMin?: number
      rir?: number
      restTime?: number
      setIntensityTags?: SetIntensityAssignment[]
      /** Reps, weight and RIR of the sets that differ from the exercise's own. */
      setTargets?: SetTargetAssignment[]
      setTempos?: SetTempoAssignment[]
      tempo?: string | null
      variationId: string
      reps: number
      sets: number
      weight?: number
    }>
    name: string
    scheduledDay?: number
    scheduledDate?: string
    weekIndex?: number
  }>
}

type NormalizedPersonalWorkoutInput = {
  duration?: number
  exercises: Array<{
    notes?: string
    repsMin?: number
    rir?: number
    setIntensityTags?: SetIntensityAssignment[]
    /** Reps, weight and RIR of the sets that differ from the exercise's own. */
    setTargets?: SetTargetAssignment[]
    setTempos?: SetTempoAssignment[]
    tempo?: string | null
    variationId: string
    reps: number
    restTime?: number
    sets: number
    weight?: number
  }>
  kind?: $Enums.WorkoutKind
  name: string
  notes?: string
  scheduledDay?: number
  scheduledDate?: Date
}

const DEFAULT_CALORIE_TARGET = 2500


const DEFAULT_EXERCISES = [
  { equipment: "Barbell", muscleGroup: "Chest", name: "Bench Press" },
  { equipment: "Barbell", muscleGroup: "Legs", name: "Back Squat" },
  { equipment: "Barbell", muscleGroup: "Back", name: "Deadlift" },
  { equipment: "Dumbbell", muscleGroup: "Shoulders", name: "Shoulder Press" },
  { equipment: "Cable", muscleGroup: "Back", name: "Lat Pulldown" },
  { equipment: "Machine", muscleGroup: "Legs", name: "Leg Press" },
  { equipment: "Dumbbell", muscleGroup: "Chest", name: "Incline Dumbbell Press" },
  { equipment: "Cable", muscleGroup: "Arms", name: "Tricep Pushdown" },
  { equipment: "Dumbbell", muscleGroup: "Arms", name: "Bicep Curl" },
  { equipment: "Bodyweight", muscleGroup: "Core", name: "Plank" },
]


function serializeExerciseBase(exercise: Exercise) {
  return {
    id: exercise.id,
    muscleGroup: exercise.muscleGroup,
    name: exercise.name,
  }
}

function serializeMiniUser(user: Pick<User, "avatar" | "email" | "id" | "name">) {
  return {
    avatar: user.avatar,
    email: user.email,
    id: user.id,
    name: user.name,
  }
}

type VariationWithMuscleTargets = Omit<Variation, "metadata"> & { muscleTargets?: VariationMuscleTarget[] }

function readVariationDisplayName(metadata: Prisma.JsonValue | null | undefined) {
  const displayName = readExternalSourceMetadata(metadata)?.displayName
  return typeof displayName === "string" && displayName.trim() ? displayName.trim() : undefined
}

/**
 * A curated name from the import source wins over anything we could compose;
 * otherwise fall back to the shared label builder.
 */
function buildVariationDisplayName(input: ExerciseDisplayNameInput & { metadata?: Prisma.JsonValue | null }) {
  const metadataDisplayName = readVariationDisplayName(input.metadata)
  if (metadataDisplayName) return metadataDisplayName

  return buildExerciseDisplayName(input)
}

/**
 * `exerciseName` is what turns a bare variation ("Frontal") into the label a
 * trainee reads ("Frontal One-Arm Lat Pulldown"). Callers that do not join the
 * exercise relation must pass it explicitly, otherwise the exercise library
 * would ship a different name than the workout log for the same variation.
 */
function serializeVariation(
  variation: VariationWithMuscleTargets,
  legacyMuscleGroup?: string | null,
  exerciseName?: string | null,
) {
  return {
    displayName: buildVariationDisplayName({
      exerciseName: exerciseName
        ?? ("exercise" in variation ? (variation as VariationWithMuscleTargets & { exercise?: Exercise }).exercise?.name : undefined),
      isDefault: variation.isDefault,
      metadata: variation.displayMetadata,
      variationName: variation.name,
    }),
    equipment: variation.equipment ?? undefined,
    id: variation.id,
    isDefault: variation.isDefault,
    // `metadata` itself stays server-side. It is the raw import record (CDN
    // paths, external source) at ~10 KB a variation, it is 95% of every
    // catalogue and program payload, and nothing on the client reads it: the
    // media and display name derived from it are sent instead.
    media: serializeExerciseMedia(variation.displayMetadata),
    name: variation.name,
    sortOrder: variation.sortOrder,
    ...serializePublicMuscleProfile({
      ...variation,
      muscleTargets: variation.muscleTargets ?? [],
    }, legacyMuscleGroup),
  }
}

type ExerciseOwnership = { createdById?: string | null; shareStatus?: ExerciseShareStatus | null }

/** System exercises and the ones an admin shared belong to everyone. */
function isLibraryExercise(exercise: ExerciseOwnership) {
  return !exercise.createdById || exercise.shareStatus === ExerciseShareStatus.shared
}

function getExerciseSourceForProfile(exercise: ExerciseOwnership, profile?: SerializedProfile) {
  const source = exercise.createdById ? "coach" : "system"

  return {
    // Once shared, other coaches' programs rely on it, so only admins change it.
    canManage: Boolean(
      profile && exercise.createdById && profile.id === exercise.createdById && exercise.shareStatus !== ExerciseShareStatus.shared,
    ),
    source,
  } as const
}

/** A coach's own exercise stays theirs until an admin shares it. */
function canProfileAccessExercise(exercise: ExerciseOwnership, profile?: SerializedProfile) {
  return isLibraryExercise(exercise) || Boolean(profile && exercise.createdById === profile.id)
}

function sanitizeImportText(value?: string | null) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function normalizeCoachExerciseImportRows(rows: ExerciseImportRowInput[]) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AuthServiceError("File import không có dữ liệu bài tập hợp lệ.", 400)
  }

  if (rows.length > 1000) {
    throw new AuthServiceError("Chỉ hỗ trợ import tối đa 1000 dòng mỗi lần.", 400)
  }

  const sanitizedRows = rows.map((row, index) => {
    const muscleProfileResult = muscleProfileInputSchema.safeParse({
      activityType: sanitizeImportText(row.activityType),
      primaryMuscles: parseMuscleListValue(row.primaryMuscles),
      secondaryMuscles: parseMuscleListValue(row.secondaryMuscles),
    })

    return {
      exerciseName: sanitizeImportText(row.exerciseName),
      equipment: sanitizeImportText(row.equipment),
      isDefault: row.isDefault === true,
      muscleGroup: sanitizeImportText(row.muscleGroup),
      muscleProfile: muscleProfileResult.success ? muscleProfileResult.data : undefined,
      rowNumber: row.rowNumber ?? index + 2,
      sortOrder:
        typeof row.sortOrder === "number" && Number.isFinite(row.sortOrder)
          ? Math.max(0, Math.round(row.sortOrder))
          : undefined,
      variationName: sanitizeImportText(row.variationName) ?? "Default",
    }
  })

  const invalidRows = sanitizedRows.filter(
    (row) => !row.exerciseName || !row.muscleGroup || row.muscleGroup.toLowerCase() === "full body" || !row.variationName || !row.muscleProfile,
  )

  if (invalidRows.length > 0) {
    const invalidPreview = invalidRows
      .slice(0, 5)
      .map((row) => row.rowNumber)
      .join(", ")

    throw new AuthServiceError(
      `Có dòng thiếu thông tin hoặc muscle profile không hợp lệ. Kiểm tra lại các dòng: ${invalidPreview}${invalidRows.length > 5 ? "..." : ""}`,
      400,
    )
  }

  return sanitizedRows.map((row) => ({
    exerciseName: row.exerciseName as string,
    equipment: row.equipment,
    isDefault: row.isDefault,
    muscleGroup: row.muscleGroup as string,
    activityType: (row.muscleProfile as MuscleProfileInput).activityType,
    primaryMuscles: (row.muscleProfile as MuscleProfileInput).primaryMuscles,
    rowNumber: row.rowNumber,
    sortOrder: row.sortOrder,
    secondaryMuscles: (row.muscleProfile as MuscleProfileInput).secondaryMuscles,
    variationName: row.variationName as string,
  }))
}

function serializeExerciseImportRequest(request: ExerciseImportRequestRecord) {
  return {
    createdAt: request.createdAt,
    fileName: request.fileName ?? undefined,
    id: request.id,
    result:
      request.result && typeof request.result === "object" && !Array.isArray(request.result)
        ? (request.result as Record<string, unknown>)
        : undefined,
    reviewedAt: request.reviewedAt ?? undefined,
    reviewedBy: request.reviewedBy
      ? {
          avatar: request.reviewedBy.avatar,
          email: request.reviewedBy.email,
          id: request.reviewedBy.id,
          name: request.reviewedBy.name,
          role: request.reviewedBy.role,
        }
      : null,
    reviewNote: request.reviewNote ?? undefined,
    rowCount: request.rowCount,
    rows: Array.isArray(request.rows) ? request.rows : [],
    status: request.status,
    submittedBy: {
      avatar: request.submittedBy.avatar,
      email: request.submittedBy.email,
      id: request.submittedBy.id,
      name: request.submittedBy.name,
      role: request.submittedBy.role,
    },
    updatedAt: request.updatedAt,
  }
}

function serializeVariationOption(
  variation: VariationWithMuscleTargets & { exercise: Exercise & { createdById?: string | null } },
  profile?: SerializedProfile,
) {
  const visibility = getExerciseSourceForProfile(variation.exercise, profile)
  const displayName = buildVariationDisplayName({
    exerciseName: variation.exercise.name,
    isDefault: variation.isDefault,
    metadata: variation.displayMetadata,
    variationName: variation.name,
  })

  return {
    canManage: visibility.canManage,
    createdById: variation.exercise.createdById ?? undefined,
    equipment: variation.equipment ?? undefined,
    exerciseId: variation.exerciseId,
    exerciseName: variation.exercise.name,
    displayName,
    id: variation.id,
    isDefault: variation.isDefault,
    // `metadata` itself stays server-side. It is the raw import record (CDN
    // paths, external source) at ~10 KB a variation, it is 95% of every
    // catalogue and program payload, and nothing on the client reads it: the
    // media and display name derived from it are sent instead.
    media: serializeExerciseMedia(variation.displayMetadata),
    movementPattern: variation.exercise.movementPattern ?? undefined,
    muscleGroup: variation.exercise.muscleGroup,
    name: displayName,
    source: visibility.source,
    sortOrder: variation.sortOrder,
    variationName: variation.name,
    ...serializePublicMuscleProfile({
      ...variation,
      muscleTargets: variation.muscleTargets ?? [],
    }, variation.exercise.muscleGroup),
  }
}

function serializePreviousSetPerformance(previousPerformance: PreviousExerciseSetPerformance) {
  return {
    completedAt: previousPerformance.completedAt,
    reps: previousPerformance.reps,
    rir: previousPerformance.rir,
    source: previousPerformance.source,
    weight: previousPerformance.weight,
  }
}

function serializeExerciseSet(set: ExerciseSet, previousPerformanceBySetNumber?: Map<number, PreviousExerciseSetPerformance>) {
  const previousPerformance = previousPerformanceBySetNumber?.get(set.setNumber)

  return {
    actualReps: set.actualReps ?? undefined,
    completed: set.completed,
    id: set.id,
    intensityTag: set.intensityTag ?? undefined,
    notes: set.notes ?? undefined,
    previousPerformance: previousPerformance ? serializePreviousSetPerformance(previousPerformance) : undefined,
    rir: set.rir ?? undefined,
    setNumber: set.setNumber,
    targetRepsMin: set.targetRepsMin ?? undefined,
    targetReps: set.targetReps,
    tempo: set.tempo ?? undefined,
    weight: set.weight ?? undefined,
  }
}

/**
 * Today's progression for one exercise slot, from what the coach programmed and
 * what the trainee did last time. Absent when there is no history to read.
 *
 * A weight carried over from earlier training is marked as such, so the engine
 * offers it as a starting point and still reports no baseline to progress from.
 *
 * `goalTargetRir` is the effort the program's goal asks for this week; it stands
 * in wherever the coach left a set without an RIR of its own.
 */
function buildExerciseProgression(
  templateSets: ExerciseSet[],
  previousPerformanceBySetNumber: Map<number, PreviousExerciseSetPerformance> | undefined,
  primaryMuscles: readonly string[],
  readinessScore: number | null | undefined,
  loadIncrementKg: number | null,
  goalTargetRir?: number | null,
  goal?: string | null,
) {
  if (!previousPerformanceBySetNumber || previousPerformanceBySetNumber.size === 0) return undefined

  return buildOverloadRecommendation({
    defaultTargetRir: goalTargetRir,
    loadIncrementKg,
    lowerBody: isLowerBodyExercise(primaryMuscles),
    // A cut keeps loads where they are rather than giving them up after one short session.
    preserveLoad: goal === "fat_loss",
    readinessScore,
    sets: templateSets
      .slice()
      .sort((a, b) => a.setNumber - b.setNumber)
      .map((set) => {
        const previous = previousPerformanceBySetNumber.get(set.setNumber)
        return {
          isWarmup: set.intensityTag === "warmup",
          previous: previous
            ? {
                carriedOver: previous.source === "other_program",
                prescription: previous.prescription,
                reps: previous.reps,
                rir: previous.rir,
                weight: previous.weight,
              }
            : null,
          setNumber: set.setNumber,
          targetReps: set.targetReps,
          targetRepsMin: set.targetRepsMin,
          targetRir: set.rir,
          tempo: set.tempo,
        }
      }),
  })
}

function buildExerciseSetsWithHistory(
  templateSets: ExerciseSet[],
  previousPerformanceBySetNumber: Map<number, PreviousExerciseSetPerformance> | undefined,
): ReturnType<typeof serializeExerciseSet>[] {
  const sorted = templateSets.slice().sort((a, b) => a.setNumber - b.setNumber)
  return sorted.map((set) => serializeExerciseSet(set, previousPerformanceBySetNumber))
}

function serializeWorkout(
  workout: WorkoutRecord,
  options?: {
    coachUpdatesByWorkoutExerciseId?: Map<string, CoachUpdate>
    hasCoachUpdate?: boolean
    isPersonal?: boolean
    /** Day key the coach's program opens on, when the trainee is still before it. */
    lockedUntil?: Date | null
    previousPerformanceByWorkoutExerciseId?: Map<string, Map<number, PreviousExerciseSetPerformance>>
    /** Today's readiness, which tempers how hard the progression pushes. */
    readinessScore?: number | null
    /**
     * The day's guidance and the week's per-muscle volume actions, so each
     * exercise's progression is reconciled with them rather than shown beside
     * them. Without it the progression stands on the exercise's history alone.
     */
    trainingContext?: {
      dayAction: DayAction
      muscles: ReadonlyArray<{
        muscleSlug: string
        recommendation: { action: MuscleAction; currentSets: number; recommendedSets: number; status?: string }
      }>
      /** The week's phase from the program's goal policy; a deload holds every push. */
      phase?: string | null
      /** The effort that goal asks for, for sets the coach left without an RIR. */
      targetRir?: number | null
      /** The program's goal; a fat-loss block holds loads instead of cutting them. */
      goal?: string | null
    }
  },
) {
  const prepared = workout.exercises
    .slice()
    .sort((left, right) => left.order - right.order)
    .map((workoutExercise) => {
      const previousPerformance = options?.previousPerformanceByWorkoutExerciseId?.get(workoutExercise.id)
      const variation = serializeVariation(workoutExercise.variation, workoutExercise.variation.exercise.muscleGroup)
      const loadIncrementKg = resolveLoadIncrement(workoutExercise.variation.loadIncrementKg, workoutExercise.variation.equipment)
      return {
        loadIncrementKg,
        previousPerformance,
        progression: buildExerciseProgression(
          workoutExercise.sets,
          previousPerformance,
          variation.primaryMuscles,
          options?.readinessScore,
          loadIncrementKg,
          options?.trainingContext?.targetRir,
          options?.trainingContext?.goal,
        ),
        variation,
        workingSets: workoutExercise.sets.filter((set) => set.intensityTag !== "warmup").length,
        workoutExercise,
      }
    })
  const progressions = reconcileWorkoutProgressions({
    dayAction: options?.trainingContext?.dayAction ?? "proceed",
    exercises: prepared.map((entry) => ({
      loadIncrementKg: entry.loadIncrementKg,
      name: entry.variation.name,
      primaryMuscles: entry.variation.primaryMuscles,
      progression: entry.progression,
      workingSets: entry.workingSets,
    })),
    muscles: options?.trainingContext?.muscles ?? [],
    phase: options?.trainingContext?.phase,
  })

  return {
    duration: workout.duration ?? undefined,
    exercises: prepared.map(({ previousPerformance, variation, workoutExercise }, index) => ({
      coachUpdate: options?.coachUpdatesByWorkoutExerciseId?.get(workoutExercise.id),
      exercise: serializeExerciseBase(workoutExercise.variation.exercise),
      id: workoutExercise.id,
      originalVariationId: workoutExercise.originalVariationId ?? undefined,
      order: workoutExercise.order,
      notes: workoutExercise.notes ?? undefined,
      progression: progressions[index] ?? undefined,
      restTime: workoutExercise.restTime ?? undefined,
      sets: buildExerciseSetsWithHistory(workoutExercise.sets, previousPerformance),
      variation,
    })),
    ...(options?.hasCoachUpdate ? { hasCoachUpdate: true } : {}),
    id: workout.id,
    isPersonal: options?.isPersonal ?? false,
    ...(options?.lockedUntil ? { lockedUntil: formatUtcDateOnly(options.lockedUntil) } : {}),
    kind: workout.kind ?? undefined,
    name: workout.name,
    notes: workout.notes ?? undefined,
    programId: workout.programId ?? undefined,
    scheduledDay: workout.scheduledDay ?? undefined,
    scheduledDate: workout.scheduledDate ? formatUtcDateOnly(workout.scheduledDate) : undefined,
    weekIndex: workout.weekIndex ?? undefined,
  }
}

/**
 * Folds a trainee's own exercise substitutions into workouts read from a
 * coach's program.
 *
 * Overrides live beside the coach's rows rather than in them, so every read
 * that serves a trainee has to apply them. Doing it by mutating the fetched
 * records keeps this to one call per read path and leaves serializeWorkout — and
 * everything downstream that walks a WorkoutRecord — untouched.
 *
 * Pass the trainee's id, not the viewer's: a coach looking at a trainee's plan
 * should see what that trainee actually does.
 */
async function applyTraineeExerciseOverrides<T extends { exercises: WorkoutExerciseRecord[] }>(
  workouts: T[],
  userId: string,
) {
  const db = ensurePrisma()

  const exerciseIds = workouts.flatMap((workout) => workout.exercises.map((exercise) => exercise.id))
  if (exerciseIds.length === 0) return workouts

  const overrides = await db.traineeExerciseOverride.findMany({
    include: { variation: { include: { exercise: true, muscleTargets: true } } },
    where: { userId, workoutExerciseId: { in: exerciseIds } },
  })
  if (overrides.length === 0) return workouts

  const overrideByExerciseId = new Map(overrides.map((override) => [override.workoutExerciseId, override]))

  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      const override = overrideByExerciseId.get(exercise.id)
      if (!override) continue

      // The coach has moved this slot on to something else since the trainee
      // substituted it. Their newer choice wins; the stale override is ignored
      // rather than quietly reinstating an exercise the coach dropped.
      if (override.replacedVariationId !== exercise.variationId) continue

      exercise.originalVariationId = exercise.variationId
      exercise.variationId = override.variationId
      exercise.variation = override.variation
    }
  }

  return workouts
}

function serializeWorkoutSessionDraft(draft: WorkoutSessionDraftRecord) {
  return {
    currentExerciseIndex: draft.currentExerciseIndex,
    deletedSetIds: draft.deletedSetIds,
    exercises: draft.exercises,
    schemaVersion: draft.schemaVersion ?? undefined,
    startedAt: draft.startedAt.toISOString(),
    updatedAt: draft.updatedAt.toISOString(),
    workoutId: draft.workoutId,
    workoutName: draft.workoutName ?? undefined,
  }
}

function countDraftSets(exercises: Prisma.JsonValue) {
  if (!Array.isArray(exercises)) return { completedSets: 0, totalSets: 0 }

  return exercises.reduce<{ completedSets: number; totalSets: number }>(
    (accumulator, exercise) => {
      if (!exercise || typeof exercise !== "object" || Array.isArray(exercise)) return accumulator
      const sets = (exercise as { sets?: unknown }).sets
      if (!Array.isArray(sets)) return accumulator
      accumulator.totalSets += sets.length
      accumulator.completedSets += sets.filter(
        (set) => Boolean(set && typeof set === "object" && !Array.isArray(set) && (set as { completed?: unknown }).completed),
      ).length
      return accumulator
    },
    { completedSets: 0, totalSets: 0 },
  )
}

function serializeActiveWorkoutSessionDraft(draft: WorkoutSessionDraftRecord) {
  const { completedSets, totalSets } = countDraftSets(draft.exercises)
  return {
    completedSets,
    startedAt: draft.startedAt.toISOString(),
    totalSets,
    updatedAt: draft.updatedAt.toISOString(),
    workoutId: draft.workoutId,
    workoutName: draft.workoutName ?? undefined,
  }
}

async function assertTraineeCanAccessWorkout(profile: SerializedProfile, workoutId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)
  const workout = await db.workout.findFirst({
    select: { id: true, name: true },
    where: {
      id: workoutId,
      program: {
        assignments: {
          some: {
            userId: profile.id,
          },
        },
      },
    },
  })

  if (!workout) {
    throw new AuthServiceError("Không tìm thấy workout.", 404)
  }

  return workout
}

async function listWorkoutSessionDraftsForTrainee(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertTrainee(profile)
  const drafts = await db.workoutSessionDraft.findMany({
    orderBy: { updatedAt: "desc" },
    where: { userId: profile.id },
  })

  return drafts.map(serializeActiveWorkoutSessionDraft)
}

async function getWorkoutSessionDraftForTrainee(profile: SerializedProfile, workoutId: string) {
  const db = ensurePrisma()
  await assertTraineeCanAccessWorkout(profile, workoutId)
  const draft = await db.workoutSessionDraft.findUnique({
    where: {
      userId_workoutId: {
        userId: profile.id,
        workoutId,
      },
    },
  })

  return draft ? serializeWorkoutSessionDraft(draft) : null
}

async function upsertWorkoutSessionDraftForTrainee(
  profile: SerializedProfile,
  workoutId: string,
  input: WorkoutSessionDraftInput,
) {
  const db = ensurePrisma()
  const workout = await assertTraineeCanAccessWorkout(profile, workoutId)
  const startedAt = new Date(input.startedAt)
  if (Number.isNaN(startedAt.getTime())) {
    throw new AuthServiceError("Thời điểm bắt đầu workout không hợp lệ.", 422)
  }

  const workoutName = input.workoutName?.trim() || workout.name
  const draftData = {
    currentExerciseIndex: input.currentExerciseIndex,
    deletedSetIds: input.deletedSetIds ?? [],
    exercises: input.exercises as Prisma.InputJsonValue,
    schemaVersion: input.schemaVersion,
    startedAt,
    workoutName,
  }
  const draftKey = { userId_workoutId: { userId: profile.id, workoutId } }

  if (input.baseUpdatedAt) {
    // This client already synced the session once. If the draft is gone (cancelled or
    // finished on another device) or was replaced by a newer session, recreating it
    // would resurrect a discarded workout on every device — report a conflict instead.
    const { count } = await db.workoutSessionDraft.updateMany({
      data: { ...draftData, updatedAt: new Date() },
      where: { startedAt, userId: profile.id, workoutId },
    })
    const draft = count > 0 ? await db.workoutSessionDraft.findUnique({ where: draftKey }) : null
    if (!draft) {
      throw new ConflictError("Buổi tập này đã được kết thúc hoặc huỷ trên thiết bị khác.", {
        code: "WORKOUT_SESSION_DRAFT_DISCARDED",
      })
    }
    return serializeWorkoutSessionDraft(draft)
  }

  const draft = await db.workoutSessionDraft.upsert({
    create: { ...draftData, userId: profile.id, workoutId },
    update: draftData,
    where: draftKey,
  })

  return serializeWorkoutSessionDraft(draft)
}

async function deleteWorkoutSessionDraftForTrainee(profile: SerializedProfile, workoutId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)
  await db.workoutSessionDraft.deleteMany({
    where: {
      userId: profile.id,
      workoutId,
    },
  })

  return { deleted: true, workoutId }
}

function formatPlanNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "")
}

function formatNullablePlanNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? formatPlanNumber(value) : "—"
}

function formatRepTargetForCoachUpdate(set: ExerciseSet) {
  return set.targetRepsMin ? `${set.targetRepsMin}-${set.targetReps}` : String(set.targetReps)
}

/**
 * "set 2 RP · set 3 DROP", or "—" when the coach tagged nothing. Trainees read
 * this inside the coach-update banner, so it names the set the method landed on
 * and uses the same badge they see in the logger.
 */
function formatSetIntensityTagsForCoachUpdate(assignments: readonly SetIntensityAssignment[]) {
  if (!assignments.length) return "—"

  return assignments.map(({ setNumber, tag }) => `set ${setNumber} ${SET_INTENSITY_TAG_BADGES[tag]}`).join(" · ")
}

function readSetIntensityAssignmentsFromSets(sets: readonly ExerciseSet[]): SetIntensityAssignment[] {
  return sets
    .filter((set): set is ExerciseSet & { intensityTag: SetIntensityTag } => set.intensityTag != null)
    .map((set) => ({ setNumber: set.setNumber, tag: set.intensityTag }))
    .sort((left, right) => left.setNumber - right.setNumber)
}

function normalizeProgramMatchLabel(value: string) {
  return value.trim().toLowerCase()
}

function readPreviousProgramIdFromMetadata(metadata: Prisma.JsonValue | null) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined

  const previousProgramId = (metadata as { previousProgramId?: unknown }).previousProgramId
  return typeof previousProgramId === "string" && previousProgramId.trim() ? previousProgramId : undefined
}

function readUpdatedWorkoutIdsFromMetadata(metadata: Prisma.JsonValue | null) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return []

  const updatedWorkoutIds = (metadata as { updatedWorkoutIds?: unknown }).updatedWorkoutIds
  if (!Array.isArray(updatedWorkoutIds)) return []

  return updatedWorkoutIds.filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
}

function isCoachUpdate(value: unknown): value is CoachUpdate {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false

  const update = value as { text?: unknown; type?: unknown }
  return (
    typeof update.text === "string" &&
    ["weight_up", "weight_down", "rir_down", "rir_up", "edit"].includes(String(update.type))
  )
}

function readCoachUpdatesByWorkoutIdFromMetadata(metadata: Prisma.JsonValue | null) {
  const updatesByWorkoutId = new Map<string, Map<string, CoachUpdate>>()

  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return updatesByWorkoutId

  const rawUpdates = (metadata as { coachUpdatesByWorkoutId?: unknown }).coachUpdatesByWorkoutId
  if (!rawUpdates || typeof rawUpdates !== "object" || Array.isArray(rawUpdates)) return updatesByWorkoutId

  Object.entries(rawUpdates as Record<string, unknown>).forEach(([workoutId, rawExerciseUpdates]) => {
    if (!rawExerciseUpdates || typeof rawExerciseUpdates !== "object" || Array.isArray(rawExerciseUpdates)) {
      return
    }

    const exerciseUpdates = new Map<string, CoachUpdate>()
    Object.entries(rawExerciseUpdates as Record<string, unknown>).forEach(([exerciseId, rawUpdate]) => {
      if (isCoachUpdate(rawUpdate)) {
        exerciseUpdates.set(exerciseId, rawUpdate)
      }
    })

    if (exerciseUpdates.size > 0) {
      updatesByWorkoutId.set(workoutId, exerciseUpdates)
    }
  })

  return updatesByWorkoutId
}

function normalizeWorkoutWeekIndex(value?: number | null) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null
}

function normalizeWorkoutScheduledDay(value?: number | null) {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null
}

function normalizeWorkoutScheduledDate(value?: Date | string | null) {
  if (!value) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : formatUtcDateOnly(value)
  }

  const parsed = parseScheduledDateInput(value)
  return parsed ? formatUtcDateOnly(parsed) : null
}

function getWorkoutOccurrenceKey(workout: { scheduledDay?: number | null; scheduledDate?: Date | string | null; weekIndex?: number | null }) {
  const scheduledDate = normalizeWorkoutScheduledDate(workout.scheduledDate)
  if (scheduledDate) return `date:${scheduledDate}`

  const weekIndex = normalizeWorkoutWeekIndex(workout.weekIndex)
  const scheduledDay = normalizeWorkoutScheduledDay(workout.scheduledDay)
  if (weekIndex == null || scheduledDay == null) return undefined

  return `week:${weekIndex}|day:${scheduledDay}`
}

function buildReusableWorkoutIdsForProgramInput(
  previousProgram: ProgramRecord,
  nextWorkouts: CoachProgramInput["workouts"],
) {
  const previousByOccurrence = previousProgram.workouts.reduce<Map<string, WorkoutRecord[]>>((map, workout) => {
    const key = getWorkoutOccurrenceKey(workout)
    if (!key) return map
    const matches = map.get(key) ?? []
    matches.push(workout as WorkoutRecord)
    map.set(key, matches)
    return map
  }, new Map())

  return nextWorkouts.map((workout) => {
    const key = getWorkoutOccurrenceKey({
      scheduledDay: workout.scheduledDay ?? null,
      scheduledDate: workout.scheduledDate ?? null,
      weekIndex: workout.weekIndex ?? null,
    })
    if (!key) return undefined

    const matches = previousByOccurrence.get(key)
    return matches?.shift()?.id
  })
}

function findPreviousWorkoutForCoachUpdate(
  currentWorkout: { name: string; scheduledDay: number | null; scheduledDate?: Date | string | null; weekIndex?: number | null },
  previousProgram: ProgramRecord,
) {
  const currentName = normalizeProgramMatchLabel(currentWorkout.name)
  const currentOccurrenceKey = getWorkoutOccurrenceKey(currentWorkout)
  const byOccurrence = currentOccurrenceKey
    ? previousProgram.workouts.find((workout) => getWorkoutOccurrenceKey(workout) === currentOccurrenceKey)
    : undefined
  if (byOccurrence) return byOccurrence

  const byScheduleAndName = previousProgram.workouts.find(
    (workout) =>
      (workout.weekIndex ?? null) === (currentWorkout.weekIndex ?? null) &&
      workout.scheduledDay === currentWorkout.scheduledDay &&
      normalizeProgramMatchLabel(workout.name) === currentName,
  )
  if (byScheduleAndName) return byScheduleAndName

  const bySchedule = previousProgram.workouts.find(
    (workout) =>
      (workout.weekIndex ?? null) === (currentWorkout.weekIndex ?? null) &&
      workout.scheduledDay === currentWorkout.scheduledDay,
  )
  if (bySchedule) return bySchedule

  return previousProgram.workouts.find((workout) => normalizeProgramMatchLabel(workout.name) === currentName)
}

function buildExerciseCoachUpdate(
  currentExercise: WorkoutExerciseRecord,
  previousExercise?: WorkoutExerciseRecord,
): CoachUpdate | undefined {
  if (!previousExercise) {
    return {
      field: "exercise",
      newValue: currentExercise.variation.exercise.name,
      text: "New exercise",
      type: "edit",
    }
  }

  const currentSets = currentExercise.sets.slice().sort((left, right) => left.setNumber - right.setNumber)
  const previousSets = previousExercise.sets.slice().sort((left, right) => left.setNumber - right.setNumber)
  const currentFirstSet = currentSets[0]
  const previousFirstSet = previousSets[0]
  const changes: string[] = []
  let primaryUpdate: CoachUpdate | undefined

  if (previousExercise.variationId !== currentExercise.variationId) {
    changes.push(`${previousExercise.variation.exercise.name} → ${currentExercise.variation.exercise.name}`)
    primaryUpdate = {
      field: "exercise",
      newValue: currentExercise.variation.exercise.name,
      oldValue: previousExercise.variation.exercise.name,
      text: "",
      type: "edit",
    }
  }

  if (previousSets.length !== currentSets.length) {
    changes.push(`Sets ${previousSets.length} → ${currentSets.length}`)
    primaryUpdate ??= {
      field: "sets",
      newValue: currentSets.length,
      oldValue: previousSets.length,
      text: "",
      type: "edit",
    }
  }

  if (currentFirstSet && previousFirstSet) {
    const previousReps = formatRepTargetForCoachUpdate(previousFirstSet)
    const currentReps = formatRepTargetForCoachUpdate(currentFirstSet)

    if (previousReps !== currentReps) {
      changes.push(`Reps ${previousReps} → ${currentReps}`)
      primaryUpdate ??= {
        field: "reps",
        newValue: currentReps,
        oldValue: previousReps,
        text: "",
        type: "edit",
      }
    }

    if (previousFirstSet.weight !== currentFirstSet.weight) {
      changes.push(
        `Weight ${formatNullablePlanNumber(previousFirstSet.weight)}kg → ${formatNullablePlanNumber(currentFirstSet.weight)}kg`,
      )
      primaryUpdate ??= {
        field: "weight",
        newValue: currentFirstSet.weight ?? "—",
        oldValue: previousFirstSet.weight ?? "—",
        text: "",
        type:
          typeof previousFirstSet.weight === "number" &&
          typeof currentFirstSet.weight === "number" &&
          currentFirstSet.weight < previousFirstSet.weight
            ? "weight_down"
            : "weight_up",
      }
    }

    if (previousFirstSet.rir !== currentFirstSet.rir) {
      changes.push(`RIR ${formatNullablePlanNumber(previousFirstSet.rir)} → ${formatNullablePlanNumber(currentFirstSet.rir)}`)
      primaryUpdate ??= {
        field: "rir",
        newValue: currentFirstSet.rir ?? "—",
        oldValue: previousFirstSet.rir ?? "—",
        text: "",
        type:
          typeof previousFirstSet.rir === "number" &&
          typeof currentFirstSet.rir === "number" &&
          currentFirstSet.rir > previousFirstSet.rir
            ? "rir_up"
            : "rir_down",
      }
    }
  }

  const previousTags = formatSetIntensityTagsForCoachUpdate(readSetIntensityAssignmentsFromSets(previousSets))
  const currentTags = formatSetIntensityTagsForCoachUpdate(readSetIntensityAssignmentsFromSets(currentSets))

  if (previousTags !== currentTags) {
    changes.push(`Method ${previousTags} → ${currentTags}`)
    primaryUpdate ??= {
      field: "intensityTag",
      newValue: currentTags,
      oldValue: previousTags,
      text: "",
      type: "edit",
    }
  }

  if (!primaryUpdate || changes.length === 0) return undefined

  return {
    ...primaryUpdate,
    text: changes.join(" · "),
  }
}

function normalizeCoachProgramInputSetCount(value: number) {
  return Math.max(1, Math.round(value))
}

function normalizeCoachProgramInputOptionalInt(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : undefined
}

function normalizeCoachProgramInputWeight(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : undefined
}

function buildExerciseCoachUpdateFromProgramInput(
  previousExercise: WorkoutExerciseRecord | undefined,
  nextExercise: CoachProgramInput["workouts"][number]["exercises"][number],
): CoachUpdate | undefined {
  if (!previousExercise) {
    return {
      field: "exercise",
      text: "New exercise",
      type: "edit",
    }
  }

  const previousSets = previousExercise.sets.slice().sort((left, right) => left.setNumber - right.setNumber)
  const previousFirstSet = previousSets[0]
  const changes: string[] = []
  let primaryUpdate: CoachUpdate | undefined

  if (previousExercise.variationId !== nextExercise.variationId) {
    changes.push("Exercise updated")
    primaryUpdate = {
      field: "exercise",
      text: "",
      type: "edit",
    }
  }

  const nextSetCount = normalizeCoachProgramInputSetCount(nextExercise.sets)
  if (previousSets.length !== nextSetCount) {
    changes.push(`Sets ${previousSets.length} → ${nextSetCount}`)
    primaryUpdate ??= {
      field: "sets",
      newValue: nextSetCount,
      oldValue: previousSets.length,
      text: "",
      type: "edit",
    }
  }

  if (previousFirstSet) {
    const nextRepTarget = normalizeRepTarget(nextExercise.reps, nextExercise.repsMin)
    const previousReps = formatRepTargetForCoachUpdate(previousFirstSet)
    const nextReps = nextRepTarget.repsMin ? `${nextRepTarget.repsMin}-${nextRepTarget.reps}` : String(nextRepTarget.reps)

    if (previousReps !== nextReps) {
      changes.push(`Reps ${previousReps} → ${nextReps}`)
      primaryUpdate ??= {
        field: "reps",
        newValue: nextReps,
        oldValue: previousReps,
        text: "",
        type: "edit",
      }
    }

    const nextWeight = normalizeCoachProgramInputWeight(nextExercise.weight)
    if ((previousFirstSet.weight ?? undefined) !== nextWeight) {
      changes.push(`Weight ${formatNullablePlanNumber(previousFirstSet.weight)}kg → ${formatNullablePlanNumber(nextWeight)}kg`)
      primaryUpdate ??= {
        field: "weight",
        newValue: nextWeight ?? "—",
        oldValue: previousFirstSet.weight ?? "—",
        text: "",
        type:
          typeof previousFirstSet.weight === "number" &&
          typeof nextWeight === "number" &&
          nextWeight < previousFirstSet.weight
            ? "weight_down"
            : "weight_up",
      }
    }

    const nextRir = normalizeCoachProgramInputOptionalInt(nextExercise.rir)
    if ((previousFirstSet.rir ?? undefined) !== nextRir) {
      changes.push(`RIR ${formatNullablePlanNumber(previousFirstSet.rir)} → ${formatNullablePlanNumber(nextRir)}`)
      primaryUpdate ??= {
        field: "rir",
        newValue: nextRir ?? "—",
        oldValue: previousFirstSet.rir ?? "—",
        text: "",
        type:
          typeof previousFirstSet.rir === "number" &&
          typeof nextRir === "number" &&
          nextRir > previousFirstSet.rir
            ? "rir_up"
            : "rir_down",
      }
    }
  }

  // Set 1 is compared above; the sets after it (a top set's back-off sets) may carry their own targets.
  if (previousSets.length === nextSetCount && nextSetCount > 1) {
    const nextPlan = resolveExerciseSetPlan(nextExercise, nextSetCount)
    if (!isSameSetPlan(previousSets.slice(1), nextPlan.slice(1))) {
      changes.push("Back-off sets updated")
      primaryUpdate ??= {
        field: "reps",
        text: "",
        type: "edit",
      }
    }
  }

  const previousTags = formatSetIntensityTagsForCoachUpdate(readSetIntensityAssignmentsFromSets(previousSets))
  const nextTags = formatSetIntensityTagsForCoachUpdate(
    normalizeSetIntensityAssignments(nextExercise.setIntensityTags, normalizeCoachProgramInputSetCount(nextExercise.sets)),
  )

  if (previousTags !== nextTags) {
    changes.push(`Method ${previousTags} → ${nextTags}`)
    primaryUpdate ??= {
      field: "intensityTag",
      newValue: nextTags,
      oldValue: previousTags,
      text: "",
      type: "edit",
    }
  }

  if (!primaryUpdate || changes.length === 0) return undefined

  return {
    ...primaryUpdate,
    text: changes.join(" · "),
  }
}

function hasWorkoutInputChanged(
  previousWorkout: WorkoutRecord,
  nextWorkout: CoachProgramInput["workouts"][number],
) {
  if ((previousWorkout.name.trim() || "") !== (nextWorkout.name.trim() || "")) return true
  if ((previousWorkout.duration ?? undefined) !== (nextWorkout.duration ? Math.max(1, Math.round(nextWorkout.duration)) : undefined)) return true
  if ((previousWorkout.scheduledDay ?? undefined) !== nextWorkout.scheduledDay) return true
  if ((previousWorkout.weekIndex ?? undefined) !== (nextWorkout.weekIndex == null ? undefined : normalizeWorkoutWeekIndex(nextWorkout.weekIndex) ?? undefined)) return true
  if (normalizeWorkoutScheduledDate(previousWorkout.scheduledDate) !== normalizeWorkoutScheduledDate(nextWorkout.scheduledDate ?? null)) return true

  const previousExercises = previousWorkout.exercises.slice().sort((left, right) => left.order - right.order)
  if (previousExercises.length !== nextWorkout.exercises.length) return true

  return nextWorkout.exercises.some((nextExercise, index) => {
    const previousExercise = previousExercises[index]
    if (!previousExercise) return true
    if (previousExercise.variationId !== nextExercise.variationId) return true

    const nextSetCount = normalizeCoachProgramInputSetCount(nextExercise.sets)
    if (previousExercise.sets.length !== nextSetCount) return true

    const previousSets = previousExercise.sets.slice().sort((left, right) => left.setNumber - right.setNumber)
    if (previousSets.length === 0) return true

    const previousTags = formatSetIntensityTagsForCoachUpdate(
      readSetIntensityAssignmentsFromSets(previousExercise.sets),
    )
    const nextTags = formatSetIntensityTagsForCoachUpdate(
      normalizeSetIntensityAssignments(nextExercise.setIntensityTags, nextSetCount),
    )

    return previousTags !== nextTags || !isSameSetPlan(previousSets, resolveExerciseSetPlan(nextExercise, nextSetCount))
  })
}

function isSameSetTarget(
  previous: Pick<WorkoutExerciseRecord["sets"][number], "rir" | "targetReps" | "targetRepsMin" | "weight"> | undefined,
  next: PlannedSetTarget | undefined,
) {
  if (!previous || !next) return previous === next
  return (
    (previous.targetRepsMin ?? undefined) === next.targetRepsMin &&
    previous.targetReps === next.targetReps &&
    (previous.rir ?? undefined) === next.rir &&
    (previous.weight ?? undefined) === next.weight
  )
}

function isSameSetPlan(
  previousSets: Array<Pick<WorkoutExerciseRecord["sets"][number], "rir" | "targetReps" | "targetRepsMin" | "weight">>,
  nextPlan: PlannedSetTarget[],
) {
  return previousSets.length === nextPlan.length && previousSets.every((set, index) => isSameSetTarget(set, nextPlan[index]))
}

function buildUpdatedWorkoutIdsForProgramInput(
  previousProgram: ProgramRecord,
  nextWorkouts: CoachProgramInput["workouts"],
  workoutRows: Prisma.WorkoutCreateManyInput[],
) {
  return nextWorkouts.flatMap((nextWorkout, index) => {
    const nextWorkoutId = workoutRows[index]?.id
    if (typeof nextWorkoutId !== "string") return []

    const previousWorkout = findPreviousWorkoutForCoachUpdate({
      name: nextWorkout.name,
      scheduledDay: nextWorkout.scheduledDay ?? null,
      scheduledDate: nextWorkout.scheduledDate ?? null,
      weekIndex: nextWorkout.weekIndex ?? null,
    }, previousProgram)

    if (!previousWorkout || hasWorkoutInputChanged(previousWorkout as WorkoutRecord, nextWorkout)) {
      return [nextWorkoutId]
    }

    return []
  })
}

function buildCoachUpdatePayloadForProgramInput(
  previousProgram: ProgramRecord,
  nextWorkouts: CoachProgramInput["workouts"],
  workoutRows: Prisma.WorkoutCreateManyInput[],
  exerciseRows: Prisma.WorkoutExerciseCreateManyInput[],
) {
  const payload: Record<string, Record<string, CoachUpdate>> = {}

  nextWorkouts.forEach((nextWorkout, workoutIndex) => {
    const nextWorkoutId = workoutRows[workoutIndex]?.id
    if (typeof nextWorkoutId !== "string") return

    const previousWorkout = findPreviousWorkoutForCoachUpdate({
      name: nextWorkout.name,
      scheduledDay: nextWorkout.scheduledDay ?? null,
      scheduledDate: nextWorkout.scheduledDate ?? null,
      weekIndex: nextWorkout.weekIndex ?? null,
    }, previousProgram)
    const previousExercises = previousWorkout
      ? previousWorkout.exercises.slice().sort((left, right) => left.order - right.order)
      : []
    const nextExerciseRows = exerciseRows
      .filter((row) => row.workoutId === nextWorkoutId)
      .sort((left, right) => Number(left.order ?? 0) - Number(right.order ?? 0))

    nextWorkout.exercises.forEach((nextExercise, exerciseIndex) => {
      const nextWorkoutExerciseId = nextExerciseRows[exerciseIndex]?.id
      if (typeof nextWorkoutExerciseId !== "string") return

      const update = buildExerciseCoachUpdateFromProgramInput(
        previousExercises[exerciseIndex] as WorkoutExerciseRecord | undefined,
        nextExercise,
      )

      if (!update) return

      payload[nextWorkoutId] ??= {}
      payload[nextWorkoutId][nextWorkoutExerciseId] = update
    })
  })

  return payload
}

async function buildCoachUpdatesForAdjustedWorkout(
  profile: SerializedProfile,
  workout: WorkoutWithProgramRecord,
) {
  const db = ensurePrisma()
  if (!workout.programId || !workout.program || workout.program.createdById === profile.id) {
    return undefined
  }

  const notification = await db.notification.findFirst({
    orderBy: {
      createdAt: "desc",
    },
    where: {
      relatedEntityId: workout.programId,
      relatedEntityType: "program",
      // Updates written before `program_updated` existed were typed `program_assigned`.
      type: { in: [NotificationType.program_updated, NotificationType.program_assigned] },
      userId: profile.id,
    },
  })
  const previousProgramId = readPreviousProgramIdFromMetadata(notification?.metadata ?? null)
  const storedUpdates = readCoachUpdatesByWorkoutIdFromMetadata(notification?.metadata ?? null).get(workout.id)

  if (storedUpdates && storedUpdates.size > 0) return storedUpdates

  if (!previousProgramId) return undefined

  const previousProgram = await db.program.findFirst({
    include: PROGRAM_INCLUDE,
    where: {
      createdById: workout.program.createdById,
      id: previousProgramId,
    },
  })

  if (!previousProgram) return undefined

  const previousWorkout = findPreviousWorkoutForCoachUpdate(workout, previousProgram as ProgramRecord)
  if (!previousWorkout) return undefined

  const previousExercises = previousWorkout.exercises.slice().sort((left, right) => left.order - right.order)
  const updates = new Map<string, CoachUpdate>()

  workout.exercises
    .slice()
    .sort((left, right) => left.order - right.order)
    .forEach((currentExercise, index) => {
      const update = buildExerciseCoachUpdate(currentExercise as WorkoutExerciseRecord, previousExercises[index] as WorkoutExerciseRecord | undefined)
      if (update) updates.set(currentExercise.id, update)
    })

  return updates.size > 0 ? updates : undefined
}

async function buildCoachUpdateWorkoutIdsForAssignments(
  profile: SerializedProfile,
  assignments: TraineeProgramAssignmentWithWorkouts[],
) {
  const db = ensurePrisma()
  const coachAssignments = assignments.filter((assignment) => assignment.program.createdById !== profile.id)
  const programIds = Array.from(new Set(coachAssignments.map((assignment) => assignment.programId)))
  const updateWorkoutIds = new Set<string>()

  if (programIds.length === 0) return updateWorkoutIds

  const notifications = await db.notification.findMany({
    orderBy: {
      createdAt: "desc",
    },
    where: {
      relatedEntityId: {
        in: programIds,
      },
      relatedEntityType: "program",
      // Updates written before `program_updated` existed were typed `program_assigned`.
      type: { in: [NotificationType.program_updated, NotificationType.program_assigned] },
      userId: profile.id,
    },
  })
  const previousProgramIdByProgramId = new Map<string, string>()

  notifications.forEach((notification) => {
    readUpdatedWorkoutIdsFromMetadata(notification.metadata).forEach((workoutId) => updateWorkoutIds.add(workoutId))

    if (!notification.relatedEntityId || previousProgramIdByProgramId.has(notification.relatedEntityId)) {
      return
    }

    const previousProgramId = readPreviousProgramIdFromMetadata(notification.metadata)
    if (previousProgramId) {
      previousProgramIdByProgramId.set(notification.relatedEntityId, previousProgramId)
    }
  })

  const previousProgramIds = Array.from(new Set(previousProgramIdByProgramId.values()))
  if (previousProgramIds.length === 0) return updateWorkoutIds

  const previousPrograms = await db.program.findMany({
    include: PROGRAM_INCLUDE,
    where: {
      id: {
        in: previousProgramIds,
      },
    },
  })
  const previousProgramById = new Map(previousPrograms.map((program) => [program.id, program as ProgramRecord]))

  coachAssignments.forEach((assignment) => {
    const previousProgramId = previousProgramIdByProgramId.get(assignment.programId)
    const previousProgram = previousProgramId ? previousProgramById.get(previousProgramId) : undefined

    if (!previousProgram || previousProgram.createdById !== assignment.program.createdById) {
      return
    }

    ;(assignment.program.workouts as WorkoutRecord[]).forEach((currentWorkout) => {
      const previousWorkout = findPreviousWorkoutForCoachUpdate(currentWorkout, previousProgram)

      if (!previousWorkout) {
        updateWorkoutIds.add(currentWorkout.id)
        return
      }

      const currentExercises = currentWorkout.exercises.slice().sort((left, right) => left.order - right.order)
      const previousExercises = previousWorkout.exercises.slice().sort((left, right) => left.order - right.order)
      const hasExerciseCountChange = currentExercises.length !== previousExercises.length
      const hasExerciseUpdate = currentExercises.some((currentExercise, index) =>
        Boolean(buildExerciseCoachUpdate(currentExercise as WorkoutExerciseRecord, previousExercises[index] as WorkoutExerciseRecord | undefined)),
      )

      if (hasExerciseCountChange || hasExerciseUpdate) {
        updateWorkoutIds.add(currentWorkout.id)
      }
    })
  })

  return updateWorkoutIds
}

function roundMealValue(value: number, fractionDigits = 1) {
  const factor = 10 ** fractionDigits
  return Math.round(value * factor) / factor
}

/**
 * `viewerId` marks the workouts as the viewer's own when they authored the
 * program, which is what the trainee UI keys editing off. Coach endpoints omit
 * it, so their view stays `isPersonal: false` as before.
 */
function serializeProgram(program: ProgramRecord, options?: { viewerId?: string }) {
  const isPersonal = Boolean(options?.viewerId && program.createdById === options.viewerId)

  return {
    assignedTo: program.assignments.map((assignment) => assignment.userId),
    assignedTrainees: program.assignments.map((assignment) => ({
      assignedAt: assignment.assignedAt,
      avatar: assignment.user.avatar,
      email: assignment.user.email,
      fitnessGoals: assignment.user.fitnessGoals,
      id: assignment.user.id,
      name: assignment.user.name,
    })),
    archivedAt: program.archivedAt ?? null,
    createdAt: program.createdAt,
    createdBy: program.createdById,
    description: program.description ?? undefined,
    difficulty: program.difficulty,
    duration: program.duration,
    googleSpreadsheetId: program.googleSpreadsheetId ?? undefined,
    googleSheetName: program.googleSheetName ?? undefined,
    forkedFromProgramId: program.forkedFromProgramId ?? undefined,
    goal: program.goal ?? undefined,
    id: program.id,
    name: program.name,
    startDate: program.startDate ? formatUtcDateOnly(program.startDate) : undefined,
    workouts: program.workouts
      .slice()
      .sort((left, right) => {
        const weekDiff = (left.weekIndex ?? 0) - (right.weekIndex ?? 0)
        return weekDiff !== 0 ? weekDiff : (left.scheduledDay ?? 7) - (right.scheduledDay ?? 7)
      })
      .map((workout) => serializeWorkout(workout, { isPersonal })),
    workoutsPerWeek: program.workoutsPerWeek,
  }
}

function serializeCoachRequest(request: {
  coachId: string
  createdAt: Date
  id: string
  initiatedBy: CoachRequestInitiator
  status: CoachRequestStatus
  trainee: Pick<User, "avatar" | "email" | "fitnessGoals" | "id" | "name">
  traineeId: string
}) {
  return {
    coachId: request.coachId,
    createdAt: request.createdAt,
    id: request.id,
    initiatedBy: request.initiatedBy,
    status: request.status,
    trainee: {
      avatar: request.trainee.avatar,
      email: request.trainee.email,
      fitnessGoals: request.trainee.fitnessGoals,
      id: request.trainee.id,
      name: request.trainee.name,
    },
    traineeId: request.traineeId,
  }
}

function serializeBodyMetricEntry(entry: BodyMetricRecord) {
  return {
    armCm: entry.armCm ?? undefined,
    bodyFatPct: entry.bodyFatPct ?? undefined,
    chestCm: entry.chestCm ?? undefined,
    coachId: entry.coachId ?? undefined,
    coachName: entry.coach?.name ?? undefined,
    createdAt: entry.createdAt,
    hipsCm: entry.hipsCm ?? undefined,
    id: entry.id,
    note: entry.note ?? undefined,
    recordedAt: entry.recordedAt,
    source: entry.source ?? undefined,
    thighCm: entry.thighCm ?? undefined,
    waistCm: entry.waistCm ?? undefined,
    weightKg: entry.weightKg ?? undefined,
  }
}

function serializeCoachCheckIn(entry: CoachCheckInRecord) {
  return {
    adherenceScore: entry.adherenceScore ?? undefined,
    checkInDate: entry.checkInDate,
    coachId: entry.coachId,
    coachName: entry.coach.name,
    createdAt: entry.createdAt,
    energyScore: entry.energyScore ?? undefined,
    feedback: entry.feedback,
    id: entry.id,
    moodScore: entry.moodScore ?? undefined,
    nextFocus: entry.nextFocus ?? undefined,
    recoveryScore: entry.recoveryScore ?? undefined,
    summary: entry.summary ?? undefined,
  }
}

function serializeWorkoutLogComment(comment: WorkoutLogCommentRecord) {
  return {
    authorAvatar: comment.author.avatar ?? undefined,
    authorId: comment.authorId,
    authorName: comment.author.name,
    content: comment.content,
    createdAt: comment.createdAt,
    id: comment.id,
    updatedAt: comment.updatedAt,
  }
}

function serializeWorkoutLog(log: WorkoutLogRecord) {
  const snapshotWorkout =
    log.workoutSnapshot && typeof log.workoutSnapshot === "object" && !Array.isArray(log.workoutSnapshot)
      ? (log.workoutSnapshot as {
          duration?: number
          id?: string
          name?: string
          notes?: string
          programId?: string
          scheduledDate?: string
          scheduledDay?: number
          weekIndex?: number
        })
      : null

  const snapshotExercises =
    Array.isArray(log.exerciseSnapshot)
      ? (log.exerciseSnapshot as ReturnType<typeof serializeWorkout>["exercises"])
      : null

  return {
    comments: (log.comments ?? []).map((comment) => serializeWorkoutLogComment(comment as WorkoutLogCommentRecord)),
    completedAt: log.completedAt,
    exercises: snapshotExercises ?? (log.workout ? serializeWorkout(log.workout).exercises : []),
    id: log.id,
    notes: log.notes ?? undefined,
    plannedDate: log.plannedDate ? formatUtcDateOnly(log.plannedDate) : undefined,
    programId: log.programId ?? snapshotWorkout?.programId,
    startedAt: log.startedAt,
    totalVolume: log.totalVolume ?? undefined,
    workout: log.workout
      ? serializeWorkout(log.workout)
      : {
          duration: snapshotWorkout?.duration,
          exercises: snapshotExercises ?? [],
          id: snapshotWorkout?.id ?? log.workoutId ?? log.id,
          name: snapshotWorkout?.name ?? "Workout",
          notes: snapshotWorkout?.notes,
          programId: snapshotWorkout?.programId,
          scheduledDate: snapshotWorkout?.scheduledDate,
          scheduledDay: snapshotWorkout?.scheduledDay,
          weekIndex: snapshotWorkout?.weekIndex,
        },
  }
}

type SerializedWorkoutLog = ReturnType<typeof serializeWorkoutLog>
type WorkoutLogSheetUser = Pick<SerializedProfile, "email" | "id" | "name">

function buildWorkoutLogSheetRows(
  logs: SerializedWorkoutLog[],
  options: { coachName?: string; trainee: WorkoutLogSheetUser },
): Array<Record<string, unknown>> {
  const sheetRows: Array<Record<string, unknown>> = []

  logs.forEach((log) => {
    const baseRow = {
      coachName: options.coachName ?? "",
      completedAt: log.completedAt?.toISOString() ?? "",
      logId: log.id,
      notes: log.notes ?? "",
      plannedDate: log.plannedDate ?? "",
      startedAt: log.startedAt.toISOString(),
      totalVolume: log.totalVolume ?? 0,
      traineeEmail: options.trainee.email,
      traineeId: options.trainee.id,
      traineeName: options.trainee.name,
      workoutId: log.workout.id,
      workoutKind: "kind" in log.workout ? log.workout.kind ?? "" : "",
      workoutName: log.workout.name,
    }

    log.exercises.forEach((exercise, exerciseIndex) => {
      const exerciseName = exercise.exercise?.name ?? ""
      const variationName = exercise.variation?.name ?? ""
      const muscleGroup = exercise.exercise?.muscleGroup ?? ""

      if (!exercise.sets.length) {
        sheetRows.push({
          ...baseRow,
          actualReps: "",
          completed: "",
          exerciseIndex: exerciseIndex + 1,
          exerciseName,
          muscleGroup,
          rir: "",
          setNumber: "",
          targetReps: "",
          targetRepsMin: "",
          variationName,
          weight: "",
        })
        return
      }

      exercise.sets.forEach((set) => {
        sheetRows.push({
        ...baseRow,
        actualReps: set.actualReps ?? "",
        completed: set.completed,
        exerciseIndex: exerciseIndex + 1,
        exerciseName,
        muscleGroup,
        rir: set.rir ?? "",
        setNumber: set.setNumber,
        targetReps: set.targetReps,
        targetRepsMin: set.targetRepsMin ?? "",
        variationName,
        weight: set.weight ?? "",
        })
      })
    })

    if (!log.exercises.length) {
      sheetRows.push({
      ...baseRow,
      actualReps: "",
      completed: "",
      exerciseIndex: "",
      exerciseName: "",
      muscleGroup: "",
      rir: "",
      setNumber: "",
      targetReps: "",
      targetRepsMin: "",
      variationName: "",
      weight: "",
      })
    }
  })

  return sheetRows
}

async function exportWorkoutLogsToN8n(input: {
  event: "trainee_workout_logs_export" | "coach_trainee_workout_logs_export"
  exportedBy: SerializedProfile
  filters: Record<string, unknown>
  logs: SerializedWorkoutLog[]
  trainee: WorkoutLogSheetUser
  coachName?: string
}) {
  if (!isN8nLogExportEnabled()) {
    throw new AuthServiceError("Chưa cấu hình N8N_LOGS_WEBHOOK_URL cho backend.", 400)
  }

  const rows = buildWorkoutLogSheetRows(input.logs, {
    coachName: input.coachName,
    trainee: input.trainee,
  })

  const response = await sendWebhookPayloadToN8n({
    timestamp: new Date().toISOString(),
    source: "backend",
    event: input.event,
    exportedBy: {
      email: input.exportedBy.email,
      id: input.exportedBy.id,
      name: input.exportedBy.name,
    },
    filters: input.filters,
    rowCount: rows.length,
    rows,
  })

  if (!response.ok) {
    throw new AuthServiceError("Không thể gửi workout logs sang n8n webhook.", 502)
  }

  return {
    exported: true,
    logCount: input.logs.length,
    rowCount: rows.length,
    webhookStatusCode: response.statusCode,
  }
}

function getScheduleEntryDurationLabel(
  workout: { duration?: number } | null,
  log: ReturnType<typeof serializeWorkoutLog> | null,
  now = new Date(),
) {
  if (log?.completedAt) {
    return `${Math.max(1, Math.floor((log.completedAt.getTime() - log.startedAt.getTime()) / 60000))}m`
  }

  if (log) {
    return `${Math.max(1, Math.floor((now.getTime() - log.startedAt.getTime()) / 60000))}m so far`
  }

  if (workout?.duration) {
    return `${workout.duration}m`
  }

  return undefined
}

function getScheduleOccurrenceKey(workoutId: string, plannedDateKey: string) {
  return `${workoutId}:${plannedDateKey}`
}

function normalizeScheduleMatchText(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ")
}

function getWorkoutCompletionMatchKeys(workout: { id: string; name: string; scheduledDay?: number }) {
  const keys = [`id:${workout.id}`]
  const normalizedName = normalizeScheduleMatchText(workout.name)

  if (normalizedName) {
    keys.push(`name:${normalizedName}`)

    if (typeof workout.scheduledDay === "number") {
      keys.push(`day:${workout.scheduledDay}:name:${normalizedName}`)
    }
  }

  return keys
}

function getRecurringWorkoutPlannedDateKey(workout: { scheduledDate?: string; scheduledDay?: number }, weekStart: Date) {
  const scheduledDay = !workout.scheduledDate && typeof workout.scheduledDay === "number" ? workout.scheduledDay : null

  if (scheduledDay == null) {
    return null
  }

  const displayIndex = DISPLAY_WEEKDAY_ORDER.indexOf(scheduledDay)

  if (displayIndex < 0) {
    return null
  }

  return formatUtcDateOnly(addUtcDays(weekStart, displayIndex))
}

/**
 * The day a program's week 1 begins for one trainee.
 *
 * A coach-set `startDate` pins every trainee to the same calendar week. Without
 * one the anchor stays the trainee's own assignment, which is how every program
 * behaved before the field existed.
 */
function normalizeProgramStartDateInput(value: string | null | undefined) {
  if (value == null || value.trim() === "") return null

  const parsed = parseScheduledDateInput(value)

  if (!parsed) {
    throw new AuthServiceError("Ngày bắt đầu chương trình không hợp lệ.", 400)
  }

  return parsed
}

/**
 * The day key a program's week 1 is anchored to. `startDate` is already a day key;
 * `assignedAt` is an instant, so it becomes the client's calendar day it fell on.
 */
/**
 * The phase of the trainee's program in the week a session was trained, as the
 * volume engine computes it. Null outside a program or without a goal.
 */
async function resolveSessionPhase(
  program: { createdAt: Date; duration: number; goal: Parameters<typeof normalizeTrainingGoal>[0]; id: string; startDate: Date | null } | null,
  profile: SerializedProfile,
  startedAt: Date,
) {
  if (!program) return null
  const assignment = await ensurePrisma().programAssignment.findUnique({
    select: { assignedAt: true },
    where: { programId_userId: { programId: program.id, userId: profile.id } },
  })
  const anchor = startOfUtcWeek(program.startDate ?? assignment?.assignedAt ?? program.createdAt)
  const elapsedWeeks = Math.floor((startOfUtcWeek(clientCalendarDay(startedAt)).getTime() - anchor.getTime()) / (7 * 24 * 60 * 60 * 1000))
  if (elapsedWeeks < 0) return null
  const goal = normalizeTrainingGoal(program.goal, profile.fitnessGoals ?? [])
  return policyForTrainingGoal(goal, elapsedWeeks, Math.max(1, Math.round(program.duration)))?.phase ?? null
}

function resolveProgramAnchorDate(startDate: Date | null | undefined, assignedAt: Date) {
  return startDate ?? clientCalendarDay(assignedAt)
}

/**
 * Whether the program has reached `weekStart` yet.
 *
 * `getAssignmentWeekIndex` clamps a negative elapsed count to week 0, which is
 * right for an assignment (nobody is before their own assignment week) but wrong
 * for a coach-set start date in the future: without this the program would serve
 * its first week immediately. The client's `resolveProgramWeekForWeekStart`
 * already reports `before` for the same case, so the two would disagree.
 */
function hasAssignmentStarted(anchorDate: Date, weekStart: Date) {
  return weekStart.getTime() >= startOfUtcWeek(anchorDate).getTime()
}

/**
 * The start date a coach program has not reached yet, or null if it is open.
 *
 * Week-based, deliberately the same rule as selectVisibleWorkoutsForAssignmentWeek:
 * a program starting on a Monday is open for that whole week, and a trainee is
 * never shown a session they would then be refused when they try to save it.
 *
 * Only an explicit start date locks anything. Without one the anchor is the
 * assignment date, which is always in the past — and a trainee's own routines
 * are theirs to run whenever they like.
 */
function resolveProgramLockDate(
  program: { createdById: string; startDate: Date | null } | null | undefined,
  traineeId: string,
  /** The week being judged. Defaults to the trainee's current one. */
  weekStart: Date = startOfUtcWeek(clientCalendarDay()),
) {
  if (!program || program.createdById === traineeId || !program.startDate) return null
  if (hasAssignmentStarted(program.startDate, weekStart)) return null

  return program.startDate
}

function getAssignmentWeekIndex(assignedAt: Date, weekStart: Date, duration: number) {
  const assignmentWeekStart = startOfUtcWeek(assignedAt)
  const elapsedWeeks = Math.floor((weekStart.getTime() - assignmentWeekStart.getTime()) / (DAY_IN_MS * 7))
  const lastWeekIndex = Math.max(0, Math.round(duration) - 1)

  return Math.max(0, Math.min(lastWeekIndex, elapsedWeeks))
}

// A program ends once the trainee is past its final week. After that, recurring
// program workouts no longer appear (no infinite repeat of the last week) — the
// coach must extend or assign a new program.
function isAssignmentProgramFinished(assignedAt: Date, weekStart: Date, duration: number) {
  const assignmentWeekStart = startOfUtcWeek(assignedAt)
  const elapsedWeeks = Math.floor((weekStart.getTime() - assignmentWeekStart.getTime()) / (DAY_IN_MS * 7))
  const lastWeekIndex = Math.max(0, Math.round(duration) - 1)

  return elapsedWeeks > lastWeekIndex
}

// A workout with no weekIndex belongs to week 1. The AI generator authors only
// week 0 and expects it to repeat, and older rows predate the column, so NULL
// must not be read as "belongs to no week".
function normalizeWeekIndexForVisibility(weekIndex: number | null | undefined) {
  return typeof weekIndex === "number" && Number.isFinite(weekIndex) ? Math.max(0, Math.round(weekIndex)) : 0
}

function resolveProgramWorkoutPlannedDate(
  workout: Pick<WorkoutRecord, "scheduledDate" | "scheduledDay" | "weekIndex">,
  anchorDate: Date | null | undefined,
) {
  if (workout.scheduledDate) return workout.scheduledDate
  if (!anchorDate || typeof workout.scheduledDay !== "number") return undefined

  const weekIndex = normalizeWeekIndexForVisibility(workout.weekIndex)
  const dayIndex = DISPLAY_WEEKDAY_ORDER.indexOf(workout.scheduledDay)
  if (dayIndex < 0) return undefined

  return addUtcDays(startOfUtcWeek(anchorDate), weekIndex * 7 + dayIndex)
}

/**
 * Whether a program is only the wrapper around one ad-hoc routine.
 *
 * `createPersonalWorkoutForTrainee` stores a routine as a synthetic one-week,
 * one-workout program, and that has to keep reading as a loose routine rather
 * than as a plan. Ownership alone cannot be the test, because a trainee also
 * owns an accepted AI program — a real multi-week plan that should behave
 * exactly like a coach's. Shape alone cannot be the test either: a coach's
 * one-week program is a plan with a start date, not a routine.
 */
function isStandaloneRoutineProgram(
  program: { createdById: string; duration: number; workoutCount: number },
  viewerId: string,
) {
  return (
    program.createdById === viewerId && program.workoutCount <= 1 && Math.round(program.duration) <= 1
  )
}

/**
 * Picks the workouts a trainee should see this week.
 *
 * Resolving one workout at a time is not enough: deciding whether a week is
 * missing requires knowing which weeks the program actually authored. A program
 * that stops short — the AI generator writing only week 0, or a coach filling
 * W1-W3 of an eight-week plan — repeats its last authored week rather than
 * going blank.
 */
function selectVisibleWorkoutsForAssignmentWeek<T extends Pick<WorkoutRecord, "scheduledDate" | "weekIndex">>(
  workouts: T[],
  /** The program's start date when the coach set one, else the assignment date. */
  anchorDate: Date,
  programDuration: number,
  weekStart: Date,
  /** True only for the synthetic program behind a trainee's own routines. */
  isStandaloneRoutine: boolean,
): T[] {
  const duration = Math.max(1, Math.round(programDuration))

  // A trainee's own routines live in a synthetic one-week program and recur
  // forever. Reading that as "duration <= 1" also exempted every one-week coach
  // program, which then repeated past its last week and ignored its start date.
  if (isStandaloneRoutine) {
    return workouts
  }

  const datedWorkouts = workouts.filter((workout) => workout.scheduledDate)

  // Before the program starts and after it ends, only workouts pinned to a real
  // date show. Recurring sessions belong to the weeks the program actually runs.
  if (!hasAssignmentStarted(anchorDate, weekStart)) {
    return datedWorkouts
  }

  if (isAssignmentProgramFinished(anchorDate, weekStart, duration)) {
    return datedWorkouts
  }

  const recurringWorkouts = workouts.filter((workout) => !workout.scheduledDate)
  const authoredWeeks = new Set(recurringWorkouts.map((workout) => normalizeWeekIndexForVisibility(workout.weekIndex)))

  if (authoredWeeks.size === 0) {
    return datedWorkouts
  }

  const currentWeekIndex = getAssignmentWeekIndex(anchorDate, weekStart, duration)
  const weeksAtOrBefore = Array.from(authoredWeeks).filter((weekIndex) => weekIndex <= currentWeekIndex)
  const effectiveWeekIndex =
    weeksAtOrBefore.length > 0 ? Math.max(...weeksAtOrBefore) : Math.min(...Array.from(authoredWeeks))

  return workouts.filter(
    (workout) =>
      Boolean(workout.scheduledDate) || normalizeWeekIndexForVisibility(workout.weekIndex) === effectiveWeekIndex,
  )
}

function getLogPlannedDateKey(log: ReturnType<typeof serializeWorkoutLog>) {
  if (log.plannedDate) {
    return log.plannedDate
  }

  const scheduledDay =
    !log.workout.scheduledDate && typeof log.workout.scheduledDay === "number" ? log.workout.scheduledDay : null

  if (scheduledDay != null) {
    const startedDay = clientCalendarDay(log.startedAt)
    const dayOffset = (startedDay.getUTCDay() - scheduledDay + 7) % 7
    return formatUtcDateOnly(addUtcDays(startedDay, -dayOffset))
  }

  if (log.workout.scheduledDate) {
    return log.workout.scheduledDate
  }

  return formatClientDateKey(log.startedAt)
}

// Sequential weekly schedule: completed sessions show on the day they were actually
// trained; days with no session are simply empty (never "missed"). Each uncompleted
// recurring session is laid out, in program order, on the earliest free day that is at
// or after both today and its coach-assigned weekday — so an on-track week keeps the
// coach's layout (including rest days), while a behind week slides the remaining sessions
// forward onto the following days.
export function buildSerializedScheduleEntriesForWeek({
  logs,
  todayStart,
  weekStart,
  workouts,
}: {
  logs: Array<ReturnType<typeof serializeWorkoutLog>>
  todayStart: Date
  weekStart: Date
  workouts: Array<ReturnType<typeof serializeWorkout>>
}) {
  const now = new Date()
  const todayKey = formatUtcDateOnly(todayStart)
  const weekStartKey = formatUtcDateOnly(weekStart)
  const weekEndKey = formatUtcDateOnly(addUtcDays(weekStart, 7))

  const cells = DISPLAY_WEEKDAY_ORDER.map((weekday, displayIndex) => {
    const date = addUtcDays(weekStart, displayIndex)
    return { date, dateKey: formatUtcDateOnly(date), weekday }
  })

  const todayIndex = (() => {
    const found = cells.findIndex((cell) => cell.dateKey === todayKey)
    if (found >= 0) return found
    return todayKey < weekStartKey ? -1 : cells.length
  })()

  // First workout actually started on each day this week.
  const logByDay = new Map<string, ReturnType<typeof serializeWorkoutLog>>()
  for (const log of logs) {
    const key = formatClientDateKey(log.startedAt)
    if (!logByDay.has(key)) {
      logByDay.set(key, log)
    }
  }
  const completedOccurrenceKeys = new Set<string>()
  const completedWorkoutMatchKeysForWeek = new Set<string>()
  const coachUpdatedWorkoutMatchKeys = new Set<string>()
  workouts
    .filter((workout) => workout.hasCoachUpdate)
    .forEach((workout) => getWorkoutCompletionMatchKeys(workout).forEach((key) => coachUpdatedWorkoutMatchKeys.add(key)))

  for (const log of logs) {
    const startedKey = formatClientDateKey(log.startedAt)
    const startedInWeek = startedKey >= weekStartKey && startedKey < weekEndKey
    const plannedDateKey = getLogPlannedDateKey(log)
    const plannedInWeek = plannedDateKey >= weekStartKey && plannedDateKey < weekEndKey

    if (plannedInWeek) {
      completedOccurrenceKeys.add(getScheduleOccurrenceKey(log.workout.id, plannedDateKey))
    }
    // A workout started in this week counts as this week's completion for its
    // recurring signature, even when plannedDate spilled into a previous week
    // (catch-up sessions) — prevents the same recurring session from also being
    // rolled forward onto a later day this week.
    if (startedInWeek || plannedInWeek) {
      getWorkoutCompletionMatchKeys(log.workout).forEach((key) => completedWorkoutMatchKeysForWeek.add(key))
    }
  }

  // One-off workouts pinned to a specific date stay on that date.
  const oneOffByDay = new Map<string, ReturnType<typeof serializeWorkout>>()
  for (const workout of workouts) {
    if (workout.scheduledDate) {
      oneOffByDay.set(workout.scheduledDate, workout)
    }
  }

  // Uncompleted recurring program sessions, in coach weekday order.
  const remaining = workouts
    .filter((workout) => {
      const plannedDateKey = getRecurringWorkoutPlannedDateKey(workout, weekStart)

      return Boolean(
        plannedDateKey &&
          !completedOccurrenceKeys.has(getScheduleOccurrenceKey(workout.id, plannedDateKey)) &&
          !getWorkoutCompletionMatchKeys(workout).some((key) => completedWorkoutMatchKeysForWeek.has(key)),
      )
    })
    .sort((left, right) => DISPLAY_WEEKDAY_ORDER.indexOf(left.scheduledDay as number) - DISPLAY_WEEKDAY_ORDER.indexOf(right.scheduledDay as number))

  const occupied = cells.map((cell) => logByDay.has(cell.dateKey) || oneOffByDay.has(cell.dateKey))
  const assigned = new Array<ReturnType<typeof serializeWorkout> | null>(cells.length).fill(null)

  for (const session of remaining) {
    const schedIndex = DISPLAY_WEEKDAY_ORDER.indexOf(session.scheduledDay as number)
    const start = Math.max(0, todayIndex < 0 ? schedIndex : Math.max(todayIndex, schedIndex))
    for (let i = start; i < cells.length; i += 1) {
      if (!occupied[i]) {
        occupied[i] = true
        assigned[i] = session
        break
      }
    }
  }

  return cells.map((cell, index) => {
    const isPast = cell.dateKey < todayKey
    const isToday = cell.dateKey === todayKey
    const log = logByDay.get(cell.dateKey) ?? null

    if (log) {
      const logHasCoachUpdate = getWorkoutCompletionMatchKeys(log.workout).some((key) => coachUpdatedWorkoutMatchKeys.has(key))
      const entryWorkout = logHasCoachUpdate ? { ...log.workout, hasCoachUpdate: true } : log.workout

      return {
        date: cell.dateKey,
        durationLabel: getScheduleEntryDurationLabel(entryWorkout, log, now),
        isCatchUp: false,
        isCompleted: true,
        isMissed: false,
        isRolledOver: false,
        isToday,
        log,
        source: "isPersonal" in entryWorkout && entryWorkout.isPersonal ? "self" : "coach",
        weekday: cell.weekday,
        workout: entryWorkout,
      }
    }

    const oneOff = oneOffByDay.get(cell.dateKey) ?? null
    if (oneOff) {
      return {
        date: cell.dateKey,
        durationLabel: getScheduleEntryDurationLabel(oneOff, null, now),
        isCatchUp: false,
        isCompleted: false,
        isMissed: isPast,
        isRolledOver: false,
        isToday,
        log: null,
        source: oneOff.isPersonal ? "self" : "coach",
        weekday: cell.weekday,
        workout: oneOff,
      }
    }

    const placed = assigned[index]
    const schedIndex = placed ? DISPLAY_WEEKDAY_ORDER.indexOf(placed.scheduledDay as number) : -1

    return {
      date: cell.dateKey,
      durationLabel: getScheduleEntryDurationLabel(placed, null, now),
      isCatchUp: Boolean(placed) && todayIndex >= 0 && schedIndex < todayIndex,
      isCompleted: false,
      isMissed: false,
      isRolledOver: false,
      isToday,
      log: null,
      source: placed?.isPersonal ? "self" : "coach",
      weekday: cell.weekday,
      workout: placed,
    }
  })
}

function serializeNotification(notification: NotificationRecord) {
  return {
    createdAt: notification.createdAt,
    id: notification.id,
    message: notification.message,
    metadata:
      notification.metadata && typeof notification.metadata === "object" && !Array.isArray(notification.metadata)
        ? (notification.metadata as Record<string, unknown>)
        : undefined,
    readAt: notification.readAt ?? undefined,
    relatedEntityId: notification.relatedEntityId ?? undefined,
    relatedEntityType: notification.relatedEntityType ?? undefined,
    scheduledFor: notification.scheduledFor,
    status: notification.status,
    title: notification.title,
    type: notification.type,
  }
}

function serializeCoachExercise(exercise: CoachExerciseRecord, profile: SerializedProfile) {
  const defaultVariation = exercise.variations.find((variation) => variation.isDefault) ?? exercise.variations[0]
  const usageCount = exercise.variations.reduce(
    (sum, variation) => sum + variation._count.workoutExercises,
    0,
  )
  const visibility = getExerciseSourceForProfile(exercise, profile)

  return {
    ...(defaultVariation
      ? serializePublicMuscleProfile({
          ...defaultVariation,
          muscleTargets: defaultVariation.muscleTargets,
        }, exercise.muscleGroup)
      : {
          primaryMuscles: [...legacyMuscleGroupToSlugs(exercise.muscleGroup)],
          secondaryMuscles: [],
        }),
    canManage: visibility.canManage,
    createdAt: exercise.createdAt,
    createdById: exercise.createdById ?? undefined,
    createdByName: exercise.createdBy?.name ?? undefined,
    equipment: defaultVariation?.equipment ?? undefined,
    id: exercise.id,
    // The library row shows the default variation, so its media stands in for the exercise.
    media: defaultVariation ? serializeExerciseMedia(defaultVariation.displayMetadata) : undefined,
    movementPattern: exercise.movementPattern ?? undefined,
    muscleGroup: exercise.muscleGroup,
    name: exercise.name,
    shareReviewNote: exercise.shareReviewNote ?? undefined,
    shareStatus: exercise.shareStatus,
    source: visibility.source,
    updatedAt: exercise.updatedAt,
    usageCount,
    variationId: defaultVariation?.id,
    variationName: defaultVariation?.name ?? "Default",
  }
}

function buildWeeklyCaloriesChart(meals: Array<Pick<Meal, "calories" | "recordedAt">>, targetCalories = DEFAULT_CALORIE_TARGET) {
  // The client's last 7 calendar days, oldest first; each meal counts on the day it was recorded.
  const today = clientCalendarDay()
  const totals = new Map<string, number>()

  meals.forEach((meal) => {
    const key = formatClientDateKey(meal.recordedAt)
    totals.set(key, (totals.get(key) ?? 0) + meal.calories)
  })

  return Array.from({ length: 7 }, (_value, index) => {
    const date = addUtcDays(today, index - 6)

    return {
      calories: totals.get(formatUtcDateOnly(date)) ?? 0,
      day: DAY_LABELS[date.getUTCDay()],
      target: targetCalories,
    }
  })
}



function normalizeRepTarget(reps: number, repsMin?: number | null, contextLabel?: string) {
  const normalizedReps = Number.isFinite(reps) ? Math.max(1, Math.round(reps)) : 1

  if (repsMin == null) {
    return {
      reps: normalizedReps,
    }
  }

  if (!Number.isFinite(repsMin)) {
    throw new AuthServiceError(
      `${contextLabel ? `${contextLabel}: ` : ""}Khoảng reps không hợp lệ. Giá trị bắt đầu phải là số nguyên dương.`,
      400,
    )
  }

  const normalizedRepsMin = Math.max(1, Math.round(repsMin))

  if (normalizedRepsMin >= normalizedReps) {
    throw new AuthServiceError(
      `${contextLabel ? `${contextLabel}: ` : ""}Khoảng reps không hợp lệ. Giá trị bắt đầu phải nhỏ hơn giá trị kết thúc.`,
      400,
    )
  }

  return {
    reps: normalizedReps,
    repsMin: normalizedRepsMin,
  }
}

type PlannedSetTarget = { rir?: number; targetReps: number; targetRepsMin?: number; weight?: number }

/**
 * What each set of an exercise is programmed for: the exercise's reps, weight
 * and RIR, except where a set has its own (`setTargets`), e.g. the back-off
 * sets after a top set.
 */
function resolveExerciseSetPlan(
  exercise: { reps: number; repsMin?: number; rir?: number; setTargets?: SetTargetAssignment[]; weight?: number },
  setCount: number,
  contextLabel?: string,
): PlannedSetTarget[] {
  const count = Math.max(1, Math.round(setCount))
  const base = normalizeRepTarget(exercise.reps, exercise.repsMin, contextLabel)
  const overrides = buildSetTargetMap(exercise.setTargets, count)

  return Array.from({ length: count }, (_value, setIndex) => {
    const override = overrides.get(setIndex + 1)
    const repTarget = override
      ? normalizeRepTarget(override.reps, override.repsMin, contextLabel ? `${contextLabel} / set ${setIndex + 1}` : undefined)
      : base

    // An override that leaves weight or RIR out keeps the exercise's.
    return {
      rir: normalizeCoachProgramInputOptionalInt(override?.rir ?? exercise.rir),
      targetReps: repTarget.reps,
      targetRepsMin: repTarget.repsMin,
      weight: normalizeCoachProgramInputWeight(override?.weight ?? exercise.weight),
    }
  })
}

function buildProgramTreeCreateManyData(
  programId: string,
  workouts: CoachProgramInput["workouts"],
  options?: { workoutIds?: Array<string | undefined> },
) {
  const workoutRows: Prisma.WorkoutCreateManyInput[] = []
  const exerciseRows: Prisma.WorkoutExerciseCreateManyInput[] = []
  const setRows: Prisma.ExerciseSetCreateManyInput[] = []

  workouts.forEach((workout, workoutIndex) => {
    const workoutId = options?.workoutIds?.[workoutIndex] ?? randomUUID()
    const workoutName = workout.name.trim() || `Day ${workoutIndex + 1}`
    const scheduledDate = workout.scheduledDate ? parseScheduledDateInput(workout.scheduledDate) : undefined

    workoutRows.push({
      duration: workout.duration ? Math.max(1, Math.round(workout.duration)) : undefined,
      id: workoutId,
      name: workoutName,
      programId,
      scheduledDate,
      scheduledDay: typeof workout.scheduledDay === "number" ? workout.scheduledDay : undefined,
      weekIndex:
        typeof workout.weekIndex === "number" && Number.isFinite(workout.weekIndex)
          ? Math.max(0, Math.round(workout.weekIndex))
          : undefined,
    })

    workout.exercises.forEach((exercise, exerciseIndex) => {
      const workoutExerciseId = randomUUID()
      const repTarget = normalizeRepTarget(
        exercise.reps,
        exercise.repsMin,
        `${workoutName || `Buổi ${workoutIndex + 1}`} / bài tập ${exerciseIndex + 1}`,
      )

      exerciseRows.push({
        id: workoutExerciseId,
        notes: exercise.notes?.trim() || undefined,
        order: exerciseIndex + 1,
        restTime:
          exercise.restTime != null && Number.isFinite(exercise.restTime)
            ? Math.max(0, Math.round(exercise.restTime))
            : undefined,
        variationId: exercise.variationId,
        workoutId,
      })

      const setCount = Math.max(1, Math.round(exercise.sets))
      const intensityTagBySetNumber = buildSetIntensityTagMap(exercise.setIntensityTags, setCount)
      const tempoBySetNumber = buildSetTempoMap(exercise.setTempos, setCount)
      const setPlan = resolveExerciseSetPlan(
        { ...exercise, ...repTarget },
        setCount,
        `${workoutName || `Buổi ${workoutIndex + 1}`} / bài tập ${exerciseIndex + 1}`,
      )

      setRows.push(
        ...setPlan.map((target, setIndex) => ({
          id: randomUUID(),
          intensityTag: intensityTagBySetNumber.get(setIndex + 1),
          tempo: tempoBySetNumber.get(setIndex + 1) ?? parseSetTempo(exercise.tempo),
          rir: target.rir,
          setNumber: setIndex + 1,
          targetReps: target.targetReps,
          targetRepsMin: target.targetRepsMin,
          weight: target.weight,
          workoutExerciseId,
        })),
      )
    })
  })

  return {
    exerciseRows,
    setRows,
    workoutRows,
  }
}

function addProgramIdToWorkoutSnapshot(snapshot: Prisma.JsonValue | null, programId: string) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return undefined
  }

  const snapshotObject = snapshot as Record<string, Prisma.JsonValue>
  if (snapshotObject.programId === programId) {
    return undefined
  }

  return {
    ...snapshotObject,
    programId,
  } satisfies Prisma.InputJsonObject
}

function getWorkoutSnapshotName(snapshot: Prisma.JsonValue | null) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return undefined

  const name = (snapshot as { name?: unknown }).name
  return typeof name === "string" ? normalizeProgramMatchLabel(name) : undefined
}

async function backfillWorkoutLogProgramContextForWorkouts(
  tx: Prisma.TransactionClient,
  programId: string,
  workoutIds: string[],
) {
  if (workoutIds.length === 0) return

  const logs = await tx.workoutLog.findMany({
    select: {
      id: true,
      programId: true,
      workoutSnapshot: true,
    },
    where: {
      workoutId: {
        in: workoutIds,
      },
    },
  })

  await Promise.all(
    logs.map((log) => {
      const workoutSnapshot = addProgramIdToWorkoutSnapshot(log.workoutSnapshot, programId)
      const data: Prisma.WorkoutLogUpdateInput = {}

      if (!log.programId) {
        data.programId = programId
      }

      if (workoutSnapshot) {
        data.workoutSnapshot = workoutSnapshot
      }

      if (Object.keys(data).length === 0) {
        return Promise.resolve()
      }

      return tx.workoutLog.update({
        data,
        where: {
          id: log.id,
        },
      })
    }),
  )
}

async function backfillLegacyWorkoutLogProgramContextForAssignments(
  tx: Prisma.TransactionClient,
  programId: string,
  assignments: ProgramRecord["assignments"],
  workoutRows: Prisma.WorkoutCreateManyInput[],
  durationWeeks: number,
) {
  if (assignments.length === 0 || workoutRows.length === 0) return

  const plannedByUserAndDateName = new Map<string, true>()
  const assignmentWindows = assignments.map((assignment) => {
    const baseMonday = startOfUtcWeek(clientCalendarDay(assignment.assignedAt))
    const end = addUtcDays(baseMonday, Math.max(1, Math.round(durationWeeks)) * 7)

    workoutRows.forEach((workout) => {
      const workoutName = typeof workout.name === "string" ? normalizeProgramMatchLabel(workout.name) : ""
      if (!workoutName) return

      let plannedDate: Date | undefined
      if (workout.scheduledDate instanceof Date) {
        plannedDate = workout.scheduledDate
      } else if (typeof workout.scheduledDate === "string") {
        plannedDate = parseScheduledDateInput(workout.scheduledDate)
      } else if (typeof workout.scheduledDay === "number") {
        plannedDate = addUtcDays(
          baseMonday,
          (normalizeWorkoutWeekIndex(Number(workout.weekIndex)) ?? 0) * 7 +
            (((workout.scheduledDay % 7) + 6) % 7),
        )
      }

      if (!plannedDate) return
      plannedByUserAndDateName.set(`${assignment.userId}|${formatUtcDateOnly(plannedDate)}|${workoutName}`, true)
    })

    return {
      end,
      start: baseMonday,
      userId: assignment.userId,
    }
  })

  const userIds = Array.from(new Set(assignmentWindows.map((window) => window.userId)))
  const earliestStart = assignmentWindows.reduce<Date | undefined>(
    (earliest, window) => (!earliest || window.start < earliest ? window.start : earliest),
    undefined,
  )
  const latestEnd = assignmentWindows.reduce<Date | undefined>(
    (latest, window) => (!latest || window.end > latest ? window.end : latest),
    undefined,
  )

  if (!earliestStart || !latestEnd || userIds.length === 0) return

  const logs = await tx.workoutLog.findMany({
    select: {
      id: true,
      plannedDate: true,
      userId: true,
      workoutSnapshot: true,
    },
    where: {
      plannedDate: {
        gte: earliestStart,
        lt: latestEnd,
      },
      programId: null,
      userId: {
        in: userIds,
      },
    },
  })

  await Promise.all(
    logs.map((log) => {
      if (!log.plannedDate) return Promise.resolve()
      const snapshotName = getWorkoutSnapshotName(log.workoutSnapshot)
      if (!snapshotName) return Promise.resolve()

      const key = `${log.userId}|${formatUtcDateOnly(log.plannedDate)}|${snapshotName}`
      if (!plannedByUserAndDateName.has(key)) return Promise.resolve()

      return tx.workoutLog.update({
        data: {
          programId,
          workoutSnapshot: addProgramIdToWorkoutSnapshot(log.workoutSnapshot, programId) ?? undefined,
        },
        where: {
          id: log.id,
        },
      })
    }),
  )
}




function resolveWorkoutLogPlannedDate(
  workout: Pick<WorkoutRecord, "scheduledDate" | "scheduledDay">,
  startedAt: Date,
  inputPlannedDate?: string | null,
) {
  if (inputPlannedDate?.trim()) {
    const plannedDate = parseScheduledDateInput(inputPlannedDate)

    if (!plannedDate) {
      throw new AuthServiceError("plannedDate không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
    }

    return plannedDate
  }

  if (workout.scheduledDate) {
    return workout.scheduledDate
  }

  // plannedDate is a day key, so a session belongs to the client's calendar day it started on.
  if (typeof workout.scheduledDay === "number") {
    const startedDay = clientCalendarDay(startedAt)
    const dayOffset = (startedDay.getUTCDay() - workout.scheduledDay + 7) % 7
    return addUtcDays(startedDay, -dayOffset)
  }

  return clientCalendarDay(startedAt)
}


function resolveBodyMetricRecordedAtFilter(options?: BodyMetricListOptions) {
  if (options?.from || options?.to) {
    const parsedFrom = options.from ? parseLocalDateInput(options.from) : undefined
    const parsedTo = options.to ? parseLocalDateInput(options.to) : undefined

    if (options.from && !parsedFrom) {
      throw new AuthServiceError("from không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
    }

    if (options.to && !parsedTo) {
      throw new AuthServiceError("to không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
    }

    if (!parsedFrom || !parsedTo) {
      throw new AuthServiceError("from và to là bắt buộc khi lọc body metrics theo range.", 400)
    }

    if (parsedTo <= parsedFrom) {
      throw new AuthServiceError("to phải lớn hơn from.", 400)
    }

    return {
      recordedAt: {
        gte: parsedFrom,
        lt: parsedTo,
      },
    }
  }

  const requestedDays = options?.days ?? 30
  const normalizedDays = requestedDays === 90 || requestedDays === 365 ? requestedDays : 30
  const window = toRecentWindow(normalizedDays)

  return {
    recordedAt: {
      gte: window.start,
      lte: window.end,
    },
  }
}





function matchesWorkoutHistoryExercise(snapshotExercise: WorkoutLogSnapshotExercise, workoutExercise: WorkoutExerciseRecord) {
  const snapshotVariationId = getSnapshotVariationId(snapshotExercise)

  if (snapshotVariationId) {
    return snapshotVariationId === workoutExercise.variation.id
  }

  const snapshotExerciseId = getSnapshotExerciseId(snapshotExercise)

  return workoutExercise.variation.isDefault && snapshotExerciseId === workoutExercise.variation.exercise.id
}

function buildPreviousSetPerformanceMap(
  snapshotExercise: WorkoutLogSnapshotExercise,
  log: { completedAt: Date | null; startedAt: Date },
  source: PreviousSetPerformanceSource,
) {
  const previousPerformanceBySetNumber = new Map<number, PreviousExerciseSetPerformance>()

  ;(snapshotExercise.sets ?? []).forEach((snapshotSet, index) => {
    if (!snapshotSet) {
      return
    }

    const parsedSetNumber = toFiniteNumber(snapshotSet.setNumber)
    const setNumber = parsedSetNumber != null ? Math.max(1, Math.round(parsedSetNumber)) : index + 1
    const actualReps = toFiniteNumber(snapshotSet.actualReps)
    const targetReps = toFiniteNumber(snapshotSet.targetReps)
    const reps = actualReps ?? (snapshotSet.completed === false ? undefined : targetReps)
    const weight = toFiniteNumber(snapshotSet.weight)
    const rir = toFiniteNumber(snapshotSet.rir)

    if (reps == null && weight == null) {
      return
    }

    previousPerformanceBySetNumber.set(setNumber, {
      completedAt: log.completedAt ?? log.startedAt,
      prescription: targetReps != null
        ? {
            repMax: targetReps,
            repMin: toFiniteNumber(snapshotSet.targetRepsMin) ?? null,
            // Logs saved before the target was recorded leave it unknown, not mismatched.
            targetRir: toFiniteNumber(snapshotSet.targetRir) ?? null,
            tempo: typeof snapshotSet.tempo === "string" ? snapshotSet.tempo : null,
          }
        : undefined,
      reps,
      rir: rir ?? undefined,
      source,
      weight,
    })
  })

  return previousPerformanceBySetNumber
}

/**
 * How far back a carried-over starting weight may come from. The same window the
 * AI assistant reads history over and the exercise pool calls recent, so none of
 * them disagree about what counts as recent — and old enough numbers simply stop
 * being offered.
 */
const SEED_PERFORMANCE_LOOKBACK_DAYS = RECENT_PERFORMANCE_WINDOW_DAYS

/**
 * The trainee's last load for these exercises from anywhere in their recent
 * training, for the first week of a program, when it has no history of its own
 * yet. Only ever a starting point: it is marked `carriedOver`, and the overload
 * engine will not progress from it.
 */
async function seedPreviousSetPerformanceFromOtherPrograms(
  profileId: string,
  workoutExercises: WorkoutExerciseRecord[],
  referenceDate: Date,
) {
  const db = ensurePrisma()
  const seededByWorkoutExerciseId = new Map<string, Map<number, PreviousExerciseSetPerformance>>()
  const since = addUtcDays(referenceDate, -SEED_PERFORMANCE_LOOKBACK_DAYS)
  let skip = 0

  while (true) {
    const logs = await db.workoutLog.findMany({
      orderBy: [{ startedAt: "desc" }, { createdAt: "desc" }],
      select: {
        completedAt: true,
        exerciseSnapshot: true,
        startedAt: true,
      },
      skip,
      take: 50,
      where: {
        // Deliberately unscoped. Excluding the current program would need a NOT
        // on a nullable column, which also drops the trainee's program-less
        // personal sessions — the very history this is here to find. Re-reading
        // those rows is harmless: only exercises the scoped pass found nothing
        // for get here, so nothing in that program can match them anyway.
        startedAt: {
          gte: since,
          lt: referenceDate,
        },
        userId: profileId,
      },
    })

    if (logs.length === 0) {
      break
    }

    for (const log of logs) {
      const snapshotExercises = parseWorkoutLogSnapshotExercises(log.exerciseSnapshot)

      for (const workoutExercise of workoutExercises) {
        if (seededByWorkoutExerciseId.has(workoutExercise.id)) {
          continue
        }

        const matchingSnapshotExercise = snapshotExercises.find((snapshotExercise) =>
          matchesWorkoutHistoryExercise(snapshotExercise, workoutExercise),
        )

        if (!matchingSnapshotExercise) {
          continue
        }

        const seededPerformance = buildPreviousSetPerformanceMap(matchingSnapshotExercise, log, "other_program")

        if (seededPerformance.size > 0) {
          seededByWorkoutExerciseId.set(workoutExercise.id, seededPerformance)
        }
      }
    }

    if (workoutExercises.every((workoutExercise) => seededByWorkoutExerciseId.has(workoutExercise.id))) {
      break
    }

    skip += logs.length
  }

  return seededByWorkoutExerciseId
}

async function buildPreviousSetPerformanceByWorkoutExercise(
  profileId: string,
  workoutExercises: WorkoutExerciseRecord[],
  scope: { programId: string | null; workoutId: string },
  referenceDate = new Date(),
) {
  if (workoutExercises.length === 0) {
    return new Map<string, Map<number, PreviousExerciseSetPerformance>>()
  }

  const db = ensurePrisma()
  // The client's calendar day exactly one week before the reference, as instants.
  const previousWeekday = addUtcDays(clientCalendarDay(referenceDate), -7)
  const previousWeekdayStart = clientDayStart(previousWeekday)
  const previousWeekdayEnd = clientDayStart(addUtcDays(previousWeekday, 1))
  const fallbackByWorkoutExerciseId = new Map<string, Map<number, PreviousExerciseSetPerformance>>()
  const preferredByWorkoutExerciseId = new Map<string, Map<number, PreviousExerciseSetPerformance>>()
  let skip = 0

  // Scope prev-performance lookup to the same program (or, for personal workouts
  // with no program, to the same workout template). This keeps "prev" meaningful
  // for the current program instead of leaking numbers from other programs the
  // trainee happened to run the same exercise in.
  const scopeFilter = scope.programId != null
    ? { programId: scope.programId }
    : { workoutId: scope.workoutId }

  while (true) {
    const logs = await db.workoutLog.findMany({
      orderBy: [{ startedAt: "desc" }, { createdAt: "desc" }],
      select: {
        completedAt: true,
        exerciseSnapshot: true,
        startedAt: true,
      },
      skip,
      take: 50,
      where: {
        ...scopeFilter,
        startedAt: {
          lt: referenceDate,
        },
        userId: profileId,
      },
    })

    if (logs.length === 0) {
      break
    }

    for (const log of logs) {
      const snapshotExercises = parseWorkoutLogSnapshotExercises(log.exerciseSnapshot)
      const isPreviousWeekdayLog = log.startedAt >= previousWeekdayStart && log.startedAt < previousWeekdayEnd

      for (const workoutExercise of workoutExercises) {
        const workoutExerciseId = workoutExercise.id

        if (preferredByWorkoutExerciseId.has(workoutExerciseId) && fallbackByWorkoutExerciseId.has(workoutExerciseId)) {
          continue
        }

        const matchingSnapshotExercise = snapshotExercises.find((snapshotExercise) =>
          matchesWorkoutHistoryExercise(snapshotExercise, workoutExercise),
        )

        if (!matchingSnapshotExercise) {
          continue
        }

        if (!fallbackByWorkoutExerciseId.has(workoutExerciseId)) {
          const fallbackPerformance = buildPreviousSetPerformanceMap(matchingSnapshotExercise, log, "most_recent")

          if (fallbackPerformance.size > 0) {
            fallbackByWorkoutExerciseId.set(workoutExerciseId, fallbackPerformance)
          }
        }

        if (isPreviousWeekdayLog && !preferredByWorkoutExerciseId.has(workoutExerciseId)) {
          const preferredPerformance = buildPreviousSetPerformanceMap(
            matchingSnapshotExercise,
            log,
            "same_weekday_last_week",
          )

          if (preferredPerformance.size > 0) {
            preferredByWorkoutExerciseId.set(workoutExerciseId, preferredPerformance)
          }
        }
      }
    }

    const allWorkoutExercisesResolved = workoutExercises.every(
      (workoutExercise) =>
        preferredByWorkoutExerciseId.has(workoutExercise.id) || fallbackByWorkoutExerciseId.has(workoutExercise.id),
    )
    const oldestLoadedLog = logs[logs.length - 1]

    if (allWorkoutExercisesResolved && oldestLoadedLog.startedAt < previousWeekdayStart) {
      break
    }

    skip += logs.length
  }

  // Only the exercises this program has said nothing about get a starting weight
  // carried over; anything it has answered for itself is left alone.
  const unresolvedWorkoutExercises = workoutExercises.filter(
    (workoutExercise) =>
      !preferredByWorkoutExerciseId.has(workoutExercise.id) && !fallbackByWorkoutExerciseId.has(workoutExercise.id),
  )
  const seededByWorkoutExerciseId = unresolvedWorkoutExercises.length > 0
    ? await seedPreviousSetPerformanceFromOtherPrograms(profileId, unresolvedWorkoutExercises, referenceDate)
    : new Map<string, Map<number, PreviousExerciseSetPerformance>>()

  return workoutExercises.reduce<Map<string, Map<number, PreviousExerciseSetPerformance>>>((accumulator, workoutExercise) => {
    const preferredPerformance = preferredByWorkoutExerciseId.get(workoutExercise.id)
    const fallbackPerformance = fallbackByWorkoutExerciseId.get(workoutExercise.id)
    const seededPerformance = seededByWorkoutExerciseId.get(workoutExercise.id)

    if (preferredPerformance || fallbackPerformance || seededPerformance) {
      const mergedPerformance = new Map<number, PreviousExerciseSetPerformance>()

      // Weakest first: anything this program knows outranks a carried-over weight.
      seededPerformance?.forEach((performance, setNumber) => {
        mergedPerformance.set(setNumber, performance)
      })

      fallbackPerformance?.forEach((performance, setNumber) => {
        mergedPerformance.set(setNumber, performance)
      })

      preferredPerformance?.forEach((performance, setNumber) => {
        mergedPerformance.set(setNumber, performance)
      })

      accumulator.set(workoutExercise.id, mergedPerformance)
    }

    return accumulator
  }, new Map<string, Map<number, PreviousExerciseSetPerformance>>())
}



async function assertCoachOwnsProgram(coachId: string, programId: string) {
  const db = ensurePrisma()
  const program = await db.program.findFirst({
    include: PROGRAM_INCLUDE,
    relationLoadStrategy: PROGRAM_TREE_LOAD_STRATEGY,
    where: {
      createdById: coachId,
      id: programId,
    },
  })

  if (!program) {
    throw new AuthServiceError("Không tìm thấy chương trình.", 404)
  }

  return program as ProgramRecord
}

async function assertCoachOwnsWorkoutLog(coachId: string, logId: string) {
  const db = ensurePrisma()
  const workoutLog = await db.workoutLog.findFirst({
    include: WORKOUT_LOG_INCLUDE,
    where: {
      id: logId,
      user: {
        coachId,
      },
    },
  })

  if (!workoutLog) {
    throw new AuthServiceError("Không tìm thấy workout log thuộc coach này.", 404)
  }

  return workoutLog as WorkoutLogRecord
}

async function assertCoachOwnsWorkoutLogComment(coachId: string, commentId: string) {
  const db = ensurePrisma()
  const comment = await db.workoutLogComment.findFirst({
    include: WORKOUT_LOG_COMMENT_INCLUDE,
    where: {
      id: commentId,
      workoutLog: {
        user: {
          coachId,
        },
      },
    },
  })

  if (!comment) {
    throw new AuthServiceError("Không tìm thấy feedback cho workout log này.", 404)
  }

  return comment as WorkoutLogCommentRecord
}

function sanitizeOptionalMeasurement(value?: number | null) {
  if (value == null || !Number.isFinite(value)) {
    return undefined
  }

  return Number(value)
}

function sanitizeScore(value?: number | null) {
  if (value == null || !Number.isFinite(value)) {
    return undefined
  }

  return Math.max(1, Math.min(10, Math.round(value)))
}

function normalizePhoneNumber(value?: string | null) {
  return (value ?? "").replace(/\D/g, "")
}

function normalizeEmailAddress(value?: string | null) {
  const email = (value ?? "").trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ""
}

type VariationWithExercise = Prisma.VariationGetPayload<{
  include: { exercise: true; muscleTargets: true }
  omit: typeof LEAN_VARIATION_OMIT
}>

// The default-seed scan only has work to do the very first time a process touches
// an empty/under-seeded DB; afterwards the rows exist forever. Gate it behind a
// cached flag so steady-state calls skip the scan + its round-trips entirely.
async function seedDefaultExercisesIfNeeded() {
  if (libraryCache.get<boolean>(CACHE_KEYS.exerciseDefaultsSeeded)) {
    return
  }

  const db = ensurePrisma()
  const systemExercises = await db.exercise.findMany({
    include: {
      variations: {
        omit: LEAN_VARIATION_OMIT,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      },
    },
    where: {
      createdById: null,
    },
  })

  const exerciseKey = (exercise: { muscleGroup: string; name: string }) =>
    `${exercise.muscleGroup.trim().toLowerCase()}::${exercise.name.trim().toLowerCase()}`

  const systemExerciseByKey = new Map(systemExercises.map((exercise) => [exerciseKey(exercise), exercise]))
  const operations: Prisma.PrismaPromise<unknown>[] = []

  for (const defaultExercise of DEFAULT_EXERCISES) {
    const existingExercise = systemExerciseByKey.get(exerciseKey(defaultExercise))

    if (!existingExercise) {
      operations.push(
        db.exercise.create({
          data: {
            muscleGroup: defaultExercise.muscleGroup,
            name: defaultExercise.name,
            variations: {
              create: {
                equipment: defaultExercise.equipment,
                isDefault: true,
                name: "Default",
                sortOrder: 0,
              },
            },
          },
        }),
      )
      continue
    }

    const defaultVariation = existingExercise.variations.find((variation) => variation.isDefault)

    if (!defaultVariation) {
      operations.push(
        db.variation.create({
          data: {
            equipment: defaultExercise.equipment,
            exerciseId: existingExercise.id,
            isDefault: true,
            name: "Default",
            sortOrder: 0,
          },
        }),
      )
    }
  }

  if (operations.length > 0) {
    await db.$transaction(operations)
    invalidateExerciseLibrary()
  }

  libraryCache.set(CACHE_KEYS.exerciseDefaultsSeeded, true, EXERCISE_LIBRARY_TTL_MS)
}

async function ensureDefaultExercises(): Promise<VariationWithExercise[]> {
  await seedDefaultExercisesIfNeeded()

  const db = ensurePrisma()
  return libraryCache.getOrLoad(CACHE_KEYS.exerciseVariations, EXERCISE_LIBRARY_TTL_MS, () =>
    db.variation.findMany({
      include: {
        exercise: true,
        muscleTargets: true,
      },
      omit: LEAN_VARIATION_OMIT,
      orderBy: [{ exercise: { muscleGroup: "asc" } }, { exercise: { name: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
    }),
  )
}

async function listExercises(
  profile: SerializedProfile,
  options?: {
    activityType?: ExerciseActivityTypeValue
    equipment?: string
    muscle?: MuscleSlugValue
    muscleGroup?: string
    search?: string
  },
) {
  const search = options?.search?.trim().toLowerCase()
  const muscleGroup = options?.muscleGroup?.trim().toLowerCase()
  const equipment = options?.equipment?.trim().toLowerCase()
  const muscle = options?.muscle
  const activityType = options?.activityType
  const variations = muscle || activityType
    ? await ensurePrisma().variation.findMany({
        include: { exercise: true, muscleTargets: true },
        orderBy: [{ exercise: { muscleGroup: "asc" } }, { exercise: { name: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
        where: {
          ...(activityType ? { activityType } : {}),
          ...(muscle ? {
            OR: [
              { muscleProfileStatus: "approved", muscleTargets: { some: { muscleSlug: muscle } } },
              {
                muscleProfileStatus: "pending",
                exercise: {
                  is: {
                    OR: legacyMuscleGroupsForSlug(muscle).map((group) => ({
                      muscleGroup: { equals: group, mode: "insensitive" as const },
                    })),
                  },
                },
              },
            ],
          } : {}),
        },
      })
    : await ensureDefaultExercises()

  return variations
    .filter((variation) => {
      const isVisible = canProfileAccessExercise(variation.exercise, profile)

      if (!isVisible) {
        return false
      }

      const matchesSearch =
        !search ||
        [
          variation.exercise.name,
          variation.exercise.muscleGroup,
          variation.equipment ?? "",
          variation.name,
          variation.isDefault ? "" : `${variation.exercise.name} (${variation.name})`,
        ]
          .join(" ")
          .toLowerCase()
          .includes(search)

      const matchesGroup = !muscleGroup || variation.exercise.muscleGroup.toLowerCase() === muscleGroup
      const matchesEquipment = !equipment || (variation.equipment ?? "").toLowerCase() === equipment
      const resolvedMuscles =
        variation.muscleProfileStatus === "approved"
          ? variation.muscleTargets.map((target) => target.muscleSlug)
          : legacyMuscleGroupToSlugs(variation.exercise.muscleGroup)
      const matchesMuscle = !muscle || resolvedMuscles.includes(muscle)
      const matchesActivityType = !activityType || variation.activityType === activityType

      return matchesSearch && matchesGroup && matchesEquipment && matchesMuscle && matchesActivityType
    })
    .map((variation) => serializeVariationOption(variation, profile))
}

async function listExerciseLibrary(
  profile: SerializedProfile,
  options?: {
    activityType?: ExerciseActivityTypeValue
    equipment?: string
    muscle?: MuscleSlugValue
    muscleGroup?: string
    search?: string
  },
) {
  const db = ensurePrisma()
  await ensureDefaultExercises()
  const search = options?.search?.trim().toLowerCase()
  const muscleGroup = options?.muscleGroup?.trim().toLowerCase()
  const equipment = options?.equipment?.trim().toLowerCase()
  const muscle = options?.muscle
  const activityType = options?.activityType

  // Shared across all callers; per-profile visibility + the search/group/equipment
  // filters below run in-memory over the cached set, so the cache key is global.
  const exercises = await libraryCache.getOrLoad(CACHE_KEYS.exerciseLibrary, EXERCISE_LIBRARY_TTL_MS, () =>
    db.exercise.findMany({
      include: {
        createdBy: {
          select: {
            name: true,
          },
        },
        variations: {
          include: {
            muscleTargets: true,
          },
          omit: LEAN_VARIATION_OMIT,
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        },
      },
      orderBy: [{ muscleGroup: "asc" }, { name: "asc" }],
    }),
  )

  return exercises
    .filter((exercise) => canProfileAccessExercise(exercise, profile))
    .map((exercise) => ({
      canManage: getExerciseSourceForProfile(exercise, profile).canManage,
      createdById: exercise.createdById ?? undefined,
      createdByName: exercise.createdBy?.name ?? undefined,
      id: exercise.id,
      muscleGroup: exercise.muscleGroup,
      name: exercise.name,
      source: exercise.createdById ? "coach" : "system",
      variations: exercise.variations.filter((variation) => {
        const matchesSearch =
          !search ||
          [exercise.name, exercise.muscleGroup, variation.name, variation.equipment ?? ""]
            .join(" ")
            .toLowerCase()
            .includes(search)
        const matchesEquipment = !equipment || (variation.equipment ?? "").toLowerCase() === equipment
        const resolvedMuscles =
          variation.muscleProfileStatus === "approved"
            ? variation.muscleTargets.map((target) => target.muscleSlug)
            : legacyMuscleGroupToSlugs(exercise.muscleGroup)
        const matchesMuscle = !muscle || resolvedMuscles.includes(muscle)
        const matchesActivityType = !activityType || variation.activityType === activityType
        return matchesSearch && matchesEquipment && matchesMuscle && matchesActivityType
      }),
    }))
    .filter((exercise) => {
      const matchesGroup = !muscleGroup || exercise.muscleGroup.toLowerCase() === muscleGroup
      return matchesGroup && exercise.variations.length > 0
    })
    .map((exercise) => ({
      ...exercise,
      variations: exercise.variations.map((variation) => serializeVariation(variation, exercise.muscleGroup, exercise.name)),
    }))
}

async function listCoachExercises(profile: SerializedProfile, options?: { search?: string }) {
  const db = ensurePrisma()
  assertCoach(profile)
  await seedDefaultExercisesIfNeeded()
  const search = options?.search?.trim().toLowerCase()

  const exercises = await db.exercise.findMany({
    include: {
      createdBy: {
        select: {
          name: true,
        },
      },
      variations: {
        omit: LEAN_VARIATION_OMIT,
        include: {
          _count: {
            select: {
              workoutExercises: true,
            },
          },
          muscleTargets: true,
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      },
    },
    orderBy: [{ createdById: "asc" }, { muscleGroup: "asc" }, { name: "asc" }],
    where: {
      OR: [{ createdById: null }, { shareStatus: ExerciseShareStatus.shared }, { createdById: profile.id }],
    },
  })

  return exercises
    .filter((exercise) => {
      if (!search) {
        return true
      }

      const searchable = [
        exercise.name,
        exercise.muscleGroup,
        exercise.createdBy?.name ?? "",
        ...exercise.variations.flatMap((variation) => [variation.name, variation.equipment ?? ""]),
      ]
        .join(" ")
        .toLowerCase()

      return searchable.includes(search)
    })
    .map((exercise) => serializeCoachExercise(exercise as CoachExerciseRecord, profile))
}

/** Fields that put a coach's exercise in the admins' review queue. */
function shareRequestData() {
  return { shareRequestedAt: new Date(), shareReviewNote: null, shareStatus: ExerciseShareStatus.pending }
}

/**
 * The shared-library exercise a name duplicates (spelling, plurals and word
 * order aside). A coach may keep a private copy, but offering it to everyone
 * would only put a second "Bench Press" in front of the admins.
 */
async function findSharedLibraryDuplicate(name: string, excludeExerciseId?: string) {
  const library = await ensurePrisma().exercise.findMany({
    select: { id: true, name: true },
    where: {
      OR: [{ createdById: null }, { shareStatus: ExerciseShareStatus.shared }],
      ...(excludeExerciseId ? { id: { not: excludeExerciseId } } : {}),
    },
  })
  return findDuplicateExercise(name, library)
}

/** A shared exercise sits in other coaches' programs, so only admins change it. */
function assertNotShared(exercise: { shareStatus: ExerciseShareStatus }) {
  if (exercise.shareStatus === ExerciseShareStatus.shared) {
    throw new AuthServiceError("Bài tập đã được dùng chung; chỉ admin mới sửa hoặc xoá được.", 403)
  }
}

async function createCoachExercise(
  profile: SerializedProfile,
  input: {
    equipment?: string | null
    movementPattern?: MovementPatternValue | null
    muscleGroup: string
    muscleProfile: MuscleProfileInput
    name: string
    /** Also offer it to the shared library, pending an admin's review. */
    shareRequested?: boolean
  },
) {
  const db = ensurePrisma()
  assertCoach(profile)

  const name = input.name.trim()
  const muscleGroup = input.muscleGroup.trim()
  const equipment = input.equipment?.trim() || undefined

  if (!name || !muscleGroup || muscleGroup.toLowerCase() === "full body") {
    throw new AuthServiceError("Tên bài tập/nhóm cơ không hợp lệ; Full Body chỉ là nhãn suy ra từ muscle targets.", 400)
  }

  const existingExercise = await db.exercise.findFirst({
    where: {
      createdById: profile.id,
      muscleGroup: {
        equals: muscleGroup,
        mode: "insensitive",
      },
      name: {
        equals: name,
        mode: "insensitive",
      },
    },
  })

  if (existingExercise) {
    throw new AuthServiceError("Bài tập này đã tồn tại trong thư viện cá nhân.", 400)
  }

  // The private copy is still created; only the offer to share it is dropped.
  const sharedDuplicate = input.shareRequested ? await findSharedLibraryDuplicate(name) : undefined
  const shareRequested = Boolean(input.shareRequested && !sharedDuplicate)

  const exercise = await db.exercise.create({
    data: {
      createdById: profile.id,
      movementPattern: input.movementPattern ?? null,
      muscleGroup,
      name,
      ...(shareRequested ? shareRequestData() : {}),
      variations: {
        create: {
          equipment,
          isDefault: true,
          name: "Default",
          sortOrder: 0,
          ...buildApprovedMuscleProfileData(input.muscleProfile, profile.id),
        },
      },
    },
    include: COACH_EXERCISE_INCLUDE,
  })

  invalidateExerciseLibrary()
  if (shareRequested) {
    void notifyAdminsOfExerciseShare({ coachName: profile.name, exercises: [exercise] })
  }
  return {
    ...serializeCoachExercise(exercise, profile),
    // Tells the form why the exercise stayed private although sharing was ticked.
    ...(sharedDuplicate ? { shareSkippedDuplicateOf: sharedDuplicate.name } : {}),
  }
}

/** The coach offers one of their own exercises to the shared library. */
async function requestCoachExerciseShare(profile: SerializedProfile, exerciseId: string) {
  const db = ensurePrisma()
  assertCoach(profile)

  const exercise = await db.exercise.findFirst({
    include: COACH_EXERCISE_INCLUDE,
    where: { createdById: profile.id, id: exerciseId },
  })
  if (!exercise) {
    throw new AuthServiceError("Không tìm thấy bài tập cá nhân.", 404)
  }
  if (exercise.shareStatus === ExerciseShareStatus.shared) {
    throw new AuthServiceError("Bài tập này đã được dùng chung.", 400)
  }
  // Asking twice is a no-op, not a second notice to every admin.
  if (exercise.shareStatus === ExerciseShareStatus.pending) {
    return serializeCoachExercise(exercise, profile)
  }
  const sharedDuplicate = await findSharedLibraryDuplicate(exercise.name, exercise.id)
  if (sharedDuplicate) {
    throw new AuthServiceError(`Thư viện chung đã có "${sharedDuplicate.name}"; hãy dùng bài đó thay vì đề xuất bản trùng.`, 409)
  }

  const updated = await db.exercise.update({
    data: shareRequestData(),
    include: COACH_EXERCISE_INCLUDE,
    where: { id: exercise.id },
  })
  void notifyAdminsOfExerciseShare({ coachName: profile.name, exercises: [updated] })
  return serializeCoachExercise(updated, profile)
}

/**
 * A coach's Excel import: the exercises land in the coach's own library at
 * once, usable in their programs, and wait for an admin to share them.
 *
 * A row naming an exercise the shared library already has is skipped rather
 * than added as a variation: a coach's variation on a shared exercise would be
 * visible to everyone before any admin saw it.
 */
async function importCoachExercises(profile: SerializedProfile, rows: ExerciseImportRowInput[]) {
  const db = ensurePrisma()
  assertCoach(profile)
  const normalizedRows = normalizeCoachExerciseImportRows(rows)
  const exerciseKey = (row: { muscleGroup: string; name: string }) =>
    `${row.name.trim().toLowerCase()}::${row.muscleGroup.trim().toLowerCase()}`

  const visible = await db.exercise.findMany({
    select: { createdById: true, id: true, muscleGroup: true, name: true, variations: { select: { name: true } } },
    where: { OR: [{ createdById: null }, { shareStatus: ExerciseShareStatus.shared }, { createdById: profile.id }] },
  })
  const libraryKeys = new Set(visible.filter((exercise) => exercise.createdById !== profile.id).map(exerciseKey))
  const ownByKey = new Map(visible.filter((exercise) => exercise.createdById === profile.id).map((exercise) => [
    exerciseKey(exercise),
    { id: exercise.id, variations: new Set(exercise.variations.map((variation) => variation.name.toLowerCase())) },
  ]))

  let skippedCount = 0
  const newExercises = new Map<string, { muscleGroup: string; name: string; rows: typeof normalizedRows }>()
  const newVariations: Array<{ exerciseId: string; row: (typeof normalizedRows)[number] }> = []

  for (const row of normalizedRows) {
    const key = exerciseKey({ muscleGroup: row.muscleGroup, name: row.exerciseName })
    const variationName = row.variationName.toLowerCase()
    const own = ownByKey.get(key)
    if (libraryKeys.has(key) || own?.variations.has(variationName)) {
      skippedCount += 1
      continue
    }
    if (own) {
      own.variations.add(variationName)
      newVariations.push({ exerciseId: own.id, row })
      continue
    }
    const pending = newExercises.get(key) ?? { muscleGroup: row.muscleGroup, name: row.exerciseName, rows: [] }
    if (pending.rows.some((existing) => existing.variationName.toLowerCase() === variationName)) {
      skippedCount += 1
      continue
    }
    pending.rows.push(row)
    newExercises.set(key, pending)
  }

  const variationData = (row: (typeof normalizedRows)[number], index: number) => ({
    equipment: row.equipment,
    isDefault: row.isDefault || (index === 0 && row.variationName.toLowerCase() === "default"),
    name: row.variationName,
    sortOrder: row.sortOrder ?? index,
    ...buildApprovedMuscleProfileData(
      { activityType: row.activityType, primaryMuscles: row.primaryMuscles, secondaryMuscles: row.secondaryMuscles },
      profile.id,
    ),
  })

  const created = await db.$transaction(async (tx) => {
    const exercises = []
    for (const pending of newExercises.values()) {
      exercises.push(await tx.exercise.create({
        data: {
          createdById: profile.id,
          muscleGroup: pending.muscleGroup,
          name: pending.name,
          ...shareRequestData(),
          variations: { create: pending.rows.map(variationData) },
        },
        select: { id: true, name: true },
      }))
    }
    for (const { exerciseId, row } of newVariations) {
      await tx.variation.create({ data: { exerciseId, ...variationData(row, 1) } })
    }
    return exercises
  }, { timeout: 60_000 })

  invalidateExerciseLibrary()
  void notifyAdminsOfExerciseShare({ coachName: profile.name, exercises: created })
  return {
    createdCount: created.length + newVariations.length,
    skippedCount,
  }
}

async function updateCoachExercise(
  profile: SerializedProfile,
  exerciseId: string,
  input: {
    equipment?: string | null
    /** Undefined keeps the stored pattern. */
    movementPattern?: MovementPatternValue | null
    muscleGroup: string
    muscleProfile: MuscleProfileInput
    name: string
  },
) {
  const db = ensurePrisma()
  assertCoach(profile)

  const name = input.name.trim()
  const muscleGroup = input.muscleGroup.trim()
  const equipment = input.equipment?.trim() || undefined

  if (!name || !muscleGroup || muscleGroup.toLowerCase() === "full body") {
    throw new AuthServiceError("Tên bài tập/nhóm cơ không hợp lệ; Full Body chỉ là nhãn suy ra từ muscle targets.", 400)
  }

  const existingExercise = await db.exercise.findFirst({
    include: {
      variations: {
        omit: LEAN_VARIATION_OMIT,
        include: {
          muscleTargets: true,
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      },
    },
    where: {
      createdById: profile.id,
      id: exerciseId,
    },
  })

  if (!existingExercise) {
    throw new AuthServiceError("Không tìm thấy bài tập cá nhân.", 404)
  }
  assertNotShared(existingExercise)

  const duplicateExercise = await db.exercise.findFirst({
    select: {
      id: true,
    },
    where: {
      createdById: profile.id,
      id: {
        not: exerciseId,
      },
      muscleGroup: {
        equals: muscleGroup,
        mode: "insensitive",
      },
      name: {
        equals: name,
        mode: "insensitive",
      },
    },
  })

  if (duplicateExercise) {
    throw new AuthServiceError("Đã có bài tập cá nhân khác trùng tên và nhóm cơ.", 400)
  }

  const defaultVariation = existingExercise.variations.find((variation) => variation.isDefault) ?? existingExercise.variations[0]

  const exercise = await db.$transaction(async (transaction) => {
    await transaction.exercise.update({
      data: {
        movementPattern: input.movementPattern,
        muscleGroup,
        name,
      },
      where: {
        id: exerciseId,
      },
    })

    if (defaultVariation) {
      await transaction.variation.update({
        data: {
          equipment,
          ...buildApprovedMuscleProfileUpdate(input.muscleProfile, profile.id),
        },
        where: {
          id: defaultVariation.id,
        },
      })
    }

    return transaction.exercise.findUniqueOrThrow({
      include: {
        createdBy: {
          select: {
            name: true,
          },
        },
        variations: {
          omit: LEAN_VARIATION_OMIT,
          include: {
            _count: {
              select: {
                workoutExercises: true,
              },
            },
            muscleTargets: true,
          },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        },
      },
      where: {
        id: exerciseId,
      },
    })
  })

  invalidateExerciseLibrary()
  return serializeCoachExercise(exercise as CoachExerciseRecord, profile)
}

async function deleteCoachExerciseInternal(profile: SerializedProfile, exerciseId: string) {
  const db = ensurePrisma()
  assertCoach(profile)

  const exercise = await db.exercise.findFirst({
    include: {
      variations: {
        omit: LEAN_VARIATION_OMIT,
        include: {
          _count: {
            select: {
              workoutExercises: true,
            },
          },
        },
      },
    },
    where: {
      createdById: profile.id,
      id: exerciseId,
    },
  })

  if (!exercise) {
    throw new AuthServiceError("Không tìm thấy bài tập cá nhân.", 404)
  }
  assertNotShared(exercise)

  const usageCount = exercise.variations.reduce((sum, variation) => sum + variation._count.workoutExercises, 0)

  if (usageCount > 0) {
    throw new AuthServiceError("Không thể xóa bài tập đang được dùng trong workout.", 400)
  }

  const media = await snapshotExerciseMedia(db, exercise.variations.map((variation) => variation.id))
  await db.exercise.delete({
    where: {
      id: exerciseId,
    },
  })

  invalidateExerciseLibrary()
  await cleanupUnreferencedExerciseMedia(db, media)
  return {
    deleted: true,
    id: exerciseId,
  }
}

async function listCoachExerciseImportRequests(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertCoach(profile)

  const requests = await db.exerciseImportRequest.findMany({
    include: {
      reviewedBy: {
        select: IMPORT_REVIEWER_SELECT,
      },
      submittedBy: {
        select: IMPORT_REVIEWER_SELECT,
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 20,
    where: {
      submittedById: profile.id,
    },
  })

  return requests.map((request) => serializeExerciseImportRequest(request as ExerciseImportRequestRecord))
}

async function listMealsForUser(profile: SerializedProfile, date = new Date()) {
  const db = ensurePrisma()
  // loggedDate is a day key, so both filters use the client's day keys, not instants.
  const day = clientCalendarDay(date)
  const start = day
  const end = day
  const recentWindow = { end: day, start: addUtcDays(day, -6) }
  const targetCalories = profile.dailyCalorieGoal ?? DEFAULT_CALORIE_TARGET

  const [meals, weeklyMeals] = await Promise.all([
    db.meal.findMany({
      include: MEAL_WITH_FOOD_INCLUDE,
      orderBy: {
        recordedAt: "asc",
      },
      where: {
        loggedDate: {
          gte: start,
          lte: end,
        },
        // AI plans stay out of intake until the trainee marks them eaten.
        status: MealStatus.consumed,
        userId: profile.id,
      },
    }),
    db.meal.findMany({
      orderBy: {
        recordedAt: "asc",
      },
      select: {
        calories: true,
        recordedAt: true,
      },
      where: {
        loggedDate: {
          gte: recentWindow.start,
          lte: recentWindow.end,
        },
        status: MealStatus.consumed,
        userId: profile.id,
      },
    }),
  ])

  const serializedMeals = meals.map(serializeMealRecord)
  const totalCalories = serializedMeals.reduce((total, meal) => total + meal.calories, 0)

  return {
    dailyNutrition: {
      date: start,
      meals: serializedMeals,
      targetCalories,
      totalCalories,
    },
    meals: serializedMeals,
    weeklyCalories: buildWeeklyCaloriesChart(weeklyMeals, targetCalories),
  }
}

async function listMealHistoryForUser(
  profile: SerializedProfile,
  options?: { cursor?: string; limit?: number },
) {
  const db = ensurePrisma()
  const take = Math.min(Math.max(options?.limit ?? 12, 1), 50)
  const meals = await db.meal.findMany({
    cursor: options?.cursor
      ? {
          id: options.cursor,
        }
      : undefined,
    include: MEAL_WITH_FOOD_INCLUDE,
    orderBy: [{ recordedAt: "desc" }, { id: "desc" }],
    skip: options?.cursor ? 1 : 0,
    take: take + 1,
    where: {
      status: MealStatus.consumed,
      userId: profile.id,
    },
  })

  const hasMore = meals.length > take
  const visibleMeals = hasMore ? meals.slice(0, take) : meals

  return {
    meals: visibleMeals.map(serializeMealRecord),
    nextCursor: hasMore ? visibleMeals[visibleMeals.length - 1]?.id : undefined,
  }
}

async function createMealForUser(
  profile: SerializedProfile,
  input: {
    calories: number
    carbs?: number
    fat?: number
    name: string
    protein?: number
    recordedAt?: string | null
    type: Meal["type"]
  },
) {
  const db = ensurePrisma()

  if (!input.name.trim()) {
    throw new AuthServiceError("Tên bữa ăn không được để trống.")
  }

  const meal = await db.meal.create({
    data: {
      calories: Math.max(0, roundMealValue(input.calories)),
      carbs: input.carbs != null ? roundMealValue(input.carbs) : undefined,
      fat: input.fat != null ? roundMealValue(input.fat) : undefined,
      loggedDate: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      name: input.name.trim(),
      protein: input.protein != null ? roundMealValue(input.protein) : undefined,
      recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      type: input.type,
      userId: profile.id,
    },
    include: MEAL_WITH_FOOD_INCLUDE,
  })

  return serializeMealRecord(meal)
}

async function updateMealForUser(
  profile: SerializedProfile,
  mealId: string,
  input: {
    calories: number
    carbs?: number
    fat?: number
    name: string
    protein?: number
    recordedAt?: string | null
    type: Meal["type"]
  },
) {
  const db = ensurePrisma()
  const meal = await db.meal.findFirst({
    where: {
      id: mealId,
      userId: profile.id,
    },
  })

  if (!meal) {
    throw new AuthServiceError("Không tìm thấy bữa ăn.", 404)
  }

  if (!input.name.trim()) {
    throw new AuthServiceError("Tên bữa ăn không được để trống.")
  }

  const updatedMeal = await db.meal.update({
    data: {
      calories: Math.max(0, roundMealValue(input.calories)),
      carbs: input.carbs != null ? roundMealValue(input.carbs) : undefined,
      fat: input.fat != null ? roundMealValue(input.fat) : undefined,
      loggedDate: input.recordedAt ? new Date(input.recordedAt) : meal.loggedDate,
      name: input.name.trim(),
      protein: input.protein != null ? roundMealValue(input.protein) : undefined,
      recordedAt: input.recordedAt ? new Date(input.recordedAt) : meal.recordedAt,
      type: input.type,
    },
    include: MEAL_WITH_FOOD_INCLUDE,
    where: {
      id: mealId,
    },
  })

  return serializeMealRecord(updatedMeal)
}

async function deleteMealForUser(profile: SerializedProfile, mealId: string) {
  const db = ensurePrisma()
  const meal = await db.meal.findFirst({
    where: {
      id: mealId,
      userId: profile.id,
    },
  })

  if (!meal) {
    throw new AuthServiceError("Không tìm thấy bữa ăn.", 404)
  }

  await db.meal.delete({
    where: {
      id: mealId,
    },
  })

  return {
    deleted: true,
    id: mealId,
  }
}

async function listWorkoutsForTrainee(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertTrainee(profile)
  const assignments = await db.programAssignment.findMany({
    include: {
      program: {
        include: {
          workouts: {
            include: WORKOUT_INCLUDE,
            orderBy: [{ scheduledDay: "asc" }, { createdAt: "asc" }],
          },
        },
      },
    },
    where: {
      userId: profile.id,
      program: { archivedAt: null },
    },
  })
  // Archived programs are kept out of the board and the week schedule above, so
  // they are read separately: a trainee who put one away still needs a way back
  // to it. Only their own, since a coach's archived program is not theirs to
  // restore.
  const archivedAssignments = await db.programAssignment.findMany({
    orderBy: { assignedAt: "desc" },
    select: { program: { select: { archivedAt: true, duration: true, id: true, name: true } } },
    where: {
      program: { archivedAt: { not: null }, createdById: profile.id },
      userId: profile.id,
    },
  })
  const coachUpdateWorkoutIds = await buildCoachUpdateWorkoutIdsForAssignments(
    profile,
    assignments as TraineeProgramAssignmentWithWorkouts[],
  )

  const workoutMap = new Map<string, WorkoutRecord>()
  const personalWorkoutIds = new Set<string>()
  const weekStart = startOfUtcWeek(clientCalendarDay())

  assignments.forEach((assignment) => {
    // Owning the program is what makes its sessions read as "self"; being a
    // lone ad-hoc routine is what exempts it from week gating. An accepted AI
    // program is the first thing to be the one without the other.
    const isOwnProgram = assignment.program.createdById === profile.id
    const visibleWorkouts = selectVisibleWorkoutsForAssignmentWeek(
      assignment.program.workouts as WorkoutRecord[],
      resolveProgramAnchorDate(assignment.program.startDate, assignment.assignedAt),
      assignment.program.duration,
      weekStart,
      isStandaloneRoutineProgram(
        {
          createdById: assignment.program.createdById,
          duration: assignment.program.duration,
          workoutCount: assignment.program.workouts.length,
        },
        profile.id,
      ),
    )

    visibleWorkouts.forEach((workout) => {
      workoutMap.set(workout.id, workout)

      if (isOwnProgram) {
        personalWorkoutIds.add(workout.id)
      }
    })
  })

  const orderedWorkouts = Array.from(workoutMap.values())
    .sort((left, right) => {
      if (left.scheduledDate && right.scheduledDate) {
        return left.scheduledDate.getTime() - right.scheduledDate.getTime()
      }

      if (left.scheduledDate) {
        return -1
      }

      if (right.scheduledDate) {
        return 1
      }

      return (left.scheduledDay ?? 7) - (right.scheduledDay ?? 7)
    })

  const serializedWorkouts = (await applyTraineeExerciseOverrides(orderedWorkouts, profile.id))
    .map((workout) =>
      serializeWorkout(workout, {
        hasCoachUpdate: coachUpdateWorkoutIds.has(workout.id),
        isPersonal: personalWorkoutIds.has(workout.id),
      }),
    )

  const recurringWorkouts = serializedWorkouts.filter((workout) => !workout.scheduledDate)

  const todayStart = clientCalendarDay()

  const [recentLogs, historyLogs, weekLogs, activeSessions] = await Promise.all([
    db.workoutLog.findMany({
      include: WORKOUT_LOG_INCLUDE,
      orderBy: {
        startedAt: "desc",
      },
      take: 5,
      where: {
        userId: profile.id,
      },
    }),
    db.workoutLog.findMany({
      include: WORKOUT_LOG_INCLUDE,
      orderBy: {
        startedAt: "desc",
      },
      take: 20,
      where: {
        userId: profile.id,
      },
    }),
    db.workoutLog.findMany({
      include: WORKOUT_LOG_INCLUDE,
      orderBy: {
        startedAt: "desc",
      },
      where: {
        startedAt: { gte: clientDayStart(weekStart) },
        userId: profile.id,
      },
    }),
    listWorkoutSessionDraftsForTrainee(profile),
  ])

  const schedule = DAY_LABELS.reduce<Record<number, ReturnType<typeof serializeWorkout> | null>>((accumulator, _label, index) => {
    const workout = recurringWorkouts.find((item) => item.scheduledDay === index)
    accumulator[index] = workout ?? null
    return accumulator
  }, {})

  const activeDaysSet = new Set(weekLogs.map((log) => clientCalendarDay(log.startedAt).getUTCDay()))
  const todayVolume = weekLogs
    .filter((log) => log.startedAt >= clientDayStart(todayStart))
    .reduce((sum, log) => sum + (log.totalVolume ?? 0), 0)
  const serializedWeekLogs = weekLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord))
  const scheduleEntries = buildSerializedScheduleEntriesForWeek({
    logs: serializedWeekLogs,
    todayStart,
    weekStart,
    workouts: serializedWorkouts,
  })
  const todayWorkout = scheduleEntries.find((entry) => entry.isToday)?.workout ?? null

  return {
    activeSessions,
    archivedPrograms: archivedAssignments.flatMap((a) =>
      a.program.archivedAt
        ? [{
            archivedAt: a.program.archivedAt,
            duration: a.program.duration,
            id: a.program.id,
            name: a.program.name,
          }]
        : [],
    ),
    historyLogs: historyLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord)),
    programs: assignments.map((a) => ({
      assignedAt: a.assignedAt,
      duration: a.program.duration,
      id: a.program.id,
      isPersonal: a.program.createdById === profile.id,
      isStandaloneRoutine: isStandaloneRoutineProgram(
        {
          createdById: a.program.createdById,
          duration: a.program.duration,
          workoutCount: a.program.workouts.length,
        },
        profile.id,
      ),
      name: a.program.name,
      startDate: a.program.startDate ? formatUtcDateOnly(a.program.startDate) : undefined,
    })),
    recentLogs: recentLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord)),
    schedule,
    scheduleEntries,
    todayWorkout,
    weekLogs: serializedWeekLogs,
    weekStats: {
      activeDaysThisWeek: activeDaysSet.size,
      todayVolume,
      workoutsThisWeek: weekLogs.length,
    },
    workouts: serializedWorkouts,
  }
}

async function getDashboardForTrainee(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const now = new Date()
  const todayStart = clientCalendarDay(now)
  const weekStart = startOfUtcWeek(todayStart)
  const todayEnd = new Date(todayStart)
  todayEnd.setUTCDate(todayEnd.getUTCDate() + 1)
  todayEnd.setMilliseconds(-1)

  const [assignments, recentLogs, weekLogs, meals, activeSessions] = await Promise.all([
    db.programAssignment.findMany({
      include: {
        program: {
          include: {
            workouts: {
              include: WORKOUT_INCLUDE,
              orderBy: [{ scheduledDay: "asc" }, { createdAt: "asc" }],
            },
          },
        },
      },
      where: {
        userId: profile.id,
        program: { archivedAt: null },
      },
    }),
    db.workoutLog.findMany({
      include: WORKOUT_LOG_INCLUDE,
      orderBy: {
        startedAt: "desc",
      },
      take: 5,
      where: {
        userId: profile.id,
      },
    }),
    db.workoutLog.findMany({
      include: WORKOUT_LOG_INCLUDE,
      orderBy: {
        startedAt: "desc",
      },
      where: {
        startedAt: { gte: clientDayStart(weekStart) },
        userId: profile.id,
      },
    }),
    db.meal.findMany({
      include: MEAL_WITH_FOOD_INCLUDE,
      orderBy: {
        recordedAt: "asc",
      },
      where: {
        loggedDate: {
          gte: todayStart,
          lte: todayEnd,
        },
        status: MealStatus.consumed,
        userId: profile.id,
      },
    }),
    listWorkoutSessionDraftsForTrainee(profile),
  ])

  const workoutMap = new Map<string, WorkoutRecord>()
  const personalWorkoutIds = new Set<string>()

  assignments.forEach((assignment) => {
    const isOwnProgram = assignment.program.createdById === profile.id
    const visibleWorkouts = selectVisibleWorkoutsForAssignmentWeek(
      assignment.program.workouts as WorkoutRecord[],
      resolveProgramAnchorDate(assignment.program.startDate, assignment.assignedAt),
      assignment.program.duration,
      weekStart,
      isStandaloneRoutineProgram(
        {
          createdById: assignment.program.createdById,
          duration: assignment.program.duration,
          workoutCount: assignment.program.workouts.length,
        },
        profile.id,
      ),
    )

    visibleWorkouts.forEach((workout) => {
      workoutMap.set(workout.id, workout)

      if (isOwnProgram) {
        personalWorkoutIds.add(workout.id)
      }
    })
  })

  const orderedDashboardWorkouts = Array.from(workoutMap.values())
    .sort((left, right) => {
      if (left.scheduledDate && right.scheduledDate) {
        return left.scheduledDate.getTime() - right.scheduledDate.getTime()
      }

      if (left.scheduledDate) {
        return -1
      }

      if (right.scheduledDate) {
        return 1
      }

      return (left.scheduledDay ?? 7) - (right.scheduledDay ?? 7)
    })

  const serializedWorkouts = (await applyTraineeExerciseOverrides(orderedDashboardWorkouts, profile.id))
    .map((workout) => serializeWorkout(workout, { isPersonal: personalWorkoutIds.has(workout.id) }))

  const recurringWorkouts = serializedWorkouts.filter((workout) => !workout.scheduledDate)
  const schedule = DAY_LABELS.reduce<Record<number, ReturnType<typeof serializeWorkout> | null>>((accumulator, _label, index) => {
    const workout = recurringWorkouts.find((item) => item.scheduledDay === index)
    accumulator[index] = workout ?? null
    return accumulator
  }, {})

  const serializedMeals = meals.map(serializeMealRecord)
  const activeDaysSet = new Set(weekLogs.map((log) => clientCalendarDay(log.startedAt).getUTCDay()))
  const todayVolume = weekLogs
    .filter((log) => log.startedAt >= clientDayStart(todayStart))
    .reduce((sum, log) => sum + (log.totalVolume ?? 0), 0)
  const serializedWeekLogs = weekLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord))
  const scheduleEntries = buildSerializedScheduleEntriesForWeek({
    logs: serializedWeekLogs,
    todayStart,
    weekStart,
    workouts: serializedWorkouts,
  })
  const todayWorkout = scheduleEntries.find((entry) => entry.isToday)?.workout ?? null

  return {
    activeSessions,
    dailyNutrition: {
      date: todayStart,
      meals: serializedMeals,
      targetCalories: profile.dailyCalorieGoal ?? DEFAULT_CALORIE_TARGET,
      totalCalories: serializedMeals.reduce((total, meal) => total + meal.calories, 0),
    },
    recentLogs: recentLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord)),
    schedule,
    scheduleEntries,
    todayWorkout,
    weekStats: {
      activeDaysThisWeek: activeDaysSet.size,
      todayVolume,
      workoutsThisWeek: weekLogs.length,
    },
    workouts: serializedWorkouts,
  }
}

/**
 * Today's entry in a trainee's weekly schedule, resolved exactly like the dashboard
 * (rolling sessions, completions on the day they happened), for the "workout starts
 * soon" reminder. Reads "today" from the request context, so a scheduler must call
 * it inside `withRequestContext` carrying the trainee's time zone.
 */
async function findTodayScheduleEntryForTrainee(userId: string) {
  const db = ensurePrisma()
  const todayStart = clientCalendarDay()
  const weekStart = startOfUtcWeek(todayStart)

  const [assignments, weekLogs] = await Promise.all([
    db.programAssignment.findMany({
      include: {
        program: {
          include: {
            workouts: {
              include: WORKOUT_INCLUDE,
              orderBy: [{ scheduledDay: "asc" }, { createdAt: "asc" }],
            },
          },
        },
      },
      where: { program: { archivedAt: null }, userId },
    }),
    db.workoutLog.findMany({
      include: WORKOUT_LOG_INCLUDE,
      orderBy: { startedAt: "desc" },
      where: { startedAt: { gte: clientDayStart(weekStart) }, userId },
    }),
  ])

  const visibleWorkouts = assignments.flatMap((assignment) =>
    selectVisibleWorkoutsForAssignmentWeek(
      assignment.program.workouts as WorkoutRecord[],
      resolveProgramAnchorDate(assignment.program.startDate, assignment.assignedAt),
      assignment.program.duration,
      weekStart,
      assignment.program.createdById === userId,
    ).map((workout) => ({ isPersonal: assignment.program.createdById === userId, workout })),
  )

  await applyTraineeExerciseOverrides(visibleWorkouts.map((entry) => entry.workout), userId)
  const workouts = visibleWorkouts.map((entry) => serializeWorkout(entry.workout, { isPersonal: entry.isPersonal }))
  const entries = buildSerializedScheduleEntriesForWeek({
    logs: weekLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord)),
    todayStart,
    weekStart,
    workouts,
  })
  const today = entries.find((entry) => entry.isToday)

  return today?.workout
    ? { isCompleted: today.isCompleted, programId: today.workout.programId ?? null, workoutId: today.workout.id, workoutName: today.workout.name }
    : null
}

async function deleteWorkoutLogForTrainee(profile: SerializedProfile, _workoutId: string, logId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const log = await db.workoutLog.findFirst({
    where: {
      id: logId,
      userId: profile.id,
    },
  })

  if (!log) {
    throw new AuthServiceError("Không tìm thấy log workout.", 404)
  }

  await db.$transaction([
    db.notification.deleteMany({
      where: {
        relatedEntityId: logId,
        relatedEntityType: "workout_log",
      },
    }),
    db.workoutLog.delete({
      where: { id: logId },
    }),
  ])

  return { deleted: true, id: logId }
}

async function getWorkoutDetailForTrainee(
  profile: SerializedProfile,
  workoutId: string,
  /** A volume-recovery result the caller already has for this workout's program. */
  options?: { recovery?: Awaited<ReturnType<typeof getVolumeRecoveryForTrainee>> },
) {
  const db = ensurePrisma()
  const workout = await db.workout.findFirst({
    include: WORKOUT_WITH_PROGRAM_INCLUDE,
    where: {
      id: workoutId,
      program: {
        assignments: {
          some: {
            userId: profile.id,
          },
        },
      },
    },
  })

  if (!workout) {
    throw new AuthServiceError("Không tìm thấy workout.", 404)
  }

  // Before previous-performance is built, so history is looked up against the
  // exercise the trainee is actually going to do.
  await applyTraineeExerciseOverrides([workout as WorkoutWithProgramRecord], profile.id)

  const assignment = workout.programId
    ? await db.programAssignment.findUnique({
        where: {
          programId_userId: {
            programId: workout.programId,
            userId: profile.id,
          },
        },
      })
    : null
  const plannedReferenceDate = resolveProgramWorkoutPlannedDate(
    workout as WorkoutWithProgramRecord,
    workout.program ? resolveProgramAnchorDate(workout.program.startDate, assignment?.assignedAt ?? workout.program.createdAt) : null,
  )
  const previousPerformanceByWorkoutExerciseId = await buildPreviousSetPerformanceByWorkoutExercise(
    profile.id,
    workout.exercises as WorkoutExerciseRecord[],
    { programId: workout.programId, workoutId: workout.id },
    plannedReferenceDate ?? new Date(),
  )
  const coachUpdatesByWorkoutExerciseId = await buildCoachUpdatesForAdjustedWorkout(
    profile,
    workout as WorkoutWithProgramRecord,
  )
  const todayCheckIn = await db.recoveryCheckIn.findUnique({
    select: { readinessScore: true },
    where: { userId_checkInDate: { checkInDate: clientCalendarDay(), userId: profile.id } },
  })
  // The same day guidance and weekly muscle actions the dashboard shows, so the
  // session's suggestions agree with them. A failure leaves the progression on
  // the exercise's own history rather than failing the workout read.
  const recovery = options?.recovery ?? (profile.role === "trainee"
    ? await getVolumeRecoveryForTrainee(profile, undefined, workout.programId ?? undefined).catch((error: unknown) => {
        logger.warn("training context unavailable for workout read", { error, workoutId })
        return null
      })
    : null)

  return serializeWorkout(workout as WorkoutWithProgramRecord, {
    coachUpdatesByWorkoutExerciseId,
    isPersonal: workout.program?.createdById === profile.id,
    // Reported rather than thrown: the workout stays readable, so previewing a
    // future week and the offline prefetch both keep working, and only the act
    // of starting a session is refused.
    lockedUntil: resolveProgramLockDate(workout.program, profile.id),
    previousPerformanceByWorkoutExerciseId,
    readinessScore: todayCheckIn?.readinessScore ?? null,
    trainingContext: recovery
      ? {
          dayAction: recovery.guidance.action,
          muscles: recovery.muscles,
          goal: recovery.programContext?.goal ?? null,
          phase: recovery.programContext?.phase ?? null,
          targetRir: recovery.programContext?.targetRir ?? null,
        }
      : undefined,
  })
}

async function createWorkoutLogForTrainee(
  profile: SerializedProfile,
  workoutId: string,
  input: {
    clientLogId?: string
    completedAt?: string | null
    exercises: ReturnType<typeof serializeWorkout>["exercises"]
    notes?: string | null
    plannedDate?: string | null
    startedAt?: string | null
  },
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  // An offline queue replays a log whose first response may have been lost.
  // Checked before the workout lookup so a replay still resolves after the
  // workout itself was deleted.
  const findReplayedLog = async () => input.clientLogId
    ? db.workoutLog.findUnique({
        include: WORKOUT_LOG_INCLUDE,
        where: { userId_clientLogId: { clientLogId: input.clientLogId, userId: profile.id } },
      })
    : null
  const replayedLog = await findReplayedLog()
  if (replayedLog) {
    return serializeWorkoutLog(replayedLog as WorkoutLogRecord)
  }

  const workout = await db.workout.findFirst({
    include: WORKOUT_WITH_PROGRAM_INCLUDE,
    where: {
      id: workoutId,
      program: {
        assignments: {
          some: {
            userId: profile.id,
          },
        },
      },
    },
  })

  if (!workout) {
    throw new AuthServiceError("Không tìm thấy workout.", 404)
  }

  // The authoritative gate. The session screen refuses first, using the
  // lockedUntil it was served, but an offline queue can replay a log written
  // before the screen knew — and a log saved against a program that has not
  // started lands on its week 1 sheet row and collides with the real session.
  // Training it early is not forbidden, only training it *here*: the trainee
  // copies the day into their own routines instead.
  const lockDate = resolveProgramLockDate(workout.program, profile.id)
  if (lockDate) {
    throw new AuthServiceError(
      `Chương trình này bắt đầu từ ${formatUtcDateOnly(lockDate)}. Hãy sao chép buổi tập sang routine của bạn nếu muốn tập thử.`,
      409,
    )
  }

  // The snapshot below records the muscle profile of what was trained, so it
  // has to describe the trainee's substitution, not the coach's slot.
  await applyTraineeExerciseOverrides([workout as WorkoutRecord], profile.id)

  const serializedWorkout = serializeWorkout(workout as WorkoutRecord)
  const totalVolume = calculateWorkoutVolume(input.exercises)
  const startedAt = input.startedAt ? new Date(input.startedAt) : new Date()
  const completedAt = input.completedAt ? new Date(input.completedAt) : new Date()
  const plannedDate = resolveWorkoutLogPlannedDate(workout as WorkoutRecord, startedAt, input.plannedDate)
  const profilesByVariationId = new Map<string, SnapshotMuscleProfile>(
    serializedWorkout.exercises.map((entry) => [entry.variation.id, {
      activityType: entry.variation.activityType,
      primaryMuscles: entry.variation.primaryMuscles,
      secondaryMuscles: entry.variation.secondaryMuscles,
    }]),
  )
  const prescribedById = new Map(serializedWorkout.exercises.map((entry) => [entry.id, entry]))
  const sessionChanges = collectSessionChanges(input.exercises, prescribedById)
  const swappedExerciseIds = new Set(sessionChanges.swaps.map((swap) => swap.workoutExerciseId))
  const enrichedSnapshot = enrichExerciseSnapshot(input.exercises.map((entry) => {
    const prescribed = prescribedById.get(entry.id)
    // The method tag belongs to the coach's plan, not to what the client posts
    // back: take it from the stored workout by set number so a stale or edited
    // payload cannot rewrite what the coach prescribed. Sets the trainee added
    // beyond the plan have no tag.
    const prescribedTagBySetNumber = new Map(
      (prescribed?.sets ?? []).flatMap((set) => (set.intensityTag ? [[set.setNumber, set.intensityTag] as const] : [])),
    )
    // The target effort too: the client's `rir` field is what the trainee logged.
    const prescribedRirBySetNumber = new Map(
      (prescribed?.sets ?? []).flatMap((set) => (typeof set.rir === "number" ? [[set.setNumber, set.rir] as const] : [])),
    )
    // And the load: `weight` is what was lifted. Null is a prescribed set with no
    // load, so a set without this key is one the trainee added.
    const prescribedWeightBySetNumber = new Map(
      (prescribed?.sets ?? []).map((set) => [set.setNumber, set.weight ?? null] as const),
    )
    // The session opens with the coach's note in the same field, so only a
    // changed note is the trainee's — kept apart so it can be read back later.
    const note = typeof entry.notes === "string" ? entry.notes.trim() : ""
    const traineeNote = note && note !== (prescribed?.notes ?? "").trim() ? note : undefined
    return {
      ...entry,
      // A swap made in this session is not applied yet, so the slot still
      // holds the exercise it replaced.
      originalVariationId: prescribed?.originalVariationId ??
        (swappedExerciseIds.has(entry.id) ? prescribed?.variation.id : undefined),
      order: prescribed?.order,
      sets: entry.sets.map((set) => ({
        ...set,
        intensityTag: prescribedTagBySetNumber.get(set.setNumber),
        targetRir: prescribedRirBySetNumber.get(set.setNumber),
        targetWeight: prescribedWeightBySetNumber.get(set.setNumber),
      })),
      traineeNote,
    }
  }), profilesByVariationId).snapshot

  const phase = await resolveSessionPhase(workout.program, profile, startedAt)

  // A single insert needs no interactive transaction (which adds BEGIN/COMMIT
  // round-trips over PgBouncer); retryTransaction still guards against transient
  // connection resets.
  const createLog = () => retryTransaction(() =>
    db.workoutLog.create({
      data: {
        clientLogId: input.clientLogId,
        completedAt,
        exerciseSnapshot: enrichedSnapshot as Prisma.InputJsonValue,
        notes: input.notes?.trim() || undefined,
        plannedDate,
        programId: workout.programId ?? undefined,
        startedAt,
        totalVolume,
        userId: profile.id,
        workoutId: workout.id,
        workoutSnapshot: {
          duration: serializedWorkout.duration,
          id: serializedWorkout.id,
          name: serializedWorkout.name,
          notes: serializedWorkout.notes,
          programId: workout.programId,
          scheduledDate: serializedWorkout.scheduledDate,
          scheduledDay: serializedWorkout.scheduledDay,
          weekIndex: serializedWorkout.weekIndex,
          // The program phase the session fell in, so a deload week is not
          // later read as a stall.
          ...(phase ? { phase } : {}),
        } as Prisma.InputJsonObject,
      },
      include: WORKOUT_LOG_INCLUDE,
    }),
  )

  let log: Awaited<ReturnType<typeof createLog>>
  try {
    log = await createLog()
  } catch (error) {
    // Two replays of the same queued log raced past the lookup above; the
    // loser returns the winner's row. Its coach notification already went out.
    const isDuplicateReplay = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
    const winner = isDuplicateReplay ? await findReplayedLog() : null
    if (winner) {
      return serializeWorkoutLog(winner as WorkoutLogRecord)
    }
    throw error
  }

  // Swaps are made during the session but take effect here, once it is
  // finished: this slot and its later recurrences switch over, and a coach's
  // program notifies the coach to approve or reject each one. The log is
  // already saved, so a swap that fails is reported rather than thrown.
  for (const swap of sessionChanges.swaps) {
    await swapExerciseForTraineeFromWorkout(profile, { ...swap, workoutId: workout.id }).catch((error) => {
      logger.warn("unable to apply session swap", { error, workoutId: workout.id, ...swap })
    })
  }

  // The coach notification is non-critical: send it after the log is saved so the
  // trainee's request returns immediately, and never fail the log if it errors.
  const coachId = profile.coachId ??
    (workout.program && workout.program.createdById !== profile.id ? workout.program.createdById : null)
  if (coachId) {
    const exerciseNotes = sessionChanges.notes
    const notesSuffix = exerciseNotes.length > 0
      ? ` Notes: ${exerciseNotes.map((entry) => `${entry.exerciseName}: ${entry.note}`).join("; ")}`
      : ""

    void db.notification
      .create({
        data: buildNotificationData({
          message: `${profile.name} completed ${serializedWorkout.name}.${notesSuffix}`,
          metadata: {
            ...(exerciseNotes.length > 0 ? { exerciseNotes } : {}),
            traineeId: profile.id,
            traineeName: profile.name,
            workoutId: workout.id,
            workoutLogId: log.id,
            workoutName: serializedWorkout.name,
          },
          relatedEntityId: log.id,
          relatedEntityType: "workout_log",
          title: `${profile.name} logged a workout`,
          type: NotificationType.workout_logged,
          url: `/coach/trainees/${profile.id}`,
          userId: coachId,
        }),
      })
      // Written straight to the table, this used to reach only the in-app list.
      .then((notification) => queuePushForNotifications([notification]))
      .catch((error) => {
        logger.warn("unable to create workout-logged notification", { coachId, error })
      })
  }

  return serializeWorkoutLog(log as WorkoutLogRecord)
}

async function normalizePersonalWorkoutInput(input: PersonalWorkoutInput): Promise<NormalizedPersonalWorkoutInput> {
  const db = ensurePrisma()
  const workoutName = input.name.trim()

  if (!workoutName) {
    throw new AuthServiceError("Tên buổi tập không được để trống.")
  }

  if (input.exercises.length === 0) {
    throw new AuthServiceError("Buổi tập cần ít nhất một bài tập.", 400)
  }

  if (input.scheduledDay != null && (input.scheduledDay < 0 || input.scheduledDay > 6)) {
    throw new AuthServiceError("Ngày tập không hợp lệ.", 400)
  }

  if (input.scheduledDay != null && input.scheduledDate) {
    throw new AuthServiceError("Chỉ được chọn một kiểu lịch: theo thứ hoặc theo ngày cụ thể.", 400)
  }

  const scheduledDate = input.scheduledDate ? parseScheduledDateInput(input.scheduledDate) : undefined

  if (input.scheduledDate && !scheduledDate) {
    throw new AuthServiceError("Ngày cụ thể không hợp lệ.", 400)
  }

  if (input.exercises.some((exercise) => !exercise.variationId)) {
    throw new AuthServiceError("Mỗi dòng bài tập cần có variation hợp lệ.", 400)
  }

  const variationIds = Array.from(new Set(input.exercises.map((exercise) => exercise.variationId)))
  const validVariationCount = await db.variation.count({
    where: {
      id: {
        in: variationIds,
      },
    },
  })

  if (validVariationCount !== variationIds.length) {
    throw new AuthServiceError("Có biến thể bài tập không tồn tại trong thư viện.", 400)
  }

  const validKinds = Object.values(WorkoutKind) as string[]
  const kind =
    input.kind && validKinds.includes(input.kind)
      ? (input.kind as $Enums.WorkoutKind)
      : undefined

  return {
    duration: input.duration ? Math.max(1, Math.round(input.duration)) : undefined,
    exercises: input.exercises.map((exercise, exerciseIndex) => {
      const repTarget = normalizeRepTarget(exercise.reps, exercise.repsMin, `Bài tập ${exerciseIndex + 1}`)

      const sets = Math.max(1, Math.round(exercise.sets))

      return {
        notes: exercise.notes?.trim() || undefined,
        reps: repTarget.reps,
        repsMin: repTarget.repsMin,
        rir: typeof exercise.rir === "number" && Number.isFinite(exercise.rir)
          ? Math.max(0, Math.round(exercise.rir))
          : undefined,
        setIntensityTags: normalizeSetIntensityAssignments(exercise.setIntensityTags, sets),
        setTargets: exercise.setTargets,
        variationId: exercise.variationId,
        restTime: exercise.restTime ? Math.max(0, Math.round(exercise.restTime)) : undefined,
        sets,
        weight:
          exercise.weight != null && Number.isFinite(exercise.weight)
            ? Math.max(0, exercise.weight)
            : undefined,
      }
    }),
    kind,
    name: workoutName,
    notes: input.notes?.trim() || undefined,
    scheduledDate,
    scheduledDay: scheduledDate ? undefined : typeof input.scheduledDay === "number" ? input.scheduledDay : undefined,
  }
}

function buildPersonalWorkoutExerciseCreateData(exercises: NormalizedPersonalWorkoutInput["exercises"]) {
  return exercises.map((exercise, exerciseIndex) => {
    const intensityTagBySetNumber = buildSetIntensityTagMap(exercise.setIntensityTags, exercise.sets)
    const tempoBySetNumber = buildSetTempoMap(exercise.setTempos, exercise.sets)
    const setPlan = resolveExerciseSetPlan(exercise, exercise.sets, `Bài tập ${exerciseIndex + 1}`)

    return {
      notes: exercise.notes,
      order: exerciseIndex + 1,
      restTime: exercise.restTime,
      sets: {
        create: setPlan.map((target, setIndex) => ({
          intensityTag: intensityTagBySetNumber.get(setIndex + 1),
          tempo: tempoBySetNumber.get(setIndex + 1) ?? parseSetTempo(exercise.tempo),
          setNumber: setIndex + 1,
          targetRepsMin: target.targetRepsMin,
          targetReps: target.targetReps,
          rir: target.rir,
          weight: target.weight,
        })),
      },
      variationId: exercise.variationId,
    }
  })
}

async function createPersonalWorkoutForTrainee(
  profile: SerializedProfile,
  input: PersonalWorkoutInput,
) {
  const db = ensurePrisma()
  assertTrainee(profile)
  const normalizedInput = await normalizePersonalWorkoutInput(input)

  const program = await db.program.create({
    data: {
      assignments: {
        create: {
          userId: profile.id,
        },
      },
      createdById: profile.id,
      description: "Personal workout created by trainee.",
      difficulty: ProgramDifficulty.beginner,
      duration: 1,
      name: normalizedInput.name,
        workouts: {
          create: {
            duration: normalizedInput.duration,
            exercises: {
              create: buildPersonalWorkoutExerciseCreateData(normalizedInput.exercises),
            },
            kind: normalizedInput.kind,
            name: normalizedInput.name,
            notes: normalizedInput.notes,
            scheduledDate: normalizedInput.scheduledDate,
            scheduledDay: normalizedInput.scheduledDay,
          },
        },
      workoutsPerWeek: 1,
    },
    include: {
      workouts: {
        include: WORKOUT_INCLUDE,
      },
    },
  })

  const workout = program.workouts[0]

  if (!workout) {
    throw new AuthServiceError("Không thể tạo buổi tập.", 500)
  }

  return serializeWorkout(workout as WorkoutRecord, {
    isPersonal: true,
  })
}

/**
 * Copies a day out of an assigned program into the trainee's own routines.
 *
 * This is how a trainee trains a program early without training it *in* the
 * coach's program: the copy is their own one-week program, so its logs carry
 * their program id, never reach the coach's sheet, and cannot collide with the
 * real session on the same week-1 row once the program opens.
 *
 * The copy is a snapshot. Later coach edits do not reach it, which is the point
 * — it is the trainee's routine now.
 */
async function duplicateAssignedWorkoutAsPersonalRoutine(profile: SerializedProfile, workoutId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const workout = await db.workout.findFirst({
    include: WORKOUT_WITH_PROGRAM_INCLUDE,
    where: {
      id: workoutId,
      program: { assignments: { some: { userId: profile.id } } },
    },
  })

  if (!workout) {
    throw new AuthServiceError("Không tìm thấy workout.", 404)
  }

  if (workout.program?.createdById === profile.id) {
    throw new AuthServiceError("Buổi tập này đã thuộc routine của bạn.", 409)
  }

  // The trainee's substitutions come along: they are copying what they intend
  // to train, not what the coach's row happens to say.
  await applyTraineeExerciseOverrides([workout as WorkoutWithProgramRecord], profile.id)

  const program = await db.program.create({
    data: {
      assignments: { create: { userId: profile.id } },
      createdById: profile.id,
      description: "Personal workout created by trainee.",
      difficulty: ProgramDifficulty.beginner,
      duration: 1,
      name: workout.name,
      workouts: {
        create: {
          duration: workout.duration ?? undefined,
          // Every set target is carried over one by one. Routing this through
          // PersonalWorkoutInput would flatten each exercise to a single
          // reps/weight, losing a coach's per-set progression.
          exercises: {
            create: workout.exercises
              .slice()
              .sort((left, right) => left.order - right.order)
              .map((exercise, index) => ({
                notes: exercise.notes ?? undefined,
                order: index + 1,
                restTime: exercise.restTime ?? undefined,
                sets: {
                  create: exercise.sets
                    .slice()
                    .sort((left, right) => left.setNumber - right.setNumber)
                    .map((set) => ({
                      intensityTag: set.intensityTag ?? undefined,
                      rir: set.rir ?? undefined,
                      tempo: set.tempo ?? undefined,
                      setNumber: set.setNumber,
                      targetReps: set.targetReps,
                      targetRepsMin: set.targetRepsMin ?? undefined,
                      weight: set.weight ?? undefined,
                    })),
                },
                variationId: exercise.variationId,
              })),
          },
          kind: workout.kind ?? undefined,
          name: workout.name,
          notes: workout.notes ?? undefined,
          // Today, not the slot it holds in the coach's week: a trial belongs
          // to the day the trainee actually runs it, and this is what puts it
          // on their schedule rather than leaving it dateless.
          scheduledDate: clientCalendarDay(),
        },
      },
      workoutsPerWeek: 1,
    },
    include: { workouts: { include: WORKOUT_INCLUDE } },
  })

  const created = program.workouts[0]

  if (!created) {
    throw new AuthServiceError("Không thể tạo buổi tập.", 500)
  }

  return serializeWorkout(created as WorkoutRecord, { isPersonal: true })
}

async function updatePersonalWorkoutForTrainee(
  profile: SerializedProfile,
  workoutId: string,
  input: PersonalWorkoutInput,
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const normalizedInput = await normalizePersonalWorkoutInput(input)
  const existingWorkout = await db.workout.findFirst({
    select: {
      id: true,
      program: {
        select: {
          duration: true,
          id: true,
          _count: { select: { workouts: true } },
        },
      },
      programId: true,
    },
    where: {
      id: workoutId,
      program: {
        assignments: {
          some: {
            userId: profile.id,
          },
        },
        createdById: profile.id,
      },
    },
  })

  if (!existingWorkout) {
    throw new AuthServiceError("Không tìm thấy lịch tập cá nhân.", 404)
  }

  // A standalone routine is a synthetic one-week, one-workout program, so its
  // name is the routine's name. A real multi-week program has a name of its own
  // that editing one of its sessions must not overwrite.
  const isStandaloneRoutineProgram = Boolean(
    existingWorkout.program &&
      existingWorkout.program._count.workouts <= 1 &&
      Math.round(existingWorkout.program.duration) <= 1,
  )

  // Placement is only rewritten when the caller actually supplies it. The
  // routine builder sends exercises and a name and nothing else, and blanking
  // scheduledDay would drop the session out of the weekly calendar entirely.
  const placementUpdate =
    normalizedInput.scheduledDate != null
      ? { scheduledDate: normalizedInput.scheduledDate, scheduledDay: null }
      : normalizedInput.scheduledDay != null
        ? { scheduledDate: null, scheduledDay: normalizedInput.scheduledDay }
        : {}

  const updatedWorkout = await db.$transaction(async (tx) => {
    await tx.workoutExercise.deleteMany({
      where: {
        workoutId: existingWorkout.id,
      },
    })

    const workout = await tx.workout.update({
      data: {
        duration: normalizedInput.duration ?? null,
        exercises: {
          create: buildPersonalWorkoutExerciseCreateData(normalizedInput.exercises),
        },
        kind: normalizedInput.kind ?? null,
        name: normalizedInput.name,
        notes: normalizedInput.notes ?? null,
        ...placementUpdate,
      },
      include: {
        ...WORKOUT_INCLUDE,
      },
      where: {
        id: existingWorkout.id,
      },
    })

    if (existingWorkout.programId && isStandaloneRoutineProgram) {
      await tx.program.update({
        data: {
          name: normalizedInput.name,
        },
        where: {
          id: existingWorkout.programId,
        },
      })
    }

    return workout
  })

  return serializeWorkout(updatedWorkout as WorkoutRecord, {
    isPersonal: true,
  })
}

async function deletePersonalWorkoutForTrainee(profile: SerializedProfile, workoutId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const workout = await db.workout.findFirst({
    select: {
      id: true,
      programId: true,
    },
    where: {
      id: workoutId,
      program: {
        assignments: {
          some: {
            userId: profile.id,
          },
        },
        createdById: profile.id,
      },
    },
  })

  if (!workout) {
    throw new AuthServiceError("Không tìm thấy lịch tập cá nhân.", 404)
  }

  await db.$transaction(async (tx) => {
    await tx.workout.delete({
      where: {
        id: workout.id,
      },
    })

    if (workout.programId) {
      const remainingWorkoutCount = await tx.workout.count({
        where: {
          programId: workout.programId,
        },
      })

      if (remainingWorkoutCount === 0) {
        await tx.program.delete({
          where: {
            id: workout.programId,
          },
        })
      }
    }
  })

  return {
    deleted: true,
    id: workout.id,
  }
}

/**
 * A trainee may only reshape programs they authored themselves — AI-generated
 * plans and their own routines. Coach-assigned programs stay read-only here;
 * editing those belongs to the coach, and letting a trainee rewrite them would
 * silently diverge from what the coach is tracking.
 */
/**
 * `allowArchived` exists for the lifecycle actions only. Editing an archived
 * program stays refused — but restoring one, or deleting it for good, is
 * precisely what a trainee reaches for once it is archived.
 */
async function assertTraineeOwnsProgram(
  profile: SerializedProfile,
  programId: string,
  options?: { allowArchived?: boolean },
) {
  const db = ensurePrisma()
  const program = await db.program.findFirst({
    select: { archivedAt: true, duration: true, id: true },
    where: {
      assignments: { some: { userId: profile.id } },
      createdById: profile.id,
      id: programId,
    },
  })

  if (!program) {
    throw new AuthServiceError("Không tìm thấy chương trình của bạn.", 404)
  }

  if (program.archivedAt && !options?.allowArchived) {
    throw new AuthServiceError("Chương trình đã lưu trữ, không thể chỉnh sửa.", 409)
  }

  return program
}

async function addWorkoutToTraineeProgram(
  profile: SerializedProfile,
  programId: string,
  input: PersonalWorkoutInput & { weekIndex?: number },
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const program = await assertTraineeOwnsProgram(profile, programId)
  const normalizedInput = await normalizePersonalWorkoutInput(input)
  const lastWeekIndex = Math.max(0, Math.round(program.duration) - 1)
  const weekIndex = Math.min(lastWeekIndex, Math.max(0, Math.round(input.weekIndex ?? 0)))

  if (normalizedInput.scheduledDay == null) {
    throw new AuthServiceError("Cần chọn ngày trong tuần cho buổi tập.", 400)
  }

  const clash = await db.workout.findFirst({
    select: { id: true },
    where: { programId, scheduledDay: normalizedInput.scheduledDay, weekIndex },
  })

  if (clash) {
    throw new AuthServiceError("Ngày này đã có buổi tập.", 409)
  }

  const workout = await db.workout.create({
    data: {
      duration: normalizedInput.duration,
      exercises: {
        create: buildPersonalWorkoutExerciseCreateData(normalizedInput.exercises),
      },
      kind: normalizedInput.kind,
      name: normalizedInput.name,
      notes: normalizedInput.notes,
      programId,
      scheduledDay: normalizedInput.scheduledDay,
      weekIndex,
    },
    include: WORKOUT_INCLUDE,
  })

  return serializeWorkout(workout as WorkoutRecord, { isPersonal: true })
}

/**
 * Which weeks a copy-week lands on: the source clamped into the program, and
 * every week after it. Pure so the off-by-one at the last week stays testable
 * without a database.
 */
function resolveCopyWeekTargets(duration: number, fromWeekIndex: number) {
  const lastWeekIndex = Math.max(0, Math.round(duration) - 1)
  const sourceWeekIndex = Math.min(lastWeekIndex, Math.max(0, Math.round(fromWeekIndex)))

  return {
    sourceWeekIndex,
    targetWeekIndexes: Array.from(
      { length: Math.max(0, lastWeekIndex - sourceWeekIndex) },
      (_value, offset) => sourceWeekIndex + offset + 1,
    ),
  }
}

/**
 * Copies one week's sessions onto every later week of the program, replacing
 * whatever those weeks held. Mirrors the coach editor's "copy week to all",
 * except the coach does it in draft state and saves the whole tree at once,
 * which is a coach-only endpoint.
 *
 * Sessions pinned to a calendar date are left alone — they belong to a specific
 * day, not to a week slot.
 */
async function copyTraineeProgramWeek(profile: SerializedProfile, programId: string, fromWeekIndex: number) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const program = await assertTraineeOwnsProgram(profile, programId)
  const { sourceWeekIndex, targetWeekIndexes } = resolveCopyWeekTargets(program.duration, fromWeekIndex)

  if (targetWeekIndexes.length === 0) {
    throw new AuthServiceError("Không còn tuần nào phía sau để chép sang.", 400)
  }

  const sourceWorkouts = await db.workout.findMany({
    include: {
      exercises: {
        include: { sets: true },
        orderBy: { order: "asc" },
      },
    },
    orderBy: { scheduledDay: "asc" },
    where: { programId, scheduledDate: null, weekIndex: sourceWeekIndex },
  })

  if (sourceWorkouts.length === 0) {
    throw new AuthServiceError("Tuần này chưa có buổi tập nào để chép.", 400)
  }

  await retryTransaction(() =>
    db.$transaction(async (tx) => {
      await tx.workout.deleteMany({
        where: { programId, scheduledDate: null, weekIndex: { in: targetWeekIndexes } },
      })

      for (const weekIndex of targetWeekIndexes) {
        for (const source of sourceWorkouts) {
          await tx.workout.create({
            data: {
              duration: source.duration,
              exercises: {
                create: source.exercises.map((exercise) => ({
                  originalVariationId: exercise.originalVariationId,
                  notes: exercise.notes,
                  order: exercise.order,
                  restTime: exercise.restTime,
                  sets: {
                    create: exercise.sets.map((set) => ({
                      intensityTag: set.intensityTag,
                      notes: set.notes,
                      rir: set.rir,
                      tempo: set.tempo,
                      setNumber: set.setNumber,
                      targetReps: set.targetReps,
                      targetRepsMin: set.targetRepsMin,
                      weight: set.weight,
                    })),
                  },
                  variationId: exercise.variationId,
                })),
              },
              kind: source.kind,
              name: source.name,
              notes: source.notes,
              programId,
              scheduledDay: source.scheduledDay,
              weekIndex,
            },
          })
        }
      }
    }),
  )

  return { copiedTo: targetWeekIndexes, fromWeekIndex: sourceWeekIndex, sessionCount: sourceWorkouts.length }
}

async function updateTraineeProgramDetails(
  profile: SerializedProfile,
  programId: string,
  input: { description?: string | null; name?: string; startDate?: string | null },
) {
  const db = ensurePrisma()
  assertTrainee(profile)
  await assertTraineeOwnsProgram(profile, programId)

  const name = input.name?.trim()

  if (input.name != null && !name) {
    throw new AuthServiceError("Tên chương trình không được để trống.", 400)
  }

  const program = await db.program.update({
    data: {
      ...(name ? { name } : {}),
      ...(input.description !== undefined ? { description: input.description || null } : {}),
      // Week 1 is anchored here instead of to the assignment date. Only the
      // owner reaches this, so an AI program can be pinned to the Monday the
      // trainee actually means to start.
      ...(input.startDate !== undefined ? { startDate: normalizeProgramStartDateInput(input.startDate) } : {}),
    },
    include: PROGRAM_INCLUDE,
    where: { id: programId },
  })

  await applyTraineeExerciseOverrides((program as ProgramRecord).workouts, profile.id)

  return serializeProgram(program as ProgramRecord, { viewerId: profile.id })
}

/**
 * Putting a program away. Its sessions leave the board and the week schedule,
 * but nothing is destroyed — restoring brings all of it back.
 */
async function archiveTraineeProgram(profile: SerializedProfile, programId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)
  const owned = await assertTraineeOwnsProgram(profile, programId, { allowArchived: true })

  const program = await db.program.update({
    // Archiving twice keeps the first date rather than moving it.
    data: { archivedAt: owned.archivedAt ?? new Date() },
    include: PROGRAM_INCLUDE,
    where: { id: owned.id },
  })

  return serializeProgram(program as ProgramRecord, { viewerId: profile.id })
}

async function restoreTraineeProgram(profile: SerializedProfile, programId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)
  const owned = await assertTraineeOwnsProgram(profile, programId, { allowArchived: true })

  const program = await db.program.update({
    data: { archivedAt: null },
    include: PROGRAM_INCLUDE,
    where: { id: owned.id },
  })

  return serializeProgram(program as ProgramRecord, { viewerId: profile.id })
}

/**
 * Deleting for good. A logged session is history, so it blocks the delete and
 * points at archiving instead — the rule a coach's programs already follow.
 *
 * The trainee's own assignment is not a reason to block, which is where this
 * parts company with `deleteCoachProgram`: a coach's library program having an
 * assignment means it is out with someone, while a trainee's program always
 * carries the self-assignment that delivers it. Workouts and that assignment
 * both cascade away with the row.
 */
async function deleteTraineeProgram(profile: SerializedProfile, programId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)
  const owned = await assertTraineeOwnsProgram(profile, programId, { allowArchived: true })

  const [liveLogCount, orphanLogCount] = await Promise.all([
    db.workoutLog.count({ where: { workout: { programId: owned.id } } }),
    db.workoutLog.count({ where: { programId: owned.id } }),
  ])

  if (liveLogCount > 0 || orphanLogCount > 0) {
    throw new AuthServiceError(
      "Chương trình đã có buổi tập được ghi lại — hãy lưu trữ thay vì xoá để giữ lịch sử.",
      409,
    )
  }

  await db.program.delete({ where: { id: owned.id } })

  return { deleted: true, id: owned.id }
}

const TEMPLATE_DIFFICULTY_ORDER: Record<ProgramDifficulty, number> = {
  beginner: 0,
  intermediate: 1,
  advanced: 2,
}

const PROGRAM_TEMPLATE_INCLUDE = {
  workouts: PROGRAM_INCLUDE.workouts,
} satisfies Prisma.ProgramInclude

type ProgramTemplateRecord = Prisma.ProgramGetPayload<{
  include: typeof PROGRAM_TEMPLATE_INCLUDE
}>

/**
 * A template as a trainee sees it. Built on serializeProgram so the client can
 * reuse its program mapper, but with the parts that belong to the author
 * removed: whoever the author assigned the original to, and the Google Sheet
 * the original writes into.
 */
function serializeProgramTemplate(program: ProgramTemplateRecord, adoptedProgramId: string | undefined) {
  const serialized = serializeProgram({ ...program, assignments: [] } as ProgramRecord)

  return {
    ...serialized,
    adoptedProgramId: adoptedProgramId ?? null,
    googleSheetName: undefined,
    googleSpreadsheetId: undefined,
    forkedFromProgramId: undefined,
  }
}

/**
 * Starter plans for trainees who do not know what to train yet, easiest level
 * first. Each carries the id of the trainee's own live copy when they already
 * adopted it, so the picker can open that instead of cloning a second one.
 */
async function listProgramTemplatesForTrainee(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const templates = await db.program.findMany({
    include: PROGRAM_TEMPLATE_INCLUDE,
    relationLoadStrategy: PROGRAM_TREE_LOAD_STRATEGY,
    where: { archivedAt: null, isTemplate: true },
  })

  const copies = templates.length
    ? await db.program.findMany({
        orderBy: { createdAt: "desc" },
        select: { id: true, templateSourceId: true },
        where: {
          archivedAt: null,
          createdById: profile.id,
          templateSourceId: { in: templates.map((template) => template.id) },
        },
      })
    : []
  const adoptedByTemplateId = new Map<string, string>()
  copies.forEach((copy) => {
    if (copy.templateSourceId && !adoptedByTemplateId.has(copy.templateSourceId)) {
      adoptedByTemplateId.set(copy.templateSourceId, copy.id)
    }
  })

  return templates
    .sort(
      (left, right) =>
        TEMPLATE_DIFFICULTY_ORDER[left.difficulty] - TEMPLATE_DIFFICULTY_ORDER[right.difficulty] ||
        left.name.localeCompare(right.name, "vi"),
    )
    .map((template) => serializeProgramTemplate(template, adoptedByTemplateId.get(template.id)))
}

/**
 * Clones a published template into a program the trainee owns, assigned to
 * them, exactly as an accepted AI program is. Later edits to the template do
 * not reach the copy, and the trainee can edit, archive or delete the copy like
 * any program of their own.
 *
 * Only the plan is copied: targets, load, RIR, tempo and intensity tags, never
 * anything logged. Dated workouts lose their date, since a template's calendar
 * dates mean nothing to someone starting it today; week 1 anchors to the day
 * of adoption, as with every program without a start date.
 */
async function adoptProgramTemplateForTrainee(profile: SerializedProfile, templateId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const template = await db.program.findFirst({
    include: PROGRAM_TEMPLATE_INCLUDE,
    relationLoadStrategy: PROGRAM_TREE_LOAD_STRATEGY,
    where: { archivedAt: null, id: templateId, isTemplate: true },
  })

  if (!template) {
    throw new NotFoundError("Không tìm thấy template này hoặc template đã ngừng phát hành.")
  }

  const existingCopy = await db.program.findFirst({
    select: { id: true },
    where: { archivedAt: null, createdById: profile.id, templateSourceId: template.id },
  })

  if (existingCopy) {
    throw new ConflictError("Bạn đang dùng template này rồi.", { details: { programId: existingCopy.id } })
  }

  const program = await db.program.create({
    data: {
      assignments: { create: { userId: profile.id } },
      createdById: profile.id,
      description: template.description,
      difficulty: template.difficulty,
      duration: template.duration,
      goal: template.goal,
      name: template.name,
      templateSourceId: template.id,
      workouts: {
        create: template.workouts.map((workout) => ({
          duration: workout.duration,
          exercises: {
            create: workout.exercises.map((exercise) => ({
              notes: exercise.notes,
              order: exercise.order,
              restTime: exercise.restTime,
              sets: {
                create: exercise.sets.map((set) => ({
                  intensityTag: set.intensityTag,
                  notes: set.notes,
                  rir: set.rir,
                  setNumber: set.setNumber,
                  targetReps: set.targetReps,
                  targetRepsMin: set.targetRepsMin,
                  tempo: set.tempo,
                  weight: set.weight,
                })),
              },
              variationId: exercise.variationId,
            })),
          },
          kind: workout.kind,
          name: workout.name,
          notes: workout.notes,
          scheduledDay: workout.scheduledDay,
          weekIndex: workout.weekIndex,
        })),
      },
      workoutsPerWeek: template.workoutsPerWeek,
    },
    include: PROGRAM_INCLUDE,
  })

  return serializeProgram(program as ProgramRecord, { viewerId: profile.id })
}

async function listAvailableCoachesForTrainee(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const [coaches, requests] = await Promise.all([
    db.user.findMany({
      include: {
        _count: {
          select: {
            trainees: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      // Only coaches an admin approved and who are active can take trainees.
      where: {
        coachApprovalStatus: CoachApprovalStatus.approved,
        isActive: true,
        role: UserRole.coach,
      },
    }),
    db.coachRequest.findMany({
      where: {
        traineeId: profile.id,
      },
    }),
  ])

  const requestByCoach = new Map(requests.map((request) => [request.coachId, request]))

  return coaches.map((coach) => {
    const request = requestByCoach.get(coach.id)
    const requestStatus = profile.coachId === coach.id ? "connected" : request?.status ?? "none"

    return {
      activeTrainees: coach._count.trainees,
      avatar: coach.avatar,
      createdAt: coach.createdAt,
      email: coach.email,
      fitnessGoals: coach.fitnessGoals,
      id: coach.id,
      name: coach.name,
      requestId: request?.id,
      /** Who opened the request: a pending "coach" one is an invite waiting on this trainee. */
      requestInitiatedBy: request?.initiatedBy,
      requestStatus,
    }
  })
}

/**
 * Links a trainee to a coach from an accepted request, inside a transaction: the
 * request is approved, the trainee gets the coach, and the trainee's other
 * pending requests close.
 */
async function connectFromRequest(tx: Prisma.TransactionClient, request: { coachId: string; id: string; traineeId: string }) {
  const trainee = await tx.user.findUniqueOrThrow({ select: { coachId: true }, where: { id: request.traineeId } })
  if (trainee.coachId && trainee.coachId !== request.coachId) {
    throw new AuthServiceError("Trainee này đang kết nối với coach khác.", 409)
  }
  const approved = await tx.coachRequest.update({
    data: { status: CoachRequestStatus.approved },
    include: { trainee: { select: TRAINEE_SUMMARY_SELECT } },
    where: { id: request.id },
  })
  if (!trainee.coachId) await endNutritionTargets(tx, [request.traineeId])
  await tx.user.update({ data: { coachId: request.coachId }, where: { id: request.traineeId } })
  await tx.coachRequest.updateMany({
    data: { status: CoachRequestStatus.rejected },
    where: { id: { not: request.id }, status: CoachRequestStatus.pending, traineeId: request.traineeId },
  })
  return approved
}

/** Accepts a pending request for the side that did not open it, then tells the opener. */
async function acceptCoachRequest(
  request: { coachId: string; id: string; initiatedBy: CoachRequestInitiator; traineeId: string },
  accepterName: string,
) {
  const db = ensurePrisma()
  const approved = await db.$transaction((tx) => connectFromRequest(tx, request))
  // The trainee's profile carries coachId; it must change on their next request.
  invalidateProfileContextCache()
  const opener = request.initiatedBy === CoachRequestInitiator.coach ? "coach" : "trainee"
  await notifySafely(buildCoachConnectionAcceptedDraft({
    accepterName,
    opener,
    openerId: opener === "coach" ? request.coachId : request.traineeId,
    requestId: request.id,
    traineeId: request.traineeId,
  }))
  return approved
}

/** A notification must never undo or fail the action it reports. */
async function notifySafely(draft: NotificationDraft) {
  try {
    await createAndPushNotification(draft)
  } catch (error) {
    logger.warn("unable to send coach connection notification", { error, type: draft.type, userId: draft.userId })
  }
}

async function createCoachRequestForTrainee(profile: SerializedProfile, coachId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)

  if (profile.coachId) {
    throw new AuthServiceError("Bạn đã được gán coach. Hãy ngắt kết nối trước khi gửi request mới.", 400)
  }

  const coach = await db.user.findFirst({
    where: {
      coachApprovalStatus: CoachApprovalStatus.approved,
      id: coachId,
      isActive: true,
      role: UserRole.coach,
    },
  })

  if (!coach) {
    throw new AuthServiceError("Không tìm thấy coach.", 404)
  }

  const existingRequest = await db.coachRequest.findUnique({
    where: {
      traineeId_coachId: {
        coachId,
        traineeId: profile.id,
      },
    },
  })

  if (existingRequest?.status === CoachRequestStatus.approved) {
    throw new AuthServiceError("Coach request này đã được phê duyệt.", 400)
  }

  // The coach already invited this trainee: asking back is consent from both.
  if (existingRequest?.status === CoachRequestStatus.pending && existingRequest.initiatedBy === CoachRequestInitiator.coach) {
    const approved = await acceptCoachRequest(existingRequest, profile.name)
    return { request: { coachId, createdAt: approved.createdAt, id: approved.id, requestStatus: approved.status, traineeId: profile.id } }
  }

  if (existingRequest?.status === CoachRequestStatus.pending) {
    return {
      request: {
        coachId: existingRequest.coachId,
        createdAt: existingRequest.createdAt,
        id: existingRequest.id,
        requestStatus: existingRequest.status,
        traineeId: existingRequest.traineeId,
      },
    }
  }

  const request =
    existingRequest != null
      ? await db.coachRequest.update({
          data: { initiatedBy: CoachRequestInitiator.trainee, status: CoachRequestStatus.pending },
          where: { id: existingRequest.id },
        })
      : await db.coachRequest.create({
          data: { coachId, initiatedBy: CoachRequestInitiator.trainee, traineeId: profile.id },
        })

  await notifySafely(buildCoachRequestReceivedDraft({ coachId, requestId: request.id, traineeName: profile.name }))

  return {
    request: {
      coachId: request.coachId,
      createdAt: request.createdAt,
      id: request.id,
      requestStatus: request.status,
      traineeId: request.traineeId,
    },
  }
}

async function inviteTraineeForCoach(profile: SerializedProfile, identifier: string) {
  const db = ensurePrisma()
  assertCoach(profile)

  const query = identifier.trim()
  const email = normalizeEmailAddress(query)
  const phone = normalizePhoneNumber(query)

  if (!email && !phone) {
    throw new AuthServiceError("Vui lòng nhập email hoặc số điện thoại hợp lệ.", 400)
  }

  const trainee = await db.user.findFirst({
    select: {
      avatar: true,
      coachId: true,
      email: true,
      fitnessGoals: true,
      id: true,
      name: true,
      phone: true,
    },
    where: {
      role: UserRole.trainee,
      OR: [
        ...(email ? [{ email }] : []),
        ...(phone ? [{ phone }] : []),
      ],
    },
  })

  if (!trainee) {
    throw new AuthServiceError("Không tìm thấy trainee theo email hoặc số điện thoại này.", 404)
  }

  if (trainee.coachId === profile.id) {
    throw new AuthServiceError("Trainee này đã là client của bạn.", 409)
  }

  if (trainee.coachId) {
    throw new AuthServiceError("Trainee này đang kết nối với coach khác.", 409)
  }

  const existingRequest = await db.coachRequest.findUnique({
    where: {
      traineeId_coachId: {
        coachId: profile.id,
        traineeId: trainee.id,
      },
    },
  })

  // The trainee already asked this coach: inviting back is consent from both.
  if (existingRequest?.status === CoachRequestStatus.pending && existingRequest.initiatedBy === CoachRequestInitiator.trainee) {
    return { request: serializeCoachRequest(await acceptCoachRequest(existingRequest, profile.name)) }
  }

  if (existingRequest?.status === CoachRequestStatus.pending) {
    throw new AuthServiceError("Bạn đã gửi lời mời cho trainee này. Hãy chờ trainee trả lời.", 409)
  }

  const request =
    existingRequest != null
      ? await db.coachRequest.update({
          data: { initiatedBy: CoachRequestInitiator.coach, status: CoachRequestStatus.pending },
          include: { trainee: { select: TRAINEE_SUMMARY_SELECT } },
          where: { id: existingRequest.id },
        })
      : await db.coachRequest.create({
          data: {
            coachId: profile.id,
            initiatedBy: CoachRequestInitiator.coach,
            traineeId: trainee.id,
          },
          include: { trainee: { select: TRAINEE_SUMMARY_SELECT } },
        })

  await notifySafely(buildCoachInviteReceivedDraft({ coachName: profile.name, requestId: request.id, traineeId: trainee.id }))

  return {
    request: serializeCoachRequest(request),
  }
}

async function listCoachPrograms(
  profile: SerializedProfile,
  options?: { includeArchived?: boolean; includePersonalized?: boolean },
) {
  assertCoach(profile)
  const db = ensurePrisma()
  const programs = await db.program.findMany({
    include: PROGRAM_INCLUDE,
    relationLoadStrategy: PROGRAM_TREE_LOAD_STRATEGY,
    orderBy: {
      createdAt: "desc",
    },
    where: {
      createdById: profile.id,
      ...(options?.includePersonalized ? {} : { forkedFromProgramId: null }),
      ...(options?.includeArchived ? {} : { archivedAt: null }),
    },
  })

  return programs.map((program) => serializeProgram(program as ProgramRecord))
}

async function getCoachNavCounts(profile: SerializedProfile) {
  assertCoach(profile)
  const db = ensurePrisma()
  const [programs, trainees] = await Promise.all([
    db.program.count({
      where: {
        archivedAt: null,
        createdById: profile.id,
        forkedFromProgramId: null,
      },
    }),
    db.user.count({
      where: {
        coachId: profile.id,
      },
    }),
  ])

  return {
    programs,
    trainees,
  }
}

async function getCoachProgramDetail(profile: SerializedProfile, programId: string) {
  assertCoach(profile)
  const db = ensurePrisma()
  const program = await db.program.findFirst({
    include: PROGRAM_INCLUDE,
    relationLoadStrategy: PROGRAM_TREE_LOAD_STRATEGY,
    where: {
      createdById: profile.id,
      id: programId,
    },
  })

  if (!program) {
    throw new AuthServiceError("Không tìm thấy chương trình.", 404)
  }

  const googleSheetConflict = await describeGoogleSpreadsheetConflict(db, profile.id, program as ProgramRecord)

  return { ...serializeProgram(program as ProgramRecord), googleSheetConflict }
}

async function getTraineeProgramDetail(profile: SerializedProfile, programId: string) {
  const db = ensurePrisma()
  const program = await db.program.findFirst({
    include: PROGRAM_INCLUDE,
    relationLoadStrategy: PROGRAM_TREE_LOAD_STRATEGY,
    where: {
      id: programId,
      OR: [
        { createdById: profile.id },
        { assignments: { some: { userId: profile.id } } },
      ],
    },
  })

  if (!program) {
    throw new AuthServiceError("Không tìm thấy chương trình.", 404)
  }

  await applyTraineeExerciseOverrides((program as ProgramRecord).workouts, profile.id)

  return serializeProgram(program as ProgramRecord, { viewerId: profile.id })
}

function countProgramWorkoutsPerWeek(workouts: Array<{ scheduledDay?: number }>) {
  const scheduledDays = new Set(
    workouts
      .map((workout) => workout.scheduledDay)
      .filter((scheduledDay): scheduledDay is number => typeof scheduledDay === "number"),
  )

  return scheduledDays.size > 0 ? scheduledDays.size : workouts.length
}

/** A program belongs to a single trainee; see assignCoachProgramToTrainee. */
function assertSingleAssignee(userIds: string[]) {
  if (userIds.length > 1) {
    throw new AuthServiceError("Mỗi program chỉ gán cho một học viên.", 400)
  }
}

/**
 * One spreadsheet backs one program, which the `Program_googleSpreadsheetId_key`
 * index enforces. This is the same rule stated in the language of the app, so a
 * coach gets told what to do instead of a unique-violation error.
 *
 * Two ways in. A coach pasting another coach's live Sheets link — borrowed,
 * shared, or just public — would build a program that writes into a spreadsheet,
 * and a trainee roster, that isn't theirs, using their own Google token. And a
 * coach importing the same sheet twice would leave two programs writing over
 * each other's cells, which is the conflict `describeGoogleSpreadsheetConflict`
 * exists to report after the fact. Both are refused here instead.
 */
async function assertGoogleSpreadsheetNotInUse(
  db: ReturnType<typeof ensurePrisma>,
  coachId: string,
  googleSpreadsheetId: string | undefined,
) {
  if (!googleSpreadsheetId) return

  const inUse = await db.program.findFirst({
    select: { createdById: true, name: true },
    where: { googleSpreadsheetId },
  })

  if (!inUse) return

  // Their own program can be named and unlinked; another coach's is theirs to
  // see, so it stays unnamed and the only way forward is a copy of the sheet.
  throw new AuthServiceError(
    inUse.createdById === coachId
      ? `Spreadsheet này đang gắn với chương trình "${inUse.name}". Hãy gỡ liên kết ở chương trình đó trước, hoặc nhân bản (Make a copy) sheet trên Google Drive rồi import bản sao.`
      : "Spreadsheet này đã được coach khác dùng để import chương trình. Hãy nhân bản (Make a copy) sheet này trên Google Drive của bạn rồi import bản sao.",
    409,
  )
}

async function createCoachProgram(
  profile: SerializedProfile,
  input: {
    /** The AI draft this program was edited from; marked accepted with it. */
    aiGenerationId?: string
    assignToUserIds?: string[]
    description?: string | null
    difficulty: ProgramDifficulty
    duration: number
    goal?: string | null
    startDate?: string | null
    name: string
    googleSpreadsheetId?: string
    googleSheetName?: string
    workouts: Array<{
      duration?: number
      exercises: Array<{
        notes?: string
        repsMin?: number
        rir?: number
        restTime?: number
        variationId: string
        reps: number
        sets: number
        weight?: number
      }>
      name: string
      scheduledDay?: number
      weekIndex?: number
    }>
  },
) {
  const db = ensurePrisma()
  assertCoach(profile)

  if (!input.name.trim()) {
    throw new AuthServiceError("Tên chương trình không được để trống.")
  }

  if (input.workouts.length === 0) {
    throw new AuthServiceError("Chương trình cần ít nhất một buổi tập.")
  }

  const assignToUserIds = Array.from(new Set((input.assignToUserIds ?? []).filter(Boolean)))
  assertSingleAssignee(assignToUserIds)

  if (assignToUserIds.length > 0) {
    const validTrainees = await db.user.count({
      where: {
        coachId: profile.id,
        id: {
          in: assignToUserIds,
        },
        role: UserRole.trainee,
      },
    })

    if (validTrainees !== assignToUserIds.length) {
      throw new AuthServiceError("Chỉ có thể gán chương trình cho trainee thuộc coach này.", 400)
    }
  }

  const variationIds = Array.from(
    new Set(input.workouts.flatMap((workout) => workout.exercises.map((exercise) => exercise.variationId)).filter(Boolean)),
  )

  if (variationIds.length === 0) {
    throw new AuthServiceError("Mỗi buổi tập cần ít nhất một variation hợp lệ.", 400)
  }

  const validVariationCount = await db.variation.count({
    where: {
      id: {
        in: variationIds,
      },
    },
  })

  if (validVariationCount !== variationIds.length) {
    throw new AuthServiceError("Có variation không hợp lệ trong hệ thống.", 400)
  }

  const googleSpreadsheetId = input.googleSpreadsheetId?.trim() || undefined
  const googleSheetName = input.googleSheetName?.trim() || undefined
  const programGoal = normalizeTrainingGoal(input.goal)
  await assertGoogleSpreadsheetNotInUse(db, profile.id, googleSpreadsheetId)

  const { notifications, program } = await retryTransaction(() => db.$transaction(async (tx) => {
    const programId = randomUUID()
    const { exerciseRows, setRows, workoutRows } = buildProgramTreeCreateManyData(programId, input.workouts)

    // Claimed first, so a draft is used once even if the coach saves twice; a
    // failed save rolls the claim back and the draft stays usable.
    if (input.aiGenerationId) {
      await claimGeneration(tx, input.aiGenerationId, profile.id, AIGenerationType.workout_program)
    }

    await tx.program.create({
      data: {
        createdById: profile.id,
        description: input.description?.trim() || undefined,
        difficulty: input.difficulty,
        duration: Math.max(1, Math.round(input.duration)),
        goal: programGoal,
        id: programId,
        isAIGenerated: Boolean(input.aiGenerationId),
        name: input.name.trim(),
        startDate: normalizeProgramStartDateInput(input.startDate) ?? undefined,
        googleSpreadsheetId,
        googleSheetName,
        workoutsPerWeek: countProgramWorkoutsPerWeek(input.workouts),
      },
    })

    if (assignToUserIds.length > 0) {
      await tx.programAssignment.createMany({
        data: assignToUserIds.map((userId) => ({
          programId,
          userId,
        })),
      })
    }

    if (workoutRows.length > 0) {
      await tx.workout.createMany({
        data: workoutRows,
      })
    }

    if (exerciseRows.length > 0) {
      await tx.workoutExercise.createMany({
        data: exerciseRows,
      })
    }

    if (setRows.length > 0) {
      await tx.exerciseSet.createMany({
        data: setRows,
      })
    }

    const createdProgram = await tx.program.findUnique({
      include: PROGRAM_INCLUDE,
      where: {
        id: programId,
      },
    })

    if (!createdProgram) {
      throw new AuthServiceError("Không tìm thấy chương trình vừa tạo.", 404)
    }

    if (input.aiGenerationId) {
      await tx.aIGeneration.update({ data: { programId }, where: { id: input.aiGenerationId } })
    }

    const assignedNotifications = assignToUserIds.length > 0
      ? await tx.notification.createManyAndReturn({
          data: assignToUserIds.map((userId) => buildNotificationData(buildProgramAssignedDraft({
            coachId: profile.id,
            programId,
            programName: createdProgram.name,
            traineeId: userId,
          }))),
        })
      : []

    return { notifications: assignedNotifications, program: createdProgram }
  }, {
    maxWait: 15000,
    timeout: 60000,
  }))

  await queuePushForNotifications(notifications)

  return serializeProgram(program as ProgramRecord)
}

async function updateCoachProgram(
  profile: SerializedProfile,
  programId: string,
  input: CoachProgramInput,
) {
  const db = ensurePrisma()
  assertCoach(profile)

  const existingProgram = await db.program.findFirst({
    include: PROGRAM_INCLUDE,
    where: {
      createdById: profile.id,
      id: programId,
    },
  })

  if (!existingProgram) {
    throw new AuthServiceError("Không tìm thấy chương trình.", 404)
  }

  if (existingProgram.archivedAt) {
    throw new AuthServiceError("Program đã archive — hãy restore trước khi chỉnh sửa.", 409)
  }

  if (!input.name.trim()) {
    throw new AuthServiceError("Tên chương trình không được để trống.")
  }

  if (input.workouts.length === 0) {
    throw new AuthServiceError("Chương trình cần ít nhất một buổi tập.")
  }

  const assignToUserIds = Array.from(new Set((input.assignToUserIds ?? []).filter(Boolean)))
  assertSingleAssignee(assignToUserIds)

  if (assignToUserIds.length > 0) {
    const validTrainees = await db.user.count({
      where: {
        coachId: profile.id,
        id: {
          in: assignToUserIds,
        },
        role: UserRole.trainee,
      },
    })

    if (validTrainees !== assignToUserIds.length) {
      throw new AuthServiceError("Chỉ có thể gán chương trình cho trainee thuộc coach này.", 400)
    }
  }

  const variationIds = Array.from(
    new Set(input.workouts.flatMap((workout) => workout.exercises.map((exercise) => exercise.variationId)).filter(Boolean)),
  )

  if (variationIds.length === 0) {
    throw new AuthServiceError("Mỗi buổi tập cần ít nhất một variation hợp lệ.", 400)
  }

  const validVariationCount = await db.variation.count({
    where: {
      id: {
        in: variationIds,
      },
    },
  })

  if (validVariationCount !== variationIds.length) {
    throw new AuthServiceError("Có variation không hợp lệ trong hệ thống.", 400)
  }

  const notifications = await retryTransaction(() => db.$transaction(async (tx) => {
    const reusableWorkoutIds = buildReusableWorkoutIdsForProgramInput(existingProgram as ProgramRecord, input.workouts)
    const programGoal = normalizeTrainingGoal(input.goal) ?? existingProgram.goal
    const { exerciseRows, setRows, workoutRows } = buildProgramTreeCreateManyData(
      existingProgram.id,
      input.workouts,
      { workoutIds: reusableWorkoutIds },
    )
    const updatedWorkoutIds = buildUpdatedWorkoutIdsForProgramInput(
      existingProgram as ProgramRecord,
      input.workouts,
      workoutRows,
    )
    const coachUpdatesByWorkoutId = buildCoachUpdatePayloadForProgramInput(
      existingProgram as ProgramRecord,
      input.workouts,
      workoutRows,
      exerciseRows,
    )
    const previouslyAssignedUserIds = new Set(existingProgram.assignments.map((assignment) => assignment.userId))
    const notifiedUserIds = assignToUserIds.filter((userId) => previouslyAssignedUserIds.has(userId))
    // Preserve `assignedAt` for trainees who stay assigned: only remove dropped
    // assignments and insert genuinely new ones. Deleting + recreating all of
    // them would reset every trainee's program start date to now(), which
    // corrupts weekly-schedule windowing and log-export date ranges.
    const removedUserIds = Array.from(previouslyAssignedUserIds).filter(
      (userId) => !assignToUserIds.includes(userId),
    )
    const newlyAssignedUserIds = assignToUserIds.filter((userId) => !previouslyAssignedUserIds.has(userId))
    const existingWorkoutIds = existingProgram.workouts.map((workout) => workout.id)
    const existingWorkoutIdSet = new Set(existingWorkoutIds)
    const nextWorkoutIds = workoutRows.map((row) => String(row.id)).filter(Boolean)
    const nextWorkoutIdSet = new Set(nextWorkoutIds)
    const reusedWorkoutIds = nextWorkoutIds.filter((id) => existingWorkoutIdSet.has(id))
    const obsoleteWorkoutIds = existingWorkoutIds.filter((id) => !nextWorkoutIdSet.has(id))
    const newWorkoutRows = workoutRows.filter((row) => !existingWorkoutIdSet.has(String(row.id)))

    if (removedUserIds.length > 0) {
      await tx.programAssignment.deleteMany({
        where: {
          programId: existingProgram.id,
          userId: {
            in: removedUserIds,
          },
        },
      })
    }

    if (newlyAssignedUserIds.length > 0) {
      await tx.programAssignment.createMany({
        data: newlyAssignedUserIds.map((userId) => ({
          programId: existingProgram.id,
          userId,
        })),
      })
    }

    await backfillWorkoutLogProgramContextForWorkouts(tx, existingProgram.id, existingWorkoutIds)
    await backfillLegacyWorkoutLogProgramContextForAssignments(
      tx,
      existingProgram.id,
      existingProgram.assignments.filter((assignment) => !removedUserIds.includes(assignment.userId)),
      workoutRows,
      input.duration,
    )

    if (reusedWorkoutIds.length > 0) {
      await tx.workoutExercise.deleteMany({
        where: {
          workoutId: {
            in: reusedWorkoutIds,
          },
        },
      })
    }

    if (obsoleteWorkoutIds.length > 0) {
      await tx.workout.deleteMany({
        where: {
          id: {
            in: obsoleteWorkoutIds,
          },
          programId: existingProgram.id,
        },
      })
    }

    await tx.program.update({
      data: {
        description: input.description?.trim() || null,
        difficulty: input.difficulty,
        duration: Math.max(1, Math.round(input.duration)),
        goal: programGoal,
        name: input.name.trim(),
        startDate: normalizeProgramStartDateInput(input.startDate),
        workoutsPerWeek: countProgramWorkoutsPerWeek(input.workouts),
      },
      where: {
        id: existingProgram.id,
      },
    })

    await Promise.all(
      workoutRows
        .filter((row) => existingWorkoutIdSet.has(String(row.id)))
        .map((row) =>
          tx.workout.update({
            data: {
              duration: row.duration ?? null,
              name: row.name,
              scheduledDate: row.scheduledDate ?? null,
              scheduledDay: row.scheduledDay ?? null,
              weekIndex: row.weekIndex ?? null,
            },
            where: {
              id: String(row.id),
            },
          }),
        ),
    )

    if (newWorkoutRows.length > 0) {
      await tx.workout.createMany({
        data: newWorkoutRows,
      })
    }

    if (exerciseRows.length > 0) {
      await tx.workoutExercise.createMany({
        data: exerciseRows,
      })
    }

    if (setRows.length > 0) {
      await tx.exerciseSet.createMany({
        data: setRows,
      })
    }

    // Program-level edits (name, notes, start date, length) and removed workouts
    // change what the trainee follows even when no remaining workout differs.
    const nextStartDate = normalizeProgramStartDateInput(input.startDate)
    const programDetailsChanged =
      existingProgram.name !== input.name.trim() ||
      (existingProgram.description ?? null) !== (input.description?.trim() || null) ||
      (existingProgram.startDate?.getTime() ?? null) !== (nextStartDate?.getTime() ?? null) ||
      existingProgram.duration !== Math.max(1, Math.round(input.duration)) ||
      obsoleteWorkoutIds.length > 0
    const updatedWorkoutIdSet = new Set(updatedWorkoutIds)
    const changedWorkoutNames = workoutRows
      .filter((row) => updatedWorkoutIdSet.has(String(row.id)))
      .map((row) => row.name)
    const createdNotifications: Notification[] = []

    if ((updatedWorkoutIds.length > 0 || programDetailsChanged) && notifiedUserIds.length > 0) {
      createdNotifications.push(...await tx.notification.createManyAndReturn({
        data: notifiedUserIds.map((userId) => buildNotificationData(buildProgramUpdatedDraft({
          changedWorkoutNames,
          coachId: profile.id,
          metadata: {
            coachUpdatesByWorkoutId,
            previousProgramName: existingProgram.name,
            updatedWorkoutIds,
          },
          programId: existingProgram.id,
          programName: input.name.trim(),
          traineeId: userId,
        }))),
      }))
    }

    if (newlyAssignedUserIds.length > 0) {
      createdNotifications.push(...await tx.notification.createManyAndReturn({
        data: newlyAssignedUserIds.map((userId) => buildNotificationData(buildProgramAssignedDraft({
          coachId: profile.id,
          programId: existingProgram.id,
          programName: input.name.trim(),
          traineeId: userId,
        }))),
      }))
    }

    return createdNotifications
  }, {
    maxWait: 15000,
    timeout: 60000,
  }))

  await queuePushForNotifications(notifications)

  const program = await db.program.findUniqueOrThrow({
    include: PROGRAM_INCLUDE,
    where: { id: existingProgram.id },
  })

  return serializeProgram(program as ProgramRecord)
}

/**
 * Whether a program fork made by adjusting one trainee's copy may keep the
 * original's spreadsheet link.
 *
 * Safe exactly when this trainee was the only one assigned to the original
 * program — nobody else is left holding a program that still points at the
 * same sheet. Otherwise the fork and the original would both write into it:
 * the "Spreadsheet này đang dùng chung với..." export conflict, discovered
 * only later, by whichever trainee happens to export first, rather than
 * caught here. Left unset, the fork needs a fresh import before Sheets
 * export works again — a one-time inconvenience against a bug that corrupts
 * another trainee's data.
 */
function canForkKeepSpreadsheetLink(hasSpreadsheetLink: boolean, otherAssigneeCount: number) {
  return hasSpreadsheetLink && otherAssigneeCount === 0
}

async function adjustCoachProgramForTrainee(
  profile: SerializedProfile,
  programId: string,
  traineeId: string,
  input: {
    description?: string | null
    difficulty: ProgramDifficulty
    duration: number
    goal?: string | null
    name: string
    startDate?: string | null
    workouts: Array<{
      duration?: number
      exercises: Array<{
        repsMin?: number
        restTime?: number
        variationId: string
        reps: number
        sets: number
        weight?: number
      }>
      name: string
      scheduledDay?: number
      weekIndex?: number
    }>
  },
) {
  const db = ensurePrisma()
  assertCoach(profile)

  if (!input.name.trim()) {
    throw new AuthServiceError("Tên chương trình không được để trống.")
  }

  if (input.workouts.length === 0) {
    throw new AuthServiceError("Chương trình cần ít nhất một buổi tập.", 400)
  }

  const [existingProgram, trainee] = await Promise.all([
    assertCoachOwnsProgram(profile.id, programId),
    assertCoachOwnsTrainee(profile.id, traineeId),
  ])

  if (existingProgram.archivedAt) {
    throw new AuthServiceError("Program đã archive — hãy restore trước khi điều chỉnh.", 409)
  }

  const existingAssignment = await db.programAssignment.findUnique({
    where: {
      programId_userId: {
        programId,
        userId: traineeId,
      },
    },
  })

  if (!existingAssignment) {
    throw new AuthServiceError("Trainee này chưa được gán chương trình gốc để điều chỉnh.", 400)
  }

  const variationIds = Array.from(
    new Set(input.workouts.flatMap((workout) => workout.exercises.map((exercise) => exercise.variationId)).filter(Boolean)),
  )

  if (variationIds.length === 0) {
    throw new AuthServiceError("Mỗi buổi tập cần ít nhất một variation hợp lệ.", 400)
  }

  const validVariationCount = await db.variation.count({
    where: {
      id: {
        in: variationIds,
      },
    },
  })

  if (validVariationCount !== variationIds.length) {
    throw new AuthServiceError("Có variation không hợp lệ trong hệ thống.", 400)
  }

  const adjustedProgram = await retryTransaction(() => db.$transaction(async (transaction) => {
    const programId = randomUUID()
    const { exerciseRows, setRows, workoutRows } = buildProgramTreeCreateManyData(programId, input.workouts)
    const programGoal = normalizeTrainingGoal(input.goal) ?? existingProgram.goal
    const updatedWorkoutIds = buildUpdatedWorkoutIdsForProgramInput(existingProgram as ProgramRecord, input.workouts, workoutRows)
    const coachUpdatesByWorkoutId = buildCoachUpdatePayloadForProgramInput(
      existingProgram as ProgramRecord,
      input.workouts,
      workoutRows,
      exerciseRows,
    )

    const otherAssigneeCount = existingProgram.googleSpreadsheetId
      ? await transaction.programAssignment.count({
          where: { programId: existingProgram.id, userId: { not: traineeId } },
        })
      : 0
    const keepsSpreadsheetLink = canForkKeepSpreadsheetLink(existingProgram.googleSpreadsheetId != null, otherAssigneeCount)

    if (keepsSpreadsheetLink) {
      // The sheet follows the trainee onto the adjusted program, so the original
      // has to let go of it first. Leaving it on both would put two programs on
      // one spreadsheet — the state `Program_googleSpreadsheetId_key` refuses,
      // and one the export could not tell apart anyway. The original is left
      // with no assignees by the delete below, so it has nothing left to export.
      await transaction.program.update({
        data: { googleSheetName: null, googleSpreadsheetId: null },
        where: { id: existingProgram.id },
      })
    }

    await transaction.program.create({
      data: {
        createdById: profile.id,
        description: input.description?.trim() || undefined,
        difficulty: input.difficulty,
        duration: Math.max(1, Math.round(input.duration)),
        goal: programGoal,
        id: programId,
        googleSpreadsheetId: keepsSpreadsheetLink ? existingProgram.googleSpreadsheetId : undefined,
        googleSheetName: keepsSpreadsheetLink ? existingProgram.googleSheetName : undefined,
        name: input.name.trim(),
        startDate: normalizeProgramStartDateInput(input.startDate) ?? existingProgram.startDate,
        workoutsPerWeek: countProgramWorkoutsPerWeek(input.workouts),
      },
    })

    await transaction.programAssignment.createMany({
      data: [{
        // The adjusted program continues the same engagement, so keep the
        // original assignedAt: export date windows are anchored on it and a
        // reset to now() would exclude all logs recorded before the adjustment.
        assignedAt: existingAssignment.assignedAt,
        programId,
        userId: traineeId,
      }],
    })

    if (workoutRows.length > 0) {
      await transaction.workout.createMany({
        data: workoutRows,
      })
    }

    if (exerciseRows.length > 0) {
      await transaction.workoutExercise.createMany({
        data: exerciseRows,
      })
    }

    if (setRows.length > 0) {
      await transaction.exerciseSet.createMany({
        data: setRows,
      })
    }

    await transaction.programAssignment.delete({
      where: {
        programId_userId: {
          programId: existingProgram.id,
          userId: traineeId,
        },
      },
    })

    // Adjusting forks the program under a new id, so carry this trainee's log
    // history over to the adjusted program. Without this, program-scoped
    // exports for the new program would come back empty even though the
    // trainee trained the whole time. Other trainees still assigned to the
    // original program keep their logs untouched.
    await transaction.workoutLog.updateMany({
      data: {
        programId,
      },
      where: {
        programId: existingProgram.id,
        userId: traineeId,
      },
    })

    const updatedWorkoutIdSet = new Set(updatedWorkoutIds)
    const notification = await transaction.notification.create({
      data: buildNotificationData(buildProgramUpdatedDraft({
        changedWorkoutNames: workoutRows
          .filter((row) => updatedWorkoutIdSet.has(String(row.id)))
          .map((row) => row.name),
        coachId: profile.id,
        metadata: {
          coachUpdatesByWorkoutId,
          previousProgramId: existingProgram.id,
          previousProgramName: existingProgram.name,
          updatedWorkoutIds,
        },
        programId,
        programName: input.name.trim(),
        traineeId: trainee.id,
      })),
    })

    const createdProgram = await transaction.program.findUnique({
      include: PROGRAM_INCLUDE,
      where: {
        id: programId,
      },
    })

    if (!createdProgram) {
      throw new AuthServiceError("Không tìm thấy chương trình vừa tạo.", 404)
    }

    return { notification, program: createdProgram }
  }, {
    maxWait: 15000,
    timeout: 60000,
  }))

  await queuePushForNotifications([adjustedProgram.notification])

  return serializeProgram(adjustedProgram.program as ProgramRecord)
}

// ─── Swap exercise for a trainee ─────────────────────────────────────────────
//
// Trainee (mid-workout) asks to replace one exercise with a same-movement
// alternative. Scope of the change: this workoutExercise + every subsequent
// workoutExercise in this workout using the same OLD variation + every
// workoutExercise in future workouts of the same program using that variation.
// Past workouts and already-logged sessions are untouched.
//
// Coach-owned programs, including legacy personalized copies, remain unchanged
// until approval. Approval edits matching future sessions in the exact program
// assigned to this trainee, never the ancestor/library template.
// Trainee-owned programs are patched directly without notifying a coach.

/** Records the assigned program and exact session/slot needed for approval. */
async function notifyCoachOfTraineeSwap(input: {
  newExerciseName: string
  newVariationId: string
  oldExerciseName: string
  oldVariationId: string
  profile: SerializedProfile
  program: { createdById: string; id: string; name: string }
  swappedWorkoutIds: string[]
  targetOrder: number
  workout: { id: string; name: string; scheduledDay: number | null; weekIndex: number | null }
  workoutExerciseId: string
}) {
  const prisma = ensurePrisma()
  const created = await retryTransaction(() => prisma.$transaction(async (db) => {

    // A legacy fork is itself the trainee's assigned program. Its ancestor is
    // a library template and may have different weeks or another trainee.
    const approvalProgramId = input.program.id
    const approvable = {
      originalProgramId: approvalProgramId,
      originalWorkoutExerciseId: input.workoutExerciseId,
      originalWorkoutId: input.workout.id,
      targetOrder: input.targetOrder,
    }

    // Requests from this trainee for the same exercise that the coach has not
    // answered yet. The newer swap replaces them: approving an older one would
    // rewrite the program to an exercise the trainee has already moved on from.
    const programNotifications = await db.notification.findMany({
      select: { id: true, metadata: true, readAt: true },
      where: {
        relatedEntityId: input.program.id,
        relatedEntityType: "program",
        type: NotificationType.general,
        userId: input.program.createdById,
      },
    })
    const scopedPending = programNotifications.filter((notification) =>
      readNotificationMetadataString(notification.metadata, "kind") === "trainee_swapped_exercise" &&
      readNotificationMetadataString(notification.metadata, "traineeId") === input.profile.id &&
      readNotificationMetadataString(notification.metadata, "oldVariationId") === input.oldVariationId &&
      readNotificationMetadataString(notification.metadata, "originalProgramId") === approvalProgramId &&
      readNotificationMetadataNumber(notification.metadata, "targetOrder") === input.targetOrder &&
      (readNotificationMetadataNumber(notification.metadata, "workoutScheduledDay") ?? null) === input.workout.scheduledDay &&
      // The same weekday/order in later weeks overlaps even across reference weeks.
      !readNotificationMetadataString(notification.metadata, "approvedAt") &&
      !readNotificationMetadataString(notification.metadata, "rejectedAt") &&
      !readNotificationMetadataString(notification.metadata, "supersededAt"),
    )

    const matchingFutureWorkouts = scopedPending.length > 0
      ? await db.workout.findMany({
          select: { scheduledDay: true, weekIndex: true },
          where: {
            programId: approvalProgramId,
            scheduledDay: input.workout.scheduledDay,
            weekIndex: { gt: input.workout.weekIndex ?? 0 },
            exercises: { some: { order: input.targetOrder, variationId: input.oldVariationId } },
          },
        })
      : []
    const superseded = scopedPending.filter((notification) => matchingFutureWorkouts.some((candidate) =>
      isMatchingFutureWorkout(candidate, {
        scheduledDay: input.workout.scheduledDay,
        weekIndex: readNotificationMetadataNumber(notification.metadata, "workoutWeekIndex") ?? 0,
      }),
    ))

    const created = await db.notification.create({
      data: buildNotificationData({
        message: `Trainee ${input.profile.name} swapped an exercise in ${input.program.name}.`,
        metadata: {
          ...approvable,
          kind: "trainee_swapped_exercise",
          newExerciseName: input.newExerciseName,
          newVariationId: input.newVariationId,
          oldExerciseName: input.oldExerciseName,
          oldVariationId: input.oldVariationId,
          // Both references identify the assigned program, including legacy forks.
          personalizedProgramId: input.program.id,
          // For the push copy, which has no other way to name the program.
          programName: input.program.name,
          swappedAt: new Date().toISOString(),
          swappedWorkoutIds: input.swappedWorkoutIds,
          traineeId: input.profile.id,
          traineeName: input.profile.name,
          // Which session it was, so the coach can see what approval changes.
          workoutName: input.workout.name,
          workoutScheduledDay: input.workout.scheduledDay,
          workoutWeekIndex: input.workout.weekIndex,
        },
        relatedEntityId: input.program.id,
        relatedEntityType: "program",
        title: "Trainee replaced an exercise",
        type: NotificationType.general,
        url: `/coach/trainees/${input.profile.id}`,
        userId: input.program.createdById,
      }),
    })

    const supersededAt = new Date()
    for (const notification of superseded) {
      await db.notification.update({
        data: {
          metadata: {
            ...(notification.metadata as Prisma.JsonObject),
            supersededAt: supersededAt.toISOString(),
            supersededByNotificationId: created.id,
          },
          readAt: notification.readAt ?? supersededAt,
        },
        where: { id: notification.id },
      })
    }

    return created
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }))

  await queuePushForNotifications([created])
}

async function swapExerciseForTraineeFromWorkout(
  profile: SerializedProfile,
  input: {
    newVariationId: string
    workoutExerciseId: string
    workoutId: string
  },
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const workout = await db.workout.findFirst({
    include: {
      exercises: {
        include: WORKOUT_EXERCISE_INCLUDE,
        orderBy: { order: "asc" },
      },
      program: true,
    },
    where: {
      id: input.workoutId,
      program: {
        assignments: {
          some: { userId: profile.id },
        },
      },
    },
  })

  if (!workout) {
    throw new AuthServiceError("Không tìm thấy workout.", 404)
  }

  const targetExercise = workout.exercises.find((exercise) => exercise.id === input.workoutExerciseId)
  if (!targetExercise) {
    throw new AuthServiceError("Không tìm thấy bài tập trong workout.", 404)
  }

  // The trainee may already be substituting this slot, in which case the
  // variation they are looking at is theirs, not the one on the coach's row.
  const existingOverride = await db.traineeExerciseOverride.findUnique({
    select: { replacedVariationId: true, variationId: true },
    where: {
      userId_workoutExerciseId: { userId: profile.id, workoutExerciseId: targetExercise.id },
    },
  })

  const oldVariationId = existingOverride?.variationId ?? targetExercise.variationId
  if (oldVariationId === input.newVariationId) {
    throw new AuthServiceError("Variation mới trùng variation hiện tại.", 400)
  }

  const newVariation = await db.variation.findUnique({
    include: { exercise: true },
    where: { id: input.newVariationId },
  })
  if (!newVariation) {
    throw new AuthServiceError("Không tìm thấy variation mới.", 400)
  }

  const targetOrder = targetExercise.order

  /**
   * Every slot this swap covers: the one being replaced, plus each later
   * recurrence of the same exercise in the program.
   *
   * Matching is done on what the trainee actually sees — their override where
   * one exists, the coach's row otherwise — because a second swap starts from
   * the substitute, not from whatever the coach's row still holds.
   */
  const resolveSwapScope = async () => {
    const workoutIds = workout.programId
      ? (await db.workout.findMany({
          select: { id: true, scheduledDay: true, weekIndex: true },
          where: { programId: workout.programId },
        })).filter((candidate) =>
          candidate.id === workout.id ||
          isFutureWorkout(candidate, workout),
        ).map((candidate) => candidate.id)
      : [workout.id]

    const candidates = await db.workoutExercise.findMany({
      select: { id: true, variationId: true, workoutId: true },
      where: {
        OR: [
          { workoutId: workout.id, order: { gte: targetOrder } },
          { workoutId: { in: workoutIds.filter((id) => id !== workout.id) } },
        ],
      },
    })

    const overrides = await db.traineeExerciseOverride.findMany({
      select: { variationId: true, workoutExerciseId: true },
      where: {
        userId: profile.id,
        workoutExerciseId: { in: candidates.map((candidate) => candidate.id) },
      },
    })
    const overrideByExerciseId = new Map(
      overrides.map((override) => [override.workoutExerciseId, override.variationId]),
    )

    const slots = candidates.filter(
      (candidate) => (overrideByExerciseId.get(candidate.id) ?? candidate.variationId) === oldVariationId,
    )

    return {
      slots,
      swappedWorkoutIds: Array.from(new Set(slots.map((slot) => slot.workoutId))),
    }
  }

  // Ids never move now, so the client keeps its in-progress session (see the
  // isForkedSwap check in the session page).
  const swapResult = {
    currentSetIdMap: {} as Record<string, string>,
    currentWorkoutExerciseIdMap: {} as Record<string, string>,
    forkedProgramId: null,
    workoutId: workout.id,
  }

  // The trainee's own program — the rows are theirs, so edit them.
  if (!workout.program || workout.program.createdById === profile.id) {
    const { slots } = await resolveSwapScope()
    const slotIds = slots.map((slot) => slot.id)

    await db.$transaction(async (tx) => {
      await tx.workoutExercise.updateMany({
        where: { id: { in: slotIds }, originalVariationId: null },
        data: { originalVariationId: oldVariationId },
      })
      await tx.workoutExercise.updateMany({
        where: { id: { in: slotIds } },
        data: { variationId: input.newVariationId },
      })
    })

    return swapResult
  }

  // A coach's program. The finished log already records what the trainee did
  // today, so nothing else changes yet: the coach decides whether the swap
  // carries over to the same session in the weeks ahead.
  //
  // This is deliberately not a fork. Forking copied the coach's whole program
  // per swap, moved the trainee's assignment and logs onto the copy, and left
  // the coach owning program rows nobody could reach.
  const { swappedWorkoutIds } = await resolveSwapScope()

  await notifyCoachOfTraineeSwap({
    newExerciseName: newVariation.exercise.name,
    newVariationId: input.newVariationId,
    oldExerciseName: targetExercise.variation.exercise.name,
    // The coach's own row, not what the trainee was substituting: approval
    // finds the future slots that still hold it.
    oldVariationId: targetExercise.variationId,
    profile,
    program: workout.program,
    swappedWorkoutIds,
    targetOrder,
    workout,
    workoutExerciseId: input.workoutExerciseId,
  })

  return swapResult
}

function readNotificationMetadataString(metadata: Prisma.JsonValue | null, key: string) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined

  const value = (metadata as Record<string, unknown>)[key]
  return typeof value === "string" && value.trim() ? value : undefined
}

function readNotificationMetadataNumber(metadata: Prisma.JsonValue | null, key: string) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined

  const value = (metadata as Record<string, unknown>)[key]
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

async function approveTraineeExerciseSwapForCoach(profile: SerializedProfile, notificationId: string) {
  const prisma = ensurePrisma()
  assertCoach(profile)
  const outcome = await retryTransaction(() => prisma.$transaction(async (db) => {

    const notification = await db.notification.findFirst({
      where: {
        id: notificationId,
        userId: profile.id,
      },
    })

    if (!notification) {
      throw new AuthServiceError("Không tìm thấy thông báo đổi bài.", 404)
    }

    const kind = readNotificationMetadataString(notification.metadata, "kind")
    const approvedAt = readNotificationMetadataString(notification.metadata, "approvedAt")
    const originalProgramId = readNotificationMetadataString(notification.metadata, "originalProgramId")
    const originalWorkoutId = readNotificationMetadataString(notification.metadata, "originalWorkoutId")
    const oldVariationId = readNotificationMetadataString(notification.metadata, "oldVariationId")
    const newVariationId = readNotificationMetadataString(notification.metadata, "newVariationId")
    const targetOrder = readNotificationMetadataNumber(notification.metadata, "targetOrder")
    const traineeId = readNotificationMetadataString(notification.metadata, "traineeId")
    const assignedProgramId = readNotificationMetadataString(notification.metadata, "personalizedProgramId") ?? originalProgramId

    if (kind !== "trainee_swapped_exercise") {
      throw new AuthServiceError("Thông báo này không phải yêu cầu đổi bài tập.", 400)
    }

    if (approvedAt) {
      return { approved: true, alreadyApproved: true, notificationId, updatedExerciseCount: 0 }
    }

    if (readNotificationMetadataString(notification.metadata, "rejectedAt")) {
      throw new AuthServiceError("Yêu cầu đổi bài này đã được đóng.", 409)
    }

    if (readNotificationMetadataString(notification.metadata, "supersededAt")) {
      throw new AuthServiceError("Trainee đã đổi bài này thêm lần nữa. Hãy duyệt yêu cầu mới nhất.", 409)
    }

    // A request that can never be approved is closed, so it stops asking.
    const closeUnapprovable = (reason: "missing_approval_metadata" | "missing_future_workout" | "trainee_no_longer_assigned") =>
      db.notification.update({
        data: {
          metadata: {
            ...(notification.metadata as Prisma.JsonObject),
            rejectedAt: new Date().toISOString(),
            rejectedByCoachId: profile.id,
            rejectionReason: reason,
          },
          readAt: notification.readAt ?? new Date(),
        },
        where: { id: notification.id },
      })

    if (!originalProgramId || !originalWorkoutId || !oldVariationId || !newVariationId || !traineeId || targetOrder == null) {
      await closeUnapprovable("missing_approval_metadata")
      return { error: new AuthServiceError("Thông báo đổi bài này thiếu dữ liệu để duyệt. Hãy yêu cầu trainee đổi lại bài để tạo thông báo mới.", 409) }
    }

    const assignment = await db.programAssignment.findFirst({
      select: { id: true },
      where: { programId: assignedProgramId, userId: traineeId, program: { createdById: profile.id } },
    })
    // Approval mutates root rows. A legacy fork assignment cannot authorize
    // changing a root program that has since been assigned to somebody else.
    const rootAssignment = assignedProgramId === originalProgramId ? assignment : await db.programAssignment.findFirst({
      select: { id: true },
      where: { programId: originalProgramId, userId: traineeId, program: { createdById: profile.id } },
    })
    if (!assignment || !rootAssignment) {
      await closeUnapprovable("trainee_no_longer_assigned")
      return { error: new AuthServiceError("Học viên không còn được gán program của yêu cầu đổi bài này.", 409) }
    }

    const originalProgram = await db.program.findFirst({
      include: {
        workouts: {
          include: {
            exercises: true,
          },
        },
      },
      where: {
        createdById: profile.id,
        id: originalProgramId,
      },
    })

    if (!originalProgram) {
      throw new AuthServiceError("Không tìm thấy program gốc của coach.", 404)
    }

    const referenceWorkout = originalProgram.workouts.find((workout) => workout.id === originalWorkoutId)

    if (!referenceWorkout) {
      throw new AuthServiceError("Không tìm thấy workout gốc trong program.", 404)
    }

    // The same session (weekday) in every later week, at the same position, still
    // holding the exercise the trainee replaced. A program belongs to a single
    // trainee, so the coach's rows are edited directly.
    const targetExerciseIds = originalProgram.workouts.flatMap((workout) =>
      isMatchingFutureWorkout(workout, referenceWorkout)
        ? workout.exercises
            .filter((exercise) => exercise.variationId === oldVariationId && exercise.order === targetOrder)
            .map((exercise) => exercise.id)
        : [],
    )

    if (targetExerciseIds.length === 0) {
      await closeUnapprovable("missing_future_workout")
      return { error: new AuthServiceError("Không tìm thấy buổi tương ứng trong tương lai để áp dụng đổi bài.", 409) }
    }

    const nextMetadata = {
      ...(
        notification.metadata && typeof notification.metadata === "object" && !Array.isArray(notification.metadata)
          ? (notification.metadata as Record<string, unknown>)
          : {}
      ),
      approvedAt: new Date().toISOString(),
      approvedByCoachId: profile.id,
      approvedTargetExerciseIds: targetExerciseIds,
    }

    {
      const tx = db
      await tx.workoutExercise.updateMany({
        data: { originalVariationId: oldVariationId },
        where: {
          id: { in: targetExerciseIds },
          originalVariationId: null,
        },
      })

      await tx.workoutExercise.updateMany({
        data: { variationId: newVariationId },
        where: {
          id: { in: targetExerciseIds },
          variationId: oldVariationId,
        },
      })

      await tx.notification.update({
        data: {
          metadata: nextMetadata as Prisma.InputJsonValue,
          readAt: notification.readAt ?? new Date(),
        },
        where: { id: notification.id },
      })
    }

    return {
      approved: true,
      alreadyApproved: false,
      notificationId,
      originalProgramId,
      updatedExerciseCount: targetExerciseIds.length,
    }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }))
  if ("error" in outcome) throw outcome.error
  return outcome
}

async function rejectTraineeExerciseSwapForCoach(profile: SerializedProfile, notificationId: string) {
  const prisma = ensurePrisma()
  assertCoach(profile)
  return retryTransaction(() => prisma.$transaction(async (db) => {

    const notification = await db.notification.findFirst({
      where: { id: notificationId, userId: profile.id },
    })
    if (!notification) throw new AuthServiceError("Không tìm thấy thông báo đổi bài.", 404)

    const kind = readNotificationMetadataString(notification.metadata, "kind")
    const rejectedAt = readNotificationMetadataString(notification.metadata, "rejectedAt")
    if (kind !== "trainee_swapped_exercise") {
      throw new AuthServiceError("Thông báo này không phải yêu cầu đổi bài tập.", 400)
    }
    if (rejectedAt) {
      return { rejected: true, alreadyRejected: true, notificationId }
    }
    if (readNotificationMetadataString(notification.metadata, "approvedAt")) {
      throw new AuthServiceError("Yêu cầu đổi bài này đã được duyệt.", 409)
    }

    if (readNotificationMetadataString(notification.metadata, "supersededAt")) {
      throw new AuthServiceError("Trainee đã đổi bài này thêm lần nữa. Hãy xử lý yêu cầu mới nhất.", 409)
    }

    const nextMetadata = {
      ...(notification.metadata && typeof notification.metadata === "object" && !Array.isArray(notification.metadata)
        ? (notification.metadata as Record<string, unknown>)
        : {}),
      rejectedAt: new Date().toISOString(),
      rejectedByCoachId: profile.id,
    }

    await db.notification.update({
      data: { metadata: nextMetadata as Prisma.InputJsonValue, readAt: notification.readAt ?? new Date() },
      where: { id: notification.id },
    })

    return { rejected: true, alreadyRejected: false, notificationId }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }))
}

function isFutureWorkout(
  candidate: { scheduledDay: number | null; weekIndex: number | null },
  reference: { scheduledDay: number | null; weekIndex: number | null },
) {
  const candidateWeek = candidate.weekIndex ?? 0
  const referenceWeek = reference.weekIndex ?? 0
  if (candidateWeek > referenceWeek) return true
  if (candidateWeek < referenceWeek) return false
  const candidateDay = candidate.scheduledDay ?? 0
  const referenceDay = reference.scheduledDay ?? 0
  return candidateDay > referenceDay
}

function isMatchingFutureWorkout(
  candidate: { scheduledDay: number | null; weekIndex: number | null },
  reference: { scheduledDay: number | null; weekIndex: number | null },
) {
  return candidate.scheduledDay === reference.scheduledDay &&
    (candidate.weekIndex ?? 0) > (reference.weekIndex ?? 0)
}

async function deleteCoachProgram(profile: SerializedProfile, programId: string) {
  const db = ensurePrisma()
  assertCoach(profile)

  const existingProgram = await db.program.findFirst({
    select: { id: true, forkedFromProgramId: true },
    where: {
      createdById: profile.id,
      id: programId,
    },
  })

  if (!existingProgram) {
    throw new AuthServiceError("Không tìm thấy chương trình.", 404)
  }

  // A personalized copy belongs to the coach and may be removed with its
  // trainee assignment. Original/library programs still require zero
  // assignments. Logs always block hard-delete so history remains intact.
  const [assignmentCount, liveLogCount, orphanLogCount] = await Promise.all([
    db.programAssignment.count({ where: { programId: existingProgram.id } }),
    db.workoutLog.count({ where: { workout: { programId: existingProgram.id } } }),
    db.workoutLog.count({ where: { programId: existingProgram.id } }),
  ])

  if ((!existingProgram.forkedFromProgramId && assignmentCount > 0) || liveLogCount > 0 || orphanLogCount > 0) {
    throw new AuthServiceError(
      "Program đã có assignment hoặc log — dùng Archive thay vì Delete.",
      409,
    )
  }

  await db.$transaction(async (tx) => {
    if (existingProgram.forkedFromProgramId) {
      await tx.programAssignment.deleteMany({ where: { programId: existingProgram.id } })
    }
    await tx.program.delete({ where: { id: existingProgram.id } })
  })

  return {
    deleted: true,
    id: existingProgram.id,
  }
}

async function archiveCoachProgram(profile: SerializedProfile, programId: string) {
  const db = ensurePrisma()
  const program = await assertCoachOwnsProgram(profile.id, programId)

  if (program.archivedAt) {
    return serializeProgram(program as ProgramRecord)
  }

  const updated = await db.program.update({
    data: { archivedAt: new Date() },
    include: PROGRAM_INCLUDE,
    where: { id: program.id },
  })

  return serializeProgram(updated as ProgramRecord)
}

async function restoreCoachProgram(profile: SerializedProfile, programId: string) {
  const db = ensurePrisma()
  const program = await assertCoachOwnsProgram(profile.id, programId)

  if (!program.archivedAt) {
    return serializeProgram(program as ProgramRecord)
  }

  const updated = await db.program.update({
    data: { archivedAt: null },
    include: PROGRAM_INCLUDE,
    where: { id: program.id },
  })

  return serializeProgram(updated as ProgramRecord)
}

async function unlinkGoogleSpreadsheetFromCoachProgram(profile: SerializedProfile, programId: string) {
  const db = ensurePrisma()
  const program = await assertCoachOwnsProgram(profile.id, programId)

  if (!program.googleSpreadsheetId) {
    return serializeProgram(program as ProgramRecord)
  }

  const updated = await db.program.update({
    data: { googleSpreadsheetId: null, googleSheetName: null },
    include: PROGRAM_INCLUDE,
    where: { id: program.id },
  })

  return serializeProgram(updated as ProgramRecord)
}

async function assignCoachProgramToTrainee(profile: SerializedProfile, programId: string, traineeId: string) {
  const db = ensurePrisma()
  assertCoach(profile)

  const [program] = await Promise.all([
    assertCoachOwnsProgram(profile.id, programId),
    assertCoachOwnsTrainee(profile.id, traineeId),
  ])

  if (program.archivedAt) {
    throw new AuthServiceError("Program đã archive — hãy restore trước khi gán.", 409)
  }

  // A program belongs to a single trainee: approving a swap and exporting logs
  // both edit it as theirs. Refusing here means the coach finds out while they
  // can still fix it.
  const otherAssignee = await db.programAssignment.findFirst({
    select: { user: { select: { name: true } } },
    where: {
      programId,
      userId: { not: traineeId },
    },
  })

  if (otherAssignee) {
    throw new AuthServiceError(
      `Mỗi program chỉ gán cho một học viên. Program này đang gán cho ${otherAssignee.user.name}; hãy gỡ trước khi gán người khác.`,
      409,
    )
  }

  const assignmentKey = {
    programId_userId: {
      programId,
      userId: traineeId,
    },
  }
  const existingAssignment = await db.programAssignment.findUnique({ where: assignmentKey })

  // Re-assigning an already assigned trainee is a no-op and must not notify again.
  if (existingAssignment) {
    return {
      assigned: true,
      programId: existingAssignment.programId,
      traineeId: existingAssignment.userId,
    }
  }

  const { assignment, notification } = await db.$transaction(async (tx) => {
    const createdAssignment = await tx.programAssignment.upsert({
      create: {
        programId,
        userId: traineeId,
      },
      update: {},
      where: assignmentKey,
    })
    const assignedNotification = await tx.notification.create({
      data: buildNotificationData(buildProgramAssignedDraft({
        coachId: profile.id,
        programId,
        programName: program.name,
        traineeId,
      })),
    })

    return { assignment: createdAssignment, notification: assignedNotification }
  })

  await queuePushForNotifications([notification])

  return {
    assigned: true,
    programId: assignment.programId,
    traineeId: assignment.userId,
  }
}

async function unassignCoachProgramFromTrainee(profile: SerializedProfile, programId: string, traineeId: string) {
  const db = ensurePrisma()
  assertCoach(profile)

  await Promise.all([assertCoachOwnsProgram(profile.id, programId), assertCoachOwnsTrainee(profile.id, traineeId)])

  const existingAssignment = await db.programAssignment.findUnique({
    where: {
      programId_userId: {
        programId,
        userId: traineeId,
      },
    },
  })

  if (!existingAssignment) {
    throw new AuthServiceError("Trainee này chưa được gán vào chương trình.", 404)
  }

  await db.programAssignment.delete({
    where: {
      programId_userId: {
        programId,
        userId: traineeId,
      },
    },
  })

  return {
    deleted: true,
    programId,
    traineeId,
  }
}

async function createBodyMetricForTrainee(
  profile: SerializedProfile,
  traineeId: string,
  input: {
    armCm?: number | null
    bodyFatPct?: number | null
    chestCm?: number | null
    hipsCm?: number | null
    note?: string | null
    recordedAt?: string | null
    thighCm?: number | null
    waistCm?: number | null
    weightKg?: number | null
  },
) {
  const db = ensurePrisma()
  assertCoach(profile)

  await assertCoachOwnsTrainee(profile.id, traineeId)

  const metricPayload = {
    armCm: sanitizeOptionalMeasurement(input.armCm),
    bodyFatPct: sanitizeOptionalMeasurement(input.bodyFatPct),
    chestCm: sanitizeOptionalMeasurement(input.chestCm),
    hipsCm: sanitizeOptionalMeasurement(input.hipsCm),
    thighCm: sanitizeOptionalMeasurement(input.thighCm),
    waistCm: sanitizeOptionalMeasurement(input.waistCm),
    weightKg: sanitizeOptionalMeasurement(input.weightKg),
  }

  const hasMetricValue = Object.values(metricPayload).some((value) => value != null)
  const note = input.note?.trim() || undefined

  if (!hasMetricValue && !note) {
    throw new AuthServiceError("Vui lòng nhập ít nhất một chỉ số hoặc ghi chú.", 400)
  }

  const entry = await db.bodyMetricEntry.create({
    data: {
      ...metricPayload,
      coachId: profile.id,
      note,
      recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      traineeId,
    },
    include: {
      coach: {
        select: {
          name: true,
        },
      },
    },
  })

  return serializeBodyMetricEntry(entry as BodyMetricRecord)
}

async function listBodyMetricsForCurrentTrainee(
  profile: SerializedProfile,
  options?: BodyMetricListOptions,
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const entries = await db.bodyMetricEntry.findMany({
    include: {
      coach: {
        select: {
          name: true,
        },
      },
    },
    orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
    where: {
      ...resolveBodyMetricRecordedAtFilter(options),
      traineeId: profile.id,
      weightKg: {
        not: null,
      },
    },
  })

  return entries.map((entry) => serializeBodyMetricEntry(entry as BodyMetricRecord))
}

async function listBodyMetricsForTrainee(
  profile: SerializedProfile,
  traineeId: string,
  options?: BodyMetricListOptions,
) {
  const db = ensurePrisma()
  assertCoach(profile)
  await assertCoachOwnsTrainee(profile.id, traineeId)

  const entries = await db.bodyMetricEntry.findMany({
    include: {
      coach: {
        select: {
          name: true,
        },
      },
    },
    orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
    where: {
      ...resolveBodyMetricRecordedAtFilter(options),
      traineeId,
      weightKg: {
        not: null,
      },
    },
  })

  return entries.map((entry) => serializeBodyMetricEntry(entry as BodyMetricRecord))
}

async function createBodyMetricForCurrentTrainee(
  profile: SerializedProfile,
  input: {
    note?: string | null
    recordedAt?: string | null
    weightKg?: number | null
  },
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const weightKg = sanitizeOptionalMeasurement(input.weightKg)
  const note = input.note?.trim() || undefined

  if (weightKg == null && !note) {
    throw new AuthServiceError("Vui lòng nhập cân nặng hoặc ghi chú.", 400)
  }

  const entry = await db.bodyMetricEntry.create({
    data: {
      note,
      recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      traineeId: profile.id,
      weightKg,
    },
    include: {
      coach: {
        select: {
          name: true,
        },
      },
    },
  })

  // Seed goal starting weight for users who already have a target but never
  // logged a weight when they set it. Only fires when this is the user's very
  // first weighted entry so it doesn't overwrite an established anchor.
  if (weightKg != null && profile.targetWeightKg != null && profile.goalStartWeightKg == null) {
    const otherWeightedEntries = await db.bodyMetricEntry.count({
      where: {
        id: { not: entry.id },
        traineeId: profile.id,
        weightKg: { not: null },
      },
    })

    if (otherWeightedEntries === 0) {
      await db.user.update({
        data: { goalStartWeightKg: weightKg },
        where: { id: profile.id },
      })
    }
  }

  return serializeBodyMetricEntry(entry as BodyMetricRecord)
}

async function getProgressAnalyticsForCurrentTrainee(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const workoutLogs = await db.workoutLog.findMany({
    orderBy: {
      startedAt: "asc",
    },
    select: {
      exerciseSnapshot: true,
      startedAt: true,
      totalVolume: true,
    },
    where: {
      userId: profile.id,
    },
  })

  const currentMonth = getClientMonthBounds()
  const workoutsThisMonth = workoutLogs.filter(
    (log) => log.startedAt >= currentMonth.start && log.startedAt < currentMonth.end,
  )
  const totalVolumeThisMonth = workoutsThisMonth.reduce((sum, log) => sum + (log.totalVolume ?? 0), 0)
  const { bestStreakDays, currentStreakDays } = calculateWorkoutStreaks(workoutLogs as ProgressAnalyticsLogRecord[])
  const currentStreakWeeks = calculateWeeklyWorkoutStreak(workoutLogs as ProgressAnalyticsLogRecord[])

  return {
    muscleGroupDistribution: buildMuscleGroupDistribution(workoutLogs as ProgressAnalyticsLogRecord[]).groups,
    personalRecords: buildPersonalRecords(workoutLogs as ProgressAnalyticsLogRecord[]),
    strengthProgression: buildStrengthProgression(workoutLogs as ProgressAnalyticsLogRecord[]),
    summary: {
      bestStreakDays,
      currentStreakDays,
      currentStreakWeeks,
      totalVolumeThisMonth: Math.round(totalVolumeThisMonth * 10) / 10,
      workoutsThisMonth: workoutsThisMonth.length,
    },
    weeklyVolume: buildWeeklyVolume(workoutLogs as ProgressAnalyticsLogRecord[]),
  }
}

async function getDashboardAnalyticsForTrainee(
  profile: SerializedProfile,
  startDate: Date,
  endDate: Date,
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  // Duration of the selected period in milliseconds
  const periodDurationMs = endDate.getTime() - startDate.getTime()
  const prevStartDate = new Date(startDate.getTime() - periodDurationMs)

  // Fetch all workout logs for the trainee (need full history for PR baselines)
  const allWorkoutLogs = await db.workoutLog.findMany({
    orderBy: { startedAt: "asc" },
    select: {
      completedAt: true,
      exerciseSnapshot: true,
      startedAt: true,
      totalVolume: true,
    },
    where: { userId: profile.id },
  })

  // Split logs into current period, previous period, and all logs
  const currentLogs = allWorkoutLogs.filter(
    (log) => log.startedAt >= startDate && log.startedAt < endDate,
  ) as DashboardLogRecord[]

  const prevLogs = allWorkoutLogs.filter(
    (log) => log.startedAt >= prevStartDate && log.startedAt < startDate,
  ) as DashboardLogRecord[]

  // Get active program's workoutsPerWeek
  const activeAssignment = await db.programAssignment.findFirst({
    orderBy: { assignedAt: "desc" },
    select: {
      program: {
        select: { workoutsPerWeek: true },
      },
    },
    where: { userId: profile.id },
  })

  const workoutsPerWeek = activeAssignment?.program?.workoutsPerWeek ?? 0

  // Body metrics for the body progress section (last 3 months from endDate)
  const bodyMetricsStartDate = new Date(endDate)
  bodyMetricsStartDate.setUTCMonth(bodyMetricsStartDate.getUTCMonth() - 3)

  const bodyMetrics = await db.bodyMetricEntry.findMany({
    orderBy: { recordedAt: "asc" },
    select: {
      armCm: true,
      bodyFatPct: true,
      chestCm: true,
      hipsCm: true,
      recordedAt: true,
      thighCm: true,
      waistCm: true,
      weightKg: true,
    },
    where: {
      recordedAt: { gte: bodyMetricsStartDate, lt: endDate },
      traineeId: profile.id,
    },
  })

  // Build all analytics
  const summary = buildDashboardSummary(
    currentLogs,
    prevLogs,
    allWorkoutLogs as ProgressAnalyticsLogRecord[],
    workoutsPerWeek,
    startDate,
    endDate,
  )

  const workoutFrequency = buildWorkoutFrequency(
    currentLogs as ProgressAnalyticsLogRecord[],
    startDate,
    endDate,
    workoutsPerWeek,
  )

  const trainingVolume = buildTrainingVolumeByWeek(
    currentLogs as ProgressAnalyticsLogRecord[],
    startDate,
    endDate,
  )

  const strengthProgress = buildStrengthProgressionE1RM(
    currentLogs as ProgressAnalyticsLogRecord[],
    startDate,
    endDate,
  )

  const muscleDistribution = buildMuscleGroupDistribution(
    currentLogs as ProgressAnalyticsLogRecord[],
    "volume",
  )

  const recentPRs = detectRecentPRs(
    allWorkoutLogs as ProgressAnalyticsLogRecord[],
    startDate,
    endDate,
  ).slice(0, 5)

  // Body progress data
  const bodyProgress = {
    bodyFat: bodyMetrics
      .filter((m) => m.bodyFatPct != null)
      .map((m) => ({ date: formatClientDateKey(m.recordedAt), value: m.bodyFatPct! })),
    measurements: {
      arm: bodyMetrics
        .filter((m) => m.armCm != null)
        .map((m) => ({ date: formatClientDateKey(m.recordedAt), value: m.armCm! })),
      chest: bodyMetrics
        .filter((m) => m.chestCm != null)
        .map((m) => ({ date: formatClientDateKey(m.recordedAt), value: m.chestCm! })),
      hips: bodyMetrics
        .filter((m) => m.hipsCm != null)
        .map((m) => ({ date: formatClientDateKey(m.recordedAt), value: m.hipsCm! })),
      thigh: bodyMetrics
        .filter((m) => m.thighCm != null)
        .map((m) => ({ date: formatClientDateKey(m.recordedAt), value: m.thighCm! })),
      waist: bodyMetrics
        .filter((m) => m.waistCm != null)
        .map((m) => ({ date: formatClientDateKey(m.recordedAt), value: m.waistCm! })),
    },
    weight: bodyMetrics
      .filter((m) => m.weightKg != null)
      .map((m) => ({ date: formatClientDateKey(m.recordedAt), value: m.weightKg! })),
  }

  return {
    bodyProgress,
    muscleGroupDistribution: muscleDistribution,
    recentPRs: recentPRs.map((pr) => ({
      date: formatClientDateKey(pr.date),
      delta: pr.delta,
      exerciseName: pr.exerciseName,
      type: pr.type,
      unit: pr.unit,
      value: pr.value,
    })),
    strengthProgress,
    summary,
    trainingVolume,
    workoutFrequency,
  }
}

async function getCalendarForTrainee(
  profile: SerializedProfile,
  year: number,
  month: number,
  options?: { summaryOnly?: boolean },
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  // The month as the client lives it: from its midnight on the 1st to the next 1st.
  const start = clientDayStart(new Date(Date.UTC(year, month - 1, 1)))
  const end = clientDayStart(new Date(Date.UTC(year, month, 1)))

  const logs = await db.workoutLog.findMany({
    orderBy: { startedAt: "asc" },
    select: options?.summaryOnly
      ? {
          completedAt: true,
          startedAt: true,
          totalVolume: true,
        }
      : {
          completedAt: true,
          id: true,
          startedAt: true,
          totalVolume: true,
          workout: {
            select: {
              id: true,
              kind: true,
              name: true,
              // Only for workouts without a `kind`: the split is read off their exercises.
              exercises: { select: { variation: { select: { exercise: { select: { muscleGroup: true } } } } } },
            },
          },
        },
    where: {
      startedAt: { gte: start, lt: end },
      userId: profile.id,
    },
  })

  const totalWorkouts = logs.length
  const totalVolume = logs.reduce((s, l) => s + (l.totalVolume ?? 0), 0)
  const completedLogs = logs.filter((l) => l.completedAt)
  const totalDurationMs = completedLogs.reduce((s, l) => {
    if (!l.completedAt) return s
    return s + (l.completedAt.getTime() - l.startedAt.getTime())
  }, 0)
  const avgDurationMins =
    completedLogs.length > 0 ? Math.round(totalDurationMs / completedLogs.length / 60_000) : 0

  if (options?.summaryOnly) {
    return {
      days: [],
      summary: {
        avgDurationMins,
        totalVolume: Math.round(totalVolume * 10) / 10,
        totalWorkouts,
      },
    }
  }

  const detailedLogs = logs as Array<{
    completedAt: Date | null
    id: string
    startedAt: Date
    totalVolume: number | null
    workout: {
      exercises: Array<{ variation: { exercise: { muscleGroup: string | null } } }>
      id: string
      kind: string | null
      name: string
    } | null
  }>
  const dayMap = new Map<string, typeof detailedLogs>()
  for (const log of detailedLogs) {
    const dateKey = formatClientDateKey(log.startedAt)
    if (!dayMap.has(dateKey)) dayMap.set(dateKey, [])
    dayMap.get(dateKey)!.push(log)
  }

  return {
    days: Array.from(dayMap.entries()).map(([date, dayLogs]) => ({
      date,
      logs: dayLogs.map((log) => ({
        completedAt: log.completedAt ? log.completedAt.toISOString() : null,
        id: log.id,
        startedAt: log.startedAt.toISOString(),
        totalVolume: log.totalVolume ?? 0,
        workoutId: log.workout?.id ?? "",
        workoutKind:
          log.workout?.kind ??
          (log.workout ? inferWorkoutKind(log.workout.exercises.map((item) => item.variation.exercise.muscleGroup)) : null),
        workoutName: log.workout?.name ?? "Workout",
      })),
    })),
    summary: {
      avgDurationMins,
      totalVolume: Math.round(totalVolume * 10) / 10,
      totalWorkouts,
    },
  }
}

async function getYearViewForTrainee(profile: SerializedProfile, year: number) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const start = clientDayStart(new Date(Date.UTC(year, 0, 1)))
  const end = clientDayStart(new Date(Date.UTC(year + 1, 0, 1)))

  const logs = await db.workoutLog.findMany({
    orderBy: { startedAt: "asc" },
    select: { startedAt: true, totalVolume: true },
    where: {
      startedAt: { gte: start, lt: end },
      userId: profile.id,
    },
  })

  const dayMap = new Map<string, { count: number; volume: number }>()
  for (const log of logs) {
    const dateKey = formatClientDateKey(log.startedAt)
    const existing = dayMap.get(dateKey) ?? { count: 0, volume: 0 }
    dayMap.set(dateKey, {
      count: existing.count + 1,
      volume: existing.volume + (log.totalVolume ?? 0),
    })
  }

  const days = Array.from(dayMap.entries()).map(([date, data]) => ({
    count: data.count,
    date,
    volume: Math.round(data.volume * 10) / 10,
  }))

  return { days, year }
}

async function getWorkoutLogDetailForTrainee(profile: SerializedProfile, logId: string) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const log = await db.workoutLog.findUnique({
    include: WORKOUT_LOG_INCLUDE,
    where: { id: logId, userId: profile.id },
  })

  if (!log) {
    throw new AuthServiceError("Workout log không tồn tại.", 404)
  }

  return serializeWorkoutLog(log as WorkoutLogRecord)
}

async function resetCurrentTraineeData(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const [meals, workoutLogs, bodyMetrics, coachCheckIns, personalPrograms] = await db.$transaction([
    db.meal.deleteMany({
      where: {
        userId: profile.id,
      },
    }),
    db.workoutLog.deleteMany({
      where: {
        userId: profile.id,
      },
    }),
    db.bodyMetricEntry.deleteMany({
      where: {
        traineeId: profile.id,
      },
    }),
    db.coachCheckIn.deleteMany({
      where: {
        traineeId: profile.id,
      },
    }),
    db.program.deleteMany({
      where: {
        createdById: profile.id,
      },
    }),
  ])

  return {
    message: "Đã reset dữ liệu tracking của trainee.",
    resetCounts: {
      bodyMetrics: bodyMetrics.count,
      coachCheckIns: coachCheckIns.count,
      meals: meals.count,
      personalPrograms: personalPrograms.count,
      workoutLogs: workoutLogs.count,
    },
  }
}

async function createCoachCheckInForTrainee(
  profile: SerializedProfile,
  traineeId: string,
  input: {
    adherenceScore?: number | null
    checkInDate?: string | null
    energyScore?: number | null
    feedback: string
    moodScore?: number | null
    nextFocus?: string | null
    recoveryScore?: number | null
    summary?: string | null
  },
) {
  const db = ensurePrisma()
  assertCoach(profile)

  await assertCoachOwnsTrainee(profile.id, traineeId)

  const feedback = input.feedback.trim()

  if (!feedback) {
    throw new AuthServiceError("Feedback không được để trống.", 400)
  }

  const checkIn = await db.coachCheckIn.create({
    data: {
      adherenceScore: sanitizeScore(input.adherenceScore),
      checkInDate: input.checkInDate ? new Date(input.checkInDate) : new Date(),
      coachId: profile.id,
      energyScore: sanitizeScore(input.energyScore),
      feedback,
      moodScore: sanitizeScore(input.moodScore),
      nextFocus: input.nextFocus?.trim() || undefined,
      recoveryScore: sanitizeScore(input.recoveryScore),
      summary: input.summary?.trim() || undefined,
      traineeId,
    },
    include: {
      coach: {
        select: {
          name: true,
        },
      },
    },
  })

  return serializeCoachCheckIn(checkIn as CoachCheckInRecord)
}

async function listWorkoutLogsForExportTrainee(
  profile: SerializedProfile,
  options: { from: string; programId?: string; to: string },
) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const parsedFrom = parseLocalDateInput(options.from)
  const parsedTo = parseLocalDateInput(options.to)

  if (!parsedFrom || !parsedTo) {
    throw new AuthServiceError("from/to không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
  }

  if (parsedTo <= parsedFrom) {
    throw new AuthServiceError("to phải sau from.", 400)
  }

  // When a programId is provided, scope to that program's logs. Also include
  // logs with programId=NULL — those are legacy or orphaned logs (workout link
  // cleared by a program edit) that fall inside the date window and belong to
  // this program semantically. Same pattern as the coach export.
  const programFilter = options.programId
    ? { OR: [{ programId: options.programId }, { programId: null }] }
    : {}

  const logs = await db.workoutLog.findMany({
    include: WORKOUT_LOG_INCLUDE,
    orderBy: [{ startedAt: "asc" }, { id: "asc" }],
    where: {
      startedAt: { gte: parsedFrom, lt: parsedTo },
      userId: profile.id,
      ...programFilter,
    },
  })

  return logs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord))
}

async function exportWorkoutLogsToGoogleSheetsForTrainee(
  profile: SerializedProfile,
  options: { from: string; label?: string; programId?: string; to: string },
) {
  assertTrainee(profile)

  // The sheet is built in the trainee's own Drive under their own grant, which
  // is what keeps the app on `drive.file` instead of the restricted full-Drive
  // scope — so their connection is required, not optional. The n8n webhook only
  // remains for deployments without Google OAuth at all.
  if (await hasGoogleConnection(profile.id)) {
    const from = parseLocalDateInput(options.from)
    const to = parseLocalDateInput(options.to)

    if (!from || !to || to <= from) {
      throw new AuthServiceError("from/to không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
    }

    return exportTraineeLogsToGoogleDrive(profile, { from, programId: options.programId, to })
  }

  if (isGoogleConfigured()) {
    throw new AuthServiceError("Hãy kết nối tài khoản Google để export sang Google Sheets.", 400)
  }

  const logs = await listWorkoutLogsForExportTrainee(profile, options)

  if (logs.length === 0) {
    throw new AuthServiceError("Không có workout log nào trong khoảng thời gian này.", 400)
  }

  return exportWorkoutLogsToN8n({
    event: "trainee_workout_logs_export",
    exportedBy: profile,
    filters: {
      from: options.from,
      label: options.label,
      programId: options.programId,
      to: options.to,
    },
    logs,
    trainee: profile,
  })
}

async function listCoachWorkoutLogsForTrainee(
  profile: SerializedProfile,
  traineeId: string,
  options?: { cursor?: string; from?: string; limit?: number; programId?: string; to?: string; weekStart?: string },
) {
  const db = ensurePrisma()
  assertCoach(profile)
  await assertCoachOwnsTrainee(profile.id, traineeId)
  if (options?.programId) {
    await assertCoachOwnsProgram(profile.id, options.programId)
  }

  const take = Math.min(Math.max(options?.limit ?? 20, 1), 50)
  const parsedWeekStart = options?.weekStart ? parseLocalDateInput(options.weekStart) : undefined

  if (options?.weekStart && !parsedWeekStart) {
    throw new AuthServiceError("weekStart không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
  }

  const parsedFrom = options?.from ? parseLocalDateInput(options.from) : undefined
  const parsedTo = options?.to ? parseLocalDateInput(options.to) : undefined

  if (options?.from && !parsedFrom) {
    throw new AuthServiceError("from không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
  }

  if (options?.to && !parsedTo) {
    throw new AuthServiceError("to không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
  }

  const weekEnd = parsedWeekStart ? addLocalDays(parsedWeekStart, 7) : undefined

  const dateFilter = parsedFrom && parsedTo
    ? { startedAt: { gte: parsedFrom, lt: parsedTo } }
    : parsedWeekStart && weekEnd
      ? { startedAt: { gte: parsedWeekStart, lt: weekEnd } }
      : {}

  // When a date bound is present, also include logs where programId IS NULL —
  // these are orphaned logs whose workout was deleted by a prior program edit
  // (WorkoutLog.workoutId ON DELETE SET NULL clears the link). The date window
  // already scopes them to this program's period, so including them is correct.
  // Without this, any log created before the programId column was added would
  // silently disappear from exports after a program edit.
  const hasDateBound = !!((parsedFrom && parsedTo) || (parsedWeekStart && weekEnd))
  const programFilter = options?.programId
    ? hasDateBound
      ? { OR: [{ programId: options.programId }, { programId: null }] }
      : { programId: options.programId }
    : {}

  const workoutLogs = await db.workoutLog.findMany({
    cursor: options?.cursor ? { id: options.cursor } : undefined,
    include: WORKOUT_LOG_INCLUDE,
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    skip: options?.cursor ? 1 : 0,
    take: take + 1,
    where: {
      ...dateFilter,
      ...programFilter,
      userId: traineeId,
    },
  })

  const hasMore = workoutLogs.length > take
  const visibleLogs = hasMore ? workoutLogs.slice(0, take) : workoutLogs

  return {
    logs: visibleLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord)),
    nextCursor: hasMore ? visibleLogs[visibleLogs.length - 1]?.id : undefined,
  }
}

async function listCoachWorkoutLogsForExport(
  profile: SerializedProfile,
  traineeId: string,
  options?: { from?: string; programId?: string; to?: string; weekStart?: string },
) {
  const db = ensurePrisma()
  assertCoach(profile)
  await assertCoachOwnsTrainee(profile.id, traineeId)
  if (options?.programId) {
    await assertCoachOwnsProgram(profile.id, options.programId)
  }

  const parsedWeekStart = options?.weekStart ? parseLocalDateInput(options.weekStart) : undefined

  if (options?.weekStart && !parsedWeekStart) {
    throw new AuthServiceError("weekStart không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
  }

  const parsedFrom = options?.from ? parseLocalDateInput(options.from) : undefined
  const parsedTo = options?.to ? parseLocalDateInput(options.to) : undefined

  if (options?.from && !parsedFrom) {
    throw new AuthServiceError("from không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
  }

  if (options?.to && !parsedTo) {
    throw new AuthServiceError("to không hợp lệ. Dùng định dạng YYYY-MM-DD.", 400)
  }

  const weekEnd = parsedWeekStart ? addLocalDays(parsedWeekStart, 7) : undefined
  const dateFilter = parsedFrom && parsedTo
    ? { startedAt: { gte: parsedFrom, lt: parsedTo } }
    : parsedWeekStart && weekEnd
      ? { startedAt: { gte: parsedWeekStart, lt: weekEnd } }
      : {}

  // When a date bound is present, also include logs where programId IS NULL —
  // these are orphaned logs whose workout was deleted by a prior program edit
  // (WorkoutLog.workoutId ON DELETE SET NULL clears the link). The date window
  // already scopes them to this program's period.
  const hasDateBound = !!((parsedFrom && parsedTo) || (parsedWeekStart && weekEnd))
  const programFilter = options?.programId
    ? hasDateBound
      ? { OR: [{ programId: options.programId }, { programId: null }] }
      : { programId: options.programId }
    : {}

  const workoutLogs = await db.workoutLog.findMany({
    include: WORKOUT_LOG_INCLUDE,
    orderBy: [{ startedAt: "asc" }, { id: "asc" }],
    where: {
      ...dateFilter,
      ...programFilter,
      userId: traineeId,
    },
  })

  return workoutLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord))
}

async function exportCoachWorkoutLogsToGoogleSheetsForTrainee(
  profile: SerializedProfile,
  traineeId: string,
  options?: { from?: string; label?: string; programId?: string; to?: string; weekStart?: string },
) {
  assertCoach(profile)
  await assertCoachOwnsTrainee(profile.id, traineeId)
  const logs = await listCoachWorkoutLogsForExport(profile, traineeId, options)

  if (logs.length === 0) {
    throw new AuthServiceError("Không có workout log nào trong khoảng thời gian này.", 400)
  }

  // Logs are written into the sheet their program was imported from. A week or
  // a date range can span programs from different spreadsheets, so each
  // spreadsheet (and its source tab) is exported on its own.
  const sourcePrograms = await ensurePrisma().program.findMany({
    select: { googleSheetName: true, googleSpreadsheetId: true, id: true, name: true },
    where: {
      googleSheetName: { not: null },
      googleSpreadsheetId: { not: null },
      id: { in: [...new Set(logs.flatMap((log) => log.programId ? [log.programId] : []))] },
    },
  })

  if (sourcePrograms.length > 0) {
    const programsById = new Map(sourcePrograms.map((program) => [program.id, program]))
    const groups = new Map<string, { logIds: string[]; name: string }>()

    // Unfinished sessions and logs without a program have no row to land on.
    for (const log of logs) {
      const program = log.completedAt && log.programId ? programsById.get(log.programId) : undefined
      if (!program) continue
      const key = `${program.googleSpreadsheetId} ${program.googleSheetName}`
      const group = groups.get(key) ?? { logIds: [], name: program.name }
      group.logIds.push(log.id)
      groups.set(key, group)
    }

    if (groups.size === 0) {
      throw new AuthServiceError("Chưa có buổi tập đã hoàn thành thuộc chương trình import từ Google Sheets.", 400)
    }

    const files: Array<{ name: string; url: string }> = []
    let exportedLogCount = 0
    let rowCount = 0
    let skippedExerciseCount = 0
    let summaryFailed = false

    for (const group of groups.values()) {
      // A whole program also gets its report; a week or a date range is not one.
      const result = await exportGoogleProgramLogs(profile, traineeId, group.logIds, { summaryProgramId: options?.programId })
      files.push({ name: group.name, url: result.spreadsheetUrl })
      exportedLogCount += result.logCount
      rowCount += result.rowCount
      skippedExerciseCount += result.skippedExerciseCount
      if ("summaryFailed" in result && result.summaryFailed) summaryFailed = true
    }

    return {
      exported: true,
      files,
      logCount: exportedLogCount,
      rowCount,
      skippedExerciseCount,
      skippedLogCount: logs.length - exportedLogCount,
      spreadsheetUrl: files[0].url,
      ...(summaryFailed ? { summaryFailed } : {}),
    }
  }

  const trainee = await assertCoachOwnsTrainee(profile.id, traineeId)
  return exportWorkoutLogsToN8n({ event: "coach_trainee_workout_logs_export", exportedBy: profile,
    filters: { ...options }, logs, trainee, coachName: profile.name,
  })
}

async function createWorkoutLogCommentForCoach(
  profile: SerializedProfile,
  workoutLogId: string,
  input: { content: string },
) {
  const db = ensurePrisma()
  assertCoach(profile)
  await assertCoachOwnsWorkoutLog(profile.id, workoutLogId)

  const content = input.content.trim()

  if (!content) {
    throw new AuthServiceError("Feedback không được để trống.", 400)
  }

  const comment = await db.workoutLogComment.create({
    data: {
      authorId: profile.id,
      content,
      workoutLogId,
    },
    include: WORKOUT_LOG_COMMENT_INCLUDE,
  })

  return serializeWorkoutLogComment(comment as WorkoutLogCommentRecord)
}

async function updateWorkoutLogCommentForCoach(
  profile: SerializedProfile,
  commentId: string,
  input: { content: string },
) {
  const db = ensurePrisma()
  assertCoach(profile)
  const existingComment = await assertCoachOwnsWorkoutLogComment(profile.id, commentId)

  if (existingComment.authorId !== profile.id) {
    throw new AuthServiceError("Bạn chỉ có thể sửa feedback do chính mình tạo.", 403)
  }

  const content = input.content.trim()

  if (!content) {
    throw new AuthServiceError("Feedback không được để trống.", 400)
  }

  const comment = await db.workoutLogComment.update({
    data: {
      content,
    },
    include: WORKOUT_LOG_COMMENT_INCLUDE,
    where: {
      id: commentId,
    },
  })

  return serializeWorkoutLogComment(comment as WorkoutLogCommentRecord)
}

async function deleteWorkoutLogCommentForCoach(profile: SerializedProfile, commentId: string) {
  const db = ensurePrisma()
  assertCoach(profile)
  const existingComment = await assertCoachOwnsWorkoutLogComment(profile.id, commentId)

  if (existingComment.authorId !== profile.id) {
    throw new AuthServiceError("Bạn chỉ có thể xóa feedback do chính mình tạo.", 403)
  }

  await db.workoutLogComment.delete({
    where: {
      id: commentId,
    },
  })

  return {
    deleted: true,
    id: commentId,
  }
}

/**
 * Coach-assigned workouts on the trainee's schedule for the week starting at
 * `weekStart` — what the trainee actually sees, not the sum of every program's
 * `workoutsPerWeek`. Archived programs, programs that have not started or have
 * already ended, and the trainee's own routines contribute nothing.
 */
function countPlannedSessionsForWeek(
  assignments: ReadonlyArray<{
    assignedAt: Date
    program: {
      archivedAt: Date | null
      createdById: string
      duration: number
      startDate: Date | null
      workouts: Array<Pick<WorkoutRecord, "scheduledDate" | "weekIndex">>
    }
  }>,
  traineeId: string,
  weekStart: Date,
) {
  return assignments
    .filter((assignment) => !assignment.program.archivedAt && assignment.program.createdById !== traineeId)
    .reduce((sum, assignment) => sum + selectVisibleWorkoutsForAssignmentWeek(
      assignment.program.workouts,
      resolveProgramAnchorDate(assignment.program.startDate, assignment.assignedAt),
      assignment.program.duration,
      weekStart,
      // The trainee's own routines were filtered out above.
      false,
    ).length, 0)
}

function toWeekCompletionRate(completedSessions: number, plannedSessions: number) {
  return plannedSessions > 0 ? Math.min(100, Math.round((completedSessions / plannedSessions) * 100)) : 0
}

async function listCoachTrainees(profile: SerializedProfile, options?: { phone?: string }) {
  assertCoach(profile)
  const db = ensurePrisma()
  const trainees = await db.user.findMany({
    include: {
      _count: {
        select: {
          programAssignments: true,
          workoutLogs: true,
        },
      },
      programAssignments: {
        include: {
          program: {
            // Only what countPlannedSessionsForWeek reads, plus the name the roster
            // shows, so the roster stays light.
            select: {
              archivedAt: true,
              createdById: true,
              duration: true,
              id: true,
              name: true,
              startDate: true,
              workouts: { select: { scheduledDate: true, weekIndex: true } },
            },
          },
        },
        orderBy: {
          assignedAt: "asc",
        },
        where: {
          program: {
            createdById: profile.id,
          },
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    where: {
      coachId: profile.id,
      role: UserRole.trainee,
    },
  })

  const phoneQuery = normalizePhoneNumber(options?.phone)
  const filteredTrainees = phoneQuery
    ? trainees.filter((trainee) => normalizePhoneNumber(trainee.phone).includes(phoneQuery))
    : trainees

  const traineeIds = filteredTrainees.map((trainee) => trainee.id)
  // The client's Monday–Sunday week, and completed sessions only, as the trainee detail page.
  const weekStart = startOfUtcWeek(clientCalendarDay())
  const weekEnd = addUtcDays(weekStart, 7)
  const [recentLogs, recentMetrics, latestCheckInRows] = traineeIds.length
    ? await Promise.all([
        db.workoutLog.findMany({
          select: {
            userId: true,
          },
          where: {
            completedAt: { not: null },
            workout: {
              program: {
                createdById: profile.id,
              },
            },
            startedAt: { gte: clientDayStart(weekStart), lt: clientDayStart(weekEnd) },
            userId: {
              in: traineeIds,
            },
          },
        }),
        db.bodyMetricEntry.findMany({
          orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
          select: {
            recordedAt: true,
            traineeId: true,
            weightKg: true,
          },
          where: {
            traineeId: {
              in: traineeIds,
            },
          },
        }),
        // Only the newest check-in date per trainee is used below, so let
        // Postgres do the reduction: this aggregates to one row per trainee
        // instead of streaming every check-in the coach's roster has ever
        // logged. Prisma pushes groupBy down to a real GROUP BY, unlike
        // `distinct`, which fetches the rows and dedupes them in memory.
        db.coachCheckIn.groupBy({
          _max: {
            checkInDate: true,
          },
          by: ["traineeId"],
          where: {
            traineeId: {
              in: traineeIds,
            },
          },
        }),
      ])
    : [[], [], []]

  const thisWeekByUser = recentLogs.reduce<Map<string, number>>((accumulator, log) => {
    accumulator.set(log.userId, (accumulator.get(log.userId) ?? 0) + 1)
    return accumulator
  }, new Map())

  const latestMetricByUser = recentMetrics.reduce<Map<string, { recordedAt: Date; weightKg: number | null }>>(
    (accumulator, metric) => {
      if (!accumulator.has(metric.traineeId)) {
        accumulator.set(metric.traineeId, {
          recordedAt: metric.recordedAt,
          weightKg: metric.weightKg,
        })
      }

      return accumulator
    },
    new Map(),
  )

  // Already one row per trainee out of the GROUP BY, so there is nothing to
  // reduce — only the null guard for a trainee whose group holds no date.
  const latestCheckInByUser = latestCheckInRows.reduce<Map<string, Date>>((accumulator, checkIn) => {
    if (checkIn._max.checkInDate) {
      accumulator.set(checkIn.traineeId, checkIn._max.checkInDate)
    }

    return accumulator
  }, new Map())

  return filteredTrainees.map((trainee) => {
    const plannedSessionsPerWeek = countPlannedSessionsForWeek(trainee.programAssignments, trainee.id, weekStart)
    const thisWeekWorkouts = thisWeekByUser.get(trainee.id) ?? 0
    // Assignments are oldest first, so the newest live one is what they train on now.
    const activeProgram = trainee.programAssignments.filter((assignment) => !assignment.program.archivedAt).at(-1)?.program

    return {
      activeProgramName: activeProgram?.name,
      assignedProgramIds: trainee.programAssignments.map((assignment) => assignment.programId),
      avatar: trainee.avatar,
      completionRate: toWeekCompletionRate(thisWeekWorkouts, plannedSessionsPerWeek),
      createdAt: trainee.createdAt,
      email: trainee.email,
      fitnessGoals: trainee.fitnessGoals,
      id: trainee.id,
      lastCheckInAt: latestCheckInByUser.get(trainee.id),
      latestWeightKg: latestMetricByUser.get(trainee.id)?.weightKg ?? undefined,
      name: trainee.name,
      phone: trainee.phone ?? undefined,
      plannedSessionsPerWeek,
      programCount: trainee.programAssignments.length,
      thisWeekWorkouts,
      totalWorkoutLogs: trainee._count.workoutLogs,
    }
  })
}

async function getCoachTraineeDetail(profile: SerializedProfile, traineeId: string) {
  const db = ensurePrisma()
  assertCoach(profile)

  const trainee = await db.user.findFirst({
    include: {
      _count: {
        select: {
          programAssignments: true,
          workoutLogs: true,
        },
      },
      programAssignments: {
        include: {
          program: {
            include: PROGRAM_INCLUDE,
          },
        },
        where: {
          program: {
            createdById: profile.id,
          },
        },
      },
      workoutLogs: {
        include: WORKOUT_LOG_INCLUDE,
        orderBy: {
          startedAt: "desc",
        },
        take: 10,
        where: {
          workout: {
            program: {
              createdById: profile.id,
            },
          },
        },
      },
    },
    where: {
      coachId: profile.id,
      id: traineeId,
      role: UserRole.trainee,
    },
  })

  if (!trainee) {
    throw new AuthServiceError("Không tìm thấy trainee.", 404)
  }

  const last30Days = toRecentWindow(30)
  // The client's Monday–Sunday week, the same one the trainee's own schedule uses.
  const today = clientCalendarDay()
  const weekStart = startOfUtcWeek(today)
  const weekEnd = addUtcDays(weekStart, 7)
  const lastWeekStart = addUtcDays(weekStart, -7)
  const [
    weekLogs,
    allLogs,
    bodyMetrics,
    checkIns,
    recentMeals,
    latestWeights,
    latestBodyFat,
    latestWaist,
    lastWeekCompletedSessions,
    latestRecovery,
    coachNotes,
  ] = await Promise.all([
    db.workoutLog.findMany({
      include: WORKOUT_LOG_INCLUDE,
      orderBy: { startedAt: "asc" },
      where: {
        startedAt: { gte: clientDayStart(weekStart), lt: clientDayStart(weekEnd) },
        userId: trainee.id,
        workout: {
          program: {
            createdById: profile.id,
          },
        },
      },
    }),
    // Full history: streaks and PR baselines need every earlier session.
    db.workoutLog.findMany({
      orderBy: { startedAt: "asc" },
      select: { completedAt: true, exerciseSnapshot: true, startedAt: true, totalVolume: true },
      where: {
        userId: trainee.id,
        workout: {
          program: {
            createdById: profile.id,
          },
        },
      },
    }),
    db.bodyMetricEntry.findMany({
      include: {
        coach: {
          select: {
            name: true,
          },
        },
      },
      orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
      take: 12,
      where: {
        traineeId: trainee.id,
      },
    }),
    db.coachCheckIn.findMany({
      include: {
        coach: {
          select: {
            name: true,
          },
        },
      },
      orderBy: [{ checkInDate: "desc" }, { createdAt: "desc" }],
      take: 8,
      where: {
        traineeId: trainee.id,
      },
    }),
    db.meal.findMany({
      include: MEAL_WITH_FOOD_INCLUDE,
      orderBy: { loggedDate: "desc" },
      where: {
        // loggedDate is a day key, so it is bounded by day keys rather than instants.
        loggedDate: { gte: addUtcDays(today, -29), lte: today },
        status: MealStatus.consumed,
        userId: trainee.id,
      },
    }),
    // Each body field reads its own latest entry, so a weigh-in never hides waist or body fat.
    db.bodyMetricEntry.findMany({
      orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
      select: { recordedAt: true, weightKg: true },
      take: 2,
      where: { traineeId: trainee.id, weightKg: { not: null } },
    }),
    db.bodyMetricEntry.findFirst({
      orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
      select: { bodyFatPct: true, recordedAt: true },
      where: { bodyFatPct: { not: null }, traineeId: trainee.id },
    }),
    db.bodyMetricEntry.findFirst({
      orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
      select: { recordedAt: true, waistCm: true },
      where: { traineeId: trainee.id, waistCm: { not: null } },
    }),
    // Counted the way the week overview counts: finished sessions of this coach's programs.
    db.workoutLog.count({
      where: {
        completedAt: { not: null },
        startedAt: { gte: clientDayStart(lastWeekStart), lt: clientDayStart(weekStart) },
        userId: trainee.id,
        workout: { program: { createdById: profile.id } },
      },
    }),
    db.recoveryCheckIn.findFirst({
      orderBy: { checkInDate: "desc" },
      select: { checkInDate: true, fatigue: true, note: true, readinessScore: true, sleepMinutes: true, sleepQuality: true },
      where: { userId: trainee.id },
    }),
    db.coachNote.findMany({
      orderBy: { createdAt: "desc" },
      select: { body: true, createdAt: true, id: true, updatedAt: true },
      take: 20,
      where: { coachId: profile.id, traineeId: trainee.id },
    }).catch((error: unknown) => {
      // Before migration 20261007_coach_notes runs (P2021: table missing), the
      // rest of the page still loads; only the notes are empty.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
        logger.warn("CoachNote table missing; run prisma migrate deploy", { traineeId: trainee.id })
        return []
      }
      throw error
    }),
  ])

  const plannedSessionsPerWeek = countPlannedSessionsForWeek(trainee.programAssignments, trainee.id, weekStart)
  const week = buildTraineeWeekOverview(
    weekLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord)),
    weekStart,
    plannedSessionsPerWeek,
  )
  const thisWeekWorkouts = week.completedSessions
  const progressLogs = allLogs.filter((log) => log.startedAt >= last30Days.start && log.startedAt <= last30Days.end)
  const completedLast30Days = progressLogs.filter((log) => log.completedAt != null).length
  const streaks = calculateWorkoutStreaks(allLogs as ProgressAnalyticsLogRecord[])
  const recentPRs = detectRecentPRs(allLogs as ProgressAnalyticsLogRecord[], last30Days.start, new Date()).slice(0, 3)
  const totalVolumeLast30Days = progressLogs.reduce((sum, log) => sum + (log.totalVolume ?? 0), 0)
  const completionRate = toWeekCompletionRate(thisWeekWorkouts, plannedSessionsPerWeek)

  // Group meals by day and compute per-day totals
  const mealsByDay = new Map<
    string,
    {
      calories: number
      carbs: number
      fat: number
      items: Array<{
        amountLabel?: string
        calories: number
        carbs?: number
        fat?: number
        id: string
        mealType: Meal["type"]
        name: string
        protein?: number
      }>
      protein: number
    }
  >()
  for (const meal of recentMeals) {
    const dateKey = meal.loggedDate instanceof Date
      ? meal.loggedDate.toISOString().slice(0, 10)
      : String(meal.loggedDate).slice(0, 10)
    const existing = mealsByDay.get(dateKey) ?? { calories: 0, carbs: 0, fat: 0, items: [], protein: 0 }
    mealsByDay.set(dateKey, {
      calories: existing.calories + (meal.calories ?? 0),
      carbs: existing.carbs + (meal.carbs ?? 0),
      fat: existing.fat + (meal.fat ?? 0),
      items: [
        ...existing.items,
        ...meal.items.map((item) => ({
          amountLabel: item.amountLabel ?? undefined,
          calories: Math.round(item.calories ?? 0),
          carbs: item.carbs ?? undefined,
          fat: item.fat ?? undefined,
          id: item.id,
          mealType: meal.type,
          name: item.foodNameSnapshot ?? item.food.name,
          protein: item.protein ?? undefined,
        })),
      ],
      protein: existing.protein + (meal.protein ?? 0),
    })
  }
  const dailyNutritionLogs = Array.from(mealsByDay.entries())
    .map(([date, totals]) => ({ date, ...totals }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const daysTracked = dailyNutritionLogs.length
  const avgCalories = daysTracked > 0 ? Math.round(dailyNutritionLogs.reduce((s, d) => s + d.calories, 0) / daysTracked) : 0
  const avgProtein = daysTracked > 0 ? Math.round(dailyNutritionLogs.reduce((s, d) => s + d.protein, 0) / daysTracked) : 0
  const avgCarbs = daysTracked > 0 ? Math.round(dailyNutritionLogs.reduce((s, d) => s + d.carbs, 0) / daysTracked) : 0
  const avgFat = daysTracked > 0 ? Math.round(dailyNutritionLogs.reduce((s, d) => s + d.fat, 0) / daysTracked) : 0

  // The coach is looking at this trainee's plan, so it shows the trainee's
  // substitutions — the same thing they used to see when a swap forked the
  // program and the fork was what got listed here.
  await applyTraineeExerciseOverrides(
    trainee.programAssignments.flatMap((assignment) => (assignment.program as ProgramRecord).workouts),
    trainee.id,
  )

  return {
    bodyMetrics: bodyMetrics.map((entry) => serializeBodyMetricEntry(entry as BodyMetricRecord)),
    checkIns: checkIns.map((entry) => serializeCoachCheckIn(entry as CoachCheckInRecord)),
    programs: trainee.programAssignments.map((assignment) => serializeProgram(assignment.program as ProgramRecord)),
    nutritionSummary: {
      avgCalories,
      avgCarbs,
      avgFat,
      avgProtein,
      dailyLogs: dailyNutritionLogs,
      daysTracked,
      traineeCalorieGoal: trainee.dailyCalorieGoal ?? 0,
    },
    progressSummary: {
      completionRate,
      latestWorkoutAt: trainee.workoutLogs[0]?.startedAt ?? undefined,
      plannedSessionsPerWeek,
      totalVolumeLast30Days,
      workoutsLast30Days: progressLogs.length,
      workoutsLast7Days: thisWeekWorkouts,
    },
    overview: {
      body: buildBodyMetricOverview({ bodyFat: latestBodyFat, waist: latestWaist, weights: latestWeights }),
      last30Days: { sessions: completedLast30Days, volume: Math.round(totalVolumeLast30Days) },
      lastWorkoutAt: trainee.workoutLogs[0] ? formatClientDateKey(trainee.workoutLogs[0].startedAt) : null,
      recentPRs: recentPRs.map((pr) => ({
        date: formatClientDateKey(pr.date),
        deltaKg: pr.delta,
        exerciseName: pr.exerciseName,
        weightKg: pr.value,
      })),
      streaks: { bestDays: streaks.bestStreakDays, currentDays: streaks.currentStreakDays },
      week,
      lastWeekCompletedSessions,
    },
    // Strings and numbers only, like overview, so the client needs no date revival.
    about: {
      birthDate: trainee.birthDate ? formatUtcDateOnly(trainee.birthDate) : null,
      targetWeightKg: trainee.targetWeightKg ?? null,
    },
    recovery: latestRecovery
      ? {
          checkInDate: formatUtcDateOnly(latestRecovery.checkInDate),
          fatigue: latestRecovery.fatigue,
          note: latestRecovery.note,
          readinessScore: latestRecovery.readinessScore,
          sleepMinutes: latestRecovery.sleepMinutes,
          sleepQuality: latestRecovery.sleepQuality,
        }
      : null,
    notes: coachNotes.map((note) => serializeCoachNote(note, profile.name)),
    recentLogs: trainee.workoutLogs.map((log) => serializeWorkoutLog(log as WorkoutLogRecord)),
    trainee: {
      assignedProgramIds: trainee.programAssignments.map((assignment) => assignment.programId),
      avatar: trainee.avatar,
      completionRate,
      createdAt: trainee.createdAt,
      email: trainee.email,
      fitnessGoals: trainee.fitnessGoals,
      id: trainee.id,
      lastCheckInAt: checkIns[0]?.checkInDate,
      latestWeightKg: bodyMetrics[0]?.weightKg ?? undefined,
      name: trainee.name,
      phone: trainee.phone ?? undefined,
      plannedSessionsPerWeek,
      programCount: trainee.programAssignments.length,
      thisWeekWorkouts,
      totalWorkoutLogs: trainee._count.workoutLogs,
    },
  }
}

async function getCoachDashboard(profile: SerializedProfile) {
  assertCoach(profile)
  const db = ensurePrisma()
  // Summary cards come from listCoachTrainees, so the chart reads the same week and sessions.
  const weekStart = startOfUtcWeek(clientCalendarDay())
  const weekEnd = addUtcDays(weekStart, 7)
  const [trainees, pendingRequests, recentWorkoutLogs, weeklyLogs, unreadNotificationCount] = await Promise.all([
    listCoachTrainees(profile),
    db.coachRequest.findMany({
      include: {
        trainee: {
          select: TRAINEE_SUMMARY_SELECT,
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      where: {
        coachId: profile.id,
        status: CoachRequestStatus.pending,
      },
    }),
    db.workoutLog.findMany({
      include: {
        _count: {
          select: {
            comments: true,
          },
        },
        user: {
          select: MINI_USER_SELECT,
        },
        workout: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: {
        startedAt: "desc",
      },
      take: 8,
      where: {
        user: {
          coachId: profile.id,
        },
      },
    }),
    db.workoutLog.findMany({
      select: {
        startedAt: true,
        totalVolume: true,
      },
      where: {
        completedAt: { not: null },
        startedAt: { gte: clientDayStart(weekStart), lt: clientDayStart(weekEnd) },
        user: {
          coachId: profile.id,
        },
      },
    }),
    db.notification.count({
      where: {
        readAt: null,
        status: {
          not: NotificationStatus.cancelled,
        },
        userId: profile.id,
      },
    }),
  ])

  const workoutsThisWeek = trainees.reduce((sum, trainee) => sum + trainee.thisWeekWorkouts, 0)
  const totalPlannedSessions = trainees.reduce((sum, trainee) => sum + (trainee.plannedSessionsPerWeek ?? 0), 0)
  const averageCompletionRate =
    trainees.length > 0
      ? Math.round(trainees.reduce((sum, trainee) => sum + (trainee.completionRate ?? 0), 0) / trainees.length)
      : 0
  const atRiskTrainees = trainees
    .filter((trainee) => (trainee.plannedSessionsPerWeek ?? 0) > 0 && (trainee.completionRate ?? 0) < 50)
    .sort((left, right) => {
      const completionDelta = (left.completionRate ?? 0) - (right.completionRate ?? 0)

      if (completionDelta !== 0) {
        return completionDelta
      }

      return (left.thisWeekWorkouts ?? 0) - (right.thisWeekWorkouts ?? 0)
    })
    .slice(0, 5)

  // The client's Mon–Sun days as day keys; each session counts on the day it started for the client.
  const activityByDay = Array.from({ length: 7 }, (_value, index) => {
    const date = addUtcDays(weekStart, index)
    const dayKey = formatUtcDateOnly(date)
    const dayLogs = weeklyLogs.filter((log) => formatClientDateKey(log.startedAt) === dayKey)

    return {
      date,
      label: `${date.getUTCDate()}/${date.getUTCMonth() + 1}`,
      totalVolume: Math.round(dayLogs.reduce((sum, log) => sum + (log.totalVolume ?? 0), 0)),
      workouts: dayLogs.length,
    }
  })

  return {
    activityByDay,
    atRiskTrainees,
    pendingRequests: pendingRequests.map(serializeCoachRequest),
    recentWorkoutLogs: recentWorkoutLogs.map((log) => ({
      commentCount: log._count.comments,
      completedAt: log.completedAt ?? undefined,
      id: log.id,
      startedAt: log.startedAt,
      totalVolume: log.totalVolume ?? undefined,
      trainee: serializeMiniUser(log.user),
      workout: log.workout
        ? {
            id: log.workout.id,
            name: log.workout.name,
          }
        : {
            id: log.workoutId ?? log.id,
            name: "Workout",
          },
    })),
    summary: {
      atRiskTraineeCount: atRiskTrainees.length,
      averageCompletionRate,
      totalPlannedSessions,
      totalTrainees: trainees.length,
      unreadNotificationCount,
      workoutsThisWeek,
    },
    trainees,
  }
}

async function listNotificationsForUser(profile: SerializedProfile, options?: { limit?: number }) {
  const db = ensurePrisma()
  const take = Math.min(Math.max(options?.limit ?? 20, 1), 50)
  const createdAt = { gt: notificationCutoff() }
  const notifications = await db.notification.findMany({
    // Newest first, as the notification bell shows them; unread state is per row.
    orderBy: [{ createdAt: "desc" }],
    take,
    where: {
      createdAt,
      status: {
        not: NotificationStatus.cancelled,
      },
      userId: profile.id,
    },
  })
  const unreadCount = await db.notification.count({
    where: {
      createdAt,
      readAt: null,
      status: {
        not: NotificationStatus.cancelled,
      },
      userId: profile.id,
    },
  })

  return {
    notifications: notifications.map((notification) => serializeNotification(notification)),
    unreadCount,
  }
}

async function markNotificationAsReadForUser(profile: SerializedProfile, notificationId: string) {
  const db = ensurePrisma()
  const existingNotification = await db.notification.findFirst({
    where: {
      id: notificationId,
      userId: profile.id,
    },
  })

  if (!existingNotification) {
    throw new AuthServiceError("Không tìm thấy notification.", 404)
  }

  const notification = await db.notification.update({
    data: {
      readAt: existingNotification.readAt ?? new Date(),
    },
    where: {
      id: notificationId,
    },
  })

  return serializeNotification(notification)
}

async function markAllNotificationsAsReadForUser(profile: SerializedProfile) {
  const db = ensurePrisma()
  const result = await db.notification.updateMany({
    data: {
      readAt: new Date(),
    },
    where: {
      readAt: null,
      status: {
        not: NotificationStatus.cancelled,
      },
      userId: profile.id,
    },
  })

  return {
    updatedCount: result.count,
  }
}

async function clearNotificationsForUser(profile: SerializedProfile) {
  const db = ensurePrisma()
  const result = await db.notification.deleteMany({
    where: {
      userId: profile.id,
    },
  })

  return {
    deletedCount: result.count,
  }
}

async function updateCoachRequestStatus(
  profile: SerializedProfile,
  requestId: string,
  status: CoachRequestStatus,
) {
  const db = ensurePrisma()
  assertCoach(profile)

  if (status === CoachRequestStatus.pending) {
    throw new AuthServiceError("Trạng thái cập nhật không hợp lệ.", 400)
  }

  const existingRequest = await db.coachRequest.findFirst({
    where: {
      coachId: profile.id,
      id: requestId,
    },
  })

  if (!existingRequest) {
    throw new AuthServiceError("Không tìm thấy coach request.", 404)
  }

  // A coach answers requests from trainees, never their own invitations.
  if (existingRequest.initiatedBy === CoachRequestInitiator.coach) {
    throw new AuthServiceError("Đây là lời mời bạn đã gửi; trainee sẽ là người trả lời.", 403)
  }

  if (existingRequest.status !== CoachRequestStatus.pending) {
    throw new AuthServiceError("Coach request này đã được xử lý.", 400)
  }

  const updatedRequest =
    status === CoachRequestStatus.approved
      ? await acceptCoachRequest(existingRequest, profile.name)
      : await db.coachRequest.update({
          data: { status },
          include: { trainee: { select: TRAINEE_SUMMARY_SELECT } },
          where: { id: requestId },
        })

  return serializeCoachRequest(updatedRequest)
}

/** A trainee answers a coach's invitation. */
async function respondToCoachInvite(profile: SerializedProfile, requestId: string, status: CoachRequestStatus) {
  const db = ensurePrisma()
  assertTrainee(profile)

  if (status === CoachRequestStatus.pending) {
    throw new AuthServiceError("Trạng thái cập nhật không hợp lệ.", 400)
  }

  const invite = await db.coachRequest.findFirst({
    where: { id: requestId, initiatedBy: CoachRequestInitiator.coach, traineeId: profile.id },
  })

  if (!invite) {
    throw new AuthServiceError("Không tìm thấy lời mời.", 404)
  }

  if (invite.status !== CoachRequestStatus.pending) {
    throw new AuthServiceError("Lời mời này đã được xử lý.", 400)
  }

  if (status === CoachRequestStatus.approved) {
    if (profile.coachId && profile.coachId !== invite.coachId) {
      throw new AuthServiceError("Bạn đang kết nối với coach khác. Hãy ngắt kết nối trước khi chấp nhận lời mời mới.", 409)
    }
    await acceptCoachRequest(invite, profile.name)
  } else {
    await db.coachRequest.update({ data: { status }, where: { id: invite.id } })
  }

  return { coachId: invite.coachId, id: invite.id, status }
}

/** The side that opened a pending request withdraws it. */
async function cancelCoachRequest(profile: SerializedProfile, requestId: string) {
  const db = ensurePrisma()
  const opener =
    profile.role === UserRole.coach
      ? { coachId: profile.id, initiatedBy: CoachRequestInitiator.coach }
      : { initiatedBy: CoachRequestInitiator.trainee, traineeId: profile.id }

  const { count } = await db.coachRequest.deleteMany({
    where: { id: requestId, status: CoachRequestStatus.pending, ...opener },
  })

  if (count === 0) {
    throw new AuthServiceError("Không tìm thấy yêu cầu đang chờ để huỷ.", 404)
  }

  return { cancelled: true, id: requestId }
}

/** Coaches' invitations still waiting on this trainee, newest first. */
async function listCoachInvitesForTrainee(profile: SerializedProfile) {
  const db = ensurePrisma()
  assertTrainee(profile)

  const invites = await db.coachRequest.findMany({
    include: {
      coach: {
        select: { _count: { select: { trainees: true } }, avatar: true, fitnessGoals: true, id: true, name: true },
      },
    },
    orderBy: { createdAt: "desc" },
    where: { initiatedBy: CoachRequestInitiator.coach, status: CoachRequestStatus.pending, traineeId: profile.id },
  })

  return invites.map((invite) => ({
    coach: {
      activeTrainees: invite.coach._count.trainees,
      avatar: invite.coach.avatar,
      fitnessGoals: invite.coach.fitnessGoals,
      id: invite.coach.id,
      name: invite.coach.name,
    },
    createdAt: invite.createdAt,
    id: invite.id,
  }))
}

const deleteCoachExercise = serializeExerciseMediaMutation(deleteCoachExerciseInternal)


export {
  addWorkoutToTraineeProgram,
  buildVariationDisplayName,
  adjustCoachProgramForTrainee,
  approveTraineeExerciseSwapForCoach,
  rejectTraineeExerciseSwapForCoach,
  applyTraineeExerciseOverrides,
  archiveCoachProgram,
  resolveProgramLockDate,
  assignCoachProgramToTrainee,
  buildProgramTreeCreateManyData,
  clearNotificationsForUser,
  copyTraineeProgramWeek,
  createBodyMetricForTrainee,
  createBodyMetricForCurrentTrainee,
  createCoachCheckInForTrainee,
  canProfileAccessExercise,
  createCoachExercise,
  importCoachExercises,
  requestCoachExerciseShare,
  cancelCoachRequest,
  createCoachRequestForTrainee,
  inviteTraineeForCoach,
  createCoachProgram,
  createMealForUser,
  createPersonalWorkoutForTrainee,
  createWorkoutLogForTrainee,
  createWorkoutLogCommentForCoach,
  deleteCoachExercise,
  deleteCoachProgram,
  deleteMealForUser,
  deletePersonalWorkoutForTrainee,
  deleteWorkoutSessionDraftForTrainee,
  duplicateAssignedWorkoutAsPersonalRoutine,
  deleteWorkoutLogCommentForCoach,
  deleteWorkoutLogForTrainee,
  exportCoachWorkoutLogsToGoogleSheetsForTrainee,
  exportWorkoutLogsToGoogleSheetsForTrainee,
  findTodayScheduleEntryForTrainee,
  getCoachDashboard,
  getCoachNavCounts,
  getDashboardAnalyticsForTrainee,
  getDashboardForTrainee,
  getCoachProgramDetail,
  getCoachTraineeDetail,
  getTraineeProgramDetail,
  getWorkoutSessionDraftForTrainee,
  getCalendarForTrainee,
  getProgressAnalyticsForCurrentTrainee,
  getWorkoutDetailForTrainee,
  getWorkoutLogDetailForTrainee,
  getYearViewForTrainee,
  listAvailableCoachesForTrainee,
  listBodyMetricsForCurrentTrainee,
  listBodyMetricsForTrainee,
  listCoachExerciseImportRequests,
  listExerciseLibrary,
  listCoachExercises,
  listCoachPrograms,
  listCoachWorkoutLogsForExport,
  listCoachWorkoutLogsForTrainee,
  listCoachTrainees,
  listExercises,
  listMealHistoryForUser,
  listMealsForUser,
  listNotificationsForUser,
  listWorkoutLogsForExportTrainee,
  listWorkoutSessionDraftsForTrainee,
  listWorkoutsForTrainee,
  markAllNotificationsAsReadForUser,
  markNotificationAsReadForUser,
  resetCurrentTraineeData,
  resolveCopyWeekTargets,
  restoreCoachProgram,
  selectVisibleWorkoutsForAssignmentWeek,
  swapExerciseForTraineeFromWorkout,
  unassignCoachProgramFromTrainee,
  unlinkGoogleSpreadsheetFromCoachProgram,
  updateCoachExercise,
  updateCoachProgram,
  listCoachInvitesForTrainee,
  respondToCoachInvite,
  updateCoachRequestStatus,
  updateMealForUser,
  updatePersonalWorkoutForTrainee,
  upsertWorkoutSessionDraftForTrainee,
  updateTraineeProgramDetails,
  updateWorkoutLogCommentForCoach,
  adoptProgramTemplateForTrainee,
  archiveTraineeProgram,
  listProgramTemplatesForTrainee,
  assertCoachOwnsProgram,
  assertGoogleSpreadsheetNotInUse,
  canForkKeepSpreadsheetLink,
  deleteTraineeProgram,
  restoreTraineeProgram,
}
