import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CoachNutritionDay, CoachNutritionSettings, CoachNutritionTarget, CoachNutritionWeek } from "@/lib/fitness/api"
import { renderWithProviders } from "@/lib/queries/test-utils"

import { NutritionTrackingPanel } from "./nutrition-tracking-panel"

const api = vi.hoisted(() => ({
  dayType: vi.fn(), note: vi.fn(), remove: vi.fn(), saveSettings: vi.fn(), saveTarget: vi.fn(), settings: vi.fn(), targets: vi.fn(), weeks: vi.fn(),
}))

vi.mock("@/lib/fitness/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fitness/api")>()),
  deleteCoachNutritionTarget: api.remove,
  fetchCoachNutritionSettings: api.settings,
  fetchCoachNutritionTargets: api.targets,
  fetchCoachNutritionWeeks: api.weeks,
  saveCoachNutritionNote: api.note,
  saveCoachNutritionSettings: api.saveSettings,
  saveCoachNutritionTarget: api.saveTarget,
  saveCoachTraineeDayType: api.dayType,
}))
vi.mock("@/lib/queries/token", () => ({ requireAccessToken: async () => "token" }))
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ profile: { id: "coach-1" } }) }))
vi.mock("@/components/providers/locale-provider", async () => {
  const { getMessages } = await vi.importActual<typeof import("@/lib/i18n/messages")>("@/lib/i18n/messages")
  return { useLocale: () => ({ locale: "en", messages: getMessages("en"), setLocale: vi.fn() }) }
})

const daily = { fatG: 60, proteinG: 190, restKcal: 2041, trainingKcal: 2500 }
const meta = { createdAt: "2027-01-01T00:00:00.000Z", createdByName: "Khoa", reason: null }
const phaseRow: CoachNutritionTarget = {
  ...daily, ...meta, effectiveDate: "2027-01-04", id: "row-1", kind: "phase_start", locked: true, phase: "cutting", phaseLengthWeeks: 8, targetWeeklyChangePct: 0.005,
}
const nextRow: CoachNutritionTarget = { ...daily, ...meta, effectiveDate: "2027-01-25", id: "row-2", kind: "adjustment", locked: false, reason: "Plateau", trainingKcal: 2400 }
const progress = { lengthWeeks: 8, phase: "cutting" as const, startDate: "2027-01-04", targetChange: -0.005, weekInPhase: 2 }
const settings: CoachNutritionSettings = {
  calorieStepKcal: 200, calorieTolerancePct: 0.1, maintenanceKcal: null, minNutritionLogsPerWeek: 5, minWeighInsPerWeek: 4,
  targetCardioMinutes: 60, targetCardioSessions: 2, targetSteps: 10000, weightTrendToleranceKg: 0.15,
}

function week(weekStart: string, overrides: Partial<CoachNutritionWeek> = {}): CoachNutritionWeek {
  const first = Date.parse(weekStart)
  const days = Array.from({ length: 7 }, (_, index): CoachNutritionDay => ({
    cardioMinutes: null, day: new Date(first + index * 864e5).toISOString().slice(0, 10), dayType: "rest", kcal: 2100,
    onTarget: true, proteinG: 180, steps: null, targetKcal: 2041, weightKg: null,
  }))
  return {
    adherence: { countedDays: 6, onTargetDays: 5, pct: 5 / 6 }, averageKcal: 2210, averageProteinG: 182, averageSteps: 8200, averageWeightKg: 83.3,
    cardioMinutes: 50, cardioSessions: 2, changeKg: -0.4, changePct: -0.0048, days, energyBalanceKcal: -458, loggedDays: 6, note: null,
    phase: progress, review: "REVIEW_TREND_VS_TARGET", status: "done", suggestion: null, targets: daily, trainingDays: 3, twoWeekChange: -0.001,
    weekEnd: days[6].day, weekStart, weighIns: 5, ...overrides,
  }
}

const renderPanel = () => renderWithProviders(<NutritionTrackingPanel latestWeightKg={83.76} traineeId="t1" />)
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: RegExp | string) => fireEvent.click(screen.getByRole("button", { name }))

