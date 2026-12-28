import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getMessages } from "@/lib/i18n/messages"
import type { CoachProgram, CoachTraineeDetail } from "@/lib/fitness/types"

import { CoachTraineeDetailClient } from "./trainee-detail-client"

const mocks = vi.hoisted(() => ({
  assignMutateAsync: vi.fn(),
  unassignMutateAsync: vi.fn(),
  locale: "vi" as "en" | "vi",
}))

vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ locale: mocks.locale, messages: getMessages(mocks.locale) }),
}))
vi.mock("@/lib/queries/coach-data", () => ({
  useCoachData: (_key: unknown, _fn: unknown, initialData: unknown) => ({
    data: initialData,
    setData: vi.fn(),
  }),
}))
vi.mock("@/lib/queries/coach", () => ({
  useAssignCoachProgram: () => ({ isPending: false, mutateAsync: mocks.assignMutateAsync }),
  useUnassignCoachProgram: () => ({ isPending: false, mutateAsync: mocks.unassignMutateAsync }),
  useCoachNoteMutations: () => ({
    create: { isPending: false, mutateAsync: vi.fn() },
    remove: { isPending: false, mutateAsync: vi.fn() },
    update: { isPending: false, mutateAsync: vi.fn() },
  }),
  useCoachTraineeProgress: () => ({
    data: {
      alerts: [],
      bodyMetrics: [],
      consistencyDays: [],
      dashboard: { recentPRs: [], strengthProgress: [] },
      liftStatuses: {},
      recovery: { averages: { readinessScore: null, sleepMinutes: null }, entries: [] },
      targetWeightKg: null,
      telemetry: [],
      volume: { muscles: [] },
    },
    isError: false,
    isPending: false,
  }),
}))
vi.mock("@/components/coach/nutrition/nutrition-tracking-panel", () => ({
  NutritionTrackingPanel: () => <div data-testid="nutrition-tracking-panel" />,
}))
vi.mock("@/components/coach/trainee-meal-plan-panel", () => ({
  TraineeMealPlanPanel: () => <div data-testid="meal-plan-panel" />,
}))
vi.mock("@/components/coach/trainee-workout-logs-panel", () => ({
  TraineeWorkoutLogsPanel: () => <div data-testid="workout-logs-panel" />,
}))
vi.mock("@/components/coach/trainee-ai-insight-panel", () => ({
  TraineeAIInsightPanel: () => <div data-testid="ai-insight-panel" />,
}))
vi.mock("recharts", () => ({
  Bar: () => null,
  BarChart: () => null,
  CartesianGrid: () => null,
  Cell: () => null,
  Line: () => null,
  LineChart: () => null,
  ReferenceLine: () => null,
  ResponsiveContainer: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}))

const sampleProgram = {
  archivedAt: null,
  assignedTrainees: [{ assignedAt: new Date("2026-10-01T00:00:00Z"), id: "t-1", name: "Minh" }],
  description: "Upper/Lower hypertrophy",
  difficulty: "intermediate",
  duration: 8,
  forkedFromProgramId: null,
  id: "prog-1",
  name: "Hypertrophy 8W",
  startDate: "2026-10-01",
  workoutsPerWeek: 4,
} as unknown as CoachProgram

const unassignedProgram = {
  ...sampleProgram,
  assignedTrainees: [],
  id: "prog-2",
  name: "Strength Peak 6W",
} as unknown as CoachProgram

const sampleDetail = {
  about: { birthDate: "1998-05-10", targetWeightKg: 75 },
  bodyMetrics: [],
  checkIns: [],
  notes: [],
  nutritionSummary: {
    avgCalories: 2350,
    avgCarbs: 260,
    avgFat: 65,
    avgProtein: 175,
    dailyLogs: [
      {
        calories: 2400,
        carbs: 270,
        date: "2026-12-16",
        fat: 66,
        items: [
          {
            amountLabel: "200g",
            calories: 650,
            carbs: 60,
            fat: 15,
            id: "item-1",
            mealType: "lunch",
            name: "Chicken Rice Bowl",
            protein: 52,
          },
        ],
        protein: 180,
      },
    ],
    daysTracked: 1,
    traineeCalorieGoal: 2400,
  },
  overview: {
    lastWeekCompletedSessions: 3,
    week: { completedSessions: 3, plannedSessions: 4 },
  },
  programs: [sampleProgram],
  recentLogs: [],
  recovery: null,
  trainee: {
    avatar: null,
    createdAt: new Date("2026-01-10T00:00:00Z"),
    email: "minh@example.com",
    id: "t-1",
    lastCheckInAt: null,
    name: "Minh Nguyen",
    plannedSessionsPerWeek: 4,
    thisWeekWorkouts: 3,
  },
} as unknown as CoachTraineeDetail

