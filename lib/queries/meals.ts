"use client"

import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useUserQuery as useQuery, userQueryKey } from "./scoped"

import { useAuth } from "@/components/providers/auth-provider"
import { queryKeys } from "@/lib/queries/keys"
import { requireAccessToken } from "@/lib/queries/token"
import { addMealItem, consumePlannedMeals, createCustomFood, deleteMealItem, fetchFoods, fetchNutritionDay, lookupFoodNutrition, saveDayTracking, updateMealItemAmount, fetchNutritionInsight, fetchNutritionWeek, createNutritionInsight, updateCustomFood } from "@/lib/fitness/api"
import type { NutritionFood } from "@/lib/types"
type NutritionDay = Awaited<ReturnType<typeof fetchNutritionDay>>

/** Meal logging is bursty and the mutations invalidate precisely; this is a backstop. */
const NUTRITION_STALE_TIME_MS = 30_000
/** The food catalogue only grows when this user adds a custom food. */
const FOODS_STALE_TIME_MS = 30 * 60_000

export function useNutritionDay(
  dateKey: string,
  seed?: { initialData?: NutritionDay; initialDataUpdatedAt?: number },
) {
  return useQuery({
    queryKey: queryKeys.meals.nutritionDay(dateKey),
    queryFn: async () => fetchNutritionDay(await requireAccessToken(), dateKey),
    initialData: seed?.initialData,
    initialDataUpdatedAt: seed?.initialDataUpdatedAt,
    staleTime: NUTRITION_STALE_TIME_MS,
  })
}

export function useFoods(
  options?: { category?: string; query?: string },
  seed?: { initialData?: NutritionFood[] },
) {
  return useQuery({
    queryKey: queryKeys.meals.foods(options),
    queryFn: async () => fetchFoods(await requireAccessToken(), options),
    initialData: seed?.initialData,
    staleTime: FOODS_STALE_TIME_MS,
  })
}

/** Warm today's nutrition and the long-lived food catalogue before /meals opens. */
export function prefetchMeals(queryClient: QueryClient, userId: string, dateKey: string) {
  return Promise.all([
    queryClient.prefetchQuery({
      queryKey: userQueryKey(queryKeys.meals.nutritionDay(dateKey), userId),
      queryFn: async () => fetchNutritionDay(await requireAccessToken(), dateKey),
      staleTime: NUTRITION_STALE_TIME_MS,
    }),
    queryClient.prefetchQuery({
      queryKey: userQueryKey(queryKeys.meals.foods(), userId),
      queryFn: async () => fetchFoods(await requireAccessToken()),
      staleTime: FOODS_STALE_TIME_MS,
    }),
  ])
}

/**
 * The three write hooks below all return the updated `Meal`, which the caller
 * writes straight into the cached day. Invalidating alone would make each add or
 * delete wait for a full day refetch and feel slower than the local splice this
 * replaces, so the cache is patched first and revalidated after.
 */
function useMealDayWriteback() {
  const queryClient = useQueryClient()
  const { profile } = useAuth()

  return {
    userId: profile?.id,
    patchDay: (dateKey: string, userId: string | undefined, updater: (day: NutritionDay) => NutritionDay) => {
      if (profile?.id !== userId) return
      queryClient.setQueryData<NutritionDay>(userQueryKey(queryKeys.meals.nutritionDay(dateKey), userId), (current) =>
        current ? updater(current) : current,
      )
    },
    revalidate: (dateKey: string) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meals.nutritionDay(dateKey) })
      void queryClient.invalidateQueries({ queryKey: ["workouts", "dashboard"] })
      // Re-reads the cached insight so its "data changed" flag follows the edit.
      void queryClient.invalidateQueries({ queryKey: queryKeys.meals.nutritionInsight(dateKey) })
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.meals.all, "nutrition-week"] })
    },
  }
}

export function useAddMealItem(dateKey: string) {
  const { patchDay, revalidate, userId } = useMealDayWriteback()

  return useMutation({
    mutationFn: async (input: Parameters<typeof addMealItem>[1]) =>
      addMealItem(await requireAccessToken(), input),
    onMutate: (input) => ({ dateKey: input.date ?? dateKey, userId }),
    onSuccess: (meal, _input, context) => {
      if (!context) return
      patchDay(context.dateKey, context.userId, (day) => replaceMealInDay(day, meal))
      revalidate(context.dateKey)
    },
  })
}

export function useDeleteMealItem(dateKey: string) {
  const { patchDay, revalidate, userId } = useMealDayWriteback()

  return useMutation({
    mutationFn: async (itemId: string) => deleteMealItem(await requireAccessToken(), itemId),
    onMutate: () => ({ dateKey, userId }),
    onSuccess: (meal, _input, context) => {
      if (!context) return
      patchDay(context.dateKey, context.userId, (day) => patchMealInDay(day, meal))
      revalidate(context.dateKey)
    },
  })
}

