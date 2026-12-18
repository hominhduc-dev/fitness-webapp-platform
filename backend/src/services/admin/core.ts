import {
  CoachApprovalStatus,
  CoachRequestStatus,
  ExerciseImportRequestStatus,
  ExerciseShareStatus,
  MealStatus,
  Prisma,
  PrismaClient,
  UserRole,
  type ExerciseImportRequest,
  type AdminAuditLog,
  type Program,
  type User,
} from "@prisma/client"
import { randomUUID } from "node:crypto"

import {
  buildApprovedMuscleProfileData,
  buildMuscleTargetRows,
  legacyMuscleGroupsForSlug,
  muscleProfileInputSchema,
  parseMuscleListValue,
  serializeMuscleProfile,
  type ExerciseActivityTypeValue,
  type MuscleProfileInput,
  type MuscleSlugValue,
} from "../../domain/muscle-profile"
import type { MovementPatternValue } from "../../domain/movement-pattern"
import { env } from "../../config/env"
import {
  CUSTOM_EXERCISE_MEDIA_METADATA_KEY,
  EXERCISE_MEDIA_BUCKET,
  buildCustomExerciseMedia,
  exerciseMediaFileError,
  readCustomExerciseMedia,
  resolveExerciseMedia,
  serializeExerciseMedia,
  storagePublicUrl,
  type ExerciseMediaKind,
  type UploadedExerciseMediaFile,
} from "../../lib/exercise-media"
import {
  createExerciseMediaObjectPath,
  createStorageUploadGrant,
  isAdminExerciseMediaObjectPath,
  readStorageObjectInfo,
} from "../../lib/exercise-media-upload"
import { cleanupUnreferencedExerciseMedia, serializeExerciseMediaMutation, snapshotExerciseMedia } from "../../lib/exercise-media-cleanup"
import { logger } from "../../lib/logger"
import { sendCoachSignupDecisionEmail, type CoachSignupEmailStatus } from "../../lib/coach-signup-email"
import { invalidateExerciseLibrary } from "../../lib/library-cache"
import { LIBRARY_EXERCISE_WHERE } from "./exercise-shares"
import { prisma } from "../../lib/prisma"
import { addUtcDays, clientCalendarDay, clientDayStart, formatClientDateKey, formatUtcDateOnly } from "../fitness-data/shared/dates"
import { supabaseAdmin } from "../../lib/supabase"
import { AuthServiceError, invalidateProfileContextCache, type SerializedProfile } from "../auth.service"
import { ConflictError, NotFoundError, ValidationError } from "../errors"
import { endNutritionTargets } from "../nutrition-targets.service"
import {
  hasPreviousMetadata,
  METADATA_TRANSFER_ACTION,
  METADATA_WRITING_ACTIONS,
  undoableTransfers,
} from "../../domain/metadata-transfer-undo"

type DbClient = PrismaClient | Prisma.TransactionClient

type UserSummaryRecord = User & {
  coach: User | null
  _count: {
    meals: number
    programAssignments: number
    programsCreated: number
    trainees: number
    workoutLogs: number
  }
}

type ProgramSummaryRecord = Program & {
  createdBy: User
  _count: {
    assignments: number
    workouts: number
  }
}

const ADMIN_VARIATION_INCLUDE = {
  _count: {
    select: {
      workoutExercises: true,
    },
  },
  exercise: {
    include: {
      createdBy: true,
    },
  },
  muscleTargets: true,
} satisfies Prisma.VariationInclude

type ExerciseSummaryRecord = Prisma.VariationGetPayload<{
  include: typeof ADMIN_VARIATION_INCLUDE
}>

type ExerciseWithVariationsRecord = {
  id: string
  muscleGroup: string
  name: string
  variations: Array<{
    id: string
    isDefault: boolean
    name: string
  }>
}

type CoachRequestRecord = {
  coach: User
  coachId: string
  createdAt: Date
  id: string
  status: CoachRequestStatus
  trainee: User
  traineeId: string
  updatedAt: Date
}

type AuditLogRecord = AdminAuditLog & {
  admin: User
}

type ExerciseImportRequestRecord = ExerciseImportRequest & {
  reviewedBy: User | null
  submittedBy: User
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

function serializeExerciseImportRow(row: unknown): ExerciseImportRowInput | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    return null
  }

  const source = row as Record<string, unknown>
  const exerciseName = sanitizeText(
    typeof source.exerciseName === "string"
      ? source.exerciseName
      : typeof source.name === "string"
        ? source.name
        : undefined,
  )
  const muscleGroup = sanitizeText(typeof source.muscleGroup === "string" ? source.muscleGroup : undefined)
  const variationName = sanitizeText(typeof source.variationName === "string" ? source.variationName : undefined) ?? "Default"

  if (!exerciseName || !muscleGroup || !variationName) {
    return null
  }

  return {
    activityType: sanitizeText(typeof source.activityType === "string" ? source.activityType : undefined),
    exerciseName,
    equipment: sanitizeText(typeof source.equipment === "string" ? source.equipment : undefined),
    isDefault: typeof source.isDefault === "boolean" ? source.isDefault : variationName.trim().toLowerCase() === "default",
    muscleGroup,
    primaryMuscles: parseMuscleListValue(source.primaryMuscles),
    rowNumber: typeof source.rowNumber === "number" && Number.isFinite(source.rowNumber) ? Math.max(1, Math.round(source.rowNumber)) : undefined,
    sortOrder: typeof source.sortOrder === "number" && Number.isFinite(source.sortOrder) ? Math.max(0, Math.round(source.sortOrder)) : undefined,
    secondaryMuscles: parseMuscleListValue(source.secondaryMuscles),
    variationName,
  }
}

function normalizeExerciseImportRows(rows: ExerciseImportRowInput[]) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AuthServiceError("File import không có dữ liệu bài tập hợp lệ.", 400)
  }

  if (rows.length > 1000) {
    throw new AuthServiceError("Chỉ hỗ trợ import tối đa 1000 dòng mỗi lần.", 400)
  }

  const sanitizedRows = rows.map((row, index) => {
    const muscleProfileResult = muscleProfileInputSchema.safeParse({
      activityType: sanitizeText(row.activityType),
      primaryMuscles: parseMuscleListValue(row.primaryMuscles),
      secondaryMuscles: parseMuscleListValue(row.secondaryMuscles),
    })

    return {
      exerciseName: sanitizeText(row.exerciseName),
      equipment: sanitizeText(row.equipment),
      isDefault: row.isDefault === true,
      muscleGroup: sanitizeText(row.muscleGroup),
      muscleProfile: muscleProfileResult.success ? muscleProfileResult.data : undefined,
      sortOrder:
        typeof row.sortOrder === "number" && Number.isFinite(row.sortOrder) ? Math.max(0, Math.round(row.sortOrder)) : undefined,
      variationName: sanitizeText(row.variationName) ?? "Default",
      rowNumber: row.rowNumber ?? index + 2,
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
    muscleProfile: row.muscleProfile as MuscleProfileInput,
    rowNumber: row.rowNumber,
    sortOrder: row.sortOrder,
    variationName: row.variationName as string,
  }))
}

// Chart buckets are the client's calendar days held as UTC-midnight day keys, so labels format in UTC.
const DAILY_CHART_FORMATTER = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
})

const MONTHLY_CHART_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
})

function ensurePrisma() {
  if (!prisma) {
    throw new AuthServiceError("Database is not configured.", 500)
  }

  return prisma
}

function assertAdmin(profile: SerializedProfile) {
  if (profile.role !== UserRole.admin) {
    throw new AuthServiceError("Chỉ admin mới có quyền truy cập dữ liệu này.", 403)
  }
}

function sanitizeText(value?: string | null) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function isUniqueConstraintError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
}

function normalizeSearch(value?: string | null) {
  return value?.trim().toLowerCase() ?? ""
}

function normalizePhoneDigits(value?: string | null) {
  return (value ?? "").replace(/\D/g, "")
}

/** The client's last 7 calendar days as day keys, oldest first. */
function lastSevenClientDays() {
  const today = clientCalendarDay()
  return Array.from({ length: 7 }, (_value, index) => addUtcDays(today, index - 6))
}

/** The 1st of each of the client's last 6 calendar months as day keys, oldest first. */
function lastSixClientMonths() {
  const today = clientCalendarDay()
  return Array.from({ length: 6 }, (_value, index) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5 + index, 1)),
  )
}

function monthKeyOf(dayKey: string) {
  return dayKey.slice(0, 7)
}

function serializeMiniUser(user: Pick<User, "avatar" | "email" | "id" | "isActive" | "name" | "phone" | "role">) {
  return {
    avatar: user.avatar ?? undefined,
    email: user.email,
    id: user.id,
    isActive: user.isActive,
    name: user.name,
    phone: user.phone ?? undefined,
    role: user.role,
  }
}

function serializeUserListItem(user: UserSummaryRecord) {
  return {
    coach: user.coach ? serializeMiniUser(user.coach) : null,
    coachApprovalDecidedAt: user.coachApprovalDecidedAt,
    coachApprovalStatus: user.coachApprovalStatus,
    coachId: user.coachId,
    createdAt: user.createdAt,
    dailyCalorieGoal: user.dailyCalorieGoal,
    email: user.email,
    fitnessGoals: user.fitnessGoals,
    id: user.id,
    isActive: user.isActive,
    name: user.name,
    phone: user.phone ?? undefined,
    preferredWeightUnit: user.preferredWeightUnit,
    role: user.role,
    stats: {
      assignedPrograms: user._count.programAssignments,
      createdPrograms: user._count.programsCreated,
      meals: user._count.meals,
      trainees: user._count.trainees,
      workoutLogs: user._count.workoutLogs,
    },
    updatedAt: user.updatedAt,
    username: user.username ?? undefined,
  }
}

function serializeCoachRequest(request: CoachRequestRecord) {
  return {
    coach: serializeMiniUser(request.coach),
    coachId: request.coachId,
    createdAt: request.createdAt,
    id: request.id,
    status: request.status,
    trainee: serializeMiniUser(request.trainee),
    traineeId: request.traineeId,
    updatedAt: request.updatedAt,
  }
}

function serializeProgramSummary(program: ProgramSummaryRecord) {
  return {
    assignmentCount: program._count.assignments,
    createdAt: program.createdAt,
    createdBy: serializeMiniUser(program.createdBy),
    description: program.description ?? undefined,
    difficulty: program.difficulty,
    duration: program.duration,
    id: program.id,
    name: program.name,
    workoutsPerWeek: program.workoutsPerWeek || program._count.workouts,
    isTemplate: program.isTemplate,
    archivedAt: program.archivedAt ?? null,
    // A trainee's own clone of a template is listed too; it can never be
    // published, so the console hides the toggle for it.
    isTemplateCopy: Boolean(program.templateSourceId),
  }
}

