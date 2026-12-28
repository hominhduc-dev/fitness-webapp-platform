import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import * as XLSX from "xlsx"

import { WorkbookPreview } from "./workbook-preview"
import { createWorkbookPreview } from "./workbook-preview-data"

afterEach(cleanup)

it("renders only the active sheet with its original merges, formatted values and plain text", async () => {
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([["<img src=x>", null, 0.25], [null, null, 0]])
  sheet.C1.z = "0%"
  sheet["!merges"] = [XLSX.utils.decode_range("A1:B2")]
  XLSX.utils.book_append_sheet(workbook, sheet, "Week 1")
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Bench press"]]), "Sets")
  const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" })
  const preview = await createWorkbookPreview({ buffer, fileName: "program.xlsx" })
  const next = vi.spyOn(preview.sheets[1], "readGrid")

  const { rerender } = render(<WorkbookPreview preview={preview} />)
  expect(next).not.toHaveBeenCalled()
  const merged = screen.getByText("<img src=x>")
  expect(merged).toHaveAttribute("colspan", "2")
  expect(merged).toHaveAttribute("rowspan", "2")
  expect(screen.queryByRole("img")).toBeNull()
  expect(screen.getByText("25%")).toBeInTheDocument()
  expect(screen.getByText("0")).toBeInTheDocument()
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Sets" }), { button: 0 })
  expect(screen.getByText("Bench press")).toBeInTheDocument()
  expect(screen.queryByText("25%")).toBeNull()

  rerender(<WorkbookPreview preview={{ ...preview, sheets: [preview.sheets[0]] }} />)
  expect(screen.getByRole("tab", { name: "Week 1" })).toHaveAttribute("aria-selected", "true")
  expect(screen.getByText("25%")).toBeInTheDocument()
})
