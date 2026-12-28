import type { Workbook } from "exceljs"

import type { ProgramReport } from "@/lib/fitness/api"

/** Same name as the tab the Google Sheets export writes (backend/src/domain/program-summary-sheet.ts). */
export const PROGRAM_SUMMARY_SHEET = "Program Summary"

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

// "0.##" alone would show whole numbers with a dangling separator ("11."), and
// the preview's SheetJS cannot format it. Pick the decimals each value needs.
function numberFormat(value: number) {
  const decimals = (String(Math.round(Math.abs(value) * 100) / 100).split(".")[1] ?? "").length
  return decimals ? `#,##0.${"0".repeat(decimals)}` : "#,##0"
}
const PERCENT = "+0.0%;-0.0%;0.0%"

type Cell = string | number | null

/** The program report as the first sheet of a program export. Every number comes from the API. */
export function addProgramSummarySheet(workbook: Workbook, report: ProgramReport, options: { subjectName?: string } = {}) {
  const { excluded, lifts, program, range, totals, weeks } = report
  const sheet = workbook.addWorksheet(PROGRAM_SUMMARY_SHEET, { properties: { tabColor: { argb: "FF1349EC" } } })
  sheet.columns = [26, 14, 14, 12, 10, 10, 12, 16, 18, 18, 15, 15].map((width) => ({ width }))

  const addTable = (title: string, headers: string[], rows: Cell[][], percentColumn?: number) => {
    sheet.addRow([])
    sheet.addRow([title]).font = { bold: true, size: 12 }
    sheet.addRow(headers).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 }
      cell.fill = { fgColor: { argb: "FF1A1A1A" }, pattern: "solid", type: "pattern" }
      cell.alignment = { vertical: "middle", wrapText: true }
    })
    for (const values of rows) {
      const row = sheet.addRow(values)
      row.eachCell((cell, column) => {
        cell.font = { size: 10 }
        if (typeof cell.value === "number") cell.numFmt = column === percentColumn ? PERCENT : numberFormat(cell.value)
      })
    }
  }

  sheet.addRow([program.name]).font = { bold: true, size: 14 }
  if (options.subjectName) sheet.addRow([`Client: ${options.subjectName}`])
  sheet.addRow([`${program.durationWeeks} weeks: ${range.from} → ${range.to}`])

  addTable("Totals", ["", "Done", "Planned (due)"], [
    ["Sessions", totals.sessions.completed, totals.sessions.due],
    ["Extra sessions", totals.sessions.extra, null],
    ["Working sets", totals.sets.completed, totals.sets.planned],
    ["Volume (kg)", totals.volumeKg.completed, totals.volumeKg.planned],
    ["First weekly weight (kg)", totals.weightKg.first, null],
    ["Last weekly weight (kg)", totals.weightKg.last, null],
  ])

  addTable(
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
      week.volumeKg.changePct == null ? null : week.volumeKg.changePct / 100,
      week.averageWeightKg,
      WEEK_STATUS[week.status],
    ]),
    10,
  )

  addTable(
    "Sets by muscle group",
    ["Muscle group", "Sets done", "Sets planned"],
    totals.muscleGroups.map((group) => [group.name, group.completedSets, group.plannedSets]),
  )
  addTable("Lifts", ["Exercise", "Status"], lifts.map((lift) => [lift.name, LIFT_STATUS[lift.status]]))

  sheet.addRow([])
  const notes = [
    "Planned numbers cover sessions already due. Sets leave warm-ups out; volume includes them.",
    "Missed sessions are compared with the program as it is now.",
    excluded.unfinished ? `Unfinished sessions not counted: ${excluded.unfinished}.` : "",
    excluded.beforeProgram ? `Sessions before the program started not counted: ${excluded.beforeProgram}.` : "",
  ]
  for (const note of notes.filter(Boolean)) {
    sheet.addRow([note]).font = { color: { argb: "FF666666" }, italic: true, size: 10 }
  }
}