function serializeExerciseSummary(exercise: ExerciseSummaryRecord) {
  const resolvedMedia = resolveExerciseMedia(exercise.metadata)

  return {
    createdAt: exercise.createdAt,
    createdBy: exercise.exercise.createdBy ? serializeMiniUser(exercise.exercise.createdBy) : null,
    shareStatus: exercise.exercise.shareStatus,
    equipment: exercise.equipment ?? undefined,
    id: exercise.id,
    isDefault: exercise.isDefault,
    media: resolvedMedia?.media,
    mediaSource: resolvedMedia?.source,
    movementPattern: exercise.exercise.movementPattern ?? undefined,
    muscleGroup: exercise.exercise.muscleGroup,
    name: exercise.exercise.name,
    updatedAt: exercise.updatedAt,
    usageCount: exercise._count.workoutExercises,
    variationName: exercise.name,
    ...serializeMuscleProfile({
      ...exercise,
      muscleTargets: exercise.muscleTargets,
    }),
  }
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

function serializeAuditLog(log: AuditLogRecord) {
  return {
    action: log.action,
    admin: serializeMiniUser(log.admin),
    createdAt: log.createdAt,
    entityId: log.entityId ?? undefined,
    entityLabel: log.entityLabel ?? undefined,
    entityType: log.entityType,
    id: log.id,
    metadata: log.metadata ?? undefined,
  }
}

function buildDailyCountSeries(values: Date[]) {
  const days = lastSevenClientDays()
  const rangeStart = clientDayStart(days[0])
  const totals = new Map<string, number>()

  values.forEach((value) => {
    if (value < rangeStart) {
      return
    }

    const bucket = formatClientDateKey(value)
    totals.set(bucket, (totals.get(bucket) ?? 0) + 1)
  })

  return days.map((day) => ({
    label: DAILY_CHART_FORMATTER.format(day),
    periodStart: clientDayStart(day),
    value: totals.get(formatUtcDateOnly(day)) ?? 0,
  }))
}

function buildMonthlyCountSeries(values: Date[]) {
  const months = lastSixClientMonths()
  const rangeStart = clientDayStart(months[0])
  const totals = new Map<string, number>()

  values.forEach((value) => {
    if (value < rangeStart) {
      return
    }

    const bucket = monthKeyOf(formatClientDateKey(value))
    totals.set(bucket, (totals.get(bucket) ?? 0) + 1)
  })

  return months.map((month) => ({
    label: MONTHLY_CHART_FORMATTER.format(month),
    periodStart: clientDayStart(month),
    value: totals.get(monthKeyOf(formatUtcDateOnly(month))) ?? 0,
  }))
}

function buildDailyUniqueSeries(values: Array<{ occurredAt: Date; userId: string }>) {
  const days = lastSevenClientDays()
  const rangeStart = clientDayStart(days[0])
  const totals = new Map<string, Set<string>>()

  values.forEach((value) => {
    if (value.occurredAt < rangeStart) {
      return
    }

    const bucket = formatClientDateKey(value.occurredAt)
    const currentSet = totals.get(bucket) ?? new Set<string>()
    currentSet.add(value.userId)
    totals.set(bucket, currentSet)
  })

  return days.map((day) => ({
    label: DAILY_CHART_FORMATTER.format(day),
    periodStart: clientDayStart(day),
    value: totals.get(formatUtcDateOnly(day))?.size ?? 0,
  }))
}

function buildMonthlyUniqueSeries(values: Array<{ occurredAt: Date; userId: string }>) {
  const months = lastSixClientMonths()
  const rangeStart = clientDayStart(months[0])
  const totals = new Map<string, Set<string>>()

  values.forEach((value) => {
    if (value.occurredAt < rangeStart) {
      return
    }

    const bucket = monthKeyOf(formatClientDateKey(value.occurredAt))
    const currentSet = totals.get(bucket) ?? new Set<string>()
    currentSet.add(value.userId)
    totals.set(bucket, currentSet)
  })

  return months.map((month) => ({
    label: MONTHLY_CHART_FORMATTER.format(month),
    periodStart: clientDayStart(month),
    value: totals.get(monthKeyOf(formatUtcDateOnly(month)))?.size ?? 0,
  }))
}

function matchesSearch(parts: Array<string | null | undefined>, search: string) {
  if (!search) {
    return true
  }

  const normalizedSearch = search.toLowerCase()
  const normalizedDigits = normalizePhoneDigits(search)

  return parts.some((part) => {
    if (!part) {
      return false
    }

    const normalizedPart = part.toLowerCase()

    if (normalizedPart.includes(normalizedSearch)) {
      return true
    }

    if (normalizedDigits && normalizePhoneDigits(part).includes(normalizedDigits)) {
      return true
    }

    return false
  })
}

async function logAdminAudit(
  db: DbClient,
  adminId: string,
  input: {
    action: string
    entityId?: string
    entityLabel?: string
    entityType: string
    metadata?: Prisma.JsonObject
  },
) {
  return db.adminAuditLog.create({
    data: {
      action: input.action,
      adminId,
      entityId: input.entityId,
      entityLabel: input.entityLabel,
      entityType: input.entityType,
      metadata: input.metadata,
    },
    select: { id: true },
  })
}

async function getAdminDashboard(profile: SerializedProfile) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const monthlyRangeStart = clientDayStart(lastSixClientMonths()[0])
  const recent30Days = clientDayStart(addUtcDays(clientCalendarDay(), -29))

  const [
    totalUsers,
    totalAdmins,
    totalCoaches,
    totalTrainees,
    totalPrograms,
    totalMeals,
    totalWorkoutLogs,
    pendingCoachRequests,
    recentUsers,
    topCoaches,
    recentPrograms,
    recentPendingCoachRequests,
    userGrowthDates,
    workoutActivity,
    mealActivity,
  ] = await Promise.all([
    db.user.count(),
    db.user.count({
      where: {
        role: UserRole.admin,
      },
    }),
    db.user.count({
      where: {
        role: UserRole.coach,
      },
    }),
    db.user.count({
      where: {
        role: UserRole.trainee,
      },
    }),
    db.program.count(),
    db.meal.count(),
    db.workoutLog.count(),
    db.coachRequest.count({
      where: {
        status: CoachRequestStatus.pending,
      },
    }),
    db.user.findMany({
      include: {
        coach: true,
        _count: {
          select: {
            meals: true,
            programAssignments: true,
            programsCreated: true,
            trainees: true,
            workoutLogs: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 8,
    }),
    db.user.findMany({
      include: {
        _count: {
          select: {
            programsCreated: true,
            trainees: true,
          },
        },
      },
      where: {
        role: UserRole.coach,
      },
    }),
    db.program.findMany({
      include: {
        _count: {
          select: {
            assignments: true,
            workouts: true,
          },
        },
        createdBy: true,
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 8,
    }),
    db.coachRequest.findMany({
      include: {
        coach: true,
        trainee: true,
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 8,
      where: {
        status: CoachRequestStatus.pending,
      },
    }),
    db.user.findMany({
      select: {
        createdAt: true,
      },
      where: {
        createdAt: {
          gte: monthlyRangeStart,
        },
      },
    }),
    db.workoutLog.findMany({
      select: {
        startedAt: true,
        userId: true,
      },
      where: {
        startedAt: {
          gte: monthlyRangeStart,
        },
      },
    }),
    db.meal.findMany({
      select: {
        recordedAt: true,
        userId: true,
      },
      where: {
        recordedAt: {
          gte: monthlyRangeStart,
        },
        status: MealStatus.consumed,
      },
    }),
  ])

  const userGrowth = userGrowthDates.map((entry) => entry.createdAt)
  const workoutLogDates = workoutActivity.map((entry) => entry.startedAt)
  const combinedActivity = [
    ...workoutActivity.map((entry) => ({
      occurredAt: entry.startedAt,
      userId: entry.userId,
    })),
    ...mealActivity.map((entry) => ({
      occurredAt: entry.recordedAt,
      userId: entry.userId,
    })),
  ]
  const activeUsersLast30Days = new Set(
    combinedActivity.filter((entry) => entry.occurredAt >= recent30Days).map((entry) => entry.userId),
  ).size
  const recent7DaysStart = clientDayStart(lastSevenClientDays()[0])
  const activeUsersLast7Days = new Set(
    combinedActivity.filter((entry) => entry.occurredAt >= recent7DaysStart).map((entry) => entry.userId),
  ).size

  return {
    charts: {
      activeUsers: {
        monthly: buildMonthlyUniqueSeries(combinedActivity),
        weekly: buildDailyUniqueSeries(combinedActivity),
      },
      userGrowth: {
        monthly: buildMonthlyCountSeries(userGrowth),
        weekly: buildDailyCountSeries(userGrowth),
      },
      workoutLogs: {
        monthly: buildMonthlyCountSeries(workoutLogDates),
        weekly: buildDailyCountSeries(workoutLogDates),
      },
    },
    pendingCoachRequests: recentPendingCoachRequests.map((request) => serializeCoachRequest(request as CoachRequestRecord)),
    recentPrograms: recentPrograms.map((program) => serializeProgramSummary(program as ProgramSummaryRecord)),
    recentUsers: recentUsers.map((user) => serializeUserListItem(user as UserSummaryRecord)),
    stats: {
      activeUsersLast30Days,
      activeUsersLast7Days,
      pendingCoachRequests,
      totalAdmins,
      totalCoaches,
      totalMeals,
      totalPrograms,
      totalTrainees,
      totalUsers,
      totalWorkoutLogs,
    },
    topCoaches: topCoaches
      .map((coach) => ({
        email: coach.email,
        id: coach.id,
        isActive: coach.isActive,
        name: coach.name,
        programCount: coach._count.programsCreated,
        traineeCount: coach._count.trainees,
      }))
      .sort((left, right) => right.traineeCount - left.traineeCount || right.programCount - left.programCount)
      .slice(0, 6),
  }
}

async function listAdminUsers(
  profile: SerializedProfile,
  options?: {
    role?: UserRole | "all"
    search?: string
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const users = await db.user.findMany({
    include: {
      coach: true,
      _count: {
        select: {
          meals: true,
          programAssignments: true,
          programsCreated: true,
          trainees: true,
          workoutLogs: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    where: options?.role && options.role !== "all" ? { role: options.role } : undefined,
  })

  const search = normalizeSearch(options?.search)

  return users
    .filter((user) =>
      matchesSearch([user.name, user.email, user.username, user.phone, user.coach?.name, user.coach?.email], search),
    )
    .map((user) => serializeUserListItem(user as UserSummaryRecord))
}

async function getAdminUserDetail(profile: SerializedProfile, userId: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const user = await db.user.findUnique({
    include: {
      coach: true,
      coachRequestsAsCoach: {
        include: {
          coach: true,
          trainee: true,
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 6,
      },
      coachRequestsAsTrainee: {
        include: {
          coach: true,
          trainee: true,
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 6,
      },
      programAssignments: {
        include: {
          program: {
            include: {
              _count: {
                select: {
                  assignments: true,
                  workouts: true,
                },
              },
              createdBy: true,
            },
          },
        },
        orderBy: {
          assignedAt: "desc",
        },
        take: 6,
      },
      programsCreated: {
        include: {
          _count: {
            select: {
              assignments: true,
              workouts: true,
            },
          },
          createdBy: true,
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 6,
      },
      trainees: {
        orderBy: {
          createdAt: "desc",
        },
        take: 8,
      },
      workoutLogs: {
        include: {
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
      },
      _count: {
        select: {
          meals: true,
          programAssignments: true,
          programsCreated: true,
          trainees: true,
          workoutLogs: true,
        },
      },
    },
    where: {
      id: userId,
    },
  })

  if (!user) {
    throw new AuthServiceError("Không tìm thấy người dùng.", 404)
  }

  const auditLogs = await db.adminAuditLog.findMany({
    include: {
      admin: true,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 8,
    where: {
      OR: [{ adminId: user.id }, { entityId: user.id }],
    },
  })

  return {
    assignedCoach: user.coach ? serializeMiniUser(user.coach) : null,
    assignedPrograms: user.programAssignments.map((assignment) =>
      serializeProgramSummary(assignment.program as ProgramSummaryRecord),
    ),
    coachRequests: [...user.coachRequestsAsCoach, ...user.coachRequestsAsTrainee]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, 8)
      .map((request) => serializeCoachRequest(request as CoachRequestRecord)),
    connectedTrainees: user.trainees.map((trainee) => serializeMiniUser(trainee)),
    createdPrograms: user.programsCreated.map((program) => serializeProgramSummary(program as ProgramSummaryRecord)),
    recentAuditLogs: auditLogs.map((log) => serializeAuditLog(log as AuditLogRecord)),
    recentWorkoutLogs: user.workoutLogs.map((log) => ({
      completedAt: log.completedAt ?? undefined,
      id: log.id,
      startedAt: log.startedAt,
      totalVolume: log.totalVolume ?? undefined,
      workout: log.workout
        ? {
            id: log.workout.id,
            name: log.workout.name,
          }
        : null,
    })),
    user: serializeUserListItem(user as UserSummaryRecord),
  }
}

async function updateAdminUser(
  profile: SerializedProfile,
  userId: string,
  input: {
    isActive?: boolean
    role?: UserRole
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const existingUser = await db.user.findUnique({
    where: {
      id: userId,
    },
  })

  if (!existingUser) {
    throw new AuthServiceError("Không tìm thấy người dùng.", 404)
  }

  const nextRole = input.role ?? existingUser.role
  const nextIsActive = input.isActive ?? existingUser.isActive
  // Promoting someone to coach by hand is itself the approval; demoting one
  // takes them out of the queue. Locking an approved coach leaves the decision
  // alone, so they read as locked rather than as waiting on an admin.
  const nextCoachApprovalStatus =
    nextRole === UserRole.coach
      ? existingUser.coachApprovalStatus === CoachApprovalStatus.approved || nextIsActive
        ? CoachApprovalStatus.approved
        : existingUser.coachApprovalStatus
      : null

  if (existingUser.id === profile.id && (nextRole !== UserRole.admin || !nextIsActive)) {
    throw new AuthServiceError("Bạn không thể tự hạ quyền hoặc tự khoá tài khoản admin đang đăng nhập.", 400)
  }

  if (existingUser.role === UserRole.admin && (nextRole !== UserRole.admin || !nextIsActive)) {
    const activeOtherAdmins = await db.user.count({
      where: {
        id: {
          not: existingUser.id,
        },
        isActive: true,
        role: UserRole.admin,
      },
    })

    if (activeOtherAdmins === 0) {
      throw new AuthServiceError("Hệ thống cần giữ lại ít nhất một admin đang hoạt động.", 400)
    }
  }

  const updatedUser = await db.$transaction(async (transaction) => {
    if (existingUser.coachId && nextRole !== UserRole.trainee) {
      await endNutritionTargets(transaction, [existingUser.id])
    }

    if (existingUser.role === UserRole.coach && nextRole !== UserRole.coach) {
      const trainees = await transaction.user.findMany({ select: { id: true }, where: { coachId: existingUser.id } })
      await endNutritionTargets(transaction, trainees.map((trainee) => trainee.id))
      await transaction.user.updateMany({
        data: {
          coachId: null,
        },
        where: {
          coachId: existingUser.id,
        },
      })

      await transaction.coachRequest.updateMany({
        data: {
          status: CoachRequestStatus.rejected,
        },
        where: {
          coachId: existingUser.id,
          status: CoachRequestStatus.pending,
        },
      })
    }

    const updated = await transaction.user.update({
      data: {
        coachApprovalDecidedAt:
          nextCoachApprovalStatus === existingUser.coachApprovalStatus ? existingUser.coachApprovalDecidedAt : new Date(),
        coachApprovalStatus: nextCoachApprovalStatus,
        coachId: nextRole === UserRole.trainee ? existingUser.coachId : null,
        isActive: nextIsActive,
        programAssignments: nextRole === UserRole.trainee ? undefined : { deleteMany: {} },
        role: nextRole,
      },
      include: {
        coach: true,
        _count: {
          select: {
            meals: true,
            programAssignments: true,
            programsCreated: true,
            trainees: true,
            workoutLogs: true,
          },
        },
      },
      where: {
        id: existingUser.id,
      },
    })

    await logAdminAudit(transaction, profile.id, {
      action: "user.updated",
      entityId: updated.id,
      entityLabel: updated.email,
      entityType: "user",
      metadata: {
        coachApprovalStatus: nextCoachApprovalStatus,
        isActive: nextIsActive,
        previousIsActive: existingUser.isActive,
        previousRole: existingUser.role,
        role: nextRole,
      },
    })

    return updated
  })

  if (supabaseAdmin && existingUser.supabaseAuthUserId) {
    try {
      await supabaseAdmin.auth.admin.updateUserById(existingUser.supabaseAuthUserId, {
        user_metadata: {
          isActive: nextIsActive,
          role: nextRole,
        },
      })
    } catch (error) {
      logger.warn("unable to sync admin user metadata to Supabase", { error, userId: existingUser.id })
    }
  }

  // A role/active-state change must take effect immediately, so drop any cached
  // auth context (the affected user may have an in-flight session token cached).
  invalidateProfileContextCache()

  return serializeUserListItem(updatedUser as UserSummaryRecord)
}

const COACH_SIGNUP_INCLUDE = {
  coach: true,
  _count: {
    select: {
      meals: true,
      programAssignments: true,
      programsCreated: true,
      trainees: true,
      workoutLogs: true,
    },
  },
} as const

/**
 * The queue behind /coach-signup. Coaches created before self-signup existed
 * were backfilled as approved by the migration, so they never show up here as
 * pending.
 */
async function listAdminCoachSignups(
  profile: SerializedProfile,
  options?: {
    search?: string
    status?: CoachApprovalStatus | "all"
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const status = options?.status ?? CoachApprovalStatus.pending
  const users = await db.user.findMany({
    include: COACH_SIGNUP_INCLUDE,
    orderBy: {
      createdAt: "desc",
    },
    where: {
      role: UserRole.coach,
      ...(status === "all" ? { coachApprovalStatus: { not: null } } : { coachApprovalStatus: status }),
    },
  })

  const search = normalizeSearch(options?.search)

  return users
    .filter((user) => matchesSearch([user.name, user.email, user.username, user.phone], search))
    .map((user) => serializeUserListItem(user as UserSummaryRecord))
}

/** Approving unlocks the account; rejecting leaves it locked and out of the queue. */
async function reviewAdminCoachSignup(
  profile: SerializedProfile,
  userId: string,
  decision: "approved" | "rejected",
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const existingUser = await db.user.findUnique({
    where: {
      id: userId,
    },
  })

  if (!existingUser) {
    throw new AuthServiceError("Không tìm thấy người dùng.", 404)
  }

  if (existingUser.role !== UserRole.coach) {
    throw new AuthServiceError("Chỉ có thể duyệt hồ sơ của tài khoản coach.", 400)
  }

  if (existingUser.coachApprovalStatus !== CoachApprovalStatus.pending) {
    throw new AuthServiceError("Hồ sơ coach này đã được xử lý.", 400)
  }

  const approved = decision === "approved"

  const decidedAt = new Date()
  const updatedUser = await db.$transaction(async (transaction) => {
    const updated = await transaction.user.update({
      data: {
        coachApprovalDecidedAt: decidedAt,
        coachApprovalStatus: approved ? CoachApprovalStatus.approved : CoachApprovalStatus.rejected,
        isActive: approved,
      },
      include: COACH_SIGNUP_INCLUDE,
      where: {
        id: existingUser.id,
      },
    })

    await logAdminAudit(transaction, profile.id, {
      action: approved ? "coach_signup.approved" : "coach_signup.rejected",
      entityId: updated.id,
      entityLabel: updated.email,
      entityType: "user",
      metadata: {
        decision: approved ? "approved" : "rejected",
        signedUpAt: updated.createdAt.toISOString(),
      },
    })

    return updated
  })

  if (supabaseAdmin && existingUser.supabaseAuthUserId) {
    try {
      await supabaseAdmin.auth.admin.updateUserById(existingUser.supabaseAuthUserId, {
        user_metadata: {
          isActive: approved,
          role: existingUser.role,
        },
      })
    } catch (error) {
      logger.warn("unable to sync coach approval to Supabase", { error, userId: existingUser.id })
    }
  }

  // The decision has to bite on the coach's next request, not once a cached
  // auth context expires.
  invalidateProfileContextCache()

  // The decision is saved whatever happens to the email; a failed send is
  // reported to the admin and logged, never rolled back into the decision.
  let emailNotification: CoachSignupEmailStatus
  try {
    emailNotification = await sendCoachSignupDecisionEmail({
      decision,
      email: updatedUser.email,
      name: updatedUser.name,
    })
  } catch (error) {
    emailNotification = "failed"
    logger.warn("unable to send coach signup decision email", { error, userId: updatedUser.id })
  }

  return { emailNotification, user: serializeUserListItem(updatedUser as UserSummaryRecord) }
}

async function resetAdminUserPassword(profile: SerializedProfile, userId: string, password: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const trimmedPassword = password.trim()

  if (trimmedPassword.length < 6) {
    throw new AuthServiceError("Mật khẩu mới phải có ít nhất 6 ký tự.", 400)
  }

  const user = await db.user.findUnique({
    where: {
      id: userId,
    },
  })

  if (!user) {
    throw new AuthServiceError("Không tìm thấy người dùng.", 404)
  }

  if (!user.supabaseAuthUserId || !supabaseAdmin) {
    throw new AuthServiceError("Không thể reset mật khẩu thủ công vì Supabase admin chưa được cấu hình.", 500)
  }

  const { error } = await supabaseAdmin.auth.admin.updateUserById(user.supabaseAuthUserId, {
    password: trimmedPassword,
  })

  if (error) {
    throw new AuthServiceError(error.message, 400)
  }

  await logAdminAudit(db, profile.id, {
    action: "user.password_reset",
    entityId: user.id,
    entityLabel: user.email,
    entityType: "user",
  })

  return {
    success: true,
    userId: user.id,
  }
}

async function listAdminCoachRequests(
  profile: SerializedProfile,
  options?: {
    search?: string
    status?: CoachRequestStatus | "all"
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const requests = await db.coachRequest.findMany({
    include: {
      coach: true,
      trainee: true,
    },
    orderBy: {
      createdAt: "desc",
    },
    where: options?.status && options.status !== "all" ? { status: options.status } : undefined,
  })

  const search = normalizeSearch(options?.search)

  return requests
    .filter((request) =>
      matchesSearch(
        [request.coach.name, request.coach.email, request.trainee.name, request.trainee.email],
        search,
      ),
    )
    .map((request) => serializeCoachRequest(request as CoachRequestRecord))
}

async function updateAdminCoachRequest(
  profile: SerializedProfile,
  requestId: string,
  status: CoachRequestStatus,
) {
  assertAdmin(profile)
  const db = ensurePrisma()

  if (status === CoachRequestStatus.pending) {
    throw new AuthServiceError("Trạng thái coach request không hợp lệ.", 400)
  }

  const existingRequest = await db.coachRequest.findUnique({
    include: {
      coach: true,
      trainee: true,
    },
    where: {
      id: requestId,
    },
  })

  if (!existingRequest) {
    throw new AuthServiceError("Không tìm thấy coach request.", 404)
  }

  if (existingRequest.status !== CoachRequestStatus.pending) {
    throw new AuthServiceError("Coach request này đã được xử lý trước đó.", 400)
  }

  const updatedRequest = await db.$transaction(async (transaction) => {
    const request = await transaction.coachRequest.update({
      data: {
        status,
      },
      include: {
        coach: true,
        trainee: true,
      },
      where: {
        id: existingRequest.id,
      },
    })

    if (status === CoachRequestStatus.approved) {
      if (!request.trainee.coachId) await endNutritionTargets(transaction, [request.traineeId])
      await transaction.user.update({
        data: {
          coachId: request.coachId,
        },
        where: {
          id: request.traineeId,
        },
      })

      await transaction.coachRequest.updateMany({
        data: {
          status: CoachRequestStatus.rejected,
        },
        where: {
          coachId: {
            not: request.coachId,
          },
          traineeId: request.traineeId,
          status: {
            in: [CoachRequestStatus.pending, CoachRequestStatus.approved],
          },
        },
      })
    }

    await logAdminAudit(transaction, profile.id, {
      action: status === CoachRequestStatus.approved ? "coach_request.approved" : "coach_request.rejected",
      entityId: request.id,
      entityLabel: `${request.trainee.email} -> ${request.coach.email}`,
      entityType: "coach_request",
      metadata: {
        coachId: request.coachId,
        traineeId: request.traineeId,
      },
    })

    return request
  })

  return serializeCoachRequest(updatedRequest as CoachRequestRecord)
}

async function deleteAdminCoachRequest(profile: SerializedProfile, requestId: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const existingRequest = await db.coachRequest.findUnique({
    include: {
      coach: true,
      trainee: true,
    },
    where: {
      id: requestId,
    },
  })

  if (!existingRequest) {
    throw new AuthServiceError("Không tìm thấy coach request.", 404)
  }

  if (existingRequest.status === CoachRequestStatus.approved && existingRequest.trainee.coachId === existingRequest.coachId) {
    throw new AuthServiceError("Coach request đã được duyệt và đang là kết nối hiện tại. Hãy gỡ connection trước.", 400)
  }

  await db.$transaction(async (transaction) => {
    await transaction.coachRequest.delete({
      where: {
        id: existingRequest.id,
      },
    })

    await logAdminAudit(transaction, profile.id, {
      action: "coach_request.deleted",
      entityId: existingRequest.id,
      entityLabel: `${existingRequest.trainee.email} -> ${existingRequest.coach.email}`,
      entityType: "coach_request",
    })
  })

  return {
    deleted: true,
    id: existingRequest.id,
  }
}

async function listAdminConnections(profile: SerializedProfile, options?: { search?: string }) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const [trainees, coaches] = await Promise.all([
    db.user.findMany({
      include: {
        coach: true,
      },
      orderBy: {
        createdAt: "desc",
      },
      where: {
        role: UserRole.trainee,
      },
    }),
    db.user.findMany({
      orderBy: {
        createdAt: "desc",
      },
      where: {
        isActive: true,
        role: UserRole.coach,
      },
    }),
  ])

  const search = normalizeSearch(options?.search)
  const connectedTrainees = trainees.filter((trainee) => trainee.coach)

  return {
    coaches: coaches.map((coach) => serializeMiniUser(coach)),
    connections: connectedTrainees
      .filter((trainee) => matchesSearch([trainee.name, trainee.email, trainee.coach?.name, trainee.coach?.email], search))
      .map((trainee) => ({
        coach: serializeMiniUser(trainee.coach as User),
        trainee: serializeMiniUser(trainee),
      })),
    unassignedTrainees: trainees
      .filter((trainee) => !trainee.coachId && trainee.isActive)
      .map((trainee) => serializeMiniUser(trainee)),
  }
}

async function assignAdminCoachToTrainee(
  profile: SerializedProfile,
  input: {
    coachId: string
    traineeId: string
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const [coach, trainee] = await Promise.all([
    db.user.findUnique({
      where: {
        id: input.coachId,
      },
    }),
    db.user.findUnique({
      where: {
        id: input.traineeId,
      },
    }),
  ])

  if (!coach || coach.role !== UserRole.coach) {
    throw new AuthServiceError("Coach được chọn không hợp lệ.", 400)
  }

  if (!trainee || trainee.role !== UserRole.trainee) {
    throw new AuthServiceError("Trainee được chọn không hợp lệ.", 400)
  }

  if (!coach.isActive || !trainee.isActive) {
    throw new AuthServiceError("Chỉ có thể tạo kết nối giữa các tài khoản đang hoạt động.", 400)
  }

  await db.$transaction(async (transaction) => {
    if (!trainee.coachId) await endNutritionTargets(transaction, [trainee.id])
    await transaction.user.update({
      data: {
        coachId: coach.id,
      },
      where: {
        id: trainee.id,
      },
    })

    await transaction.coachRequest.upsert({
      create: {
        coachId: coach.id,
        status: CoachRequestStatus.approved,
        traineeId: trainee.id,
      },
      update: {
        status: CoachRequestStatus.approved,
      },
      where: {
        traineeId_coachId: {
          coachId: coach.id,
          traineeId: trainee.id,
        },
      },
    })

    await transaction.coachRequest.updateMany({
      data: {
        status: CoachRequestStatus.rejected,
      },
      where: {
        coachId: {
          not: coach.id,
        },
        traineeId: trainee.id,
        status: {
          in: [CoachRequestStatus.pending, CoachRequestStatus.approved],
        },
      },
    })

    await logAdminAudit(transaction, profile.id, {
      action: "connection.assigned",
      entityId: trainee.id,
      entityLabel: trainee.email,
      entityType: "connection",
      metadata: {
        coachId: coach.id,
        coachName: coach.name,
        traineeId: trainee.id,
        traineeName: trainee.name,
      },
    })
  })

  return {
    coach: serializeMiniUser(coach),
    trainee: serializeMiniUser(trainee),
  }
}

async function removeAdminCoachFromTrainee(profile: SerializedProfile, traineeId: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const trainee = await db.user.findUnique({
    include: {
      coach: true,
    },
    where: {
      id: traineeId,
    },
  })

  if (!trainee || trainee.role !== UserRole.trainee) {
    throw new AuthServiceError("Không tìm thấy trainee.", 404)
  }

  if (!trainee.coachId || !trainee.coach) {
    throw new AuthServiceError("Trainee này hiện chưa được gán coach.", 400)
  }

  const currentCoach = trainee.coach

  await db.$transaction(async (transaction) => {
    await endNutritionTargets(transaction, [trainee.id])
    await transaction.user.update({
      data: {
        coachId: null,
      },
      where: {
        id: trainee.id,
      },
    })

    await transaction.coachRequest.updateMany({
      data: {
        status: CoachRequestStatus.rejected,
      },
      where: {
        coachId: trainee.coachId as string,
        status: CoachRequestStatus.approved,
        traineeId: trainee.id,
      },
    })

    await logAdminAudit(transaction, profile.id, {
      action: "connection.removed",
      entityId: trainee.id,
      entityLabel: trainee.email,
      entityType: "connection",
      metadata: {
        coachId: trainee.coachId,
        coachName: currentCoach.name,
        traineeId: trainee.id,
        traineeName: trainee.name,
      },
    })
  })

  return {
    removed: true,
    traineeId: trainee.id,
  }
}

async function listAdminPrograms(profile: SerializedProfile, options?: { search?: string }) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const programs = await db.program.findMany({
    include: {
      _count: {
        select: {
          assignments: true,
          workouts: true,
        },
      },
      createdBy: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  })

  const search = normalizeSearch(options?.search)

  return programs
    .filter((program) =>
      matchesSearch([program.name, program.description, program.createdBy.name, program.createdBy.email], search),
    )
    .map((program) => serializeProgramSummary(program as ProgramSummaryRecord))
}

/**
 * Publishes a program as a starter template, or takes it back. The program's
 * own difficulty decides which level it is listed under for trainees.
 *
 * Unpublishing only hides it from the picker: trainees who already adopted it
 * train on their own clone, which this does not touch.
 */
async function setAdminProgramTemplate(profile: SerializedProfile, programId: string, isTemplate: boolean) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const program = await db.program.findUnique({
    include: {
      _count: { select: { workouts: true } },
      createdBy: true,
    },
    where: { id: programId },
  })

  if (!program) {
    throw new NotFoundError("Không tìm thấy chương trình.")
  }

  if (isTemplate) {
    if (program.templateSourceId) {
      throw new ConflictError("Đây là bản sao trainee tạo từ template, không thể đăng làm template.")
    }

    if (program.archivedAt) {
      throw new ConflictError("Chương trình đã lưu trữ, hãy khôi phục trước khi đăng làm template.")
    }

    if (program._count.workouts === 0) {
      throw new ConflictError("Chương trình chưa có buổi tập nào, chưa thể đăng làm template.")
    }
  }

  await db.$transaction(async (transaction) => {
    await transaction.program.update({
      data: { isTemplate },
      where: { id: program.id },
    })

    await logAdminAudit(transaction, profile.id, {
      action: isTemplate ? "program.template_published" : "program.template_unpublished",
      entityId: program.id,
      entityLabel: program.name,
      entityType: "program",
      metadata: {
        createdById: program.createdById,
        createdByName: program.createdBy.name,
        difficulty: program.difficulty,
      },
    })
  })

  return { id: program.id, isTemplate }
}

async function deleteAdminProgram(profile: SerializedProfile, programId: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const program = await db.program.findUnique({
    include: {
      createdBy: true,
    },
    where: {
      id: programId,
    },
  })

  if (!program) {
    throw new AuthServiceError("Không tìm thấy chương trình.", 404)
  }

  await db.$transaction(async (transaction) => {
    await transaction.program.delete({
      where: {
        id: program.id,
      },
    })

    await logAdminAudit(transaction, profile.id, {
      action: "program.deleted",
      entityId: program.id,
      entityLabel: program.name,
      entityType: "program",
      metadata: {
        createdById: program.createdById,
        createdByName: program.createdBy.name,
      },
    })
  })

  return {
    deleted: true,
    id: program.id,
  }
}

async function listAdminExercises(
  profile: SerializedProfile,
  options?: {
    activityType?: ExerciseActivityTypeValue
    equipment?: string
    muscle?: MuscleSlugValue
    muscleGroup?: string
    profileStatus?: "approved" | "pending"
    search?: string
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const exercises = await db.variation.findMany({
    include: ADMIN_VARIATION_INCLUDE,
    orderBy: [{ exercise: { muscleGroup: "asc" } }, { exercise: { name: "asc" } }, { createdAt: "asc" }],
  })

  const search = normalizeSearch(options?.search)
  const equipment = options?.equipment?.trim().toLowerCase()
  const muscle = options?.muscle
  const undoable = undoableTransfers(await findMetadataAuditEntries(db))

  return exercises
    .filter((exercise) => {
      const matchesText = matchesSearch([exercise.exercise.name, exercise.exercise.muscleGroup, exercise.equipment], search)
      const matchesActivity = !options?.activityType || exercise.activityType === options.activityType
      const matchesEquipment = !equipment || (exercise.equipment ?? "").toLowerCase() === equipment
      const matchesStatus = !options?.profileStatus || exercise.muscleProfileStatus === options.profileStatus
      const matchesGroup =
        !options?.muscleGroup || exercise.exercise.muscleGroup.toLowerCase() === options.muscleGroup.toLowerCase()
      const matchesMuscle =
        !muscle ||
        (exercise.muscleProfileStatus === "approved"
          ? exercise.muscleTargets.some((target) => target.muscleSlug === muscle)
          : legacyMuscleGroupsForSlug(muscle).includes(exercise.exercise.muscleGroup.trim().toLowerCase()))
      return matchesText && matchesActivity && matchesEquipment && matchesStatus && matchesGroup && matchesMuscle
    })
    .map((exercise) => ({
      ...serializeExerciseSummary(exercise as ExerciseSummaryRecord),
      undoableMetadataTransferId: undoable.get(exercise.id) ?? null,
    }))
}

/** What admins add is library data: shared from the start. */
function adminSharedExercise(adminId: string) {
  return { shareReviewedAt: new Date(), shareReviewedById: adminId, shareStatus: ExerciseShareStatus.shared }
}

async function createAdminExercise(
  profile: SerializedProfile,
  input: {
    equipment?: string
    movementPattern?: MovementPatternValue | null
    muscleGroup: string
    muscleProfile: MuscleProfileInput
    name: string
    variationName?: string
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const name = sanitizeText(input.name)
  const muscleGroup = sanitizeText(input.muscleGroup)
  const equipment = sanitizeText(input.equipment)
  const variationName = sanitizeText(input.variationName) || "Default"

  if (!name || !muscleGroup || muscleGroup.toLowerCase() === "full body") {
    throw new AuthServiceError("Tên bài tập/nhóm cơ không hợp lệ; Full Body chỉ là nhãn suy ra từ muscle targets.", 400)
  }

  let exercise

  try {
    // Create the exercise + its default variation and return the variation
    // (with the relations serializeExerciseSummary needs) in a single round
    // trip — avoids a second variation.findFirst over the network.
    exercise = await db.exercise.create({
      data: {
        createdById: profile.id,
        movementPattern: input.movementPattern ?? null,
        muscleGroup,
        name,
        ...adminSharedExercise(profile.id),
        variations: {
          create: {
            equipment,
            isDefault: variationName === "Default",
            name: variationName,
            sortOrder: 0,
            ...buildApprovedMuscleProfileData(input.muscleProfile, profile.id),
          },
        },
      },
      include: {
        variations: {
          include: {
            _count: {
              select: {
                workoutExercises: true,
              },
            },
            exercise: {
              include: {
                createdBy: true,
              },
            },
            muscleTargets: true,
          },
        },
      },
    })
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AuthServiceError("Variation này đã tồn tại trong bài tập hiện tại.", 400)
    }
    throw error
  }

  const variation = exercise.variations[0]

  if (!variation) {
    throw new AuthServiceError("Không thể tạo bài tập.", 500)
  }

  // Fire-and-forget: audit logging already swallows its own errors and must
  // not add latency to the response the admin is waiting on.
  void logAdminAudit(db, profile.id, {
    action: "exercise.created",
    entityId: variation.id,
    entityLabel: exercise.name,
    entityType: "exercise",
  })

  return serializeExerciseSummary(variation as ExerciseSummaryRecord)
}

async function importAdminExercises(
  profile: SerializedProfile,
  rows: ExerciseImportRowInput[],
  options?: {
    createdById?: string
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()

  const sanitizedRows = normalizeExerciseImportRows(rows)

  function buildExerciseSignature(row: { exerciseName?: string | null; muscleGroup?: string | null }) {
    return `${row.exerciseName?.trim().toLowerCase() ?? ""}::${row.muscleGroup?.trim().toLowerCase() ?? ""}`
  }

  function buildVariationSignature(row: {
    exerciseName?: string | null
    muscleGroup?: string | null
    variationName?: string | null
  }) {
    return `${buildExerciseSignature(row)}::${row.variationName?.trim().toLowerCase() ?? ""}`
  }

  // --- Phase 1: Deduplicate within the file ---
  const duplicateRowsInFile: Array<{
    exerciseName: string
    equipment?: string
    isDefault?: boolean
    muscleGroup: string
    reason: "duplicate_in_file"
    rowNumber: number
    sortOrder?: number
    variationName: string
  }> = []
  const uniqueRows: Array<{
    exerciseName: string
    equipment?: string
    isDefault: boolean
    muscleGroup: string
    muscleProfile: MuscleProfileInput
    rowNumber: number
    sortOrder?: number
    variationName: string
  }> = []
  const seenSignatures = new Set<string>()

  sanitizedRows.forEach((row) => {
    const signature = buildVariationSignature(row)

    if (seenSignatures.has(signature)) {
      duplicateRowsInFile.push({
        exerciseName: row.exerciseName as string,
        equipment: row.equipment,
        isDefault: row.isDefault,
        muscleGroup: row.muscleGroup as string,
        reason: "duplicate_in_file",
        rowNumber: row.rowNumber,
        sortOrder: row.sortOrder,
        variationName: row.variationName as string,
      })
      return
    }

    seenSignatures.add(signature)
    uniqueRows.push({
      exerciseName: row.exerciseName as string,
      equipment: row.equipment,
      isDefault: row.isDefault,
      muscleGroup: row.muscleGroup as string,
      muscleProfile: row.muscleProfile as MuscleProfileInput,
      rowNumber: row.rowNumber,
      sortOrder: row.sortOrder,
      variationName: row.variationName as string,
    })
  })

  // --- Phase 2: Deduplicate against existing DB records ---
  // Only the shared library counts: a coach's private copy must neither swallow
  // an admin's row nor receive variations everyone else could not see.
  const existingVariations = await db.variation.findMany({
    where: { exercise: LIBRARY_EXERCISE_WHERE },
    select: {
      exercise: {
        select: {
          muscleGroup: true,
          name: true,
        },
      },
      name: true,
    },
  })

  const existingSignatures = new Set(
    existingVariations.map((variation) =>
      buildVariationSignature({
        exerciseName: variation.exercise.name,
        muscleGroup: variation.exercise.muscleGroup,
        variationName: variation.name,
      }),
    ),
  )

  const rowsToCreate: Array<{
    createdById: string
    exerciseName: string
    equipment?: string
    isDefault: boolean
    muscleGroup: string
    muscleProfile: MuscleProfileInput
    rowNumber: number
    sortOrder?: number
    variationName: string
  }> = []
  const duplicateRowsExisting: Array<{
    exerciseName: string
    equipment?: string
    isDefault?: boolean
    muscleGroup: string
    reason: "already_exists"
    rowNumber: number
    sortOrder?: number
    variationName: string
  }> = []

  uniqueRows.forEach((row) => {
    const signature = buildVariationSignature(row)

    if (existingSignatures.has(signature)) {
      duplicateRowsExisting.push({
        exerciseName: row.exerciseName,
        equipment: row.equipment,
        isDefault: row.isDefault,
        muscleGroup: row.muscleGroup,
        reason: "already_exists",
        rowNumber: row.rowNumber,
        sortOrder: row.sortOrder,
        variationName: row.variationName,
      })
      return
    }

    rowsToCreate.push({
      createdById: options?.createdById ?? profile.id,
      exerciseName: row.exerciseName,
      equipment: row.equipment,
      isDefault: row.isDefault,
      muscleGroup: row.muscleGroup,
      muscleProfile: row.muscleProfile,
      rowNumber: row.rowNumber,
      sortOrder: row.sortOrder,
      variationName: row.variationName,
    })
    existingSignatures.add(signature)
  })

  // --- Phase 3: Batch create inside a single transaction ---
  let createdCount = 0

  if (rowsToCreate.length > 0) {
    createdCount = await db.$transaction(async (tx) => {
      // 3a. Build map of existing exercises
      const allExercises = await tx.exercise.findMany({
        where: LIBRARY_EXERCISE_WHERE,
        select: {
          id: true,
          muscleGroup: true,
          name: true,
          variations: {
            select: {
              id: true,
              isDefault: true,
              name: true,
            },
            orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
          },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })

      const existingExerciseMap = new Map<string, ExerciseWithVariationsRecord>()
      allExercises.forEach((exercise) => {
        const signature = buildExerciseSignature({
          exerciseName: exercise.name,
          muscleGroup: exercise.muscleGroup,
        })
        if (!existingExerciseMap.has(signature)) {
          existingExerciseMap.set(signature, exercise)
        }
      })

      // 3b. Group rows by exercise
      const rowsByExercise = rowsToCreate.reduce<Map<string, typeof rowsToCreate>>((result, row) => {
        const signature = buildExerciseSignature({
          exerciseName: row.exerciseName,
          muscleGroup: row.muscleGroup,
        })
        const group = result.get(signature) ?? []
        group.push(row)
        result.set(signature, group)
        return result
      }, new Map())

      // 3c. Create missing parent exercises
      const missingExerciseRows: Prisma.ExerciseCreateManyInput[] = []

      for (const [exerciseSignature, exerciseRows] of rowsByExercise.entries()) {
        if (!existingExerciseMap.has(exerciseSignature)) {
          const exerciseId = randomUUID()
          const exerciseName = exerciseRows[0]?.exerciseName ?? ""
          const muscleGroup = exerciseRows[0]?.muscleGroup ?? ""

          missingExerciseRows.push({
            createdById: exerciseRows[0]?.createdById,
            id: exerciseId,
            muscleGroup,
            name: exerciseName,
            ...adminSharedExercise(profile.id),
          })

          existingExerciseMap.set(exerciseSignature, {
            id: exerciseId,
            muscleGroup,
            name: exerciseName,
            variations: [],
          })
        }
      }

      if (missingExerciseRows.length > 0) {
        await tx.exercise.createMany({
          data: missingExerciseRows,
        })
      }

      // 3d. Create variations — batch non-default, individual for default
      let count = 0
      const bulkNonDefaultData: Array<{
        data: Prisma.VariationCreateManyInput
        muscleProfile: MuscleProfileInput
      }> = []

      for (const [exerciseSignature, exerciseRows] of rowsByExercise.entries()) {
        const exercise = existingExerciseMap.get(exerciseSignature)!
        const explicitDefaultIndex = exerciseRows.findIndex(
          (row) => row.isDefault || row.variationName.trim().toLowerCase() === "default",
        )
        let hasExistingDefault = exercise.variations.some((v) => v.isDefault)
        const variationSignatures = new Set(
          exercise.variations.map((v) => v.name.trim().toLowerCase()),
        )

        for (const [index, row] of exerciseRows.entries()) {
          const variationSignature = row.variationName.trim().toLowerCase()

          if (variationSignatures.has(variationSignature)) {
            duplicateRowsExisting.push({
              exerciseName: row.exerciseName,
              equipment: row.equipment,
              isDefault: row.isDefault,
              muscleGroup: row.muscleGroup,
              reason: "already_exists",
              rowNumber: row.rowNumber,
              sortOrder: row.sortOrder,
              variationName: row.variationName,
            })
            continue
          }

          const shouldBeDefault =
            explicitDefaultIndex >= 0 ? index === explicitDefaultIndex : !hasExistingDefault && index === 0

          if (shouldBeDefault) {
            // Default variations need individual create + updateMany to unset old defaults
            try {
              const createdVariation = await tx.variation.create({
                data: {
                  equipment: row.equipment ?? null,
                  exerciseId: exercise.id,
                  isDefault: true,
                  name: row.variationName,
                  sortOrder: row.sortOrder ?? index,
                  ...buildApprovedMuscleProfileData(row.muscleProfile, profile.id),
                },
                select: { id: true },
              })

              await tx.variation.updateMany({
                data: { isDefault: false },
                where: {
                  exerciseId: exercise.id,
                  id: { not: createdVariation.id },
                },
              })

              variationSignatures.add(variationSignature)
              count += 1
              hasExistingDefault = true
            } catch (error) {
              if (isUniqueConstraintError(error)) {
                duplicateRowsExisting.push({
                  exerciseName: row.exerciseName,
                  equipment: row.equipment,
                  isDefault: row.isDefault,
                  muscleGroup: row.muscleGroup,
                  reason: "already_exists",
                  rowNumber: row.rowNumber,
                  sortOrder: row.sortOrder,
                  variationName: row.variationName,
                })
                continue
              }
              throw error
            }
          } else {
            // Non-default: accumulate for batch createMany
            bulkNonDefaultData.push({
              data: {
                activityType: row.muscleProfile.activityType,
                equipment: row.equipment ?? null,
                exerciseId: exercise.id,
                isDefault: false,
                muscleProfileReviewedAt: new Date(),
                muscleProfileReviewedById: profile.id,
                muscleProfileSource: "manual",
                muscleProfileStatus: "approved",
                name: row.variationName,
                sortOrder: row.sortOrder ?? index,
              },
              muscleProfile: row.muscleProfile,
            })
            variationSignatures.add(variationSignature)
          }
        }
      }

      // 3e. Batch insert all non-default variations at once
      if (bulkNonDefaultData.length > 0) {
        const createdVariations = await tx.variation.createManyAndReturn({
          data: bulkNonDefaultData.map((entry) => entry.data),
          skipDuplicates: true,
          select: { exerciseId: true, id: true, name: true },
        })

        const profileByVariationKey = new Map(
          bulkNonDefaultData.map((entry) => [
            `${entry.data.exerciseId}::${entry.data.name.trim().toLowerCase()}`,
            entry.muscleProfile,
          ]),
        )
        const targetRows = createdVariations.flatMap((variation) => {
          const muscleProfile = profileByVariationKey.get(
            `${variation.exerciseId}::${variation.name.trim().toLowerCase()}`,
          )
          return muscleProfile
            ? buildMuscleTargetRows(muscleProfile).map((target) => ({ ...target, variationId: variation.id }))
            : []
        })

        if (targetRows.length > 0) {
          await tx.variationMuscleTarget.createMany({ data: targetRows, skipDuplicates: true })
        }

        count += createdVariations.length
      }

      return count
    }, {
      timeout: 120_000, // 2 minute timeout for the transaction
    })
  }

  await logAdminAudit(db, profile.id, {
    action: "exercise.imported",
    entityLabel: `Imported ${createdCount} exercises`,
    entityType: "exercise",
    metadata: {
      createdCount,
      duplicateInFileCount: duplicateRowsInFile.length,
      existingDuplicateCount: duplicateRowsExisting.length,
      totalRows: rows.length,
    },
  })

  return {
    createdCount,
    skippedCount: duplicateRowsInFile.length + duplicateRowsExisting.length,
    skippedRows: [...duplicateRowsInFile, ...duplicateRowsExisting].slice(0, 20),
    totalRows: rows.length,
  }
}

async function listAdminExerciseImportRequests(
  profile: SerializedProfile,
  options?: {
    status?: ExerciseImportRequestStatus
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()

  const requests = await db.exerciseImportRequest.findMany({
    include: {
      reviewedBy: true,
      submittedBy: true,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 50,
    where: {
      status: options?.status,
    },
  })

  return requests.map((request) => serializeExerciseImportRequest(request as ExerciseImportRequestRecord))
}

async function reviewExerciseImportRequest(
  profile: SerializedProfile,
  requestId: string,
  input: {
    reviewNote?: string
    status: "approved" | "rejected"
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()

  const request = await db.exerciseImportRequest.findUnique({
    include: {
      reviewedBy: true,
      submittedBy: true,
    },
    where: {
      id: requestId,
    },
  })

  if (!request) {
    throw new AuthServiceError("Không tìm thấy yêu cầu import bài tập.", 404)
  }

  if (request.status !== ExerciseImportRequestStatus.pending) {
    throw new AuthServiceError("Yêu cầu import này đã được xử lý.", 400)
  }

  let result: Awaited<ReturnType<typeof importAdminExercises>> | undefined

  if (input.status === "approved") {
    const rows = Array.isArray(request.rows)
      ? request.rows.flatMap((row) => {
          const parsedRow = serializeExerciseImportRow(row)
          return parsedRow ? [parsedRow] : []
        })
      : []

    result = await importAdminExercises(profile, rows, {
      createdById: request.submittedById,
    })
  }

  const updatedRequest = await db.exerciseImportRequest.update({
    data: {
      result: result ? (result as Prisma.InputJsonValue) : undefined,
      reviewedAt: new Date(),
      reviewedById: profile.id,
      reviewNote: sanitizeText(input.reviewNote) ?? null,
      status:
        input.status === "approved"
          ? ExerciseImportRequestStatus.approved
          : ExerciseImportRequestStatus.rejected,
    },
    include: {
      reviewedBy: true,
      submittedBy: true,
    },
    where: {
      id: request.id,
    },
  })

  await logAdminAudit(db, profile.id, {
    action: input.status === "approved" ? "exercise.import_request.approved" : "exercise.import_request.rejected",
    entityId: request.id,
    entityLabel: request.fileName ?? `${request.rowCount} exercise rows`,
    entityType: "exercise_import_request",
    metadata: {
      createdCount: result?.createdCount,
      skippedCount: result?.skippedCount,
      submittedById: request.submittedById,
    },
  })

  return {
    request: serializeExerciseImportRequest(updatedRequest as ExerciseImportRequestRecord),
    result,
  }
}

async function updateAdminExerciseInternal(
  profile: SerializedProfile,
  exerciseId: string,
  input: {
    equipment?: string
    /** Undefined keeps the stored pattern. */
    movementPattern?: MovementPatternValue | null
    muscleGroup: string
    muscleProfile: MuscleProfileInput
    name: string
    variationName?: string
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const name = sanitizeText(input.name)
  const muscleGroup = sanitizeText(input.muscleGroup)
  const equipment = sanitizeText(input.equipment)
  const variationName = sanitizeText(input.variationName) || "Default"

  if (!name || !muscleGroup || muscleGroup.toLowerCase() === "full body") {
    throw new AuthServiceError("Tên bài tập/nhóm cơ không hợp lệ; Full Body chỉ là nhãn suy ra từ muscle targets.", 400)
  }

  const existingExercise = await db.variation.findUnique({
    include: ADMIN_VARIATION_INCLUDE,
    where: {
      id: exerciseId,
    },
  })

  if (!existingExercise) {
    throw new AuthServiceError("Không tìm thấy bài tập.", 404)
  }

  const media = await snapshotExerciseMedia(db, [existingExercise.id])

  let exercise

  try {
    exercise = await db.$transaction(async (transaction) => {
      await transaction.exercise.update({
        data: {
          movementPattern: input.movementPattern,
          muscleGroup,
          name,
        },
        where: {
          id: existingExercise.exerciseId,
        },
      })

      await transaction.variationMuscleTarget.deleteMany({
        where: { variationId: existingExercise.id },
      })

      const updatedVariation = await transaction.variation.update({
        data: {
          equipment,
          isDefault: variationName === "Default",
          name: variationName,
          activityType: input.muscleProfile.activityType,
          muscleProfileRationale: null,
          muscleProfileReviewedAt: new Date(),
          muscleProfileReviewedById: profile.id,
          muscleProfileSource: "manual",
          muscleProfileStatus: "approved",
        },
        include: ADMIN_VARIATION_INCLUDE,
        where: {
          id: existingExercise.id,
        },
      })

      const muscleTargets = buildMuscleTargetRows(input.muscleProfile)
      if (muscleTargets.length > 0) {
        await transaction.variationMuscleTarget.createMany({
          data: muscleTargets.map((target) => ({ ...target, variationId: existingExercise.id })),
        })
      }

      return transaction.variation.findUniqueOrThrow({
        include: ADMIN_VARIATION_INCLUDE,
        where: { id: updatedVariation.id },
      })
    })
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AuthServiceError("Variation này đã tồn tại trong bài tập hiện tại.", 400)
    }
    throw error
  }

  await logAdminAudit(db, profile.id, {
    action: "exercise.updated",
    entityId: exercise.id,
    entityLabel: exercise.exercise.name,
    entityType: "exercise",
    metadata: {
      previousEquipment: existingExercise.equipment,
      previousMuscleGroup: existingExercise.exercise.muscleGroup,
      previousName: existingExercise.exercise.name,
      previousVariationName: existingExercise.name,
    },
  })

  await cleanupUnreferencedExerciseMedia(db, media)
  return serializeExerciseSummary(exercise as ExerciseSummaryRecord)
}

async function findAdminExerciseVariation(db: DbClient, variationId: string) {
  const variation = await db.variation.findUnique({
    include: ADMIN_VARIATION_INCLUDE,
    where: { id: variationId },
  })
  if (!variation) throw new NotFoundError("Không tìm thấy bài tập.")
  return variation
}

function toMetadataObject(metadata: Prisma.JsonValue | null): Prisma.JsonObject {
  return metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {}
}

async function createAdminExerciseMediaUpload(
  profile: SerializedProfile,
  variationId: string,
  input: { contentType: string; kind: ExerciseMediaKind; size: number },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const fileError = exerciseMediaFileError(input.kind, input.contentType, input.size)
  if (fileError) throw new ValidationError(fileError)

  await findAdminExerciseVariation(db, variationId)

  return createStorageUploadGrant({
    contentType: input.contentType,
    kind: input.kind,
    path: createExerciseMediaObjectPath(variationId, input.kind, input.contentType),
  })
}

type StorageUploadedExerciseMedia = {
  contentType: string
  path: string
}

/**
 * The client only names the object it uploaded to; everything else is read back
 * from storage, so a tampered payload cannot point a variation at another file or
 * claim a type the object does not have.
 */
async function verifyStorageUploadedExerciseMedia(
  variationId: string,
  kind: ExerciseMediaKind,
  upload: StorageUploadedExerciseMedia | undefined,
): Promise<UploadedExerciseMediaFile | undefined> {
  if (!upload) return undefined
  if (!isAdminExerciseMediaObjectPath(variationId, kind, upload.path)) {
    throw new ValidationError("Đường dẫn media không hợp lệ.")
  }

  const info = await readStorageObjectInfo(EXERCISE_MEDIA_BUCKET, upload.path)
  if (!info) throw new ValidationError("Không tìm thấy file đã tải lên.")

  const fileError = exerciseMediaFileError(kind, info.contentType, info.size)
  if (fileError) throw new ValidationError(fileError)

  return {
    bucket: EXERCISE_MEDIA_BUCKET,
    contentType: info.contentType,
    path: upload.path,
    secureUrl: storagePublicUrl(EXERCISE_MEDIA_BUCKET, upload.path, env.supabaseUrl ?? ""),
  }
}

async function saveAdminExerciseMediaInternal(
  profile: SerializedProfile,
  variationId: string,
  input: {
    animationUpload?: StorageUploadedExerciseMedia
    thumbnailUpload?: StorageUploadedExerciseMedia
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  if (!input.thumbnailUpload && !input.animationUpload) {
    throw new ValidationError("Chọn ít nhất một file media.")
  }

  const existing = await findAdminExerciseVariation(db, variationId)
  const thumbnail = await verifyStorageUploadedExerciseMedia(variationId, "thumbnail", input.thumbnailUpload)
  const animation = await verifyStorageUploadedExerciseMedia(variationId, "animation", input.animationUpload)
  const previousCustom = readCustomExerciseMedia(existing.metadata)

  const nextMedia = buildCustomExerciseMedia({
    animation,
    current: serializeExerciseMedia(existing.metadata),
    previousCustom,
    thumbnail,
    updatedAt: new Date(),
    updatedById: profile.id,
  })
  if (!nextMedia) {
    throw new ValidationError("Bài tập chưa có media: cần tải lên cả thumbnail và animation.")
  }

  const media = await snapshotExerciseMedia(db, [existing.id])
  const exercise = await db.variation.update({
    data: {
      metadata: { ...toMetadataObject(existing.metadata), [CUSTOM_EXERCISE_MEDIA_METADATA_KEY]: nextMedia },
    },
    include: ADMIN_VARIATION_INCLUDE,
    where: { id: existing.id },
  })
  invalidateExerciseLibrary()

  await logAdminAudit(db, profile.id, {
    action: "exercise.media_updated",
    entityId: exercise.id,
    entityLabel: exercise.exercise.name,
    entityType: "exercise",
    metadata: {
      animationPath: animation?.path ?? null,
      thumbnailPath: thumbnail?.path ?? null,
      variationName: exercise.name,
    },
  })

  await cleanupUnreferencedExerciseMedia(db, media)

  return serializeExerciseSummary(exercise)
}

async function transferAdminExerciseMetadataInternal(
  profile: SerializedProfile,
  input: { sourceVariationId: string; targetVariationId: string },
) {
  assertAdmin(profile)
  if (input.sourceVariationId === input.targetVariationId) {
    throw new ValidationError("Bài nguồn và bài đích phải khác nhau.")
  }
  const db = ensurePrisma()
  const [source, target] = await Promise.all([
    findAdminExerciseVariation(db, input.sourceVariationId),
    findAdminExerciseVariation(db, input.targetVariationId),
  ])
  if (source.metadata === null) throw new ValidationError("Bài tập nguồn chưa có metadata để chuyển.")
  const media = await snapshotExerciseMedia(db, [target.id])
  const transferId = await db.$transaction(async (tx) => {
    const updated = await tx.variation.update({
      data: { metadata: source.metadata as Prisma.InputJsonValue }, where: { id: target.id },
    })
    const audit = await logAdminAudit(tx, profile.id, {
      action: METADATA_TRANSFER_ACTION, entityId: updated.id, entityLabel: target.exercise.name, entityType: "exercise",
      metadata: {
        // The target's metadata from before the transfer, so it can be undone.
        previousMetadata: target.metadata as Prisma.JsonValue,
        sourceExerciseId: source.exerciseId, sourceExerciseName: source.exercise.name, sourceVariationId: source.id, sourceVariationName: source.name, targetHadMedia: Boolean(serializeExerciseMedia(target.metadata)), targetVariationName: target.name,
      },
    })
    return audit.id
  })
  invalidateExerciseLibrary()
  await cleanupUnreferencedExerciseMedia(db, media)
  return {
    exercise: serializeExerciseSummary(await findAdminExerciseVariation(db, target.id) as ExerciseSummaryRecord),
    transferId,
  }
}

/** Metadata-writing audit entries, for deciding which transfers can be undone. */
async function findMetadataAuditEntries(db: DbClient, variationIds?: string[]) {
  return db.adminAuditLog.findMany({
    select: { action: true, createdAt: true, entityId: true, id: true, metadata: true },
    where: {
      action: { in: [...METADATA_WRITING_ACTIONS] },
      entityType: "exercise",
      entityId: variationIds ? { in: variationIds } : { not: null },
    },
  })
}

/**
 * Puts back the target's metadata from before a transfer. Refused once anything
 * else has written that variation's metadata since, so later work is never lost.
 */
async function undoAdminExerciseMetadataTransferInternal(profile: SerializedProfile, transferId: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const transfer = await db.adminAuditLog.findUnique({ where: { id: transferId } })
  if (!transfer || transfer.action !== METADATA_TRANSFER_ACTION || !transfer.entityId) {
    throw new NotFoundError("Không tìm thấy lần chuyển metadata này.")
  }
  if (!hasPreviousMetadata(transfer.metadata)) {
    throw new ValidationError("Lần chuyển này được thực hiện trước khi có lưu bản cũ, nên không hoàn tác được.")
  }
  const variationId = transfer.entityId
  if (undoableTransfers(await findMetadataAuditEntries(db, [variationId])).get(variationId) !== transfer.id) {
    throw new ConflictError("Bài tập đã được chỉnh sửa hoặc hoàn tác sau lần chuyển này, nên không thể hoàn tác nữa.")
  }

  const previous = transfer.metadata.previousMetadata
  const target = await findAdminExerciseVariation(db, variationId)
  const media = await snapshotExerciseMedia(db, [target.id])
  await db.$transaction(async (tx) => {
    await tx.variation.update({
      data: { metadata: previous === null ? Prisma.DbNull : (previous as Prisma.InputJsonValue) },
      where: { id: variationId },
    })
    await logAdminAudit(tx, profile.id, {
      action: "exercise.metadata_transfer_undone", entityId: variationId, entityLabel: target.exercise.name, entityType: "exercise",
      metadata: { targetVariationName: target.name, transferId: transfer.id },
    })
  })
  invalidateExerciseLibrary()
  await cleanupUnreferencedExerciseMedia(db, media)
  return serializeExerciseSummary(await findAdminExerciseVariation(db, variationId) as ExerciseSummaryRecord)
}

/** Drops uploaded media; the variation falls back to its synced media, if any. */
async function removeAdminExerciseMediaInternal(profile: SerializedProfile, variationId: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const existing = await findAdminExerciseVariation(db, variationId)
  const previousCustom = readCustomExerciseMedia(existing.metadata)
  if (!previousCustom) return serializeExerciseSummary(existing)

  const media = await snapshotExerciseMedia(db, [existing.id])
  const { [CUSTOM_EXERCISE_MEDIA_METADATA_KEY]: _removedMedia, ...metadata } = toMetadataObject(existing.metadata)
  const exercise = await db.variation.update({
    data: { metadata },
    include: ADMIN_VARIATION_INCLUDE,
    where: { id: existing.id },
  })
  invalidateExerciseLibrary()

  await logAdminAudit(db, profile.id, {
    action: "exercise.media_removed",
    entityId: exercise.id,
    entityLabel: exercise.exercise.name,
    entityType: "exercise",
    metadata: { variationName: exercise.name },
  })

  await cleanupUnreferencedExerciseMedia(db, media)

  return serializeExerciseSummary(exercise)
}

async function approveAdminMuscleProfiles(profile: SerializedProfile, variationIds: string[]) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const ids = [...new Set(variationIds.filter(Boolean))]
  if (!ids.length || ids.length > 500) {
    throw new AuthServiceError("Chọn từ 1 đến 500 variations để duyệt.", 400)
  }

  const variations = await db.variation.findMany({
    include: { exercise: { select: { name: true } }, muscleTargets: true },
    where: { id: { in: ids } },
  })
  const approvedIds: string[] = []
  const skippedIds: string[] = []

  for (const variation of variations) {
    const profileResult = muscleProfileInputSchema.safeParse({
      activityType: variation.activityType,
      primaryMuscles: variation.muscleTargets.filter((target) => target.role === "primary").sort((a, b) => a.position - b.position).map((target) => target.muscleSlug),
      secondaryMuscles: variation.muscleTargets.filter((target) => target.role === "secondary").sort((a, b) => a.position - b.position).map((target) => target.muscleSlug),
    })
    if (profileResult.success) approvedIds.push(variation.id)
    else skippedIds.push(variation.id)
  }
  skippedIds.push(...ids.filter((id) => !variations.some((variation) => variation.id === id)))

  await db.$transaction(async (transaction) => {
    if (approvedIds.length) {
      await transaction.variation.updateMany({
        data: {
          muscleProfileReviewedAt: new Date(),
          muscleProfileReviewedById: profile.id,
          muscleProfileStatus: "approved",
        },
        where: { id: { in: approvedIds } },
      })
    }
    await logAdminAudit(transaction, profile.id, {
      action: "exercise.muscle_profiles_bulk_approved",
      entityType: "variation",
      metadata: { approvedIds, skippedIds },
    })
  })
  invalidateExerciseLibrary()
  return { approvedCount: approvedIds.length, approvedIds, skippedCount: skippedIds.length, skippedIds }
}

async function deleteAdminExerciseInternal(profile: SerializedProfile, exerciseId: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const exercise = await db.variation.findUnique({
    include: ADMIN_VARIATION_INCLUDE,
    where: {
      id: exerciseId,
    },
  })

  if (!exercise) {
    throw new AuthServiceError("Không tìm thấy bài tập.", 404)
  }

  if (exercise._count.workoutExercises > 0) {
    throw new AuthServiceError("Bài tập này đang được sử dụng trong workout, chưa thể xoá.", 400)
  }

  const media = await snapshotExerciseMedia(db, [exercise.id])

  await db.$transaction(async (transaction) => {
    await transaction.variation.delete({
      where: {
        id: exercise.id,
      },
    })

    await transaction.exercise.deleteMany({
      where: {
        id: exercise.exerciseId,
        variations: {
          none: {},
        },
      },
    })

    await logAdminAudit(transaction, profile.id, {
      action: "exercise.deleted",
      entityId: exercise.id,
      entityLabel: exercise.exercise.name,
      entityType: "exercise",
    })
  })

  invalidateExerciseLibrary()
  await cleanupUnreferencedExerciseMedia(db, media)
  return { deleted: true, id: exercise.id }
}

async function bulkDeleteAdminExercisesInternal(profile: SerializedProfile, ids: string[]) {
  assertAdmin(profile)
  const db = ensurePrisma()

  if (!ids.length) {
    return { deletedCount: 0, deletedIds: [] as string[], skippedCount: 0 }
  }

  const variations = await db.variation.findMany({
    where: { id: { in: ids } },
    include: {
      _count: { select: { workoutExercises: true } },
      exercise: { select: { id: true, name: true } },
    },
  })

  const deletable = variations.filter((v) => v._count.workoutExercises === 0)
  const skippedCount = variations.length - deletable.length

  if (!deletable.length) {
    return { deletedCount: 0, deletedIds: [] as string[], skippedCount }
  }

  const deletableIds = deletable.map((v) => v.id)
  const exerciseIds = [...new Set(deletable.map((v) => v.exercise.id))]
  const media = await snapshotExerciseMedia(db, deletableIds)

  await db.$transaction(async (tx) => {
    await tx.variation.deleteMany({ where: { id: { in: deletableIds } } })
    await tx.exercise.deleteMany({
      where: { id: { in: exerciseIds }, variations: { none: {} } },
    })
  })

  void logAdminAudit(db, profile.id, {
    action: "exercise.bulk_deleted",
    entityId: deletableIds[0],
    entityLabel: `${deletable.length} exercises`,
    entityType: "exercise",
  })

  invalidateExerciseLibrary()
  await cleanupUnreferencedExerciseMedia(db, media)
  return { deletedCount: deletable.length, deletedIds: deletableIds, skippedCount }
}

type ExerciseSyncRowInput = {
  activityType?: string
  id?: string
  exerciseName?: string
  equipment?: string
  muscleGroup?: string
  primaryMuscles?: string[] | string
  secondaryMuscles?: string[] | string
  variationName?: string
}

type SyncFieldChange<T = string> = { from: T; to: T }

type SyncModifiedItem = {
  id: string
  exerciseName: string
  variationName: string
  changes: {
    activityType?: SyncFieldChange<ExerciseActivityTypeValue | undefined>
    exerciseName?: SyncFieldChange
    equipment?: SyncFieldChange<string | undefined>
    muscleGroup?: SyncFieldChange
    primaryMuscles?: SyncFieldChange<MuscleSlugValue[]>
    secondaryMuscles?: SyncFieldChange<MuscleSlugValue[]>
    variationName?: SyncFieldChange
  }
  usageCount: number
  hasConflict?: boolean
}

type SyncAddedItem = {
  activityType?: ExerciseActivityTypeValue
  exerciseName: string
  equipment?: string
  muscleGroup: string
  primaryMuscles?: MuscleSlugValue[]
  secondaryMuscles?: MuscleSlugValue[]
  variationName: string
}

type SyncDeletedItem = {
  id: string
  exerciseName: string
  muscleGroup: string
  variationName: string
  equipment?: string
  usageCount: number
  canDelete: boolean
}

type ExerciseSyncPreview = {
  added: SyncAddedItem[]
  modified: SyncModifiedItem[]
  deleted: SyncDeletedItem[]
  unchangedCount: number
}

function parseSyncRows(rows: ExerciseSyncRowInput[]) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AuthServiceError("File không có dữ liệu bài tập hợp lệ.", 400)
  }

  if (rows.length > 5000) {
    throw new AuthServiceError("Chỉ hỗ trợ tối đa 5000 dòng mỗi lần.", 400)
  }

  return rows
    .map((row) => {
      const exerciseName = sanitizeText(row.exerciseName)
      const muscleGroup = sanitizeText(row.muscleGroup)
      const equipment = sanitizeText(row.equipment)
      const id = typeof row.id === "string" && row.id.trim().length > 0 ? row.id.trim() : undefined
      const rawVarName = sanitizeText(row.variationName)
      const variationName = rawVarName || (id ? "" : "Default")
      const hasMuscleProfileInput = Boolean(row.activityType || parseMuscleListValue(row.primaryMuscles).length || parseMuscleListValue(row.secondaryMuscles).length)
      const muscleProfileResult = hasMuscleProfileInput
        ? muscleProfileInputSchema.safeParse({
            activityType: sanitizeText(row.activityType),
            primaryMuscles: parseMuscleListValue(row.primaryMuscles),
            secondaryMuscles: parseMuscleListValue(row.secondaryMuscles),
          })
        : undefined

      if (!exerciseName || !muscleGroup) return null
      if (muscleProfileResult && !muscleProfileResult.success) {
        throw new AuthServiceError("Muscle profile trong file sync không hợp lệ.", 400)
      }

      return { id, exerciseName, muscleGroup, variationName, equipment, muscleProfile: muscleProfileResult?.data }
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
}

function sameStringArray(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function serializeTargetsByRole(targets: ExerciseSummaryRecord["muscleTargets"], role: "primary" | "secondary") {
  return targets
    .filter((target) => target.role === role)
    .sort((a, b) => a.position - b.position)
    .map((target) => target.muscleSlug as MuscleSlugValue)
}

async function computeExerciseSyncDiff(db: PrismaClient, rows: ReturnType<typeof parseSyncRows>): Promise<ExerciseSyncPreview> {
  const allVariations = await db.variation.findMany({
    include: ADMIN_VARIATION_INCLUDE,
  })

  const dbMap = new Map<string, ExerciseSummaryRecord>()
  for (const v of allVariations) {
    dbMap.set(v.id, v)
  }

  // Build variation name lookup per exercise + exercise (name+muscleGroup) → id lookup.
  // Conflict detection treats each row's target exercise as the one matching its
  // (exercise_name, muscle_group); changing the name/group MOVES the variation to
  // that target instead of renaming the shared parent.
  const varNamesPerExercise = new Map<string, Map<string, string>>()
  const exerciseKeyToId = new Map<string, string>()
  for (const v of allVariations) {
    const map = varNamesPerExercise.get(v.exerciseId) ?? new Map()
    map.set(v.id, v.name.toLowerCase())
    varNamesPerExercise.set(v.exerciseId, map)
    exerciseKeyToId.set(`${v.exercise.name.trim().toLowerCase()}::${v.exercise.muscleGroup.trim().toLowerCase()}`, v.exerciseId)
  }

  const added: SyncAddedItem[] = []
  const modified: SyncModifiedItem[] = []
  const seenIds = new Set<string>()
  let unchangedCount = 0

  for (const row of rows) {
    if (row.id && dbMap.has(row.id)) {
      seenIds.add(row.id)
      const dbVar = dbMap.get(row.id)!
      const dbExName = dbVar.exercise.name
      const dbMg = dbVar.exercise.muscleGroup
      const dbVarName = dbVar.name
      const dbEquip = dbVar.equipment ?? undefined
      const dbActivityType = dbVar.activityType ?? undefined
      const dbPrimaryMuscles = serializeTargetsByRole(dbVar.muscleTargets, "primary")
      const dbSecondaryMuscles = serializeTargetsByRole(dbVar.muscleTargets, "secondary")

      // Empty variationName for existing rows means "keep current"
      const effectiveVarName = row.variationName || dbVarName

      const changes: SyncModifiedItem["changes"] = {}
      if (row.exerciseName !== dbExName) changes.exerciseName = { from: dbExName, to: row.exerciseName }
      if (row.muscleGroup !== dbMg) changes.muscleGroup = { from: dbMg, to: row.muscleGroup }
      if (effectiveVarName !== dbVarName) changes.variationName = { from: dbVarName, to: effectiveVarName }
      if ((row.equipment ?? undefined) !== dbEquip) changes.equipment = { from: dbEquip, to: row.equipment }
      if (row.muscleProfile) {
        if (row.muscleProfile.activityType !== dbActivityType) changes.activityType = { from: dbActivityType, to: row.muscleProfile.activityType }
        if (!sameStringArray(row.muscleProfile.primaryMuscles, dbPrimaryMuscles)) {
          changes.primaryMuscles = { from: dbPrimaryMuscles, to: row.muscleProfile.primaryMuscles }
        }
        if (!sameStringArray(row.muscleProfile.secondaryMuscles, dbSecondaryMuscles)) {
          changes.secondaryMuscles = { from: dbSecondaryMuscles, to: row.muscleProfile.secondaryMuscles }
        }
      }

      if (Object.keys(changes).length > 0) {
        // Conflict = the variation would land in a target exercise that already has
        // another variation with the same name (unique on exerciseId+name).
        let hasConflict = false
        if (changes.variationName || changes.exerciseName || changes.muscleGroup) {
          const targetExName = changes.exerciseName?.to ?? dbExName
          const targetMg = changes.muscleGroup?.to ?? dbMg
          const targetKey = `${targetExName.trim().toLowerCase()}::${targetMg.trim().toLowerCase()}`
          const targetExId = exerciseKeyToId.get(targetKey)
          // No conflict if the target exercise doesn't exist yet (will be created fresh)
          if (targetExId) {
            const nameMap = varNamesPerExercise.get(targetExId)
            if (nameMap) {
              const targetLower = effectiveVarName.toLowerCase()
              for (const [vid, vname] of nameMap) {
                if (vid !== row.id && vname === targetLower) {
                  hasConflict = true
                  break
                }
              }
            }
          }
        }

        modified.push({
          id: row.id,
          exerciseName: dbExName,
          variationName: dbVarName,
          changes,
          usageCount: dbVar._count.workoutExercises,
          hasConflict,
        })
      } else {
        unchangedCount++
      }
    } else {
      added.push({
        activityType: row.muscleProfile?.activityType,
        exerciseName: row.exerciseName,
        equipment: row.equipment,
        muscleGroup: row.muscleGroup,
        primaryMuscles: row.muscleProfile?.primaryMuscles,
        secondaryMuscles: row.muscleProfile?.secondaryMuscles,
        variationName: row.variationName,
      })
    }
  }

  const deleted: SyncDeletedItem[] = []
  for (const [id, dbVar] of dbMap) {
    if (!seenIds.has(id)) {
      const usageCount = dbVar._count.workoutExercises
      deleted.push({
        id,
        exerciseName: dbVar.exercise.name,
        muscleGroup: dbVar.exercise.muscleGroup,
        variationName: dbVar.name,
        equipment: dbVar.equipment ?? undefined,
        usageCount,
        canDelete: usageCount === 0,
      })
    }
  }

  return { added, modified, deleted, unchangedCount }
}

async function previewExerciseSync(profile: SerializedProfile, rawRows: ExerciseSyncRowInput[]) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const rows = parseSyncRows(rawRows)
  return computeExerciseSyncDiff(db, rows)
}

async function applyExerciseSyncInternal(profile: SerializedProfile, rawRows: ExerciseSyncRowInput[]) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const rows = parseSyncRows(rawRows)
  const diff = await computeExerciseSyncDiff(db, rows)
  const syncRowById = new Map(rows.filter((row) => row.id).map((row) => [row.id!, row]))
  const syncRowByAddKey = new Map(
    rows
      .filter((row) => !row.id)
      .map((row) => [`${row.exerciseName.trim().toLowerCase()}::${row.muscleGroup.trim().toLowerCase()}::${row.variationName.trim().toLowerCase()}`, row]),
  )

  const skippedDeleteCount = diff.deleted.filter((d) => !d.canDelete).length
  const actionableChanges = diff.added.length + diff.modified.length + diff.deleted.filter((d) => d.canDelete).length
  if (actionableChanges === 0) {
    return { addedCount: 0, modifiedCount: 0, deletedCount: 0, skippedModifyCount: 0, skippedDeleteCount }
  }

  // --- Read everything we need up front, then compute the full plan in memory. ---
  // Updates are dispatched as a single batched ($transaction array) call so we don't pay
  // a network round-trip (backend → Supabase) per row, which is what caused statement
  // timeouts at thousands of modifications.
  const allEx = await db.exercise.findMany({ select: { id: true, name: true, muscleGroup: true } })
  const exerciseKeyToId = new Map<string, string>()
  const exById = new Map(allEx.map((e) => [e.id, e]))
  for (const e of allEx) {
    exerciseKeyToId.set(`${e.name.trim().toLowerCase()}::${e.muscleGroup.trim().toLowerCase()}`, e.id)
  }

  const allVars = await db.variation.findMany({ select: { id: true, exerciseId: true, name: true } })
  const varNamesByExercise = new Map<string, Map<string, string>>() // exerciseId → (variationId → nameLower)
  const varCurrent = new Map<string, { exerciseId: string; name: string }>()
  for (const v of allVars) {
    const map = varNamesByExercise.get(v.exerciseId) ?? new Map<string, string>()
    map.set(v.id, v.name.toLowerCase())
    varNamesByExercise.set(v.exerciseId, map)
    varCurrent.set(v.id, { exerciseId: v.exerciseId, name: v.name })
  }

  const newExercises: Array<{ id: string; name: string; muscleGroup: string }> = []
  let skippedModifyCount = 0

  // 1. Deletes — drop from the in-memory maps too so conflict checks stay accurate.
  const deletable = diff.deleted.filter((d) => d.canDelete)
  const deleteIds = deletable.map((d) => d.id)
  for (const id of deleteIds) {
    const cur = varCurrent.get(id)
    if (cur) {
      varNamesByExercise.get(cur.exerciseId)?.delete(id)
      varCurrent.delete(id)
    }
  }

  // 2a. Equipment-only modifications → grouped updateMany (one op per distinct value).
  const equipOnlyMods = diff.modified.filter(
    (m) =>
      m.changes.equipment &&
      !m.changes.variationName &&
      !m.changes.exerciseName &&
      !m.changes.muscleGroup &&
      !m.changes.activityType &&
      !m.changes.primaryMuscles &&
      !m.changes.secondaryMuscles,
  )
  const equipGroups = new Map<string, string[]>()
  for (const mod of equipOnlyMods) {
    const val = mod.changes.equipment!.to ?? ""
    const ids = equipGroups.get(val) ?? []
    ids.push(mod.id)
    equipGroups.set(val, ids)
  }

  // 2b. Modifications that change grouping or variation name → resolve target exercise
  // (find-or-create by name+muscleGroup) and MOVE the variation there.
  const complexMods = diff.modified.filter(
    (m) =>
      m.changes.variationName ||
      m.changes.exerciseName ||
      m.changes.muscleGroup ||
      m.changes.equipment ||
      m.changes.activityType ||
      m.changes.primaryMuscles ||
      m.changes.secondaryMuscles,
  )
  const variationUpdates: Array<{ id: string; data: Record<string, unknown>; muscleProfile?: MuscleProfileInput }> = []
  for (const mod of complexMods) {
    const cur = varCurrent.get(mod.id)
    if (!cur) continue
    const curEx = exById.get(cur.exerciseId)

    const targetExName = mod.changes.exerciseName?.to ?? curEx?.name ?? mod.exerciseName
    const targetExMg = mod.changes.muscleGroup?.to ?? curEx?.muscleGroup ?? ""
    const newVariationName = mod.changes.variationName?.to ?? cur.name
    const newNameLower = newVariationName.toLowerCase()
    const targetKey = `${targetExName.trim().toLowerCase()}::${targetExMg.trim().toLowerCase()}`

    let targetExId = exerciseKeyToId.get(targetKey)
    if (!targetExId) {
      targetExId = randomUUID()
      newExercises.push({ id: targetExId, name: targetExName, muscleGroup: targetExMg })
      exerciseKeyToId.set(targetKey, targetExId)
      varNamesByExercise.set(targetExId, new Map())
    }

    // Skip if the target exercise already has a different variation with this name.
    const targetNameMap = varNamesByExercise.get(targetExId)!
    let conflict = false
    for (const [vid, vname] of targetNameMap) {
      if (vid !== mod.id && vname === newNameLower) {
        conflict = true
        break
      }
    }
    if (conflict) {
      skippedModifyCount++
      continue
    }

    const data: Record<string, unknown> = {}
    if (targetExId !== cur.exerciseId) data.exerciseId = targetExId
    if (mod.changes.variationName) {
      data.name = newVariationName
      data.isDefault = newVariationName === "Default"
    }
    if (mod.changes.equipment !== undefined) {
      data.equipment = mod.changes.equipment.to ?? null
    }
    const muscleProfile = syncRowById.get(mod.id)?.muscleProfile
    if (muscleProfile) {
      data.activityType = muscleProfile.activityType
      data.muscleProfileRationale = null
      data.muscleProfileReviewedAt = new Date()
      data.muscleProfileReviewedById = profile.id
      data.muscleProfileSource = "manual"
      data.muscleProfileStatus = "approved"
    }
    if (Object.keys(data).length > 0 || muscleProfile) {
      variationUpdates.push({ id: mod.id, data, muscleProfile })
    }

    // Move the variation between exercises in the in-memory maps.
    varNamesByExercise.get(cur.exerciseId)?.delete(mod.id)
    targetNameMap.set(mod.id, newNameLower)
    cur.exerciseId = targetExId
    cur.name = newVariationName
  }

  // 3. Additions → find-or-create parent exercise, then bulk create variations.
  const variationsToCreate = diff.added.map((add) => {
    const key = `${add.exerciseName.trim().toLowerCase()}::${add.muscleGroup.trim().toLowerCase()}`
    let exId = exerciseKeyToId.get(key)
    if (!exId) {
      exId = randomUUID()
      newExercises.push({ id: exId, name: add.exerciseName, muscleGroup: add.muscleGroup })
      exerciseKeyToId.set(key, exId)
    }
    const row = syncRowByAddKey.get(`${key}::${add.variationName.trim().toLowerCase()}`)
    return {
      data: {
        activityType: row?.muscleProfile?.activityType,
        equipment: add.equipment ?? null,
        exerciseId: exId,
        isDefault: add.variationName === "Default",
        muscleProfileRationale: row?.muscleProfile ? null : undefined,
        muscleProfileReviewedAt: row?.muscleProfile ? new Date() : undefined,
        muscleProfileReviewedById: row?.muscleProfile ? profile.id : undefined,
        muscleProfileSource: row?.muscleProfile ? "manual" as const : undefined,
        muscleProfileStatus: row?.muscleProfile ? "approved" as const : undefined,
        name: add.variationName,
        sortOrder: 0,
      },
      muscleProfile: row?.muscleProfile,
    }
  })

  const createManyChunks = async <T>(items: T[], create: (batch: T[]) => Promise<unknown>, size = 1000) => {
    for (let index = 0; index < items.length; index += size) {
      await create(items.slice(index, index + size))
    }
  }

  const media = await snapshotExerciseMedia(db, deleteIds)
  const addedCount = await db.$transaction(async (transaction) => {
    if (deleteIds.length > 0) {
      await transaction.variation.deleteMany({ where: { id: { in: deleteIds } } })
    }
    if (newExercises.length > 0) {
      await transaction.exercise.createMany({
        data: newExercises.map((e) => ({ id: e.id, name: e.name, muscleGroup: e.muscleGroup, createdById: profile.id, ...adminSharedExercise(profile.id) })),
      })
    }
    for (const [val, ids] of equipGroups) {
      await transaction.variation.updateMany({ where: { id: { in: ids } }, data: { equipment: val || null } })
    }

    const muscleProfileUpdates = variationUpdates.filter((update) => update.muscleProfile)
    const muscleProfileVariationIds = muscleProfileUpdates.map((update) => update.id)
    if (muscleProfileVariationIds.length > 0) {
      await transaction.variationMuscleTarget.deleteMany({ where: { variationId: { in: muscleProfileVariationIds } } })
    }

    const groupedUpdates = new Map<string, { data: Record<string, unknown>; ids: string[] }>()
    const rowUpdates: typeof variationUpdates = []
    for (const update of variationUpdates) {
      const needsRowUpdate = "exerciseId" in update.data || "name" in update.data || "isDefault" in update.data
      if (needsRowUpdate) {
        rowUpdates.push(update)
        continue
      }
      const key = JSON.stringify(update.data)
      const group = groupedUpdates.get(key) ?? { data: update.data, ids: [] }
      group.ids.push(update.id)
      groupedUpdates.set(key, group)
    }

    for (const group of groupedUpdates.values()) {
      await transaction.variation.updateMany({ where: { id: { in: group.ids } }, data: group.data })
    }
    for (const update of rowUpdates) {
      await transaction.variation.update({ where: { id: update.id }, data: update.data })
    }

    const updateMuscleTargets = muscleProfileUpdates.flatMap((update) =>
      buildMuscleTargetRows(update.muscleProfile!).map((target) => ({ ...target, variationId: update.id })),
    )
    if (updateMuscleTargets.length > 0) {
      await createManyChunks(updateMuscleTargets, (batch) =>
        transaction.variationMuscleTarget.createMany({ data: batch }),
      )
    }

    let createdCount = 0
    if (variationsToCreate.length > 0) {
      const createdVariations = await transaction.variation.createManyAndReturn({
        data: variationsToCreate.map((entry) => entry.data),
        skipDuplicates: true,
        select: { exerciseId: true, id: true, name: true },
      })
      createdCount = createdVariations.length
      const profileByKey = new Map(
        variationsToCreate
          .filter((entry) => entry.muscleProfile)
          .map((entry) => [`${entry.data.exerciseId}::${entry.data.name}`.toLowerCase(), entry.muscleProfile!]),
      )
      const muscleTargets = createdVariations.flatMap((variation) => {
        const muscleProfile = profileByKey.get(`${variation.exerciseId}::${variation.name}`.toLowerCase())
        return muscleProfile
          ? buildMuscleTargetRows(muscleProfile).map((target) => ({ ...target, variationId: variation.id }))
          : []
      })
      if (muscleTargets.length > 0) {
        await transaction.variationMuscleTarget.createMany({ data: muscleTargets })
      }
    }

    await transaction.exercise.deleteMany({ where: { variations: { none: {} } } })
    return createdCount
  }, {
    timeout: 120_000,
  })

  await cleanupUnreferencedExerciseMedia(db, media)
  const modifiedCount = equipOnlyMods.length + variationUpdates.length
  const deletedCount = deleteIds.length
  const result = { addedCount, modifiedCount, deletedCount, skippedModifyCount }

  await logAdminAudit(db, profile.id, {
    action: "exercise.synced",
    entityLabel: `Synced: +${result.addedCount} ~${result.modifiedCount} -${result.deletedCount}`,
    entityType: "exercise",
    metadata: {
      addedCount: result.addedCount,
      modifiedCount: result.modifiedCount,
      deletedCount: result.deletedCount,
      skippedDeleteCount,
    },
  })

  return { ...result, skippedDeleteCount }
}

async function deleteAdminExerciseGroupInternal(profile: SerializedProfile, muscleGroupInput: string) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const muscleGroup = sanitizeText(muscleGroupInput)

  if (!muscleGroup) {
    throw new AuthServiceError("Nhóm cơ không được để trống.", 400)
  }

  const exercises = await db.variation.findMany({
    include: ADMIN_VARIATION_INCLUDE,
    orderBy: [{ exercise: { name: "asc" } }, { createdAt: "asc" }],
    where: {
      exercise: {
        muscleGroup: {
          equals: muscleGroup,
          mode: "insensitive",
        },
      },
    },
  })

  if (!exercises.length) {
    throw new AuthServiceError("Không tìm thấy nhóm bài tập.", 404)
  }

  const deletableExercises = exercises.filter((exercise) => exercise._count.workoutExercises === 0)
  const skippedExercises = exercises
    .filter((exercise) => exercise._count.workoutExercises > 0)
    .map((exercise) => ({
      id: exercise.id,
      name: exercise.exercise.name,
      usageCount: exercise._count.workoutExercises,
    }))
  const deletedIds = deletableExercises.map((exercise) => exercise.id)
  const deletedExerciseIds = Array.from(new Set(deletableExercises.map((exercise) => exercise.exerciseId)))
  const media = await snapshotExerciseMedia(db, deletedIds)

  await db.$transaction(async (transaction) => {
    if (deletedIds.length > 0) {
      await transaction.variation.deleteMany({
        where: {
          id: {
            in: deletedIds,
          },
        },
      })

      await transaction.exercise.deleteMany({
        where: {
          id: {
            in: deletedExerciseIds,
          },
          variations: {
            none: {},
          },
        },
      })
    }

    await logAdminAudit(transaction, profile.id, {
      action: "exercise.group_deleted",
      entityLabel: muscleGroup,
      entityType: "exercise",
      metadata: {
        deletedCount: deletedIds.length,
        deletedIds,
        skippedCount: skippedExercises.length,
        skippedExercises: skippedExercises.slice(0, 20),
        totalCount: exercises.length,
      },
    })
  })

  invalidateExerciseLibrary()
  await cleanupUnreferencedExerciseMedia(db, media)
  return {
    deletedCount: deletedIds.length,
    deletedIds,
    muscleGroup,
    skippedCount: skippedExercises.length,
    skippedExercises,
  }
}

async function listAdminAuditLogs(
  profile: SerializedProfile,
  options?: {
    entityType?: string
    search?: string
  },
) {
  assertAdmin(profile)
  const db = ensurePrisma()
  const logs = await db.adminAuditLog.findMany({
    include: {
      admin: true,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 100,
    where: options?.entityType && options.entityType !== "all" ? { entityType: options.entityType } : undefined,
  })

  const search = normalizeSearch(options?.search)

  return logs
    .filter((log) =>
      matchesSearch([log.action, log.entityType, log.entityLabel, log.admin.name, log.admin.email], search),
    )
    .map((log) => serializeAuditLog(log as AuditLogRecord))
}

const saveAdminExerciseMedia = serializeExerciseMediaMutation(saveAdminExerciseMediaInternal)
const transferAdminExerciseMetadata = serializeExerciseMediaMutation(transferAdminExerciseMetadataInternal)
const undoAdminExerciseMetadataTransfer = serializeExerciseMediaMutation(undoAdminExerciseMetadataTransferInternal)
const removeAdminExerciseMedia = serializeExerciseMediaMutation(removeAdminExerciseMediaInternal)
const deleteAdminExercise = serializeExerciseMediaMutation(deleteAdminExerciseInternal)
const bulkDeleteAdminExercises = serializeExerciseMediaMutation(bulkDeleteAdminExercisesInternal)
const applyExerciseSync = serializeExerciseMediaMutation(applyExerciseSyncInternal)
const deleteAdminExerciseGroup = serializeExerciseMediaMutation(deleteAdminExerciseGroupInternal)
const updateAdminExercise = serializeExerciseMediaMutation(updateAdminExerciseInternal)


export {
  applyExerciseSync,
  approveAdminMuscleProfiles,
  assignAdminCoachToTrainee,
  createAdminExercise,
  importAdminExercises,
  deleteAdminCoachRequest,
  bulkDeleteAdminExercises,
  deleteAdminExercise,
  deleteAdminExerciseGroup,
  deleteAdminProgram,
  setAdminProgramTemplate,
  getAdminDashboard,
  getAdminUserDetail,
  listAdminAuditLogs,
  listAdminCoachRequests,
  listAdminCoachSignups,
  listAdminConnections,
  listAdminExercises,
  listAdminExerciseImportRequests,
  listAdminPrograms,
  listAdminUsers,
  previewExerciseSync,
  removeAdminCoachFromTrainee,
  resetAdminUserPassword,
  reviewAdminCoachSignup,
  reviewExerciseImportRequest,
  updateAdminCoachRequest,
  updateAdminExercise,
  createAdminExerciseMediaUpload,
  removeAdminExerciseMedia,
  saveAdminExerciseMedia,
  transferAdminExerciseMetadata,
  undoAdminExerciseMetadataTransfer,
  updateAdminUser,
}
