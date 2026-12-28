import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { messages } from "@/lib/i18n/messages"
import type { WorkoutLog } from "@/lib/types"
import { WorkoutExportDialog, type WorkoutExportDialogConfig } from "./workout-export-dialog"

const { build, download } = vi.hoisted(() => ({ build: vi.fn(), download: vi.fn() }))
vi.mock("@/components/providers/locale-provider", () => ({ useLocale: () => ({ locale: "en", messages: messages.en }) }))
vi.mock("@/components/workout-export-excel", () => ({ buildWorkoutLogsFile: build, downloadWorkoutLogsFile: download }))
vi.mock("@/components/workout/workbook-preview-data", () => ({
  createWorkbookPreview: async (file: object) => ({ ...file, sheets: [{ name: "Week 1", readGrid: () => ({ columns: [], rows: [] }) }] }),
}))

const copy = messages.en.workoutPage
const range = { from: "2026-12-07", label: "Block", to: "2026-12-29" }

function open(overrides: Partial<WorkoutExportDialogConfig> = {}) {
  const config = {
    defaultMode: "program" as const,
    description: "About this export",
    exportToSheets: vi.fn(),
    loadLogs: vi.fn(async () => [{ id: "log" }] as WorkoutLog[]),
    onReload: vi.fn(async () => {}),
    open: true,
    previewFormat: "workbook" as const,
    resolveProgramRange: () => range,
    subjects: [{ id: "an", name: "An" }, { id: "max", name: "Max" }],
    title: "Export logs",
    triggerLabel: "Export",
    ...overrides,
  }
  render(<WorkoutExportDialog {...config} />)
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "an" } })
  return config
}

afterEach(() => { cleanup(); vi.clearAllMocks() })

it("downloads the previewed file and drops cached reads only on reload", async () => {
  build.mockResolvedValueOnce({ fileName: "first.xlsx" }).mockResolvedValueOnce({ fileName: "second.xlsx" })
  const config = open()
  fireEvent.click(screen.getByText(copy.exportPreview))
  await screen.findByRole("tab", { name: "Week 1" })
  expect(screen.getByText(/28\/12\/2026/)).toBeInTheDocument()
  expect(config.onReload).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole("button", { name: copy.exportReloadPreview }))
  await waitFor(() => expect(build).toHaveBeenCalledTimes(2))
  expect(config.onReload).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(screen.getByText(copy.exportDownloadExcel)).toBeEnabled())
  fireEvent.click(screen.getByText(copy.exportDownloadExcel))
  await waitFor(() => expect(download).toHaveBeenCalledWith(expect.objectContaining({ fileName: "second.xlsx" })))
  expect(build).toHaveBeenCalledTimes(2)
})

it("discards the preview when the filters are changed", async () => {
  build.mockResolvedValue({ fileName: "an.xlsx" })
  open()
  fireEvent.click(screen.getByText(copy.exportPreview))
  fireEvent.click(await screen.findByText(copy.exportChangeFilters))
  expect(screen.queryByRole("tab")).toBeNull()
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "max" } })
  fireEvent.click(screen.getByText(copy.exportDownloadExcel))
  await waitFor(() => expect(download).toHaveBeenCalled())
  expect(build).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ subjectName: "Max" }))
})

it("explains why a program that has not started cannot be exported", () => {
  open({ resolveProgramRange: () => ({ error: copy.exportProgramNotStarted }) })
  expect(screen.getByText(copy.exportProgramNotStarted)).toBeInTheDocument()
  expect(screen.getByRole("button", { name: copy.exportDownloadExcel })).toBeDisabled()
})

it("stays open until a running export finishes", async () => {
  let finish = () => {}
  const onOpenChange = vi.fn()
  open({
    exportToSheets: vi.fn(() => new Promise<never>((_, reject) => { finish = () => reject(new Error("offline")) })),
    onOpenChange,
  })
  fireEvent.click(screen.getByText(copy.exportSheets))
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull()

  finish()
  expect(await screen.findByText("offline")).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  expect(onOpenChange).toHaveBeenCalledWith(false)
})
