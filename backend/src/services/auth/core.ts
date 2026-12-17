import { CoachApprovalStatus, Prisma, UserRole, WeightUnit, type User as AppUser } from "@prisma/client"
import type { Session, User as SupabaseUser } from "@supabase/supabase-js"

import { env } from "../../config/env"
import { prisma } from "../../lib/prisma"
import { isUnsafeDailyCalorieGoal, UNSAFE_CALORIE_GOAL_CODE, UNSAFE_CALORIE_GOAL_MESSAGE } from "../../lib/nutrition/safety"
import { supabaseAdmin, supabasePublic } from "../../lib/supabase"
import { AuthServiceError } from "../errors"
import { notifyAdminsOfCoachSignup } from "../notifications/admin-notifications"

type SerializableSession = {
  accessToken: string
  refreshToken: string
  expiresAt: number | null
  expiresIn: number | null
  tokenType: string
}

type AuthUserPayload = {
  id: string
  email: string | null
}

type AuthResult = {
  message?: string
  profile: ReturnType<typeof serializeProfile> | null
  /** A coach signup that an admin has not decided on yet: created, but locked out. */
  requiresApproval?: boolean
  requiresEmailConfirmation?: boolean
  session: SerializableSession | null
  user: AuthUserPayload | null
}

type SerializedProfile = NonNullable<ReturnType<typeof serializeProfile>>

type AuthenticatedProfileContext = {
  authUser: SupabaseUser
  profile: SerializedProfile
}

type ProfileUpdateInput = {
  activityLevel?: string | null
  avatar?: string | null
  birthDate?: string | null
  dailyCalorieGoal?: number | null
  dietType?: string | null
  fitnessGoals?: string[]
  foodAllergies?: string[]
  heightCm?: number | null
  name?: string | null
  phone?: string | null
  preferredWeightUnit?: string | null
  sex?: string | null
  targetWeightKg?: number | null
  username?: string | null
}

const USERNAME_PATTERN = /^(?=.{3,30}$)[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$/
const DEFAULT_DAILY_CALORIE_GOAL = 2500
const MIN_DAILY_CALORIE_GOAL = 500
const MAX_DAILY_CALORIE_GOAL = 10000
const MIN_HEIGHT_CM = 50
const MAX_HEIGHT_CM = 300
const MIN_TARGET_WEIGHT_KG = 20
const MAX_TARGET_WEIGHT_KG = 500
const AVATAR_BUCKET = "avatars"
const MAX_AVATAR_FILE_SIZE_BYTES = 2 * 1024 * 1024
const AVATAR_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const

type SupportedAvatarContentType = (typeof AVATAR_CONTENT_TYPES)[number]

const AVATAR_EXTENSION_BY_CONTENT_TYPE: Record<SupportedAvatarContentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
}

function fallbackNameFromEmail(email?: string | null) {
  if (!email) {
    return "YeahBuddy User"
  }

  return email.split("@")[0]?.replace(/[._-]+/g, " ").trim() || email
}

function normalizePublicRole(role?: string | null) {
  return role === UserRole.coach ? UserRole.coach : UserRole.trainee
}

function isSupportedAvatarContentType(value: string): value is SupportedAvatarContentType {
  return AVATAR_CONTENT_TYPES.includes(value as SupportedAvatarContentType)
}

function sanitizeText(value?: string | null) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function parseAvatarDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=]+)$/i)

  if (!match) {
    throw new AuthServiceError("Ảnh đại diện không hợp lệ.")
  }

  const contentType = match[1].toLowerCase()

  if (!isSupportedAvatarContentType(contentType)) {
    throw new AuthServiceError("Ảnh đại diện phải là JPG, PNG hoặc WebP.")
  }

  const buffer = Buffer.from(match[2], "base64")

  if (!buffer.byteLength) {
    throw new AuthServiceError("Ảnh đại diện không hợp lệ.")
  }

  if (buffer.byteLength > MAX_AVATAR_FILE_SIZE_BYTES) {
    throw new AuthServiceError("Ảnh đại diện không được vượt quá 2MB.")
  }

  return {
    buffer,
    contentType,
    extension: AVATAR_EXTENSION_BY_CONTENT_TYPE[contentType],
  }
}

function createAvatarObjectPath(userId: string, contentType: SupportedAvatarContentType) {
  const extension = AVATAR_EXTENSION_BY_CONTENT_TYPE[contentType]
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

  return `profiles/${userId}/${uniqueSuffix}.${extension}`
}

function extractManagedAvatarPath(url?: string | null) {
  if (!url) {
    return null
  }

  try {
    const pathname = new URL(url).pathname
    const publicPrefix = `/storage/v1/object/public/${AVATAR_BUCKET}/`
    const prefixIndex = pathname.indexOf(publicPrefix)

    if (prefixIndex === -1) {
      return null
    }

    const objectPath = pathname.slice(prefixIndex + publicPrefix.length)
    return objectPath || null
  } catch {
    return null
  }
}

async function ensureAvatarBucket() {
  if (!supabaseAdmin) {
    throw new AuthServiceError("Supabase Storage chưa được cấu hình.", 500)
  }

  const { data: bucket, error: bucketError } = await supabaseAdmin.storage.getBucket(AVATAR_BUCKET)

  if (bucketError) {
    const normalizedMessage = bucketError.message.toLowerCase()

    if (normalizedMessage.includes("not found") || normalizedMessage.includes("does not exist")) {
      const { error: createError } = await supabaseAdmin.storage.createBucket(AVATAR_BUCKET, {
        allowedMimeTypes: [...AVATAR_CONTENT_TYPES],
        fileSizeLimit: MAX_AVATAR_FILE_SIZE_BYTES,
        public: true,
      })

      if (createError && !createError.message.toLowerCase().includes("already exists")) {
        throw new AuthServiceError(createError.message, 400)
      }

      return
    }

    throw new AuthServiceError(bucketError.message, 400)
  }

  if (!bucket.public) {
    const { error: updateError } = await supabaseAdmin.storage.updateBucket(AVATAR_BUCKET, {
      allowedMimeTypes: [...AVATAR_CONTENT_TYPES],
      fileSizeLimit: MAX_AVATAR_FILE_SIZE_BYTES,
      public: true,
    })

    if (updateError) {
      throw new AuthServiceError(updateError.message, 400)
    }
  }
}

