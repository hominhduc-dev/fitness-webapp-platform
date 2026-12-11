import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

import { ProgramTemplatesBrowser } from "./program-templates-browser"
import { messages } from "@/lib/i18n/messages"
import type { ProgramTemplate } from "@/lib/fitness/types"

const state = vi.hoisted(() => ({
  adopt: vi.fn(),
  data: [] as unknown[],
  isPending: false,
  push: vi.fn(),
}))

vi.mock("@/lib/queries/workouts", () => ({
  useAdoptProgramTemplate: () => ({ isPending: state.isPending, mutate: state.adopt }),
  useProgramTemplates: () => ({ data: state.data, isError: false, isPending: false, refetch: vi.fn() }),
}))
vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ locale: "en", messages: messages.en, setLocale: vi.fn() }),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: state.push }) }))
// The session preview is covered where it lives; here it only names the session.
vi.mock("@/components/workout/workout-log-review", () => ({
  WorkoutPlanPreview: ({ workout }: { workout: { name: string } }) => <p data-testid="session-preview">{workout.name}</p>,
}))

const copy = messages.en.programTemplates

function template(overrides: Partial<ProgramTemplate>): ProgramTemplate {
  return {
    adoptedProgramId: null,
    assignedTrainees: [],
    createdAt: new Date("2026-11-01T00:00:00Z"),
    createdBy: "coach-1",
    difficulty: "beginner",
    duration: 4,
    id: "tpl-1",
    name: "Full Body Basics",
    workouts: [
      { exercises: [], id: "w-2", name: "Day B", scheduledDay: 3, weekIndex: 0 },
      { exercises: [], id: "w-1", name: "Day A", scheduledDay: 1, weekIndex: 0 },
      { exercises: [], id: "w-3", name: "Day A (week 2)", scheduledDay: 1, weekIndex: 1 },
    ],
    workoutsPerWeek: 3,
    ...overrides,
  }
}

