import {
  FoodCategory,
  FoodReviewStatus,
  FoodSource,
  MealStatus,
  MealType,
  NotificationStatus,
  NotificationType,
  Prisma,
  UserRole,
} from "@prisma/client"

import { CACHE_KEYS, FOOD_CATALOG_TTL_MS, libraryCache } from "../lib/library-cache"
import { buildFoodSlug, normalizeFoodSearch, parseServingLabel, roundNutrition } from "../lib/nutrition/food-utils"
import { isNutrientCode, scaleNutrients, type NutrientAmounts } from "../lib/nutrition/nutrients"
import { prisma } from "../lib/prisma"
import { toZonedDateKey } from "../lib/time-zone"
import { AuthServiceError, type SerializedProfile } from "./auth.service"
import { getDayTracking, keepDayType } from "./daily-tracking.service"
import { MEAL_WITH_FOOD_INCLUDE, serializeMealRecord, type MealWithFoodRecord } from "./meal-log.service"
import { buildDayMicronutrients } from "./nutrition-intake.service"
import { getNutritionTargetsForDay, getNutritionTargetsForRange, type NutritionTargetOwner } from "./nutrition-targets.service"


const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Bữa sáng",
  dinner: "Bữa tối",
  lunch: "Bữa trưa",
  snack: "Ăn vặt",
}

const MEAL_ORDER: MealType[] = [MealType.breakfast, MealType.lunch, MealType.dinner, MealType.snack]

type NutritionTotals = {
  calories: number
  carbs: number
  fat: number
  fiber: number
  protein: number
  sodium: number
  sugar: number
}

function ensurePrisma() {
  if (!prisma) {
    throw new AuthServiceError("Database is not configured.", 500)
  }

  return prisma
}

function emptyTotals(): NutritionTotals {
  return {
    calories: 0,
    carbs: 0,
    fat: 0,
    fiber: 0,
    protein: 0,
    sodium: 0,
    sugar: 0,
  }
}

function parseDateKey(value?: unknown) {
  if (value == null || value === "") {
    // "Today" is the client's calendar day, not the server's or UTC's.
    return new Date(`${toZonedDateKey(new Date())}T00:00:00.000Z`)
  }

  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new AuthServiceError("date phải có định dạng YYYY-MM-DD.", 400)
  }

  const parsed = new Date(`${value}T00:00:00.000Z`)

  if (Number.isNaN(parsed.getTime())) {
    throw new AuthServiceError("date không hợp lệ.", 400)
  }

  return parsed
}

function formatDateKey(value: Date) {
  return value.toISOString().slice(0, 10)
}

function parseMealType(value: unknown) {
  if (value == null) {
    return MealType.breakfast
  }

  if (!Object.values(MealType).includes(value as MealType)) {
    throw new AuthServiceError("mealType không hợp lệ.", 400)
  }

  return value as MealType
}

function parseFoodCategory(value: unknown) {
  if (value == null || value === "" || value === "all") {
    return undefined
  }

  if (!Object.values(FoodCategory).includes(value as FoodCategory)) {
    throw new AuthServiceError("category không hợp lệ.", 400)
  }

  return value as FoodCategory
}

function parsePositiveNumber(value: unknown, field: string, max = 10000) {
  const parsed = Number(value)

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new AuthServiceError(`${field} phải lớn hơn 0.`, 400)
  }

  if (parsed > max) {
    throw new AuthServiceError(`${field} không được vượt quá ${max}.`, 400)
  }

  return parsed
}

function parseOptionalMacro(value: unknown) {
  if (value == null || value === "") {
    return undefined
  }

  const parsed = Number(value)

  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new AuthServiceError("Giá trị dinh dưỡng không hợp lệ.", 400)
  }

  return roundNutrition(parsed)
}