async function removeAvatarObject(objectPath?: string | null) {
  if (!supabaseAdmin || !objectPath) {
    return
  }

  await supabaseAdmin.storage.from(AVATAR_BUCKET).remove([objectPath])
}

function normalizeFitnessGoals(value: unknown) {
  if (!Array.isArray(value)) {
    return []
  }

  return value.map((goal) => String(goal).trim()).filter(Boolean)
}

function normalizeEmail(value?: string | null) {
  const trimmed = value?.trim().toLowerCase()
  return trimmed || undefined
}

function normalizeUsername(value?: string | null) {
  const trimmed = value?.trim().toLowerCase()

  if (!trimmed) {
    return undefined
  }

  if (!USERNAME_PATTERN.test(trimmed)) {
    throw new AuthServiceError(
      "Username chỉ được chứa chữ thường, số, dấu chấm hoặc gạch dưới, dài từ 3 đến 30 ký tự.",
    )
  }

  return trimmed
}

function normalizePhoneNumber(value?: string | null) {
  const trimmed = value?.trim()

  if (!trimmed) {
    return undefined
  }

  const normalized = trimmed.replace(/[^\d+]/g, "")

  if (normalized.startsWith("+")) {
    const digits = normalized.slice(1).replace(/\D/g, "")

    if (digits.length < 8 || digits.length > 15) {
      throw new AuthServiceError("Số điện thoại không hợp lệ.")
    }

    return `+${digits}`
  }

  const digitsOnly = normalized.replace(/\D/g, "")

  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    throw new AuthServiceError("Số điện thoại không hợp lệ.")
  }

  if (digitsOnly.startsWith("0")) {
    return `+84${digitsOnly.slice(1)}`
  }

  if (digitsOnly.startsWith("84")) {
    return `+${digitsOnly}`
  }

  return `+${digitsOnly}`
}

function normalizeWeightUnit(value?: string | null) {
  if (!value) {
    return WeightUnit.kg
  }

  if (value === WeightUnit.kg || value === WeightUnit.lbs) {
    return value
  }

  throw new AuthServiceError("Đơn vị cân nặng không hợp lệ.")
}

function normalizeDailyCalorieGoal(value?: number | null) {
  if (value == null) {
    return DEFAULT_DAILY_CALORIE_GOAL
  }

  if (!Number.isFinite(value)) {
    throw new AuthServiceError("Mục tiêu calories mỗi ngày không hợp lệ.")
  }

  const rounded = Math.round(value)

  if (rounded < MIN_DAILY_CALORIE_GOAL || rounded > MAX_DAILY_CALORIE_GOAL) {
    throw new AuthServiceError(
      `Mục tiêu calories mỗi ngày phải nằm trong khoảng ${MIN_DAILY_CALORIE_GOAL}-${MAX_DAILY_CALORIE_GOAL}.`,
    )
  }
  if (isUnsafeDailyCalorieGoal(rounded)) {
    throw new AuthServiceError(UNSAFE_CALORIE_GOAL_MESSAGE, 422, { code: UNSAFE_CALORIE_GOAL_CODE })
  }

  return rounded
}

function roundMetric(value: number, fractionDigits = 1) {
  return Number(value.toFixed(fractionDigits))
}