function renderBrowser(templates: ProgramTemplate[]) {
  state.data = templates
  render(<ProgramTemplatesBrowser />)
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("ProgramTemplatesBrowser", () => {
  it("groups plans by level, easiest first, skipping levels with none", () => {
    renderBrowser([
      template({ difficulty: "advanced", id: "tpl-3", name: "PPL 6x" }),
      template({ id: "tpl-1" }),
    ])

    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)
    expect(headings).toEqual([copy.levels.beginner, copy.levels.advanced])
  })

  it("marks the training days on a Monday-first week strip", () => {
    renderBrowser([template({})])

    const strip = screen.getByRole("list", { name: copy.trainingDays })
    const cells = within(strip).getAllByRole("listitem")
    expect(cells.map((cell) => cell.textContent?.slice(0, 3))).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
    expect(cells.filter((cell) => cell.dataset.active).map((cell) => cell.title)).toEqual(["Day A", "Day B"])
  })

  it("shows week 1 sessions in the details, day by day", () => {
    renderBrowser([template({ description: "Three full-body days." })])

    fireEvent.click(screen.getByRole("button", { name: copy.details }))

    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("Three full-body days.")).toBeInTheDocument()
    expect(within(dialog).getAllByRole("button").map((button) => button.textContent)).toEqual(
      expect.arrayContaining(["Mon · Day A", "Wed · Day B"]),
    )
    expect(within(dialog).queryByText(/week 2/)).not.toBeInTheDocument()
    expect(within(dialog).getByTestId("session-preview")).toHaveTextContent("Day A")

    fireEvent.click(within(dialog).getByRole("button", { name: "Wed · Day B" }))
    expect(within(dialog).getByTestId("session-preview")).toHaveTextContent("Day B")
  })

  it("narrows to one level, and says so when that level is empty", () => {
    renderBrowser([template({})])

    fireEvent.click(screen.getByRole("button", { name: copy.levels.intermediate }))

    expect(screen.getByRole("heading", { level: 2, name: copy.levels.intermediate })).toBeInTheDocument()
    expect(screen.getByText(copy.emptyLevel)).toBeInTheDocument()
    expect(screen.queryByText("Full Body Basics")).not.toBeInTheDocument()
  })

  it("adopts a plan and opens the trainee's own copy", () => {
    state.adopt.mockImplementation((_id: string, options: { onSuccess: (program: { id: string }) => void }) =>
      options.onSuccess({ id: "my-copy" }),
    )
    renderBrowser([template({})])

    fireEvent.click(screen.getByRole("button", { name: copy.use }))

    expect(state.adopt).toHaveBeenCalledWith("tpl-1", expect.any(Object))
    expect(state.push).toHaveBeenCalledWith("/workout/programs/my-copy")
  })

  it("links to the copy instead of cloning a second one", () => {
    renderBrowser([template({ adoptedProgramId: "my-copy" })])

    const card = screen.getByText("Full Body Basics").closest("article")!
    expect(within(card).getByRole("link", { name: new RegExp(copy.inUse) })).toHaveAttribute("href", "/workout/programs/my-copy")
    expect(within(card).queryByRole("button", { name: copy.use })).not.toBeInTheDocument()
  })

  it("tells the trainee when the adopt fails", () => {
    state.adopt.mockImplementation((_id: string, options: { onError: () => void }) => options.onError())
    renderBrowser([template({})])

    fireEvent.click(screen.getByRole("button", { name: copy.use }))

    expect(screen.getByRole("alert")).toHaveTextContent(copy.useFailed)
  })

  it("suggests a plan from three answers, defaulting to the cautious choice", () => {
    renderBrowser([
      template({ id: "full-body", name: "Full Body Basics", workoutsPerWeek: 3 }),
      template({ difficulty: "intermediate", id: "ppl", name: "PPL", workoutsPerWeek: 6 }),
    ])

    fireEvent.click(screen.getByRole("button", { name: copy.quiz.open }))
    fireEvent.click(screen.getByRole("button", { name: copy.quiz.submit }))

    expect(screen.getByRole("heading", { level: 2, name: copy.levels.beginner })).toBeInTheDocument()
    expect(screen.queryByText("PPL")).not.toBeInTheDocument()
    const card = screen.getByText("Full Body Basics").closest("article")!
    expect(card).toHaveAttribute("data-recommended", "true")
    expect(within(card).getByText(copy.quiz.recommended)).toBeInTheDocument()
  })

  it("does not let years of training outrank shaky technique", () => {
    renderBrowser([
      template({ id: "full-body", name: "Full Body Basics" }),
      template({ difficulty: "advanced", id: "hit", name: "HIT", workoutsPerWeek: 4 }),
    ])

    fireEvent.click(screen.getByRole("button", { name: copy.quiz.open }))
    fireEvent.click(screen.getByRole("radio", { name: copy.quiz.experienceOptions.long }))
    fireEvent.click(screen.getByRole("button", { name: copy.quiz.submit }))
    expect(screen.getByText("Full Body Basics").closest("article")).toHaveAttribute("data-recommended", "true")

    fireEvent.click(screen.getByRole("button", { name: copy.quiz.open }))
    fireEvent.click(screen.getByRole("radio", { name: copy.quiz.experienceOptions.long }))
    fireEvent.click(screen.getByRole("radio", { name: copy.quiz.techniqueOptions.solid }))
    fireEvent.click(screen.getByRole("button", { name: copy.quiz.submit }))
    expect(screen.getByText("HIT").closest("article")).toHaveAttribute("data-recommended", "true")
  })

  it("points to the AI builder when nothing is published yet", () => {
    renderBrowser([])

    expect(screen.getByText(copy.empty)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: copy.allLevels })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: copy.quiz.open })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: copy.aiAlternative })).toHaveAttribute("href", "/workout/ai-generate")
  })
})