function sanitizeText(value: unknown, field: string) {
  if (typeof value !== "string") {
    throw new AuthServiceError(`${field} không hợp lệ.`, 400)
  }

  const trimmed = value.trim()

  if (!trimmed) {
    throw new AuthServiceError(`${field} không được để trống.`, 400)
  }

  return trimmed
}

function sumItems(items: Array<Partial<Record<keyof NutritionTotals, number | null>>>) {
  return items.reduce<NutritionTotals>((totals, item) => {
    totals.calories += item.calories ?? 0
    totals.carbs += item.carbs ?? 0
    totals.fat += item.fat ?? 0
    totals.fiber += item.fiber ?? 0
    totals.protein += item.protein ?? 0
    totals.sodium += item.sodium ?? 0
    totals.sugar += item.sugar ?? 0
    return totals
  }, emptyTotals())
}

function serializeFood(food: {
  calories: number
  carbs: number | null
  category: FoodCategory
  fat: number | null
  fiber?: number | null
  id: string
  name: string
  nameEn?: string | null
  protein: number | null
  reviewNote?: string | null
  servingAmount: number
  servingGrams?: number | null
  servingLabel: string
  servingUnit: string
  slug: string
  sodium?: number | null
  source: FoodSource
  sugar?: number | null
  reviewStatus: FoodReviewStatus
}) {
  return {
    calories: food.calories,
    carbs: food.carbs ?? 0,
    category: food.category,
    fat: food.fat ?? 0,
    fiber: food.fiber ?? undefined,
    id: food.id,
    name: food.name,
    nameEn: food.nameEn ?? undefined,
    protein: food.protein ?? 0,
    // Why an admin sent a custom food back; only its owner ever sees their own foods.
    reviewNote: food.source === FoodSource.user ? (food.reviewNote ?? undefined) : undefined,
    servingAmount: food.servingAmount,
    servingGrams: food.servingGrams ?? undefined,
    servingLabel: food.servingLabel,
    servingUnit: food.servingUnit,
    slug: food.slug,
    sodium: food.sodium ?? undefined,
    source: food.source,
    sugar: food.sugar ?? undefined,
    reviewStatus: food.reviewStatus,
  }
}

function emptyMealSection(type: MealType) {
  return {
    calories: 0,
    carbs: 0,
    fat: 0,
    fiber: 0,
    id: undefined,
    items: [],
    name: MEAL_LABELS[type],
    protein: 0,
    sodium: 0,
    sugar: 0,
    type,
  }
}

function serializeMealSection(meal: MealWithFoodRecord) {
  const serialized = serializeMealRecord(meal)

  return {
    ...serialized,
    carbs: serialized.carbs ?? 0,
    fat: serialized.fat ?? 0,
    fiber: serialized.fiber ?? 0,
    protein: serialized.protein ?? 0,
    sodium: serialized.sodium ?? 0,
    sugar: serialized.sugar ?? 0,
  }
}

/** Nutrition reads only need identity and goals, so a coach can load a trainee's day too. */
type NutritionOwner = NutritionTargetOwner & Partial<Pick<SerializedProfile, "sex" | "birthDate">>