function parseOptionalFiniteNumber(value: unknown) {
  if (value == null || value === "") {
    return undefined
  }

  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function normalizeHeightCm(value?: number | null) {
  if (value == null) {
    return null
  }

  if (!Number.isFinite(value)) {
    throw new AuthServiceError("Chiều cao không hợp lệ.")
  }

  if (value < MIN_HEIGHT_CM || value > MAX_HEIGHT_CM) {
    throw new AuthServiceError(`Chiều cao phải nằm trong khoảng ${MIN_HEIGHT_CM}-${MAX_HEIGHT_CM} cm.`)
  }

  return roundMetric(value, 1)
}

function normalizeTargetWeightKg(value?: number | null) {
  if (value == null) {
    return null
  }

  if (!Number.isFinite(value)) {
    throw new AuthServiceError("Mục tiêu cân nặng không hợp lệ.")
  }

  if (value < MIN_TARGET_WEIGHT_KG || value > MAX_TARGET_WEIGHT_KG) {
    throw new AuthServiceError(
      `Mục tiêu cân nặng phải nằm trong khoảng ${MIN_TARGET_WEIGHT_KG}-${MAX_TARGET_WEIGHT_KG} kg.`,
    )
  }

  return roundMetric(value, 2)
}

const SEX_VALUES = new Set(["male", "female"])
const ACTIVITY_LEVEL_VALUES = new Set(["sedentary", "light", "moderate", "active", "very_active"])

function normalizeSex(value?: string | null) {
  if (value == null || value === "") {
    return null
  }

  if (SEX_VALUES.has(value)) {
    return value as "male" | "female"
  }

  throw new AuthServiceError("Giới tính không hợp lệ.")
}

function normalizeActivityLevel(value?: string | null) {
  if (value == null || value === "") {
    return null
  }

  if (ACTIVITY_LEVEL_VALUES.has(value)) {
    return value as "sedentary" | "light" | "moderate" | "active" | "very_active"
  }

  throw new AuthServiceError("Mức độ vận động không hợp lệ.")
}

function normalizeBirthDate(value?: string | null): Date | null {
  if (value == null || value === "") {
    return null
  }

  // Accept ISO date-only (YYYY-MM-DD) or full ISO datetime. We store the day
  // in UTC to avoid the timestamp drifting across timezones.
  const trimmed = value.trim()
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.exec(trimmed)
  const parsed = dateOnly ? new Date(`${trimmed}T00:00:00.000Z`) : new Date(trimmed)

  if (Number.isNaN(parsed.getTime())) {
    throw new AuthServiceError("Ngày sinh không hợp lệ.")
  }

  const now = new Date()
  if (parsed > now) {
    throw new AuthServiceError("Ngày sinh không thể ở tương lai.")
  }

  const minYear = now.getUTCFullYear() - 120
  if (parsed.getUTCFullYear() < minYear) {
    throw new AuthServiceError("Ngày sinh không hợp lệ.")
  }

  return parsed
}

function parseMetadataHeightCm(value: unknown) {
  const parsed = parseOptionalFiniteNumber(value)

  if (parsed == null || parsed < MIN_HEIGHT_CM || parsed > MAX_HEIGHT_CM) {
    return undefined
  }

  return roundMetric(parsed, 1)
}

function parseMetadataTargetWeightKg(value: unknown) {
  const parsed = parseOptionalFiniteNumber(value)

  if (parsed == null || parsed < MIN_TARGET_WEIGHT_KG || parsed > MAX_TARGET_WEIGHT_KG) {
    return undefined
  }

  return roundMetric(parsed, 2)
}

function looksLikeEmail(value: string) {
  return value.includes("@")
}

function looksLikePhone(value: string) {
  return /^[+\d][\d\s().-]{7,}$/.test(value.trim())
}

function resolveUserName(authUser: SupabaseUser, nameOverride?: string | null) {
  if (sanitizeText(nameOverride)) {
    return sanitizeText(nameOverride) as string
  }

  const metadata = authUser.user_metadata

  return (
    sanitizeText(metadata?.name) ??
    sanitizeText(metadata?.full_name) ??
    sanitizeText(metadata?.display_name) ??
    fallbackNameFromEmail(authUser.email)
  )
}

function resolveUserAvatar(authUser: SupabaseUser, avatarOverride?: string | null) {
  if (sanitizeText(avatarOverride)) {
    return sanitizeText(avatarOverride)
  }

  const metadata = authUser.user_metadata
  return sanitizeText(metadata?.avatar_url) ?? sanitizeText(metadata?.picture)
}

function resolveUserUsername(authUser: SupabaseUser, usernameOverride?: string | null) {
  const metadataUsername =
    typeof authUser.user_metadata?.username === "string" ? authUser.user_metadata.username : undefined

  return normalizeUsername(usernameOverride ?? metadataUsername)
}

function resolveUserPhone(authUser: SupabaseUser, phoneOverride?: string | null) {
  const metadataPhone = typeof authUser.user_metadata?.phone === "string" ? authUser.user_metadata.phone : undefined
  return normalizePhoneNumber(phoneOverride ?? authUser.phone ?? metadataPhone)
}

/**
 * Role for a profile created on first sign-in. `user_metadata` is written by the
 * user (anyone can sign up against Supabase with the public key and set it), so
 * it can only ask for a public role: trainee, or coach pending approval. Admin
 * is granted by changing a stored profile, never at creation.
 */
function resolveUserRole(authUser: SupabaseUser, roleOverride?: string | null) {
  const metadataRole =
    typeof authUser.user_metadata?.role === "string" ? authUser.user_metadata.role : undefined

  return normalizePublicRole(roleOverride ?? metadataRole)
}

function ensureAuthClient() {
  if (!supabasePublic) {
    throw new AuthServiceError("Supabase Auth is not configured on the backend.", 500)
  }

  return supabasePublic
}

function serializeSession(session: Session | null): SerializableSession | null {
  if (!session) {
    return null
  }

  return {
    accessToken: session.access_token,
    expiresAt: session.expires_at ?? null,
    expiresIn: session.expires_in ?? null,
    refreshToken: session.refresh_token,
    tokenType: session.token_type,
  }
}

function serializeAuthUser(user: SupabaseUser | null): AuthUserPayload | null {
  if (!user) {
    return null
  }

  return {
    email: user.email ?? null,
    id: user.id,
  }
}

function serializeProfile(profile: AppUser | null) {
  if (!profile) {
    return null
  }

  return {
    activityLevel: profile.activityLevel,
    avatar: profile.avatar,
    birthDate: profile.birthDate,
    coachApprovalStatus: profile.coachApprovalStatus,
    coachId: profile.coachId,
    createdAt: profile.createdAt,
    dailyCarbsGoal: profile.dailyCarbsGoal,
    dailyCalorieGoal: profile.dailyCalorieGoal,
    dailyFatGoal: profile.dailyFatGoal,
    dailyProteinGoal: profile.dailyProteinGoal,
    dietType: profile.dietType,
    email: profile.email,
    fitnessGoals: profile.fitnessGoals,
    foodAllergies: profile.foodAllergies,
    goalStartWeightKg: profile.goalStartWeightKg,
    heightCm: profile.heightCm,
    id: profile.id,
    isActive: profile.isActive,
    name: profile.name,
    phone: profile.phone,
    preferredWeightUnit: profile.preferredWeightUnit,
    role: profile.role,
    sex: profile.sex,
    supabaseAuthUserId: profile.supabaseAuthUserId,
    targetWeightKg: profile.targetWeightKg,
    updatedAt: profile.updatedAt,
    username: profile.username,
  }
}

function getRegistrationRedirectUrl(redirectTo?: string) {
  return redirectTo ?? `${env.frontendUrl}/auth/callback`
}

function getPasswordResetRedirectUrl(redirectTo?: string) {
  return redirectTo ?? `${env.frontendUrl}/auth/callback?next=/reset-password`
}

function normalizeOtpToken(value?: string | null) {
  const trimmed = value?.trim() ?? ""

  if (!/^\d{6}$/.test(trimmed)) {
    throw new AuthServiceError("Mã xác thực phải gồm 6 chữ số.")
  }

  return trimmed
}

function getPasswordResetSuccessResult() {
  return {
    message: "Mã xác thực đặt lại mật khẩu đã được gửi nếu tài khoản tồn tại.",
    profile: null,
    session: null,
    user: null,
  } satisfies AuthResult
}

function assertProfileIsActive(profile: Pick<AppUser, "coachApprovalStatus" | "isActive">) {
  if (profile.isActive) {
    return
  }

  if (profile.coachApprovalStatus === CoachApprovalStatus.pending) {
    throw new AuthServiceError(
      "Hồ sơ coach của bạn đang chờ quản trị viên duyệt. Bạn sẽ đăng nhập được ngay khi hồ sơ được duyệt.",
      403,
    )
  }

  if (profile.coachApprovalStatus === CoachApprovalStatus.rejected) {
    throw new AuthServiceError("Hồ sơ coach của bạn chưa được duyệt. Vui lòng liên hệ quản trị viên.", 403)
  }

  throw new AuthServiceError("Tài khoản này đã bị khoá. Vui lòng liên hệ quản trị viên.", 403)
}

/** The row that already belongs to this Supabase user, by id or by identifier. */
async function findProfileForAuthUser(
  authUser: SupabaseUser,
  identifiers: { email: string; phone?: string | null; username?: string | null },
) {
  if (!prisma) {
    return null
  }

  const lookupConditions: Prisma.UserWhereInput[] = [{ supabaseAuthUserId: authUser.id }]

  if (identifiers.email) {
    lookupConditions.push({ email: identifiers.email })
  }

  if (identifiers.phone) {
    lookupConditions.push({ phone: identifiers.phone })
  }

  if (identifiers.username) {
    lookupConditions.push({ username: identifiers.username })
  }

  return prisma.user.findFirst({
    where: {
      OR: lookupConditions,
    },
  })
}

async function syncProfile(authUser: SupabaseUser, overrides?: {
  avatar?: string | null
  name?: string | null
  phone?: string | null
  role?: string | null
  username?: string | null
}) {
  if (!prisma || !authUser.email) {
    return null
  }

  const email = normalizeEmail(authUser.email) as string
  const username = resolveUserUsername(authUser, overrides?.username)
  const phone = resolveUserPhone(authUser, overrides?.phone)
  const existingProfile = await findProfileForAuthUser(authUser, { email, phone, username })

  const name = resolveUserName(authUser, overrides?.name)
  const avatar = resolveUserAvatar(authUser, overrides?.avatar)
  const metadataGoals = normalizeFitnessGoals(authUser.user_metadata?.fitnessGoals)
  const metadataHeightCm = parseMetadataHeightCm(authUser.user_metadata?.heightCm)
  const metadataTargetWeightKg = parseMetadataTargetWeightKg(authUser.user_metadata?.targetWeightKg)
  const nextRole = existingProfile?.role ?? resolveUserRole(authUser, overrides?.role)

  if (existingProfile) {
    const nextAvatar = avatar ?? existingProfile.avatar
    const nextHeightCm = existingProfile.heightCm ?? metadataHeightCm
    const nextPhone = phone ?? existingProfile.phone
    const nextTargetWeightKg = existingProfile.targetWeightKg ?? metadataTargetWeightKg
    const nextUsername = username ?? existingProfile.username
    const shouldBackfillFitnessGoals = existingProfile.fitnessGoals.length === 0 && metadataGoals.length > 0

    // Avoid a remote DB write on every authenticated request: only update when
    // a field actually changed. The auth middleware runs this on every call, so
    // skipping the no-op write removes one Supabase round-trip per request.
    const hasChanges =
      nextAvatar !== existingProfile.avatar ||
      email !== existingProfile.email ||
      nextHeightCm !== existingProfile.heightCm ||
      name !== existingProfile.name ||
      nextPhone !== existingProfile.phone ||
      nextRole !== existingProfile.role ||
      authUser.id !== existingProfile.supabaseAuthUserId ||
      nextTargetWeightKg !== existingProfile.targetWeightKg ||
      nextUsername !== existingProfile.username ||
      shouldBackfillFitnessGoals

    if (!hasChanges) {
      return existingProfile
    }

    return prisma.user.update({
      data: {
        avatar: nextAvatar,
        email,
        fitnessGoals: shouldBackfillFitnessGoals ? metadataGoals : existingProfile.fitnessGoals,
        heightCm: nextHeightCm,
        name,
        phone: nextPhone,
        role: nextRole,
        supabaseAuthUserId: authUser.id,
        targetWeightKg: nextTargetWeightKg,
        username: nextUsername,
      },
      where: {
        id: existingProfile.id,
      },
    })
  }

  // Admins turn someone into a coach by promoting an existing row, so a coach
  // profile created here is always a self-signup: it stays locked until an
  // admin works through the queue.
  const isCoachSignup = nextRole === UserRole.coach

  const created = await prisma.user.create({
    data: {
      avatar,
      coachApprovalStatus: isCoachSignup ? CoachApprovalStatus.pending : null,
      email,
      fitnessGoals: metadataGoals,
      heightCm: metadataHeightCm,
      isActive: !isCoachSignup,
      name,
      phone,
      role: nextRole,
      supabaseAuthUserId: authUser.id,
      targetWeightKg: metadataTargetWeightKg,
      username,
    },
  })

  // Admins hear about a new application straight away; the notice runs in the
  // background so it never slows or fails the sign-up itself.
  if (isCoachSignup) void notifyAdminsOfCoachSignup(created)

  return created
}

async function findUserByIdentifier(identifier: string) {
  const db = prisma
  const trimmedIdentifier = identifier.trim()

  if (!db || !trimmedIdentifier) {
    return null
  }

  if (looksLikeEmail(trimmedIdentifier)) {
    const email = normalizeEmail(trimmedIdentifier)

    if (!email) {
      return null
    }

    return db.user.findUnique({
      where: {
        email,
      },
    })
  }

  if (looksLikePhone(trimmedIdentifier)) {
    const phone = normalizePhoneNumber(trimmedIdentifier)

    if (!phone) {
      return null
    }

    return db.user.findUnique({
      where: {
        phone,
      },
    })
  }

  const username = normalizeUsername(trimmedIdentifier)

  if (!username) {
    return null
  }

  return db.user.findUnique({
    where: {
      username,
    },
  })
}

async function resolveLoginEmail(identifier: string) {
  const trimmedIdentifier = identifier.trim()

  if (!trimmedIdentifier) {
    throw new AuthServiceError("Vui lòng nhập email, số điện thoại hoặc username.")
  }

  if (looksLikeEmail(trimmedIdentifier)) {
    return normalizeEmail(trimmedIdentifier) as string
  }

  const profile = await findUserByIdentifier(trimmedIdentifier)

  if (!profile?.email) {
    throw new AuthServiceError("Tài khoản hoặc mật khẩu không chính xác.", 401)
  }

  return profile.email
}

async function ensureRegistrationIdentifiersAvailable(input: { email: string; phone?: string; username?: string }) {
  if (!prisma) {
    return
  }

  const existingByEmail = await prisma.user.findUnique({
    where: {
      email: input.email,
    },
  })

  if (existingByEmail) {
    throw new AuthServiceError("Email này đã được sử dụng.")
  }

  if (input.username) {
    const existingByUsername = await prisma.user.findUnique({ where: { username: input.username } })
    if (existingByUsername) {
      throw new AuthServiceError("Username này đã được sử dụng.")
    }
  }

  if (input.phone) {
    const existingByPhone = await prisma.user.findUnique({ where: { phone: input.phone } })
    if (existingByPhone) {
      throw new AuthServiceError("Số điện thoại này đã được sử dụng.")
    }
  }
}

// Short-lived cache of the resolved auth context, keyed by access token.
// Without this, every authenticated request pays a Supabase Auth `getUser`
// HTTP round-trip plus a profile read/write. A burst of requests from the same
// user (e.g. finishing a workout, logging a meal) reuses the cached result.
const PROFILE_CONTEXT_CACHE_TTL_MS = 30_000
const PROFILE_CONTEXT_CACHE_MAX_ENTRIES = 500

type ProfileContext = {
  authUser: SupabaseUser
  profile: SerializedProfile | null
}

const profileContextCache = new Map<string, { context: ProfileContext; expiresAt: number }>()

function getCachedProfileContext(accessToken: string): ProfileContext | null {
  const entry = profileContextCache.get(accessToken)

  if (!entry) {
    return null
  }

  if (entry.expiresAt <= Date.now()) {
    profileContextCache.delete(accessToken)
    return null
  }

  return entry.context
}

function setCachedProfileContext(accessToken: string, context: ProfileContext) {
  if (profileContextCache.size >= PROFILE_CONTEXT_CACHE_MAX_ENTRIES) {
    const now = Date.now()

    for (const [key, entry] of profileContextCache) {
      if (entry.expiresAt <= now) {
        profileContextCache.delete(key)
      }
    }

    if (profileContextCache.size >= PROFILE_CONTEXT_CACHE_MAX_ENTRIES) {
      profileContextCache.clear()
    }
  }

  profileContextCache.set(accessToken, {
    context,
    expiresAt: Date.now() + PROFILE_CONTEXT_CACHE_TTL_MS,
  })
}

function invalidateCachedProfileToken(accessToken: string) {
  profileContextCache.delete(accessToken)
}

function invalidateProfileContextCache() {
  profileContextCache.clear()
}

async function loadProfileContext(accessToken: string): Promise<ProfileContext> {
  const cached = getCachedProfileContext(accessToken)

  if (cached) {
    return cached
  }

  const authUser = await getVerifiedUser(accessToken)
  const profileRecord = await syncProfile(authUser)
  const context: ProfileContext = {
    authUser,
    profile: serializeProfile(profileRecord),
  }

  setCachedProfileContext(accessToken, context)

  return context
}

async function getVerifiedUser(accessToken: string) {
  const client = supabaseAdmin ?? ensureAuthClient()
  const { data, error } = await client.auth.getUser(accessToken)

  if (error || !data.user) {
    throw new AuthServiceError("Phiên đăng nhập không hợp lệ hoặc đã hết hạn.", 401)
  }

  return data.user
}

async function registerUser(input: {
  captchaToken?: string
  email: string
  name: string
  password: string
  phone?: string
  redirectTo?: string
  role?: string | null
  username?: string
}) {
  const client = ensureAuthClient()
  const email = normalizeEmail(input.email) as string
  const password = input.password.trim()
  const name = input.name.trim()
  const phone = normalizePhoneNumber(input.phone)
  const username = normalizeUsername(input.username)

  if (!email || !password || !name) {
    throw new AuthServiceError("Vui lòng điền đầy đủ họ tên, email và mật khẩu.")
  }

  if (password.length < 6) {
    throw new AuthServiceError("Mật khẩu phải có ít nhất 6 ký tự.")
  }

  await ensureRegistrationIdentifiersAvailable({
    email,
    phone,
    username,
  })

  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      captchaToken: input.captchaToken,
      data: {
        name,
        ...(phone ? { phone } : {}),
        role: normalizePublicRole(input.role),
        ...(username ? { username } : {}),
      },
      emailRedirectTo: getRegistrationRedirectUrl(input.redirectTo),
    },
  })

  if (error) {
    throw new AuthServiceError(error.message, 400)
  }

  const profile = data.user
    ? await syncProfile(data.user, { name, phone, role: normalizePublicRole(input.role), username })
    : null
  const requiresEmailConfirmation = !data.session
  const requiresApproval = profile?.coachApprovalStatus === CoachApprovalStatus.pending

  return {
    message: requiresApproval
      ? "Hồ sơ coach đã được tạo và đang chờ quản trị viên duyệt. Chúng tôi sẽ mở khoá đăng nhập ngay khi hồ sơ được duyệt."
      : requiresEmailConfirmation
        ? "Tài khoản đã được tạo. Vui lòng nhập mã xác thực 6 chữ số đã gửi đến email của bạn."
        : "Đăng ký thành công.",
    profile: serializeProfile(profile),
    requiresApproval,
    requiresEmailConfirmation,
    // Supabase may hand back a usable session here; withholding it keeps the
    // browser from signing a coach in before the account has been approved.
    session: requiresApproval ? null : serializeSession(data.session),
    user: serializeAuthUser(data.user),
  } satisfies AuthResult
}

