import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { programSteps } from "@/lib/i18n/messages/program-steps"
import { ProgramWeekSheet } from "./program-week-sheet"

afterEach(cleanup)

function renderSheet(disabled = false) {
  const onEdit = vi.fn()
  const onAdd = vi.fn()
  render(
    <ProgramWeekSheet
      copy={programSteps.en}
      dayLabels={["Mon", "Tue", "Wed"]}
      disabled={disabled}
      onAdd={onAdd}
      onEdit={onEdit}
      slots={[null, { routine: null }, { routine: {
        id: "pull", name: "Pull", tag: "pull", exercises: [{
          id: "row", fallbackExerciseName: "Row", fallbackMuscleGroup: "Back", fallbackVariationName: "Seated",
          variationId: "row-seated", sets: 4, reps: "6", weight: "80", rir: 0, restTime: "90",
          backOff: { reps: "10", weight: "65", rir: "2" },
        }],
      } }]}
    />,
  )
  return { onEdit, onAdd }
}

it("keeps all nine columns and the original day indices across rest days", () => {
  const { onAdd, onEdit } = renderSheet()
  const table = within(screen.getByRole("table", { name: "Exercises" }))
  expect(table.getAllByRole("columnheader")).toHaveLength(9)
  for (const name of ["Back", "Row", "Seated", "1 + 3", "6 / 10", "80 / 65", "0 / 2", "90"]) {
    expect(table.getByRole("cell", { name })).toBeInTheDocument()
  }
  fireEvent.click(table.getByRole("button", { name: "Add workout Tue" }))
  fireEvent.click(table.getByRole("button", { name: "Edit workout Wed" }))
  expect(onAdd).toHaveBeenCalledWith(1)
  expect(onEdit).toHaveBeenCalledWith(2)
})

it("keeps the sheet readable without edit actions when archived", () => {
  renderSheet(true)
  expect(screen.getByRole("cell", { name: "Row" })).toBeInTheDocument()
  expect(screen.queryByRole("button")).toBeNull()
})