beforeEach(() => {
  mocks.locale = "vi"
  mocks.assignMutateAsync.mockReset()
  mocks.unassignMutateAsync.mockReset()
})

afterEach(cleanup)

describe("CoachTraineeDetailClient", () => {
  it("opens the Assign Program dialog directly from the header on any tab", () => {
    const messages = getMessages("vi")
    render(
      <CoachTraineeDetailClient
        coachPrograms={[sampleProgram, unassignedProgram]}
        headerFacts={["28 tuổi"]}
        initialDetail={sampleDetail}
      />,
    )

    // Switch to Nutrition tab first, then click the header's Assign Program button.
    fireEvent.mouseDown(screen.getByRole("tab", { name: messages.coach.tabNutrition }))
    fireEvent.click(screen.getByRole("tab", { name: messages.coach.tabNutrition }))

    fireEvent.click(screen.getByRole("button", { name: messages.traineeHub.assignProgram }))

    const dialog = screen.getByRole("dialog", { name: messages.coach.assignProgram })
    expect(dialog).toBeInTheDocument()
  })

  it("links to the library when every program is already assigned", () => {
    const messages = getMessages("vi")
    const taken = { ...unassignedProgram, assignedTrainees: [{ ...sampleProgram.assignedTrainees[0], id: "t-2" }] }
    render(<CoachTraineeDetailClient coachPrograms={[sampleProgram, taken]} initialDetail={sampleDetail} />)
    fireEvent.click(screen.getAllByRole("button", { name: messages.traineeHub.assignProgram })[0])
    const dialog = within(screen.getByRole("dialog"))
    expect(dialog.queryByRole("combobox")).not.toBeInTheDocument()
    expect(dialog.getByRole("link")).toHaveAttribute("href", "/coach/programs")
  })

  it("requires explicit confirmation to remove a program and displays errors in the dialog", async () => {
    const messages = getMessages("vi")
    mocks.unassignMutateAsync.mockRejectedValueOnce(new Error("Connection failed"))
    render(<CoachTraineeDetailClient coachPrograms={[sampleProgram]} initialDetail={sampleDetail} />)
    fireEvent.keyDown(screen.getByRole("button", { name: messages.coach.programActions }), { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: messages.coach.removeProgram }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(mocks.unassignMutateAsync).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole("button", { name: messages.coach.removeProgram }))
    expect(await dialog.findByRole("alert")).toHaveTextContent("Connection failed")
    expect(mocks.unassignMutateAsync).toHaveBeenCalledWith({ programId: sampleProgram.id, traineeId: sampleDetail.trainee.id })
  })

  it("renders macro averages once and opens only the dialog when selecting a nutrition day", () => {
    const messages = getMessages("vi")
    render(
      <CoachTraineeDetailClient
        coachPrograms={[sampleProgram]}
        initialDetail={sampleDetail}
      />,
    )

    fireEvent.mouseDown(screen.getByRole("tab", { name: messages.coach.tabNutrition }))
    fireEvent.click(screen.getByRole("tab", { name: messages.coach.tabNutrition }))

    // Average calories card should appear once, not twice.
    expect(screen.getAllByText(messages.coach.avgCaloriesLabel)).toHaveLength(1)

    // Clicking the day opens the modal dialog only (no inline duplicate of Chicken Rice Bowl).
    fireEvent.click(screen.getByRole("button", { name: /16\/12/ }))

    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText(/Chicken Rice Bowl/)).toBeInTheDocument()
    expect(screen.getAllByText(/Chicken Rice Bowl/)).toHaveLength(1)
  })
})
