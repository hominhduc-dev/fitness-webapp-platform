import { cleanup, fireEvent, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ProgramReport, ProgramReportOption } from "@/lib/fitness/api"
import { renderWithProviders } from "@/lib/queries/test-utils"

import { ProgramReportPanel } from "./program-report-panel"

const api = vi.hoisted(() => ({ list: vi.fn(), report: vi.fn(), sheets: vi.fn() }))

vi.mock("@/lib/fitness/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fitness/api")>()),
  exportCoachWorkoutLogsToGoogleSheets: api.sheets,
  fetchCoachProgramReport: api.report,
  fetchCoachProgramReports: api.list,
}))
vi.mock("@/lib/queries/token", () => ({ requireAccessToken: async () => "token" }))
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ profile: { id: "coach-1" } }) }))
vi.mock("@/components/providers/locale-provider", async () => {
  const { getMessages } = await vi.importActual<typeof import("@/lib/i18n/messages")>("@/lib/i18n/messages")
  return { useLocale: () => ({ locale: "en", messages: getMessages("en"), setLocale: vi.fn() }) }
})

const option = (overrides: Partial<ProgramReportOption> = {}): ProgramReportOption => ({
  archived: false, assigned: true, id: "p1", lastTrainedAt: null, logCount: 3, name: "Block 1", ...overrides,
})

const week = (overrides: Partial<ProgramReport["weeks"][number]> = {}): ProgramReport["weeks"][number] => ({
  averageWeightKg: 80.5,
  muscleGroups: [],
  sessions: { completed: 2, due: 3, extra: 0, planned: 3 },
  sets: { completed: 20, planned: 30 },
  status: "done",
  volumeKg: { changePct: null, completed: 9000, planned: 12000 },
  weekNumber: 1,
  weekStart: "2026-09-07",
  ...overrides,
})

const report: ProgramReport = {
  excluded: { beforeProgram: 0, unfinished: 1 },
  lifts: [{ name: "Bench Press", status: "progressing" }, { name: "Curl", status: "insufficient_data" }],
  program: { archived: false, assigned: true, durationWeeks: 2, goal: null, id: "p1", name: "Block 1" },
  range: { from: "2026-09-07", to: "2026-09-20" },
  totals: {
    muscleGroups: [{ completedSets: 8, name: "Chest", plannedSets: 10 }],
    sessions: { completed: 2, due: 3, extra: 1, planned: 6 },
    sets: { completed: 20, planned: 30 },
    volumeKg: { completed: 9000, planned: 12000 },
    weightKg: { first: 80.5, last: 79.5 },
  },
  weeks: [week(), week({ averageWeightKg: null, status: "upcoming", weekNumber: 2, weekStart: "2026-09-14" })],
}

const onOpenWeek = vi.fn()
const renderPanel = () => renderWithProviders(<ProgramReportPanel onOpenWeek={onOpenWeek} traineeId="t1" traineeName="An" />)

beforeEach(() => {
  vi.clearAllMocks()
  api.list.mockResolvedValue([option(), option({ archived: true, assigned: false, id: "p0", name: "Old block" })])
  api.report.mockResolvedValue(report)
})
afterEach(cleanup)

describe("ProgramReportPanel", () => {
  it("opens on the first program and shows its totals, lifts and what was left out", async () => {
    renderPanel()
    expect(await screen.findByText("67% of sessions due · 6 planned in total · +1 extra")).toBeInTheDocument()
    expect(api.report).toHaveBeenCalledWith("token", "t1", "p1")
    expect(screen.getByText("-1 kg")).toBeInTheDocument()
    expect(screen.getByText("Progressing")).toBeInTheDocument()
    expect(screen.getByText("1 more without enough data")).toBeInTheDocument()
    expect(screen.getByText("Sessions not counted: 1 unfinished.")).toBeInTheDocument()
  })

  it("opens a trained week, and not one still ahead", async () => {
    renderPanel()
    fireEvent.click(await screen.findByRole("button", { name: /Week 1/ }))
    expect(onOpenWeek).toHaveBeenCalledWith("2026-09-07")
    expect(screen.getByRole("button", { name: /Week 2/ })).toBeDisabled()
  })

  it("exports the whole program window to Google Sheets and says when the summary failed", async () => {
    api.sheets.mockResolvedValue({ exported: true, files: [{ name: "Block 1", url: "https://example.com/s" }], logCount: 2, rowCount: 8, summaryFailed: true })
    renderPanel()
    await screen.findByText("67% of sessions due · 6 planned in total · +1 extra")
    fireEvent.click(screen.getByRole("button", { name: "Google Sheets" }))

    expect(await screen.findByText(/Program Summary tab could not be updated/)).toBeInTheDocument()
    expect(api.sheets).toHaveBeenCalledWith("token", "t1", { from: "2026-09-07", label: "Block 1", programId: "p1", to: "2026-09-21" })
    expect(screen.getByRole("link", { name: /Block 1/ })).toHaveAttribute("href", "https://example.com/s")
  })

  it("says so when there is no program, without asking for a report", async () => {
    api.list.mockResolvedValue([])
    renderPanel()
    expect(await screen.findByText(/no program of yours/)).toBeInTheDocument()
    expect(api.report).not.toHaveBeenCalled()
  })

  it("offers another try when the report fails to load", async () => {
    api.report.mockRejectedValueOnce(new Error("boom"))
    renderPanel()
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
    expect(await screen.findByText("-1 kg")).toBeInTheDocument()
  })
})
