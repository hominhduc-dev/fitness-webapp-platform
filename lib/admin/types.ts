import type { ExerciseActivityType, ExerciseMedia, ExerciseMuscleProfile, ExerciseShareStatus, MovementPattern, MuscleProfileSource, MuscleProfileStatus, MuscleSlug, UserRole } from "@/lib/types"
import type { CoachApprovalStatus } from "@/lib/auth/types"

type AdminMiniUser = {
  avatar?: string
  email: string
  id: string
  isActive: boolean
  name: string
  phone?: string
  role: UserRole
}

type AdminUserStats = {
  assignedPrograms: number
  createdPrograms: number
  meals: number
  trainees: number
  workoutLogs: number
}

type AdminUserListItem = {
  coach: AdminMiniUser | null
  /** Coach accounts only: where a self-signup stands with the admin queue. */
  coachApprovalStatus?: CoachApprovalStatus | null
  coachId?: string | null
  createdAt: Date
  dailyCalorieGoal: number
  email: string
  fitnessGoals: string[]
  id: string
  isActive: boolean
  name: string
  phone?: string
  preferredWeightUnit: "kg" | "lbs"
  role: UserRole
  stats: AdminUserStats
  updatedAt: Date
  username?: string
}

type AdminCoachRequest = {
  coach: AdminMiniUser
  coachId: string
  createdAt: Date
  id: string
  status: "pending" | "approved" | "rejected"
  trainee: AdminMiniUser
  traineeId: string
  updatedAt: Date
}

type AdminProgramSummary = {
  archivedAt?: Date | null
  assignmentCount: number
  createdAt: Date
  createdBy: AdminMiniUser
  description?: string
  difficulty: "beginner" | "intermediate" | "advanced"
  duration: number
  id: string
  /** Published as a starter template, listed to trainees under its difficulty. */
  isTemplate?: boolean
  /** A trainee's own clone of a template; never publishable itself. */
  isTemplateCopy?: boolean
  name: string
  workoutsPerWeek: number
}

type AdminExerciseMediaKind = "thumbnail" | "animation"

/** Files an admin picked for a variation; a missing side keeps the current media. */
type AdminExerciseMediaFiles = Partial<Record<AdminExerciseMediaKind, File>>

/** A one-time grant to upload one media file straight to Supabase Storage. */
type AdminExerciseMediaUpload = {
  bucket: string
  contentType: string
  kind: AdminExerciseMediaKind
  path: string
  uploadUrl: string
}

type AdminExerciseMediaUploadedAsset = {
  contentType: string
  path: string
}

type AdminExerciseItem = ExerciseMuscleProfile & {
  createdAt: Date
  createdBy: AdminMiniUser | null
  equipment?: string
  id: string
  isDefault: boolean
  media?: ExerciseMedia
  /** Where `media` comes from: admin upload or Cloudinary CDN metadata. */
  mediaSource?: "custom" | "cdn"
  movementPattern?: MovementPattern
  muscleGroup: string
  muscleProfileRationale?: string
  muscleProfileSource?: MuscleProfileSource
  muscleProfileStatus?: MuscleProfileStatus
  name: string
  /** Why an admin declined to share it, when they said. */
  shareReviewNote?: string
  /** Only set for a coach's own exercise; system exercises have no owner to share from. */
  shareStatus?: ExerciseShareStatus
  /**
   * The metadata transfer onto this variation that can still be undone: the
   * newest change to its metadata, with the previous metadata kept. Only set
   * by the exercise list.
   */
  undoableMetadataTransferId?: string | null
  updatedAt: Date
  usageCount: number
  variationName: string
}

type AdminExerciseImportRow = {
  activityType: ExerciseActivityType
  exerciseName: string
  equipment?: string
  isDefault?: boolean
  muscleGroup: string
  primaryMuscles: MuscleSlug[]
  rowNumber: number
  sortOrder?: number
  secondaryMuscles: MuscleSlug[]
  variationName: string
}

type AdminExerciseImportSkippedRow = AdminExerciseImportRow & {
  reason: "already_exists" | "duplicate_in_file"
}

type AdminExerciseImportResult = {
  createdCount: number
  skippedCount: number
  skippedRows: AdminExerciseImportSkippedRow[]
  totalRows: number
}

