import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { programSteps } from "@/lib/i18n/messages/program-steps"
import { ProgramWeekSheet } from "./program-week-sheet"

afterEach(cleanup)

function renderSheet(disabled = false) {
  const onEdit = vi.fn()
  const onAdd = vi.fn()
  const onExerciseChange = vi.fn()
  render(
    <ProgramWeekSheet
      copy={programSteps.en}
      dayLabels={["Mon", "Tue", "Wed"]}
      disabled={disabled}
      onAdd={onAdd}
      onEdit={onEdit}
      onExerciseChange={onExerciseChange}
      slots={[null, { routine: null }, { routine: {
        id: "pull", name: "Pull", tag: "pull", exercises: [{
          id: "row", fallbackExerciseName: "Row", fallbackMuscleGroup: "Back", fallbackVariationName: "Seated",
          variationId: "row-seated", sets: 4, reps: "6", weight: "80", rir: 0, restTime: "90",
          backOff: { reps: "10", weight: "65", rir: "2" },
        }, {
          id: "curl", fallbackExerciseName: "Curl", variationId: "curl-default", sets: 3, reps: "12", weight: "", restTime: "60",
        }],
      } }]}
    />,
  )
  return { onEdit, onAdd, onExerciseChange }
}

it("keeps all nine columns and the original day indices across rest days", () => {
  const { onAdd, onEdit } = renderSheet()
  const table = within(screen.getByRole("table", { name: "Exercises" }))
  expect(table.getAllByRole("columnheader")).toHaveLength(9)
  for (const name of ["Back", "Row", "Seated"]) {
    expect(table.getByRole("cell", { name })).toBeInTheDocument()
  }
  fireEvent.click(table.getByRole("button", { name: "Add workout Tue" }))
  fireEvent.click(table.getByRole("button", { name: "Edit workout Wed" }))
  expect(onAdd).toHaveBeenCalledWith(1)
  expect(onEdit).toHaveBeenCalledWith(2)
})

it("shows plain values without edit actions when archived", () => {
  renderSheet(true)
  for (const name of ["Row", "1 + 3", "6 / 10", "80 / 65", "0 / 2", "90"]) {
    expect(screen.getByRole("cell", { name })).toBeInTheDocument()
  }
  expect(screen.queryByRole("button")).toBeNull()
  expect(screen.queryByRole("textbox")).toBeNull()
})

it("edits the top set and back-off targets in their cells", () => {
  const { onExerciseChange } = renderSheet()
  expect(screen.getByRole("textbox", { name: "Reps · Row" })).toHaveValue("6")
  expect(screen.getByRole("textbox", { name: "Reps (back-off) · Row" })).toHaveValue("10")

  const reps = screen.getByRole("textbox", { name: "Reps · Row" })
  fireEvent.change(reps, { target: { value: "5 - 7" } })
  fireEvent.blur(reps)
  expect(onExerciseChange).toHaveBeenLastCalledWith(2, "row", { reps: "5-7" })

  const backOffWeight = screen.getByRole("textbox", { name: "kg (back-off) · Row" })
  fireEvent.change(backOffWeight, { target: { value: "62,5" } })
  fireEvent.keyDown(backOffWeight, { key: "Enter" })
  expect(onExerciseChange).toHaveBeenLastCalledWith(2, "row", { backOff: { reps: "10", weight: "62.5", rir: "2" } })

  const sets = screen.getByRole("textbox", { name: "Sets · Curl" })
  fireEvent.change(sets, { target: { value: "4" } })
  fireEvent.blur(sets)
  expect(onExerciseChange).toHaveBeenLastCalledWith(2, "curl", { sets: 4 })

  const rir = screen.getByRole("textbox", { name: "RIR · Curl" })
  fireEvent.change(rir, { target: { value: "2" } })
  fireEvent.blur(rir)
  expect(onExerciseChange).toHaveBeenLastCalledWith(2, "curl", { rir: 2 })
})

it("does not write an invalid value or one cancelled with Escape", () => {
  const { onExerciseChange } = renderSheet()
  const reps = screen.getByRole("textbox", { name: "Reps · Curl" })
  fireEvent.change(reps, { target: { value: "12-8" } })
  expect(reps).toHaveAttribute("aria-invalid", "true")
  fireEvent.blur(reps)
  expect(onExerciseChange).not.toHaveBeenCalled()
  expect(reps).toHaveValue("12")
  expect(screen.getByRole("alert")).toHaveTextContent("Reps must look like 10 or 8-12.")

  const rest = screen.getByRole("textbox", { name: "Rest (s) · Curl" })
  fireEvent.change(rest, { target: { value: "120" } })
  fireEvent.keyDown(rest, { key: "Escape" })
  fireEvent.blur(rest)
  expect(rest).toHaveValue("60")
  expect(onExerciseChange).not.toHaveBeenCalled()
  expect(screen.queryByRole("alert")).toBeNull()
})

it("moves down the column on Enter, like a spreadsheet", () => {
  renderSheet()
  const first = screen.getByRole("textbox", { name: "Sets · Row" })
  first.focus()
  fireEvent.keyDown(first, { key: "Enter" })
  expect(screen.getByRole("textbox", { name: "Sets · Curl" })).toHaveFocus()
})
