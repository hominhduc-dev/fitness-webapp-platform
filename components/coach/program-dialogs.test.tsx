import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { CoachProgram, CoachTrainee } from "@/lib/fitness/types"
import { messages } from "@/lib/i18n/messages"
import { AssignClientsDialog } from "./assign-clients-dialog"
import { ProgramViewerDialog } from "./program-viewer-dialog"

const { assign, unassign } = vi.hoisted(() => ({ assign: vi.fn(), unassign: vi.fn() }))
vi.mock("@/components/providers/locale-provider", () => ({ useLocale: () => ({ locale: "en", messages: messages.en }) }))
vi.mock("@/lib/queries/coach-data", () => ({ useCoachData: () => ({}) }))
vi.mock("@/lib/queries/coach", () => ({
  useAssignCoachProgram: () => ({ mutateAsync: assign }),
  useUnassignCoachProgram: () => ({ mutateAsync: unassign }),
}))

const trainees = ["Max", "Anna"].map((name, i) => ({ name, id: name, email: name + "@example.org", phone: "080" + i })) as CoachTrainee[]
const plan = { id: "plan", name: "Push", duration: 2, workoutsPerWeek: 1 } as CoachProgram

function openDialog(count: number) {
  const onAssigned = vi.fn()
  const assignedTrainees = trainees.slice(0, count).map((t) => ({ ...t, assignedAt: new Date() }))
  render(<AssignClientsDialog program={{ ...plan, assignedTrainees }} trainees={trainees} onAssigned={onAssigned} onClose={vi.fn()} />)
  return onAssigned
}

afterEach(() => { cleanup(); vi.clearAllMocks() })

it("disables unchanged assignments and supports phone search", () => {
  openDialog(0)
  expect(screen.getByRole("button", { name: "Assign" })).toBeDisabled()
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "0801" } })
  expect(screen.getAllByRole("radio")).toHaveLength(1)
  fireEvent.click(screen.getByRole("radio", { name: /Anna/ }))
  expect(screen.getByRole("button", { name: "Assign" })).toBeEnabled()
})

it("confirms a replacement and retries a partial failure without deleting again", async () => {
  assign.mockRejectedValueOnce(new Error("offline"))
  const changed = openDialog(1)
  expect(screen.getByText("Assign")).toBeDisabled()
  fireEvent.click(screen.getByRole("radio", { name: /Anna/ }))
  fireEvent.click(screen.getByText("Assign"))
  expect(unassign).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText("Confirm"))
  await screen.findByText(/previous assignment was removed/)
  expect(changed).toHaveBeenCalledWith("plan", [])
  fireEvent.click(screen.getByText("Assign"))
  await waitFor(() => expect(changed).toHaveBeenCalledTimes(2))
  expect(unassign).toHaveBeenCalledTimes(1)
  expect(assign).toHaveBeenCalledTimes(2)
})

it("only removes the explicitly confirmed client on legacy programs", async () => {
  const changed = openDialog(2)
  fireEvent.click(screen.getAllByText("Unassign")[1])
  expect(unassign).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText("Confirm"))
  await waitFor(() => expect(changed).toHaveBeenCalledWith("plan", [expect.objectContaining({ id: "Max" })]))
  expect(unassign).toHaveBeenCalledTimes(1)
  expect(assign).not.toHaveBeenCalled()
})

it("switches weeks and collapses workouts", () => {
  const readSecondWeek = vi.fn(() => [])
  const workouts = [
    { id: "0", name: "Workout 0", weekIndex: 0, exercises: [] },
    { id: "1", name: "Workout 1", weekIndex: 1, get exercises() { return readSecondWeek() } },
  ]
  render(<ProgramViewerDialog program={{ ...plan, workouts }} onClose={vi.fn()} />)
  expect(readSecondWeek).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: /Workout 0/ }))
  expect(screen.queryByText("No exercises yet.")).toBeNull()
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Week 2" }), { button: 0 })
  expect(screen.getByText("Workout 1")).toBeInTheDocument()
  expect(readSecondWeek).toHaveBeenCalled()
})