type AdminExerciseImportRequest = {
  createdAt: Date
  fileName?: string
  id: string
  result?: Record<string, unknown>
  reviewedAt?: Date
  reviewedBy: AdminMiniUser | null
  reviewNote?: string
  rowCount: number
  rows: AdminExerciseImportRow[]
  status: "pending" | "approved" | "rejected"
  submittedBy: AdminMiniUser
  updatedAt: Date
}

type AdminExerciseGroupDeleteSkippedItem = {
  id: string
  name: string
  usageCount: number
}

type AdminExerciseGroupDeleteResult = {
  deletedCount: number
  deletedIds: string[]
  muscleGroup: string
  skippedCount: number
  skippedExercises: AdminExerciseGroupDeleteSkippedItem[]
}

type AdminAuditLogItem = {
  action: string
  admin: AdminMiniUser
  createdAt: Date
  entityId?: string
  entityLabel?: string
  entityType: string
  id: string
  metadata?: unknown
}

type AdminCustomFoodItem = {
  calories: number
  carbs: number
  category: string
  createdAt: Date
  createdBy: Pick<AdminMiniUser, "email" | "id" | "name"> | null
  fat: number
  id: string
  name: string
  nameEn?: string | null
  protein: number
  reviewNote: string | null
  reviewedAt: Date | null
  reviewedBy: Pick<AdminMiniUser, "email" | "id" | "name"> | null
  reviewStatus: "pending" | "approved" | "rejected"
  servingAmount: number
  servingLabel: string
  servingUnit: string
  source: "system" | "user"
  updatedAt: Date
}

type AdminUserWorkoutLog = {
  completedAt?: Date
  id: string
  startedAt: Date
  totalVolume?: number
  workout: {
    id: string
    name: string
  } | null
}

type AdminUserDetail = {
  assignedCoach: AdminMiniUser | null
  assignedPrograms: AdminProgramSummary[]
  coachRequests: AdminCoachRequest[]
  connectedTrainees: AdminMiniUser[]
  createdPrograms: AdminProgramSummary[]
  recentAuditLogs: AdminAuditLogItem[]
  recentWorkoutLogs: AdminUserWorkoutLog[]
  user: AdminUserListItem
}

type AdminConnection = {
  coach: AdminMiniUser
  trainee: AdminMiniUser
}

type AdminConnectionsData = {
  coaches: AdminMiniUser[]
  connections: AdminConnection[]
  unassignedTrainees: AdminMiniUser[]
}

type AdminChartPoint = {
  label: string
  periodStart: Date
  value: number
}

type AdminChartSeries = {
  monthly: AdminChartPoint[]
  weekly: AdminChartPoint[]
}

type AdminDashboardStats = {
  activeUsersLast30Days: number
  activeUsersLast7Days: number
  pendingCoachRequests: number
  totalAdmins: number
  totalCoaches: number
  totalMeals: number
  totalPrograms: number
  totalTrainees: number
  totalUsers: number
  totalWorkoutLogs: number
}

type AdminCoachOverview = {
  email: string
  id: string
  isActive: boolean
  name: string
  programCount: number
  traineeCount: number
}

type AdminDashboardData = {
  charts: {
    activeUsers: AdminChartSeries
    userGrowth: AdminChartSeries
    workoutLogs: AdminChartSeries
  }
  pendingCoachRequests: AdminCoachRequest[]
  recentPrograms: AdminProgramSummary[]
  recentUsers: AdminUserListItem[]
  stats: AdminDashboardStats
  topCoaches: AdminCoachOverview[]
}

type ExerciseSyncRow = {
  activityType?: ExerciseActivityType
  id?: string
  exerciseName: string
  equipment?: string
  muscleGroup: string
  primaryMuscles?: MuscleSlug[]
  secondaryMuscles?: MuscleSlug[]
  variationName: string
}

type ExerciseSyncFieldChange<T = string> = { from: T; to: T }