export function useUpdateMealItemAmount(dateKey: string) {
  const { patchDay, revalidate, userId } = useMealDayWriteback()

  return useMutation({
    mutationFn: async (input: { itemId: string; amountValue: number }) =>
      updateMealItemAmount(await requireAccessToken(), input.itemId, input.amountValue),
    onMutate: () => ({ dateKey, userId }),
    onSuccess: (meal, _input, context) => {
      if (!context) return
      patchDay(context.dateKey, context.userId, (day) => patchMealInDay(day, meal))
      revalidate(context.dateKey)
    },
  })
}

export function useConsumePlannedMeals(dateKey: string) {
  const { revalidate } = useMealDayWriteback()
  return useMutation({
    mutationFn: async (mealType?: Parameters<typeof consumePlannedMeals>[2]) =>
      consumePlannedMeals(await requireAccessToken(), dateKey, mealType),
    onSuccess: () => revalidate(dateKey),
  })
}

/** Day type, steps and cardio. Changing the type also changes what the day is held to. */
export function useSaveDayTracking(dateKey: string) {
  const { patchDay, revalidate, userId } = useMealDayWriteback()

  return useMutation({
    mutationFn: async (input: Parameters<typeof saveDayTracking>[2]) =>
      saveDayTracking(await requireAccessToken(), dateKey, input),
    onMutate: () => ({ dateKey, userId }),
    onSuccess: ({ dayType, targets, tracking }, _input, context) => {
      if (!context) return
      patchDay(context.dateKey, context.userId, (day) => ({ ...day, dayType, targets: { ...day.targets, ...targets }, tracking }))
      revalidate(context.dateKey)
    },
  })
}

export function useCreateCustomFood() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: Parameters<typeof createCustomFood>[1]) =>
      createCustomFood(await requireAccessToken(), input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.meals.all, "foods"] })
    },
  })
}

export function useNutritionWeek(weekStartKey: string) {
  return useQuery({
    queryFn: async () => fetchNutritionWeek(await requireAccessToken(), weekStartKey),
    queryKey: queryKeys.meals.nutritionWeek(weekStartKey),
    staleTime: NUTRITION_STALE_TIME_MS,
  })
}

export function useUpdateCustomFood() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ foodId, input }: { foodId: string; input: Parameters<typeof updateCustomFood>[2] }) =>
      updateCustomFood(await requireAccessToken(), foodId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.meals.all, "foods"] })
    },
  })
}

/** The cached insight for a day; reading it never calls the AI. */
export function useNutritionInsight(dateKey: string, locale: "vi" | "en", enabled = true) {
  return useQuery({
    enabled,
    queryFn: async () => fetchNutritionInsight(await requireAccessToken(), dateKey, locale),
    queryKey: queryKeys.meals.nutritionInsight(dateKey, locale),
  })
}

export function useCreateNutritionInsight(dateKey: string) {
  const queryClient = useQueryClient()
  const { profile } = useAuth()
  return useMutation({
    mutationFn: async (locale: "vi" | "en") => createNutritionInsight(await requireAccessToken(), { date: dateKey, locale }),
    onSuccess: (insight) => {
      queryClient.setQueryData(userQueryKey(queryKeys.meals.nutritionInsight(dateKey, insight.locale), profile?.id), insight)
    },
  })
}

export function useFoodNutritionLookup() {
  return useMutation({
    mutationFn: async (input: Parameters<typeof lookupFoodNutrition>[1]) =>
      lookupFoodNutrition(await requireAccessToken(), input),
  })
}

/** Planned meals live beside the diary, so editing one must not overwrite the eaten meal of the same type. */
function patchMealInDay(day: NutritionDay, meal: NutritionDay["meals"][number]): NutritionDay {
  if (meal.status !== "planned") return replaceMealInDay(day, meal)
  return {
    ...day,
    plannedMeals: (day.plannedMeals ?? [])
      .map((current) => (current.id === meal.id ? meal : current))
      .filter((current) => (current.items?.length ?? 0) > 0),
  }
}

function replaceMealInDay(day: NutritionDay, meal: NutritionDay["meals"][number]): NutritionDay {
  const meals = day.meals.some((current) => current.type === meal.type)
    ? day.meals.map((current) => current.type === meal.type ? meal : current)
    : [...day.meals, meal]
  const totals = meals.reduce((sum, item) => ({
    calories: sum.calories + item.calories,
    protein: sum.protein + (item.protein ?? 0),
    carbs: sum.carbs + (item.carbs ?? 0),
    fat: sum.fat + (item.fat ?? 0),
    fiber: sum.fiber + (item.fiber ?? 0),
    sugar: sum.sugar + (item.sugar ?? 0),
    sodium: sum.sodium + (item.sodium ?? 0),
  }), { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 })
  return {
    ...day,
    meals,
    totals,
  }
}
