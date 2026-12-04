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
// The preview dialog is covered where it lives; here it is only a button.
vi.mock("@/components/workout/workout-preview-dialog", () => ({ WorkoutPreviewDialog: () => null }))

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
      { exercises: [], id: "w-1", name: "Day A", weekIndex: 0 },
      { exercises: [], id: "w-2", name: "Day B", weekIndex: 0 },
      { exercises: [], id: "w-3", name: "Day A (week 2)", weekIndex: 1 },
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

  it("previews week 1 only, since later weeks repeat it", () => {
    renderBrowser([template({})])

    expect(screen.getByText("Day A")).toBeInTheDocument()
    expect(screen.getByText("Day B")).toBeInTheDocument()
    expect(screen.queryByText("Day A (week 2)")).not.toBeInTheDocument()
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

  it("points to the AI builder when nothing is published yet", () => {
    renderBrowser([])

    expect(screen.getByText(copy.empty)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: copy.aiAlternative })).toHaveAttribute("href", "/workout/ai-generate")
  })
})
