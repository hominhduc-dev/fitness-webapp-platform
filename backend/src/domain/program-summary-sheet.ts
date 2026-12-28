import type { ProgramReport } from "../services/program-report.service"

/**
 * The "Program Summary" tab of a program's Google Sheet: the same tables as the
 * first sheet of the Excel export (components/program-report-excel.ts).
 */

export const PROGRAM_SUMMARY_TITLE = "Program Summary"
/** Used when the coach already has a tab of their own named "Program Summary". */
export const PROGRAM_SUMMARY_FALLBACK_TITLE = "Program Summary (YeahBuddy)"
/** Cell A1. Only a tab that opens with it is the app's to overwrite. */
export const PROGRAM_SUMMARY_MARKER = "YeahBuddy Program Summary"

const WEEK_STATUS: Record<ProgramReport["weeks"][number]["status"], string> = {
  after_program: "After program",
  current: "In progress",
  done: "Done",
  upcoming: "Upcoming",
}

const LIFT_STATUS: Record<ProgramReport["lifts"][number]["status"], string> = {
  insufficient_data: "Not enough data",
  progressing: "Progressing",
  stalled: "Plateau",
}

// "0.##" alone would show whole numbers with a dangling separator ("11."), so
// pick the decimals each value needs. Matches the Excel export.
function numberFormat(value: number) {
  const decimals = (String(Math.round(Math.abs(value) * 100) / 100).split(".")[1] ?? "").length
  return { pattern: decimals ? `#,##0.${"0".repeat(decimals)}` : "#,##0", type: "NUMBER" }
}
const PERCENT_FORMAT = { pattern: "+0.0%;-0.0%;0.0%", type: "PERCENT" }
const HEADER_STYLE = {
  backgroundColor: { blue: 0.1, green: 0.1, red: 0.1 },
  textFormat: { bold: true, foregroundColor: { blue: 1, green: 1, red: 1 } },
}

type Cell = number | string | null | { percent: number }
type Row = { cells: Cell[]; kind?: "header" | "title" }

export function buildProgramSummaryRows(report: ProgramReport, traineeName: string): Row[] {
  const { excluded, lifts, program, range, totals, weeks } = report
  const table = (title: string, headers: string[], rows: Cell[][]): Row[] => [
    { cells: [] },
    { cells: [title], kind: "title" },
    { cells: headers, kind: "header" },
    ...rows.map((cells) => ({ cells })),
  ]
  const notes = [
    "Planned numbers cover sessions already due. Sets leave warm-ups out; volume includes them.",
    "Missed sessions are compared with the program as it is now.",
    excluded.unfinished ? `Unfinished sessions not counted: ${excluded.unfinished}.` : "",
    excluded.beforeProgram ? `Sessions before the program started not counted: ${excluded.beforeProgram}.` : "",
    "This tab is rewritten on every export.",
  ]

  return [
    { cells: [PROGRAM_SUMMARY_MARKER], kind: "title" },
    { cells: [program.name], kind: "title" },
    { cells: [`Client: ${traineeName}`] },
    { cells: [`${program.durationWeeks} weeks: ${range.from} → ${range.to}`] },
    ...table("Totals", ["", "Done", "Planned (due)"], [
      ["Sessions", totals.sessions.completed, totals.sessions.due],
      ["Extra sessions", totals.sessions.extra],
      ["Working sets", totals.sets.completed, totals.sets.planned],
      ["Volume (kg)", totals.volumeKg.completed, totals.volumeKg.planned],
      ["First weekly weight (kg)", totals.weightKg.first],
      ["Last weekly weight (kg)", totals.weightKg.last],
    ]),
    ...table(
      "Weeks",
      ["Week", "Starts", "Sessions done", "Sessions due", "Extra", "Sets done", "Sets planned", "Volume done (kg)", "Volume planned (kg)", "Volume vs last week", "Avg weight (kg)", "Status"],
      weeks.map((week) => [
        week.status === "after_program" ? WEEK_STATUS.after_program : week.weekNumber,
        week.weekStart,
        week.sessions.completed,
        week.sessions.due,
        week.sessions.extra,
        week.sets.completed,
        week.sets.planned,
        week.volumeKg.completed,
        week.volumeKg.planned,
        week.volumeKg.changePct == null ? null : { percent: week.volumeKg.changePct / 100 },
        week.averageWeightKg,
        WEEK_STATUS[week.status],
      ]),
    ),
    ...table(
      "Sets by muscle group",
      ["Muscle group", "Sets done", "Sets planned"],
      totals.muscleGroups.map((group) => [group.name, group.completedSets, group.plannedSets]),
    ),
    ...table("Lifts", ["Exercise", "Status"], lifts.map((lift) => [lift.name, LIFT_STATUS[lift.status]])),
    { cells: [] },
    ...notes.filter(Boolean).map((note) => ({ cells: [note] })),
  ]
}

function toCellData(value: Cell, kind: Row["kind"]) {
  const userEnteredFormat = kind === "header" ? HEADER_STYLE
    : kind === "title" ? { textFormat: { bold: true } }
      : typeof value === "number" ? { numberFormat: numberFormat(value) }
        : value && typeof value === "object" ? { numberFormat: PERCENT_FORMAT }
          : undefined
  const userEnteredValue = value == null || value === "" ? undefined
    : typeof value === "string" ? { stringValue: value }
      : { numberValue: typeof value === "number" ? value : value.percent }
  return { ...(userEnteredFormat ? { userEnteredFormat } : {}), ...(userEnteredValue ? { userEnteredValue } : {}) }
}

/** Creates the tab, or clears and rewrites the app's own one. */
export function buildProgramSummaryRequests(
  rows: Row[],
  target: { columnCount?: number; exists: boolean; rowCount?: number; sheetId: number; title: string },
): unknown[] {
  const { sheetId, title } = target
  const gridProperties = {
    columnCount: Math.max(target.columnCount ?? 0, ...rows.map((row) => row.cells.length)),
    rowCount: Math.max(target.rowCount ?? 0, rows.length),
  }

  return [
    ...(target.exists
      ? [
          { updateSheetProperties: { fields: "gridProperties(rowCount,columnCount)", properties: { gridProperties, sheetId } } },
          { repeatCell: { cell: {}, fields: "userEnteredValue,userEnteredFormat", range: { sheetId } } },
        ]
      : [{ addSheet: { properties: { gridProperties, index: 0, sheetId, title } } }]),
    {
      updateCells: {
        fields: "userEnteredValue,userEnteredFormat",
        rows: rows.map((row) => ({ values: row.cells.map((cell) => toCellData(cell, row.kind)) })),
        start: { columnIndex: 0, rowIndex: 0, sheetId },
      },
    },
    { updateDimensionProperties: { fields: "pixelSize", properties: { pixelSize: 190 }, range: { dimension: "COLUMNS", endIndex: 1, sheetId, startIndex: 0 } } },
    { updateDimensionProperties: { fields: "pixelSize", properties: { pixelSize: 125 }, range: { dimension: "COLUMNS", endIndex: gridProperties.columnCount, sheetId, startIndex: 1 } } },
  ]
}
