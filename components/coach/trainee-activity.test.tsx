import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { getMessages } from "@/lib/i18n/messages"
import { TraineeProgressOverview } from "./trainee-hub/trainee-progress-overview"
import { TraineeWorkoutLogsPanel } from "./trainee-workout-logs-panel"

vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ locale: "en", messages: getMessages("en") }),
}))
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ profile: { id: "coach" } }),
}))
vi.mock("@/lib/queries/exports", () => ({
  useExportQueries: () => ({}),
  useCoachSheetsExport: () => ({ isPending: false }),
}))
vi.mock("@/lib/queries/coach-logs", () => ({
  useCoachLogComment: () => ({ isPending: false }),
  useCoachLogs: (_id: string, week: string) => ({
    data: {
      pages: [{
        logs: [{
          id: "log",
          startedAt: new Date(week + "T10:00:00"),
          workout: { name: "Upper body" },
          exercises: [],
          comments: [],
        }],
      }],
    },
  }),
}))
vi.mock("@/lib/queries/coach", () => ({
  useCoachTraineeProgress: () => ({
    data: {
      alerts: [],
      consistencyDays: [],
      dashboard: { recentPRs: [], strengthProgress: { series: [], points: [] } },
      recovery: { averages: {}, entries: [] },
      telemetry: [],
      volume: { muscles: [] },
    },
  }),
}))

afterEach(cleanup)

describe("Trainee activity", () => {
  it("filters rest days, normalizes the selected week to Monday and returns to the current week", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TraineeWorkoutLogsPanel traineeId="trainee" />
      </QueryClientProvider>,
    )
    const date = screen.getByLabelText("Choose a date to view its week") as HTMLInputElement
    const current = date.value
    expect(screen.queryByText("No sessions logged")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Training days only" }))
    expect(screen.getAllByText("No sessions logged")).toHaveLength(6)
    fireEvent.change(date, { target: { value: "2024-01-07" } })
    expect(date.value).toBe("2024-01-01")
    fireEvent.click(screen.getByRole("button", { name: "This week" }))
    expect(date.value).toBe(current)
    expect(screen.getByText("Upper body")).toBeTruthy()
  })

  it("shows recovery alone and restores the full progress view", () => {
    const copy = getMessages("en").coachProgress
    render(<TraineeProgressOverview traineeId="trainee" />)
    fireEvent.click(screen.getByRole("button", { name: "Recovery" }))
    expect(screen.queryByText(copy.strength.title)).toBeNull()
    expect(screen.getAllByRole("heading")).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "All" }))
    expect(screen.getByText(copy.strength.title)).toBeTruthy()
    expect(screen.getByText(copy.consistency.title)).toBeTruthy()
  })
})
