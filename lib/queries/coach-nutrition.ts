"use client"

import { keepPreviousData, useMutation, useQueryClient } from "@tanstack/react-query"

import {
  deleteCoachNutritionTarget,
  fetchCoachNutritionSettings,
  fetchCoachNutritionTargets,
  fetchCoachNutritionWeeks,
  saveCoachNutritionNote,
  saveCoachNutritionSettings,
  saveCoachNutritionTarget,
  saveCoachTraineeDayType,
  type CoachNutritionSettings,
  type CoachNutritionTargetInput,
  type DayType,
} from "@/lib/fitness/api"
import { queryKeys } from "@/lib/queries/keys"
import { useUserQuery } from "@/lib/queries/scoped"
import { requireAccessToken } from "@/lib/queries/token"

/** A trainee's nutrition phases, targets and weeks, as their coach works with them. */

const STALE_TIME_MS = 60_000

export function useCoachNutritionTargets(traineeId: string) {
  return useUserQuery({
    queryFn: async () => fetchCoachNutritionTargets(await requireAccessToken(), traineeId),
    queryKey: queryKeys.coach.nutrition.targets(traineeId),
    staleTime: STALE_TIME_MS,
  })
}

export function useCoachNutritionSettings(traineeId: string) {
  return useUserQuery({
    queryFn: async () => fetchCoachNutritionSettings(await requireAccessToken(), traineeId),
    queryKey: queryKeys.coach.nutrition.settings(traineeId),
    staleTime: STALE_TIME_MS,
  })
}

/** `from` and `to` are Mondays, the first and last week to load. */
export function useCoachNutritionWeeks(traineeId: string, from: string, to: string) {
  return useUserQuery({
    // Loading older weeks keeps the ones already on screen.
    placeholderData: keepPreviousData,
    queryFn: async () => fetchCoachNutritionWeeks(await requireAccessToken(), traineeId, from, to),
    queryKey: queryKeys.coach.nutrition.weeks(traineeId, from, to),
    staleTime: STALE_TIME_MS,
  })
}

/**
 * Targets, thresholds and day types all change how every week reads, so each
 * write refreshes the trainee's nutrition and waits for it: a form closes onto
 * the new numbers.
 */
function useNutritionMutation<TInput>(traineeId: string, save: (token: string, input: TInput) => Promise<unknown>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: TInput) => save(await requireAccessToken(), input),
    onSuccess: async () => {
      // The 30-day list on the trainee page compares each day with its target too.
      void queryClient.invalidateQueries({ queryKey: queryKeys.coach.traineeDetail(traineeId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.coach.nutrition.all(traineeId) })
    },
  })
}

export function useSaveCoachNutritionTarget(traineeId: string) {
  return useNutritionMutation(
    traineeId,
    async (token, { settings, target }: { settings?: CoachNutritionSettings; target: CoachNutritionTargetInput }) => {
      // The maintenance calories behind a phase are kept for the next one. They go
      // first: on their own they change nothing, so failing here leaves no half-made phase.
      if (settings) await saveCoachNutritionSettings(token, traineeId, settings)
      await saveCoachNutritionTarget(token, traineeId, target)
    },
  )
}

export function useDeleteCoachNutritionTarget(traineeId: string) {
  return useNutritionMutation(traineeId, (token, targetId: string) => deleteCoachNutritionTarget(token, traineeId, targetId))
}

export function useSaveCoachNutritionSettings(traineeId: string) {
  return useNutritionMutation(traineeId, (token, settings: CoachNutritionSettings) => saveCoachNutritionSettings(token, traineeId, settings))
}

export function useSaveCoachNutritionNote(traineeId: string, weekStart: string) {
  return useNutritionMutation(traineeId, (token, body: string) => saveCoachNutritionNote(token, traineeId, weekStart, body))
}

export function useSaveCoachTraineeDayType(traineeId: string, date: string) {
  return useNutritionMutation(traineeId, (token, dayType: DayType) => saveCoachTraineeDayType(token, traineeId, date, dayType))
}