type ExerciseSyncModifiedItem = {
  id: string
  exerciseName: string
  variationName: string
  changes: {
    activityType?: ExerciseSyncFieldChange<ExerciseActivityType | undefined>
    exerciseName?: ExerciseSyncFieldChange
    equipment?: ExerciseSyncFieldChange<string | undefined>
    muscleGroup?: ExerciseSyncFieldChange
    primaryMuscles?: ExerciseSyncFieldChange<MuscleSlug[]>
    secondaryMuscles?: ExerciseSyncFieldChange<MuscleSlug[]>
    variationName?: ExerciseSyncFieldChange
  }
  usageCount: number
  hasConflict?: boolean
}

type ExerciseSyncAddedItem = {
  activityType?: ExerciseActivityType
  exerciseName: string
  equipment?: string
  muscleGroup: string
  primaryMuscles?: MuscleSlug[]
  secondaryMuscles?: MuscleSlug[]
  variationName: string
}

type ExerciseSyncDeletedItem = {
  id: string
  exerciseName: string
  muscleGroup: string
  variationName: string
  equipment?: string
  usageCount: number
  canDelete: boolean
}

type ExerciseSyncPreview = {
  added: ExerciseSyncAddedItem[]
  modified: ExerciseSyncModifiedItem[]
  deleted: ExerciseSyncDeletedItem[]
  unchangedCount: number
}

type ExerciseSyncResult = {
  addedCount: number
  modifiedCount: number
  deletedCount: number
  skippedModifyCount: number
  skippedDeleteCount: number
}

/** In-app pages a broadcast can open (mirrors the backend's allow-list). */
type AdminBroadcastTarget = "/dashboard" | "/workout" | "/schedule" | "/meals" | "/progress" | "/profile"

/** Who a broadcast would reach right now: active trainees and coaches. */
type AdminBroadcastAudience = {
  accounts: number
  devices: number
  usersWithPush: number
}

type AdminBroadcast = {
  createdAt: Date
  id: string
  message: string
  push: { failed: number; pending: number; sent: number }
  read: number
  recipientCount: number
  sentBy: string
  title: string
  url: string | null
}

/**
 * What happened to the coach signup decision email: sent, skipped because the
 * backend has no SMTP configured, or failed (the decision is saved either way).
 */
type CoachSignupEmailStatus = "failed" | "sent" | "skipped"

/** A coach exercise offered to the shared library, waiting for an admin. */
type AdminExerciseShareRequest = {
  coach: { id: string; name: string } | null
  id: string
  muscleGroup: string
  name: string
  requestedAt: Date
  usageCount: number
  variations: Array<ExerciseMuscleProfile & {
    equipment?: string
    id: string
    isDefault: boolean
    media?: ExerciseMedia
    name: string
  }>
}

type AdminExerciseShareDecision =
  | { decision: "approve"; note?: string }
  | { decision: "reject"; note?: string }
  | { decision: "merge"; note?: string; targetVariationId: string }

export type {
  AdminBroadcast,
  AdminBroadcastAudience,
  AdminBroadcastTarget,
  AdminExerciseShareDecision,
  AdminExerciseShareRequest,
  CoachSignupEmailStatus,
  AdminAuditLogItem,
  AdminCustomFoodItem,
  AdminCoachOverview,
  AdminCoachRequest,
  AdminChartPoint,
  AdminChartSeries,
  AdminConnection,
  AdminConnectionsData,
  AdminDashboardData,
  AdminDashboardStats,
  AdminExerciseItem,
  AdminExerciseMediaFiles,
  AdminExerciseMediaKind,
  AdminExerciseMediaUpload,
  AdminExerciseMediaUploadedAsset,
  AdminExerciseImportResult,
  AdminExerciseImportRequest,
  AdminExerciseImportRow,
  AdminExerciseImportSkippedRow,
  AdminExerciseGroupDeleteResult,
  AdminExerciseGroupDeleteSkippedItem,
  AdminMiniUser,
  ExerciseSyncAddedItem,
  ExerciseSyncDeletedItem,
  ExerciseSyncFieldChange,
  ExerciseSyncModifiedItem,
  ExerciseSyncPreview,
  ExerciseSyncResult,
  ExerciseSyncRow,
  AdminProgramSummary,
  AdminUserDetail,
  AdminUserListItem,
  AdminUserStats,
  AdminUserWorkoutLog,
}