async function listRecentFoodsForUser(profile: Pick<NutritionOwner, "id">) {
  const db = ensurePrisma()
  const recentItems = await db.mealFoodItem.findMany({
    include: {
      food: true,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 40,
    where: {
      meal: {
        userId: profile.id,
        status: {
          not: MealStatus.planned,
        },
      },
    },
  })
  const seenFoodIds = new Set<string>()
  const foods: Array<ReturnType<typeof serializeFood>> = []

  for (const item of recentItems) {
    if (seenFoodIds.has(item.foodId)) {
      continue
    }

    seenFoodIds.add(item.foodId)
    foods.push(serializeFood(item.food))

    if (foods.length >= 10) {
      break
    }
  }

  return foods
}

type LastPortion = { amountUnit: string; amountValue: number }

/**
 * The amount each food was last logged at, so picking it again starts from
 * what the trainee actually eats rather than one default serving. Covers the
 * last few hundred logged items — plenty for anything eaten regularly.
 */
async function listLastPortionsForUser(profile: Pick<NutritionOwner, "id">) {
  const db = ensurePrisma()
  const items = await db.mealFoodItem.findMany({
    orderBy: { createdAt: "desc" },
    select: { amountUnit: true, amountValue: true, foodId: true },
    take: 300,
    where: { meal: { status: { not: MealStatus.planned }, userId: profile.id } },
  })
  const portions: Record<string, LastPortion> = {}

  for (const item of items) {
    if (!portions[item.foodId] && item.amountValue > 0) {
      portions[item.foodId] = { amountUnit: item.amountUnit, amountValue: item.amountValue }
    }
  }

  return portions
}

async function listNutritionDayForUser(profile: NutritionOwner, rawDate?: unknown) {
  const db = ensurePrisma()
  const loggedDate = parseDateKey(rawDate)
  const [meals, recentFoods, lastPortions, dayTargets, tracking] = await Promise.all([
    db.meal.findMany({
      include: MEAL_WITH_FOOD_INCLUDE,
      orderBy: {
        type: "asc",
      },
      where: {
        loggedDate,
        userId: profile.id,
      },
    }),
    listRecentFoodsForUser(profile),
    listLastPortionsForUser(profile),
    getNutritionTargetsForDay(profile, formatDateKey(loggedDate)),
    getDayTracking(profile.id, formatDateKey(loggedDate)),
  ])
  const consumedMeals = meals.filter((meal) => meal.status === MealStatus.consumed)
  const plannedMeals = meals.filter((meal) => meal.status === MealStatus.planned)
  const mealsByType = new Map(consumedMeals.map((meal) => [meal.type, meal]))
  const sections = MEAL_ORDER.map((type) => {
    const meal = mealsByType.get(type)
    return meal ? serializeMealSection(meal as MealWithFoodRecord) : emptyMealSection(type)
  })
  const totals = sumItems(sections)
  const { fiber, micronutrients, nutrientCoverage } = await buildDayMicronutrients(
    db,
    profile,
    dayTargets.calories,
    consumedMeals.flatMap((meal) => meal.items),
  )

  const { dayType, source: targetSource, ...targets } = dayTargets

  return {
    date: formatDateKey(loggedDate),
    dayType,
    lastPortions,
    meals: sections,
    micronutrients,
    nutrientCoverage,
    plannedMeals: plannedMeals.map((meal) => serializeMealSection(meal as MealWithFoodRecord)),
    recentFoods,
    targets: { ...targets, fiber: fiber.target },
    targetSource,
    totals: {
      calories: roundNutrition(totals.calories, 0),
      carbs: roundNutrition(totals.carbs),
      fat: roundNutrition(totals.fat),
      // Fiber now comes from the nutrient snapshots; the old column was never filled.
      fiber: fiber.amount,
      protein: roundNutrition(totals.protein),
      sodium: roundNutrition(totals.sodium, 0),
      sugar: roundNutrition(totals.sugar),
    },
    tracking,
  }
}

/**
 * Calories eaten on each day of the Monday–Sunday week containing `rawDate`,
 * for the week strip above the day view. One grouped query, not seven day loads.
 */
async function listNutritionWeekForUser(profile: NutritionOwner, rawDate?: unknown) {
  const db = ensurePrisma()
  const date = parseDateKey(rawDate)
  const mondayOffset = (date.getUTCDay() + 6) % 7
  const start = new Date(date.getTime() - mondayOffset * 86_400_000)
  const end = new Date(start.getTime() + 6 * 86_400_000)
  const [totals, targets] = await Promise.all([
    db.meal.groupBy({
      _sum: { calories: true },
      by: ["loggedDate"],
      where: { loggedDate: { gte: start, lte: end }, status: MealStatus.consumed, userId: profile.id },
    }),
    getNutritionTargetsForRange(profile, formatDateKey(start), formatDateKey(end)),
  ])
  const byDate = new Map(totals.map((row) => [formatDateKey(row.loggedDate), row._sum.calories ?? 0]))

  return {
    days: Array.from({ length: 7 }, (_, index) => {
      const key = formatDateKey(new Date(start.getTime() + index * 86_400_000))
      const { calories: targetCalories, dayType, source: targetSource } = targets.get(key)!
      return { calories: roundNutrition(byDate.get(key) ?? 0, 0), date: key, dayType, targetCalories, targetSource }
    }),
    // One number for the whole week, for app versions that predate the target on each day.
    targetCalories: (targets.get(toZonedDateKey(new Date())) ?? targets.get(formatDateKey(date))!).calories,
  }
}

async function listFoodsForUser(profile: SerializedProfile, options?: { category?: unknown; query?: unknown }) {
  const db = ensurePrisma()
  const query = typeof options?.query === "string" ? normalizeFoodSearch(options.query) : ""
  const category = parseFoodCategory(options?.category)

  // Admin-approved custom foods are promoted to system foods; that write
  // invalidates this cache immediately.
  const systemFoods = await libraryCache.getOrLoad(CACHE_KEYS.systemFoods, FOOD_CATALOG_TTL_MS, () =>
    db.food.findMany({
      orderBy: { name: "asc" },
      where: { source: FoodSource.system },
    }),
  )

  // The user's own foods are few and mutable — fetch them live.
  const userFoods = await db.food.findMany({
    orderBy: { name: "asc" },
    where: {
      createdById: profile.id,
      source: FoodSource.user,
    },
  })

  const matches = (food: { category: FoodCategory; name: string; nameEn: string | null }) =>
    (!category || food.category === category) &&
    (!query || normalizeFoodSearch(food.name).includes(query) || (food.nameEn != null && normalizeFoodSearch(food.nameEn).includes(query)))

  // Mirror the original ordering exactly: source asc (system before user), then
  // name asc, capped at 80. Both source lists are already name-sorted, so a plain
  // system-then-user concat reproduces it.
  const merged = [...systemFoods.filter(matches), ...userFoods.filter(matches)].slice(0, 80)

  return merged.map(serializeFood)
}

/**
 * The editable fields of a custom food, validated. Creating a food, its owner
 * correcting it and an admin correcting it before approval all go through
 * here, so the three can never accept different shapes of data.
 */
function parseFoodDetails(input: Record<string, unknown>) {
  const name = sanitizeText(input.name, "Tên món")
  const servingLabel = sanitizeText(input.servingLabel, "Khẩu phần")
  const serving = parseServingLabel(servingLabel)
  return {
    calories: roundNutrition(parsePositiveNumber(input.calories, "Calo", 10000)),
    carbs: parseOptionalMacro(input.carbs) ?? 0,
    category: parseFoodCategory(input.category) ?? FoodCategory.dish,
    fat: parseOptionalMacro(input.fat) ?? 0,
    name,
    nameEn: typeof input.nameEn === "string" && input.nameEn.trim() ? input.nameEn.trim().slice(0, 120) : null,
    protein: parseOptionalMacro(input.protein) ?? 0,
    servingAmount: serving.servingAmount,
    servingLabel,
    servingUnit: serving.servingUnit,
  }
}

/** Puts a submitted (or resubmitted) custom food in front of every active admin. */
async function notifyAdminsOfFoodSubmission(
  tx: Prisma.TransactionClient,
  profile: Pick<SerializedProfile, "id" | "name">,
  food: { id: string; name: string },
  submittedAt: Date,
) {
  const admins = await tx.user.findMany({
    select: { id: true },
    where: { isActive: true, role: UserRole.admin },
  })

  if (admins.length === 0) return

  await tx.notification.createMany({
    data: admins.map((admin) => ({
      channel: "in_app" as const,
      message: `${profile.name} đã gửi món “${food.name}” để xét duyệt.`,
      metadata: {
        creatorId: profile.id,
        foodId: food.id,
        kind: "custom_food_review",
        url: "/admin?s=foods",
      },
      relatedEntityId: food.id,
      relatedEntityType: "food_review",
      scheduledFor: submittedAt,
      sentAt: submittedAt,
      status: NotificationStatus.sent,
      title: "Có món ăn tuỳ chỉnh chờ duyệt",
      type: NotificationType.general,
      userId: admin.id,
    })),
  })
}

/** Back in the review queue as if newly submitted: a changed food needs a fresh look. */
const RESUBMITTED_FOOD_REVIEW = {
  isVerified: false,
  reviewNote: null,
  reviewedAt: null,
  reviewedById: null,
  reviewStatus: FoodReviewStatus.pending,
  source: FoodSource.user,
} satisfies Prisma.FoodUncheckedUpdateInput

async function createFoodForUser(profile: SerializedProfile, input: Record<string, unknown>) {
  const db = ensurePrisma()
  const details = parseFoodDetails(input)
  const slug = buildFoodSlug(details.name, { userId: profile.id })

  const submittedAt = new Date()
  const food = await db.$transaction(async (tx) => {
    const savedFood = await tx.food.upsert({
      create: {
        ...details,
        createdById: profile.id,
        reviewStatus: FoodReviewStatus.pending,
        slug,
        source: FoodSource.user,
      },
      update: { ...details, ...RESUBMITTED_FOOD_REVIEW },
      where: {
        slug,
      },
    })

    await notifyAdminsOfFoodSubmission(tx, profile, savedFood, submittedAt)
    return savedFood
  })

  return serializeFood(food)
}

/**
 * The owner correcting a custom food they created. Only foods still private to
 * them can change here — once approved a food belongs to the shared library
 * and only an admin edits it. Any edit sends it back for review; logged meals
 * keep the numbers they were logged with.
 */
async function updateFoodForUser(profile: SerializedProfile, foodId: string, input: Record<string, unknown>) {
  const db = ensurePrisma()
  const details = parseFoodDetails(input)
  const existing = await db.food.findFirst({
    select: { reviewStatus: true },
    where: { createdById: profile.id, id: foodId, source: FoodSource.user },
  })

  if (!existing) {
    throw new AuthServiceError("Không tìm thấy món của bạn, hoặc món đã được duyệt vào thư viện chung.", 404)
  }

  const food = await db.$transaction(async (tx) => {
    const savedFood = await tx.food.update({
      data: { ...details, ...RESUBMITTED_FOOD_REVIEW },
      where: { id: foodId },
    })
    // A rejected food coming back is a new submission; a pending one is already queued.
    if (existing.reviewStatus === FoodReviewStatus.rejected) {
      await notifyAdminsOfFoodSubmission(tx, profile, savedFood, new Date())
    }
    return savedFood
  })

  return serializeFood(food)
}

type AmountUnit = "serving" | "g" | "ml"

/**
 * Coerces a caller-supplied unit to one the nutrition math understands.
 * Anything else — including free-form units an AI model invents ("ly", "tô",
 * "100 g") — falls back to "serving".
 */
function normalizeAmountUnit(value: unknown): AmountUnit {
  const unit = typeof value === "string" ? value.trim().toLowerCase() : ""
  return unit === "g" || unit === "ml" ? unit : "serving"
}

function calculateItemNutrition(
  food: {
    calories: number
    carbs: number | null
    fat: number | null
    fiber: number | null
    protein: number | null
    servingAmount: number
    servingGrams: number | null
    servingUnit: string
    sodium: number | null
    sugar: number | null
    /** Per-serving micronutrients; absent or empty means the food has none recorded. */
    nutrients?: Array<{ amount: number; nutrientCode: string }>
  },
  input: {
    amountUnit: string
    amountValue: number
  },
) {
  const amountUnit = normalizeAmountUnit(input.amountUnit)
  // Grams work against the serving's own weight, so a portion sold by the bowl
  // can still be logged as "500 g". Foods with no recorded weight fall through
  // to the older rules and stay counted in servings.
  const multiplier =
    amountUnit === "g" && food.servingGrams != null && food.servingGrams > 0
      ? input.amountValue / food.servingGrams
      : amountUnit !== "serving" && food.servingUnit === amountUnit && food.servingAmount > 0
        ? input.amountValue / food.servingAmount
        : input.amountValue
  const amountLabel = amountUnit === "serving" ? (input.amountValue === 1 ? undefined : `×${input.amountValue}`) : `${input.amountValue} ${amountUnit}`

  return {
    amountLabel,
    amountUnit,
    calories: roundNutrition(food.calories * multiplier),
    nutrients: scaleFoodNutrients(food.nutrients, multiplier),
    carbs: roundNutrition((food.carbs ?? 0) * multiplier),
    fat: roundNutrition((food.fat ?? 0) * multiplier),
    fiber: food.fiber == null ? undefined : roundNutrition(food.fiber * multiplier),
    protein: roundNutrition((food.protein ?? 0) * multiplier),
    quantity: roundNutrition(multiplier, 4),
    sodium: food.sodium == null ? undefined : roundNutrition(food.sodium * multiplier, 0),
    sugar: food.sugar == null ? undefined : roundNutrition(food.sugar * multiplier),
    // Recorded for every food whose serving has a known weight, not just the
    // ones the caller happened to express in grams.
    weightGrams:
      food.servingGrams != null && food.servingGrams > 0
        ? roundNutrition(food.servingGrams * multiplier)
        : amountUnit === "g"
          ? input.amountValue
          : undefined,
  }
}

/** Snapshot for `MealFoodItem.nutrients`, or undefined when the food has no nutrient data. */
function scaleFoodNutrients(rows: Array<{ amount: number; nutrientCode: string }> | undefined, multiplier: number) {
  if (!rows || rows.length === 0) return undefined
  const perServing: NutrientAmounts = {}
  for (const row of rows) {
    if (isNutrientCode(row.nutrientCode)) perServing[row.nutrientCode] = row.amount
  }
  return scaleNutrients(perServing, multiplier)
}

const FOOD_NUTRIENTS_INCLUDE = { nutrients: { select: { amount: true, nutrientCode: true } } } satisfies Prisma.FoodInclude

async function recalculateMeal(mealId: string) {
  const db = ensurePrisma()
  const items = await db.mealFoodItem.findMany({
    select: {
      calories: true,
      carbs: true,
      fat: true,
      fiber: true,
      protein: true,
      sodium: true,
      sugar: true,
    },
    where: {
      mealId,
    },
  })
  const totals = sumItems(items)

  return db.meal.update({
    data: {
      calories: roundNutrition(totals.calories),
      carbs: roundNutrition(totals.carbs),
      fat: roundNutrition(totals.fat),
      fiber: roundNutrition(totals.fiber),
      protein: roundNutrition(totals.protein),
      sodium: roundNutrition(totals.sodium, 0),
      sugar: roundNutrition(totals.sugar),
    },
    include: MEAL_WITH_FOOD_INCLUDE,
    where: {
      id: mealId,
    },
  })
}

async function addMealItemForUser(profile: SerializedProfile, input: Record<string, unknown>, transaction?: Prisma.TransactionClient) {
  const db = transaction ?? ensurePrisma()
  const loggedDate = parseDateKey(input.date)
  const type = parseMealType(input.mealType)
  const status = input.status === MealStatus.planned ? MealStatus.planned : MealStatus.consumed
  const foodId = sanitizeText(input.foodId, "foodId")
  const amountValue = parsePositiveNumber(input.amountValue, "amountValue", 5000)
  const amountUnit = normalizeAmountUnit(input.amountUnit)
  const food = await db.food.findFirst({
    include: FOOD_NUTRIENTS_INCLUDE,
    where: {
      id: foodId,
      OR: [
        { source: FoodSource.system },
        {
          createdById: profile.id,
          source: FoodSource.user,
        },
      ],
    },
  })

  if (!food) {
    throw new AuthServiceError("Không tìm thấy món ăn.", 404)
  }

  const calculated = calculateItemNutrition(food, { amountUnit, amountValue })
  const newItem = {
    amountLabel: calculated.amountLabel,
    amountUnit: calculated.amountUnit,
    amountValue,
    calories: calculated.calories,
    carbs: calculated.carbs,
    fat: calculated.fat,
    fiber: calculated.fiber,
    foodId: food.id,
    foodNameSnapshot: food.name,
    nutrients: calculated.nutrients,
    protein: calculated.protein,
    quantity: calculated.quantity,
    sodium: calculated.sodium,
    sugar: calculated.sugar,
    weightGrams: calculated.weightGrams,
  }

  // Before the food is written, so a failure here leaves nothing half saved.
  if (status === MealStatus.consumed) await keepDayType(db, profile, formatDateKey(loggedDate))

  // Create the meal (if missing) and attach the new item in a single round-trip
  // via a nested write, then recompute totals from the returned items — avoiding
  // a separate item insert and a separate findMany.
  const mealWithItems = await db.meal.upsert({
    create: {
      calories: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
      items: {
        create: newItem,
      },
      loggedDate,
      name: MEAL_LABELS[type],
      protein: 0,
      recordedAt: new Date(),
      sodium: 0,
      sugar: 0,
      type,
      status,
      userId: profile.id,
    },
    include: MEAL_WITH_FOOD_INCLUDE,
    update: {
      items: {
        create: newItem,
      },
      name: MEAL_LABELS[type],
    },
    where: {
      userId_loggedDate_type_status: {
        loggedDate,
        status,
        type,
        userId: profile.id,
      },
    },
  })

  const totals = sumItems(mealWithItems.items)
  const roundedTotals = {
    calories: roundNutrition(totals.calories),
    carbs: roundNutrition(totals.carbs),
    fat: roundNutrition(totals.fat),
    fiber: roundNutrition(totals.fiber),
    protein: roundNutrition(totals.protein),
    sodium: roundNutrition(totals.sodium, 0),
    sugar: roundNutrition(totals.sugar),
  }

  // Persist the recomputed totals with a lightweight write (no include) and build
  // the response from the already-fetched meal+items instead of re-querying.
  await db.meal.update({
    data: roundedTotals,
    where: {
      id: mealWithItems.id,
    },
  })

  return serializeMealSection({ ...mealWithItems, ...roundedTotals } as MealWithFoodRecord)
}

/** Moves planned meals into the food diary — one meal type when given, otherwise the whole day. */
async function consumePlannedMealsForUser(profile: SerializedProfile, rawDate?: unknown, rawMealType?: unknown) {
  const db = ensurePrisma()
  const loggedDate = parseDateKey(rawDate)
  const mealType = rawMealType == null ? undefined : parseMealType(rawMealType)

  await db.$transaction(async (tx) => {
    const plannedMeals = await tx.meal.findMany({
      include: { items: true },
      where: { loggedDate, status: MealStatus.planned, userId: profile.id, ...(mealType ? { type: mealType } : {}) },
    })

    if (plannedMeals.length === 0) {
      throw new AuthServiceError("Không có thực đơn dự kiến để xác nhận.", 404)
    }

    await keepDayType(tx, profile, formatDateKey(loggedDate))

    for (const planned of plannedMeals) {
      const consumed = await tx.meal.upsert({
        create: {
          calories: 0,
          carbs: 0,
          fat: 0,
          fiber: 0,
          loggedDate,
          name: planned.name,
          protein: 0,
          recordedAt: new Date(),
          sodium: 0,
          status: MealStatus.consumed,
          sugar: 0,
          type: planned.type,
          userId: profile.id,
        },
        update: { name: planned.name, recordedAt: new Date() },
        where: {
          userId_loggedDate_type_status: {
            loggedDate,
            status: MealStatus.consumed,
            type: planned.type,
            userId: profile.id,
          },
        },
      })

      await tx.mealFoodItem.updateMany({ where: { mealId: planned.id }, data: { mealId: consumed.id } })
      await tx.meal.delete({ where: { id: planned.id } })
      const items = await tx.mealFoodItem.findMany({ where: { mealId: consumed.id } })
      const totals = sumItems(items)
      await tx.meal.update({
        data: {
          calories: roundNutrition(totals.calories), carbs: roundNutrition(totals.carbs), fat: roundNutrition(totals.fat),
          fiber: roundNutrition(totals.fiber), protein: roundNutrition(totals.protein), sodium: roundNutrition(totals.sodium, 0), sugar: roundNutrition(totals.sugar),
        },
        where: { id: consumed.id },
      })
    }
  })

  return listNutritionDayForUser(profile, formatDateKey(loggedDate))
}

type MealItemAccess = {
  /** Restricts the item to planned meals, so a coach cannot edit what a trainee actually ate. */
  plannedOnly?: boolean
}

async function findOwnedMealItem(ownerId: string, itemId: string, access: MealItemAccess) {
  const db = ensurePrisma()
  const item = await db.mealFoodItem.findFirst({
    include: {
      food: { include: FOOD_NUTRIENTS_INCLUDE },
    },
    where: {
      id: itemId,
      meal: {
        userId: ownerId,
        ...(access.plannedOnly ? { status: MealStatus.planned } : {}),
      },
    },
  })

  if (!item) {
    throw new AuthServiceError("Không tìm thấy món trong bữa ăn.", 404)
  }

  return item
}

async function deleteMealItemForOwner(ownerId: string, itemId: string, access: MealItemAccess = {}) {
  const db = ensurePrisma()
  const item = await findOwnedMealItem(ownerId, itemId, access)

  await db.mealFoodItem.delete({
    where: {
      id: itemId,
    },
  })

  return serializeMealSection((await recalculateMeal(item.mealId)) as MealWithFoodRecord)
}

function deleteMealItemForUser(profile: SerializedProfile, itemId: string) {
  return deleteMealItemForOwner(profile.id, itemId)
}

async function updateMealItemAmountForOwner(ownerId: string, itemId: string, amountValue: number, access: MealItemAccess = {}) {
  const db = ensurePrisma()
  const item = await findOwnedMealItem(ownerId, itemId, access)
  const amount = parsePositiveNumber(amountValue, "amountValue", 5000)
  const calculated = calculateItemNutrition(item.food, { amountUnit: item.amountUnit, amountValue: amount })

  await db.mealFoodItem.update({
    data: {
      amountLabel: calculated.amountLabel ?? null,
      amountValue: amount,
      calories: calculated.calories,
      carbs: calculated.carbs,
      fat: calculated.fat,
      fiber: calculated.fiber ?? null,
      nutrients: calculated.nutrients ?? Prisma.DbNull,
      protein: calculated.protein,
      quantity: calculated.quantity,
      sodium: calculated.sodium ?? null,
      sugar: calculated.sugar ?? null,
      weightGrams: calculated.weightGrams ?? null,
    },
    where: {
      id: itemId,
    },
  })

  return serializeMealSection((await recalculateMeal(item.mealId)) as MealWithFoodRecord)
}

export {
  addMealItemForUser,
  consumePlannedMealsForUser,
  calculateItemNutrition,
  createFoodForUser,
  deleteMealItemForOwner,
  parseFoodDetails,
  updateFoodForUser,
  deleteMealItemForUser,
  listFoodsForUser,
  listNutritionDayForUser,
  listNutritionWeekForUser,
  normalizeAmountUnit,
  updateMealItemAmountForOwner,
  type AmountUnit,
  type NutritionOwner,
}
