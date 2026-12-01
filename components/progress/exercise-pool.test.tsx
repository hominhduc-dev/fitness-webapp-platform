import type { UseQueryResult } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/lib/auth/api"
import type { VariationHistory, VariationPerformanceProfile } from "@/lib/fitness/exercise-pool"
import { messages } from "@/lib/i18n/messages"
import { useVariationHistory, useVariationProfile } from "@/lib/queries/exercise-pool"

import { ExerciseStatsButton } from "./exercise-pool"

vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ locale: "en", messages: messages.en }),
}))

vi.mock("@/lib/queries/exercise-pool", () => ({
  useVariationHistory: vi.fn(),
  useVariationProfile: vi.fn(),
}))

const profile: VariationPerformanceProfile = {
  variationId: "d7ef1989-064b-4833-8528-94363b719956",
  exerciseId: null,
  name: "Bench press",
  dataStatus: "stale",
  hasRecentLoadEvidence: false,
  workingRangeConfirmed: false,
  totalSessions: 21,
  lastPerformedAt: "2026-09-01T20:00:00Z",
  historicalMaxWeight: 60,
  historicalMinWeight: 40,
  bestEstimated1RM: 70,
  classificationCoverage: null,
  lastPerformance: null,
  lastSessionSets: [],
  maxWeightAchievedAt: null,
  maxWeightReps: null,
  recentEstimated1RM: null,
  recentWorkingMinWeight: null,
  recentWorkingMaxWeight: null,
  recentWindowDays: 60,
}

const detailProps = { variationId: profile.variationId!, name: profile.name, unit: "kg" } as const

function queryResult<T>(data?: T, error?: Error): UseQueryResult<T> {
  return { data, error, isPending: false, isError: Boolean(error), refetch: vi.fn() } as unknown as UseQueryResult<T>
}

describe("Exercise Pool", () => {
  afterEach(cleanup)

  it("shows a supplied trainee profile without calling the self endpoints", () => {
    vi.clearAllMocks()
    const suppliedProfile = {
      ...profile,
      dataStatus: "active" as const,
      hasRecentLoadEvidence: true,
      recentWorkingMinWeight: 40,
      recentWorkingMaxWeight: 50,
    }
    render(<ExerciseStatsButton {...detailProps} unit="lbs" profile={suppliedProfile} />)
    fireEvent.click(screen.getByRole("button", { name: messages.en.exercisePool.statsFor(profile.name) }))

    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(screen.getByText("88.2 lbs – 110.2 lbs")).toBeInTheDocument()
    expect(screen.getByText(messages.en.exercisePool.recentEvidence)).toBeInTheDocument()
    expect(screen.getByText(messages.en.exercisePool.unconfirmed)).toBeInTheDocument()
    expect(useVariationProfile).not.toHaveBeenCalled()
    expect(useVariationHistory).not.toHaveBeenCalled()
  })

  it("shows no history for a missing variation", () => {
    const error = new ApiError("Not found", 404)
    vi.mocked(useVariationProfile).mockReturnValue(queryResult<VariationPerformanceProfile>(undefined, error))
    vi.mocked(useVariationHistory).mockReturnValue(queryResult<VariationHistory>(undefined, error))

    render(<ExerciseStatsButton {...detailProps} />)
    fireEvent.click(screen.getByRole("button", { name: messages.en.exercisePool.statsFor(profile.name) }))
    expect(screen.getByText(messages.en.exercisePool.noDetail)).toBeInTheDocument()
    // An empty panel has to say what fills it, not just that it is empty.
    expect(screen.getByText(messages.en.exercisePool.noDetailHint)).toBeInTheDocument()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("pages sessions by offset and preserves warm-up-only sessions in the list", () => {
    vi.mocked(useVariationProfile).mockReturnValue(queryResult(profile))
    vi.mocked(useVariationHistory).mockImplementation((variationId, page) => queryResult({
      name: profile.name,
      variationId,
      total: 21,
      sessions: [{
        bestE1RM: null, maxWeight: null, programId: null, sets: [], volume: 0,
        startedAt: "2026-08-30T10:00:00Z",
        workoutName: page?.offset === 20 ? "Older workout" : "Newer workout",
      }],
    }))

    render(<ExerciseStatsButton {...detailProps} />)
    fireEvent.click(screen.getByRole("button", { name: messages.en.exercisePool.statsFor(profile.name) }))
    expect(screen.getByText("Newer workout")).toBeInTheDocument()
    expect(screen.getByText(messages.en.exercisePool.noChart)).toBeInTheDocument()
    expect(screen.getByText(messages.en.exercisePool.noChartHint)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: messages.en.exercisePool.next }))
    expect(screen.getByText("Older workout")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: messages.en.exercisePool.next })).toBeDisabled()
  })
})