async function verifySignupOtp(input: { email: string; token: string }) {
  const client = ensureAuthClient()
  const email = normalizeEmail(input.email)
  const token = normalizeOtpToken(input.token)

  if (!email) {
    throw new AuthServiceError("Vui lòng nhập email cần xác thực.")
  }

  const { data, error } = await client.auth.verifyOtp({
    email,
    token,
    type: "signup",
  })

  if (error || !data.user) {
    throw new AuthServiceError("Mã xác thực không đúng hoặc đã hết hạn.", 400)
  }

  const profile = await syncProfile(data.user)
  const requiresApproval = profile?.coachApprovalStatus === CoachApprovalStatus.pending

  return {
    message: requiresApproval
      ? "Đã xác thực email. Hồ sơ coach của bạn đang chờ quản trị viên duyệt."
      : "Xác thực tài khoản thành công.",
    profile: serializeProfile(profile),
    requiresApproval,
    session: requiresApproval ? null : serializeSession(data.session),
    user: serializeAuthUser(data.user),
  } satisfies AuthResult
}

async function resendSignupOtp(input: { captchaToken?: string; email: string }) {
  const client = ensureAuthClient()
  const email = normalizeEmail(input.email)

  if (!email) {
    throw new AuthServiceError("Vui lòng nhập email cần gửi lại mã xác thực.")
  }

  const { error } = await client.auth.resend({
    email,
    options: {
      captchaToken: input.captchaToken,
    },
    type: "signup",
  })

  if (error) {
    throw new AuthServiceError(error.message, 400)
  }

  return {
    message: "Mã xác thực mới đã được gửi đến email của bạn.",
    profile: null,
    session: null,
    user: null,
  } satisfies AuthResult
}