beforeEach(() => {
  vi.resetAllMocks()
  // Thursday of the second week.
  vi.useFakeTimers({ now: new Date("2027-01-14T05:00:00Z"), toFake: ["Date"] })
  api.settings.mockResolvedValue(settings)
  api.targets.mockResolvedValue({ current: { ...daily, phase: progress }, targets: [nextRow, phaseRow] })
  api.weeks.mockResolvedValue([
    week("2027-01-04", { suggestion: { kcal: -200, type: "calorie_step" } }),
    week("2027-01-11", { review: null, status: "current" }),
  ])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("the running phase", () => {
  it("shows where it stands, the daily numbers and the next change", async () => {
    renderPanel()
    expect(await screen.findByText("Week 2 of 8")).toBeInTheDocument()
    expect(screen.getByText("Lose weight · -0.5% a week · 04/01/2027 – 28/02/2027")).toBeInTheDocument()
    expect(screen.getByText("300 g carbs")).toBeInTheDocument()
    expect(screen.getByText(/Next change on 25\/01\/2027/)).toBeInTheDocument()
    expect(api.weeks).toHaveBeenCalledWith("token", "t1", "2027-01-04", "2027-01-11")
  })

  it("offers only a new phase and the thresholds while the trainee has no targets", async () => {
    api.targets.mockResolvedValue({ current: null, targets: [] })
    renderPanel()
    expect(await screen.findByText("No targets from you yet")).toBeInTheDocument()
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Start a phase", "Thresholds"])
    expect(api.weeks).not.toHaveBeenCalled()
  })

  it("offers another try when loading fails", async () => {
    api.targets.mockRejectedValueOnce(new Error("boom"))
    renderPanel()
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
    expect(await screen.findByText("Week 2 of 8")).toBeInTheDocument()
  })
})

describe("the target form", () => {
  it("suggests calories from maintenance, weight and rate, and saves what the coach settles on", async () => {
    renderPanel()
    await screen.findByText("Week 2 of 8")
    press("New phase")
    type("Maintenance kcal", "2500")
    expect(screen.getByText("2,039 kcal a day (-461 from maintenance)")).toBeInTheDocument()
    press("Use for both days")
    type("Training day kcal", "2.300")
    press("Save")

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(api.saveSettings).toHaveBeenCalledWith("token", "t1", { ...settings, maintenanceKcal: 2500 })
    expect(api.saveTarget).toHaveBeenCalledWith("token", "t1", {
      effectiveDate: "2027-01-18", fatG: 60, kind: "phase_start", phase: "cutting", phaseLengthWeeks: 8, proteinG: 190,
      reason: undefined, restKcal: 2039, targetWeeklyChangePct: 0.005, trainingKcal: 2300,
    })
  })

  it("says what is wrong instead of sending it", async () => {
    renderPanel()
    await screen.findByText("Week 2 of 8")
    press("Change calories")
    type("Rest day kcal", "900")
    press("Save")
    expect(screen.getByText("Calories must be whole numbers from 1,200 to 10,000.")).toBeInTheDocument()

    type("Rest day kcal", "1300")
    type("Protein (g)", "300")
    expect(screen.getByText("Protein and fat already exceed the calories of a day.")).toBeInTheDocument()
    press("Save")
    expect(api.saveTarget).not.toHaveBeenCalled()
  })

  it("keeps the form open with the server's reason when a save is refused", async () => {
    api.saveTarget.mockRejectedValue(new Error("Change on 2027-01-25 depends on this phase."))
    renderPanel()
    await screen.findByText("Week 2 of 8")
    press("End targets")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "End targets" }))
    expect(await screen.findByText("Change on 2027-01-25 depends on this phase.")).toBeInTheDocument()
    expect(api.saveTarget).toHaveBeenCalledWith("token", "t1", { effectiveDate: "2027-01-14", kind: "end", reason: undefined })
  })

  it("opens with the suggested change of the latest finished week", async () => {
    renderPanel()
    await screen.findByText(/consider -200 kcal a day/)
    press("Use this change")
    expect(screen.getByLabelText("Training day kcal")).toHaveValue("2300")
    expect(screen.getByLabelText("Rest day kcal")).toHaveValue("1841")
  })
})

describe("the weeks", () => {
  const openWeek = async () => {
    renderPanel()
    fireEvent.click(await screen.findByRole("button", { name: /04\/01 – 10\/01/ }))
  }

  it("lists the newest first and reviews only finished ones", async () => {
    renderPanel()
    const rows = await screen.findAllByRole("button", { expanded: false, name: /Avg weight/ })
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("11/01 – 17/01"), expect.stringContaining("04/01 – 10/01")])
    expect(within(rows[0]).getAllByText("This week").length).toBeGreaterThan(0)
    expect(within(rows[1]).getAllByText("Off target").length).toBeGreaterThan(0)
  })

  it("explains the review and saves a note", async () => {
    await openWeek()
    expect(screen.getByText("Weight is not changing at the target rate.")).toBeInTheDocument()
    expect(screen.getByText("Two-week trend -0.1% a week, target -0.5%")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save note" })).toBeDisabled()
    type("Note for this week", "  Check weekends ")
    press("Save note")
    await waitFor(() => expect(api.note).toHaveBeenCalledWith("token", "t1", "2027-01-04", "Check weekends"))
  })

  it("changes a day to training", async () => {
    await openWeek()
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Day type on Tue 05/01" })).getByRole("radio", { name: "Train" }))
    await waitFor(() => expect(api.dayType).toHaveBeenCalledWith("token", "t1", "2027-01-05", "training"))
  })
})

it("asks before removing a planned change, and never offers it for a past one", async () => {
  renderPanel()
  fireEvent.click(await screen.findByRole("button", { name: /Target history \(2\)/ }))
  expect(screen.queryByRole("button", { name: "Remove the change on 04/01/2027" })).not.toBeInTheDocument()
  press("Remove the change on 25/01/2027")
  expect(api.remove).not.toHaveBeenCalled()
  press("Remove")
  await waitFor(() => expect(api.remove).toHaveBeenCalledWith("token", "t1", "row-2"))
})

it("stores thresholds in the units the review uses", async () => {
  renderPanel()
  await screen.findByText("Week 2 of 8")
  press("Thresholds")
  type("Calorie tolerance (%)", "7,5")
  press("Save")
  await waitFor(() => expect(api.saveSettings).toHaveBeenCalledWith("token", "t1", { ...settings, calorieTolerancePct: 0.075 }))
})
