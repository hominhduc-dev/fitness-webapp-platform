"use client"

import { fetchExercisePool, fetchVariationHistory, fetchVariationProfile } from "@/lib/fitness/api"
import { DEFAULT_VARIATION_HISTORY_PAGE, type ExercisePool, type VariationHistory, type VariationHistoryPage, type VariationPerformanceProfile } from "@/lib/fitness/exercise-pool"
import { queryKeys } from "@/lib/queries/keys"
import { useUserQuery } from "@/lib/queries/scoped"
import { requireAccessToken } from "@/lib/queries/token"

export function useExercisePool(
  initialData?: ExercisePool,
  { enabled, traineeId }: { enabled?: boolean; traineeId?: string } = {},
) {
  return useUserQuery({
    queryKey: traineeId ? queryKeys.progress.exercisePool.traineeList(traineeId) : queryKeys.progress.exercisePool.list(),
    queryFn: async () => fetchExercisePool(await requireAccessToken(), traineeId),
    enabled,
    initialData: traineeId ? undefined : initialData,
  })
}

export function useVariationProfile(variationId: string, initialData?: VariationPerformanceProfile) {
  return useUserQuery({
    queryKey: queryKeys.progress.exercisePool.profile(variationId),
    queryFn: async () => fetchVariationProfile(await requireAccessToken(), variationId),
    enabled: Boolean(variationId),
    initialData,
  })
}

export function useVariationHistory(
  variationId: string,
  page: VariationHistoryPage = DEFAULT_VARIATION_HISTORY_PAGE,
  initialData?: VariationHistory,
) {
  return useUserQuery({
    queryKey: queryKeys.progress.exercisePool.history(variationId, page),
    queryFn: async () => fetchVariationHistory(await requireAccessToken(), variationId, page),
    enabled: Boolean(variationId),
    initialData,
  })
}