/**
 * Claims a signup role for a Supabase user that just came back from an OAuth
 * provider. Only a brand-new account can claim one: an existing profile is
 * returned untouched, so nobody can flip an account they already use (or one
 * that belongs to someone else) into a locked coach account.
 */
async function claimOAuthSignupRole(accessToken: string, role: string | null | undefined) {
  const authUser = await getVerifiedUser(accessToken)
  const requestedRole = normalizePublicRole(role)

  if (!authUser.email) {
    throw new AuthServiceError("Tài khoản đăng nhập không có email.", 400)
  }

  const existingProfile = await findProfileForAuthUser(authUser, {
    email: normalizeEmail(authUser.email) as string,
    phone: resolveUserPhone(authUser),
    username: resolveUserUsername(authUser),
  })

  if (existingProfile) {
    return {
      claimed: false,
      profile: serializeProfile(existingProfile),
      requiresApproval: existingProfile.coachApprovalStatus === CoachApprovalStatus.pending,
    }
  }

  const profile = await syncProfile(authUser, { role: requestedRole })

  return {
    claimed: profile?.role === requestedRole,
    profile: serializeProfile(profile),
    requiresApproval: profile?.coachApprovalStatus === CoachApprovalStatus.pending,
  }
}

async function loginUser(input: { captchaToken?: string; identifier: string; password: string }) {
  const client = ensureAuthClient()
  const email = await resolveLoginEmail(input.identifier)

  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: input.password,
    options: { captchaToken: input.captchaToken },
  })

  if (error || !data.user) {
    throw new AuthServiceError(error?.message ?? "Không thể đăng nhập.", 401)
  }

  const profile = await syncProfile(data.user)

  if (profile) {
    assertProfileIsActive(profile)
  }

  return {
    message: "Đăng nhập thành công.",
    profile: serializeProfile(profile),
    session: serializeSession(data.session),
    user: serializeAuthUser(data.user),
  } satisfies AuthResult
}

