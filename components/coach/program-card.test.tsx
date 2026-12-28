import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { CoachProgram } from "@/lib/fitness/types"
import { messages } from "@/lib/i18n/messages"
import { ProgramCard } from "./program-card"

vi.mock("@/components/providers/locale-provider", () => ({ useLocale: () => ({ locale: "en", messages: messages.en }) }))

const program: CoachProgram = {
  id: "plan",
  createdAt: new Date(2026, 8, 22),
  createdBy: "coach",
  name: "Upper A",
  goal: "build_muscle",
  difficulty: "intermediate",
  duration: 4,
  workoutsPerWeek: 3,
  assignedTrainees: [],
  workouts: [],
}
const actions = {
  onAssign: vi.fn(), onDelete: vi.fn(), onRestore: vi.fn(), onView: vi.fn(),
  onDuplicate: vi.fn(), onEdit: vi.fn(), onArchive: vi.fn(),
}
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("program library card", () => {
  it("exposes editing, labels creation dates correctly, and waits for the roster", async () => {
    render(<ProgramCard {...actions} program={program} canAssign={false} />)
    expect(screen.getByText("Hypertrophy · Intermediate")).toBeVisible()
    expect(screen.getByText(/^Created /)).toHaveAttribute("datetime", program.createdAt.toISOString())
    expect(screen.getByRole("button", { name: messages.en.coach.assign })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: "Edit" }))
    expect(actions.onEdit).toHaveBeenCalledOnce()
  })

  it("does not allow archived programs to be edited or assigned", async () => {
    render(<ProgramCard {...actions} program={{ ...program, archivedAt: new Date() }} />)
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull()
    expect(screen.queryByRole("button", { name: messages.en.coach.assign })).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Restore" }))
    expect(actions.onRestore).toHaveBeenCalledOnce()
  })
})