async function refreshAuthSession(input: { accessToken?: string; refreshToken: string }) {
  const client = ensureAuthClient()

  const { data, error } = await client.auth.refreshSession({
    refresh_token: input.refreshToken,
  })

  if (error || !data.user) {
    throw new AuthServiceError(error?.message ?? "Không thể làm mới phiên đăng nhập.", 401)
  }

  const profile = await syncProfile(data.user)

  if (profile) {
    assertProfileIsActive(profile)
  }

  return {
    message: "Phiên đăng nhập đã được làm mới.",
    profile: serializeProfile(profile),
    session: serializeSession(data.session),
    user: serializeAuthUser(data.user),
  } satisfies AuthResult
}

async function getCurrentProfile(accessToken: string) {
  const { authUser, profile } = await loadProfileContext(accessToken)

  if (profile) {
    assertProfileIsActive(profile)
  }

  return {
    profile,
    session: null,
    user: serializeAuthUser(authUser),
  } satisfies AuthResult
}

async function requireCurrentProfile(accessToken: string): Promise<AuthenticatedProfileContext> {
  const { authUser, profile } = await loadProfileContext(accessToken)

  if (!profile) {
    throw new AuthServiceError("Không tìm thấy hồ sơ người dùng.", 404)
  }

  assertProfileIsActive(profile)

  return {
    authUser,
    profile,
  }
}

/** Allergy keywords feed the AI meal-plan food filter; blanks and case-insensitive duplicates are dropped. */
function normalizeFoodAllergies(values: string[]) {
  const seen = new Set<string>()
  return values
    .map((value) => value.trim())
    .filter((value) => {
      const key = value.toLocaleLowerCase("vi")
      if (!value || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 20)
}

function normalizeDietType(value: string | null | undefined): AppUser["dietType"] {
  if (value == null || value === "") return null
  if (value === "vegetarian" || value === "pescatarian") return value
  throw new AuthServiceError("Chế độ ăn không hợp lệ.")
}

async function applyProfileUpdates(authUser: SupabaseUser, profile: AppUser, updates: ProfileUpdateInput) {
  const db = prisma

  if (!db) {
    throw new AuthServiceError("Database is not configured for profile updates.", 500)
  }

  const nextName = sanitizeText(updates.name) ?? profile.name
  let nextAvatar = profile.avatar

  if (updates.avatar !== undefined) {
    nextAvatar = updates.avatar === null || updates.avatar.trim() === "" ? null : sanitizeText(updates.avatar) ?? null
  }

  const nextGoals = Array.isArray(updates.fitnessGoals)
    ? updates.fitnessGoals.map((goal) => goal.trim()).filter(Boolean)
    : profile.fitnessGoals
  const hasPhoneUpdate = updates.phone !== undefined
  const hasUsernameUpdate = updates.username !== undefined
  const hasDailyCalorieGoalUpdate = updates.dailyCalorieGoal !== undefined
  const hasHeightUpdate = updates.heightCm !== undefined
  const hasWeightUnitUpdate = updates.preferredWeightUnit !== undefined
  const hasTargetWeightUpdate = updates.targetWeightKg !== undefined
  const nextPhone = hasPhoneUpdate
    ? updates.phone === null || updates.phone?.trim() === ""
      ? null
      : normalizePhoneNumber(updates.phone)
    : profile.phone
  const nextUsername = hasUsernameUpdate
    ? updates.username === null || updates.username?.trim() === ""
      ? null
      : normalizeUsername(updates.username)
    : profile.username
  const nextDailyCalorieGoal = hasDailyCalorieGoalUpdate
    ? normalizeDailyCalorieGoal(updates.dailyCalorieGoal)
    : profile.dailyCalorieGoal
  const nextHeightCm = hasHeightUpdate ? normalizeHeightCm(updates.heightCm) : profile.heightCm
  const nextWeightUnit = hasWeightUnitUpdate
    ? normalizeWeightUnit(updates.preferredWeightUnit)
    : profile.preferredWeightUnit
  const nextTargetWeightKg = hasTargetWeightUpdate
    ? normalizeTargetWeightKg(updates.targetWeightKg)
    : profile.targetWeightKg
  const hasBirthDateUpdate = updates.birthDate !== undefined
  const hasSexUpdate = updates.sex !== undefined
  const nextFoodAllergies = Array.isArray(updates.foodAllergies)
    ? normalizeFoodAllergies(updates.foodAllergies)
    : profile.foodAllergies
  const nextDietType = updates.dietType !== undefined ? normalizeDietType(updates.dietType) : profile.dietType
  const hasActivityLevelUpdate = updates.activityLevel !== undefined
  const nextBirthDate = hasBirthDateUpdate ? normalizeBirthDate(updates.birthDate) : profile.birthDate
  const nextSex = hasSexUpdate ? normalizeSex(updates.sex) : profile.sex
  const nextActivityLevel = hasActivityLevelUpdate
    ? normalizeActivityLevel(updates.activityLevel)
    : profile.activityLevel

  // Snapshot the user's current weight as the goal starting point whenever the
  // target weight changes. This anchors goal progress to a real baseline that
  // stays stable regardless of which chart range the user is viewing.
  let nextGoalStartWeightKg = profile.goalStartWeightKg
  if (hasTargetWeightUpdate && nextTargetWeightKg !== profile.targetWeightKg) {
    if (nextTargetWeightKg == null) {
      nextGoalStartWeightKg = null
    } else {
      const latest = await db.bodyMetricEntry.findFirst({
        orderBy: { recordedAt: "desc" },
        select: { weightKg: true },
        where: { traineeId: profile.id, weightKg: { not: null } },
      })
      nextGoalStartWeightKg = latest?.weightKg ?? profile.goalStartWeightKg ?? null
    }
  }

  if (nextPhone) {
    const existingPhoneOwner = await db.user.findFirst({
      select: {
        id: true,
      },
      where: {
        id: {
          not: profile.id,
        },
        phone: nextPhone,
      },
    })

    if (existingPhoneOwner) {
      throw new AuthServiceError("Số điện thoại này đã được sử dụng.")
    }
  }

  if (nextUsername) {
    const existingUsernameOwner = await db.user.findFirst({
      select: {
        id: true,
      },
      where: {
        id: {
          not: profile.id,
        },
        username: nextUsername,
      },
    })

    if (existingUsernameOwner) {
      throw new AuthServiceError("Username này đã được sử dụng.")
    }
  }

  const updatedProfile = await db.user.update({
    data: {
      activityLevel: nextActivityLevel,
      avatar: nextAvatar,
      birthDate: nextBirthDate,
      dailyCalorieGoal: nextDailyCalorieGoal,
      dietType: nextDietType,
      fitnessGoals: nextGoals,
      foodAllergies: nextFoodAllergies,
      goalStartWeightKg: nextGoalStartWeightKg,
      heightCm: nextHeightCm,
      name: nextName,
      phone: nextPhone,
      preferredWeightUnit: nextWeightUnit,
      sex: nextSex,
      targetWeightKg: nextTargetWeightKg,
      username: nextUsername,
    },
    where: {
      id: profile.id,
    },
  })

  if (supabaseAdmin) {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
      user_metadata: {
        ...authUser.user_metadata,
        avatar_url: nextAvatar ?? undefined,
        dailyCalorieGoal: nextDailyCalorieGoal,
        fitnessGoals: nextGoals,
        full_name: nextName,
        heightCm: nextHeightCm,
        name: nextName,
        phone: nextPhone ?? undefined,
        preferredWeightUnit: nextWeightUnit,
        targetWeightKg: nextTargetWeightKg,
        username: nextUsername,
      },
    })

    if (error != null) {
      throw new AuthServiceError(error.message, 400)
    }
  }

  return updatedProfile
}

async function updateCurrentProfile(accessToken: string, updates: ProfileUpdateInput) {
  const authUser = await getVerifiedUser(accessToken)

  if (!prisma || !authUser.email) {
    throw new AuthServiceError("Database is not configured for profile updates.", 500)
  }

  const profile = await syncProfile(authUser)

  if (!profile) {
    throw new AuthServiceError("Không tìm thấy hồ sơ người dùng.", 404)
  }

  const updatedProfile = await applyProfileUpdates(authUser, profile, updates)
  invalidateProfileContextCache()

  return {
    message: "Hồ sơ đã được cập nhật.",
    profile: serializeProfile(updatedProfile),
    session: null,
    user: serializeAuthUser(authUser),
  } satisfies AuthResult
}

async function uploadCurrentProfileAvatar(
  accessToken: string,
  input: {
    dataUrl: string
    fileName?: string | null
  },
) {
  const authUser = await getVerifiedUser(accessToken)

  if (!prisma || !authUser.email) {
    throw new AuthServiceError("Database is not configured for avatar uploads.", 500)
  }

  if (!supabaseAdmin) {
    throw new AuthServiceError("Supabase Storage chưa được cấu hình.", 500)
  }

  const profile = await syncProfile(authUser)

  if (!profile) {
    throw new AuthServiceError("Không tìm thấy hồ sơ người dùng.", 404)
  }

  await ensureAvatarBucket()

  const { buffer, contentType } = parseAvatarDataUrl(input.dataUrl)
  const objectPath = createAvatarObjectPath(profile.id, contentType)
  const previousAvatarPath = extractManagedAvatarPath(profile.avatar)
  const bucket = supabaseAdmin.storage.from(AVATAR_BUCKET)

  const { error: uploadError } = await bucket.upload(objectPath, buffer, {
    cacheControl: "31536000",
    contentType,
    upsert: false,
  })

  if (uploadError) {
    throw new AuthServiceError(uploadError.message, 400)
  }

  const {
    data: { publicUrl },
  } = bucket.getPublicUrl(objectPath)

  try {
    const updatedProfile = await applyProfileUpdates(authUser, profile, {
      avatar: publicUrl,
    })
    invalidateProfileContextCache()

    if (previousAvatarPath && previousAvatarPath !== objectPath) {
      void removeAvatarObject(previousAvatarPath)
    }

    return {
      message: "Ảnh đại diện đã được cập nhật.",
      profile: serializeProfile(updatedProfile),
      session: null,
      user: serializeAuthUser(authUser),
    } satisfies AuthResult
  } catch (error) {
    await removeAvatarObject(objectPath)
    throw error
  }
}

async function requestPasswordReset(input: { captchaToken?: string; email: string; redirectTo?: string }) {
  let email: string

  try {
    email = await resolveLoginEmail(input.email)
  } catch (error) {
    if (error instanceof AuthServiceError && error.status === 401) {
      return getPasswordResetSuccessResult()
    }

    throw error
  }

  const redirectTo = getPasswordResetRedirectUrl(input.redirectTo)
  const client = ensureAuthClient()

  async function sendWithSupabase() {
    const { error } = await client.auth.resetPasswordForEmail(email, {
      captchaToken: input.captchaToken,
      redirectTo,
    })

    if (error) {
      throw new AuthServiceError(error.message, 400)
    }

    return getPasswordResetSuccessResult()
  }

  return sendWithSupabase()
}

async function verifyRecoveryOtp(input: { identifier: string; token: string }) {
  const client = ensureAuthClient()
  const token = normalizeOtpToken(input.token)
  let email: string

  try {
    email = await resolveLoginEmail(input.identifier)
  } catch (error) {
    if (error instanceof AuthServiceError && error.status === 401) {
      throw new AuthServiceError("Mã xác thực không đúng hoặc đã hết hạn.", 400)
    }

    throw error
  }

  const { data, error } = await client.auth.verifyOtp({
    email,
    token,
    type: "recovery",
  })

  if (error || !data.user || !data.session) {
    throw new AuthServiceError("Mã xác thực không đúng hoặc đã hết hạn.", 400)
  }

  const profile = await syncProfile(data.user)

  if (profile) {
    assertProfileIsActive(profile)
  }

  return {
    message: "Xác thực mã thành công. Vui lòng nhập mật khẩu mới.",
    profile: serializeProfile(profile),
    session: serializeSession(data.session),
    user: serializeAuthUser(data.user),
  } satisfies AuthResult
}

async function logoutCurrentSession(accessToken: string) {
  await getVerifiedUser(accessToken)
  invalidateCachedProfileToken(accessToken)

  return {
    message: "Đăng xuất thiết bị hiện tại thành công.",
    profile: null,
    session: null,
    user: null,
  } satisfies AuthResult
}

export {
  AuthServiceError,
  claimOAuthSignupRole,
  getCurrentProfile,
  invalidateProfileContextCache,
  loginUser,
  logoutCurrentSession,
  refreshAuthSession,
  registerUser,
  requireCurrentProfile,
  requestPasswordReset,
  resendSignupOtp,
  serializeProfile,
  type AuthenticatedProfileContext,
  type SerializedProfile,
  uploadCurrentProfileAvatar,
  updateCurrentProfile,
  verifyRecoveryOtp,
  verifySignupOtp,
}
