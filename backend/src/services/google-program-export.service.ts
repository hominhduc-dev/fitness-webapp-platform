import { randomInt } from "node:crypto"
import { batchUpdateSpreadsheet, fetchSheetValues, fetchSpreadsheetMeta } from "../lib/google"
import { getGoogleAccessToken } from "./google-connection.service"
import { parseGoogleProgramRows } from "./google-program-import.service"
import { assertCoach, assertCoachOwnsTrainee, ensurePrisma } from "./fitness-data/shared/guards"
import { BadRequestError, ExternalServiceError } from "./errors"
import { logger } from "../lib/logger"
import { logProgramWeek, programAnchorDay } from "./fitness-data/shared/program-weeks"
import { getCoachProgramReport, type ProgramReport } from "./program-report.service"
import { buildReferenceRows, REFERENCE_SHEET_TITLE, WEEK_SHEET_TITLE } from "../domain/google-program-sheet"
import {
  buildProgramSummaryRequests,
  buildProgramSummaryRows,
  PROGRAM_SUMMARY_FALLBACK_TITLE,
  PROGRAM_SUMMARY_MARKER,
  PROGRAM_SUMMARY_TITLE,
} from "../domain/program-summary-sheet"
import { formatSetIntensityMethodCell, isSetIntensityTag, type SetIntensityAssignment } from "../domain/set-intensity-tag"
import type { PlanDay } from "./google-program-plan.service"
import { refreshWeekPlan } from "./google-program-plan-refresh"
import { createProgramTemplateSpreadsheet } from "./google-program-template.service"
import { selectProgramWeekWorkouts, toPlanDays, variationDisplayName, type SourceWorkout } from "./google-program-week-plan"
import type { SerializedProfile } from "./auth.service"

type ExportDb = ReturnType<typeof ensurePrisma>

export type ExportExercise = {
  notes?: string
  order?: number
  originalVariationId?: string
  restTime?: number
  variation?: { id?: string; name?: string }
  exercise?: { name?: string; muscleGroup?: string }
  sets: Array<{ setNumber: number; completed: boolean; actualReps?: number; intensityTag?: string | null; notes?: string; rir?: number; weight?: number }>
}
type ExportSession = { day: number; week: number; exercises: ExportExercise[] }

function isLostSpreadsheetAccess(error: unknown) {
  if (!(error instanceof ExternalServiceError) || error.code !== "GOOGLE_REQUEST_FAILED") return false

  const status = (error.details as { status?: unknown } | undefined)?.status
  return status === 403 || status === 404
}

function programReferenceRows(workouts: readonly SourceWorkout[]) {
  const byVariationId = new Map<string, Parameters<typeof buildReferenceRows>[0][number]>()

  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      byVariationId.set(exercise.variation.id, {
        exerciseName: exercise.variation.exercise.name,
        id: exercise.variation.id,
        muscleGroup: exercise.variation.exercise.muscleGroup,
        name: variationDisplayName(exercise.variation),
        variationName: exercise.variation.name,
      })
    }
  }

  return buildReferenceRows([...byVariationId.values()])
}

/** The "Actual rep per weight" cell text, shared by the coach and trainee sheets. */
export function formatSetResult(set: ExportExercise["sets"][number]) {
  return set.completed ? `${set.actualReps} × ${set.weight ?? "—"} kg` : ""
}

/** "Exercise / Variation" when the trainee swapped away from the planned variation. */
export function formatSubstitute(exercise: ExportExercise) {
  return exercise.originalVariationId && exercise.originalVariationId !== exercise.variation?.id
    ? [exercise.exercise?.name, exercise.variation?.name].filter(Boolean).join(" / ")
    : ""
}

function firstFiniteNumber(values: Array<number | null | undefined>) {
  return values.find((value): value is number => typeof value === "number" && Number.isFinite(value))
}

function formatLoggedMethod(exercise: ExportExercise) {
  const assignments: SetIntensityAssignment[] = exercise.sets.flatMap((set) =>
    isSetIntensityTag(set.intensityTag)
      ? [{ setNumber: set.setNumber, tag: set.intensityTag }]
      : [],
  )
  return formatSetIntensityMethodCell(assignments, exercise.sets.length) || undefined
}

function loggedTailCells(exercise: ExportExercise, columns: { method: number; note: number; rest: number; rir: number }, startColumn: number) {
  const length = Math.max(columns.rir, columns.method, columns.rest, columns.note) - startColumn + 1
  const cells: unknown[] = Array.from({ length }, () => ({}))
  const put = (column: number, value: string | number | undefined) => {
    if (column < startColumn) return
    cells[column - startColumn] = cellValue(value)
  }

  put(columns.rir, firstFiniteNumber(exercise.sets.map((set) => set.rir)))
  put(columns.method, formatLoggedMethod(exercise))
  put(columns.rest, exercise.restTime)
  put(columns.note, exercise.notes)
  return cells
}
/**
 * `lenient` is for a sheet the app built itself from the program's current plan
 * (the trainee's own file). A log trained against an older version of the plan
 * then has rows the sheet no longer carries, and refusing the whole export over
 * them would leave the trainee unable to export at all. So a row that misses on
 * position falls back to the same variation elsewhere on that day, and one that
 * still has no unique home is counted and left out. A coach-authored sheet keeps
 * the strict match: there the mismatch may be the coach's layout, not the log.
 *
 * `followsPlan` is for a tab whose plan was just rewritten from the program in
 * the app (see refreshWeekPlan). A log trained before the coach last edited the
 * program is placed on the row holding its exercise, else on the row at its
 * position, and shows what was actually trained as the substitute when that
 * row now plans something else; a log with more exercises than the day has is
 * counted and left out.
 */
/** Validates one logged set and returns its set number. */
function assertLoggedSet(set: ExportExercise["sets"][number]) {
  if (!Number.isInteger(set.setNumber) || set.setNumber < 1) throw new BadRequestError("Số thứ tự set trong log không hợp lệ.")
  if (set.completed && (!Number.isFinite(set.actualReps) || set.actualReps! < 0 || (set.weight != null && (!Number.isFinite(set.weight) || set.weight < 0)))) throw new BadRequestError("Kết quả reps/weight không hợp lệ.")
  return set.setNumber
}

export function buildGoogleResultRequests(values: string[][], sessions: ExportSession[], sheetId: number, rowCount: number, clearCopiedResults = false, lenient = false, followsPlan = false) {
  const rows = parseGoogleProgramRows(values)
  const headerIndex = values.findIndex((row) => row[0]?.trim() === "Day" && row[2]?.trim() === "Exercise")
  const oldRirColumn = values[headerIndex].indexOf("RIR")
  const tailColumns = {
    method: values[headerIndex].indexOf("Method"),
    note: values[headerIndex].indexOf("Note"),
    rest: values[headerIndex].indexOf("Rest (s)"),
    rir: oldRirColumn,
  }
  const oldSetCount = oldRirColumn - 9
  let setCount = oldSetCount
  const updates: Array<{ row: number; exercise: ExportExercise; substitute: string }> = []
  const seen = new Set<number>()
  let skippedExerciseCount = 0
  if (followsPlan && new Set(sessions.map((session) => session.day)).size !== sessions.length) {
    throw new BadRequestError("Có nhiều log cho cùng một buổi/tuần. Hãy chọn khoảng ngày chỉ chứa một kết quả mỗi buổi.")
  }
  for (const session of sessions) for (const exercise of session.exercises) {
    if (followsPlan) {
      const dayRows = rows.filter((row) => row.scheduledDay === session.day && !seen.has(row.sourceRow))
      const trainedIds = new Set([exercise.originalVariationId, exercise.variation?.id].filter(Boolean))
      const byExercise = dayRows.filter((row) => trainedIds.has(row.variationId))
      const match = byExercise.length === 1
        ? byExercise[0]
        : byExercise.find((row) => row.order === exercise.order) ??
          (byExercise.length === 0 ? dayRows.find((row) => row.order === exercise.order) : undefined)
      if (!match) { skippedExerciseCount += 1; continue }
      seen.add(match.sourceRow)
      const setNumbers = new Set<number>()
      for (const set of exercise.sets) {
        if (setNumbers.has(set.setNumber)) throw new BadRequestError("Số thứ tự set trong log không hợp lệ.")
        setNumbers.add(set.setNumber)
        setCount = Math.max(setCount, assertLoggedSet(set))
      }
      const substitute = match.variationId === exercise.variation?.id
        ? ""
        : [exercise.exercise?.name, exercise.variation?.name].filter(Boolean).join(" / ")
      updates.push({ row: match.sourceRow - 1, exercise, substitute })
      continue
    }
    const variationId = exercise.originalVariationId ?? exercise.variation?.id
    if (!variationId || !Number.isInteger(exercise.order)) {
      if (lenient) { skippedExerciseCount += 1; continue }
      throw new BadRequestError("Log cũ thiếu ID bài gốc hoặc thứ tự bài; không thể ghi an toàn vào sheet.")
    }
    let matches = rows.filter((row) => row.scheduledDay === session.day && row.order === exercise.order! && row.variationId === variationId)
    if (lenient && matches.length !== 1) {
      const candidates = new Set([variationId, exercise.variation?.id].filter(Boolean))
      matches = rows.filter((row) => row.scheduledDay === session.day && candidates.has(row.variationId) && !seen.has(row.sourceRow))
      if (matches.length !== 1) { skippedExerciseCount += 1; continue }
    }
    if (matches.length !== 1) throw new BadRequestError(`Không khớp duy nhất Day ${session.day}, bài ${exercise.order!}, variation ${variationId}. Chưa ghi dữ liệu.`)
    if (seen.has(matches[0].sourceRow)) throw new BadRequestError("Có nhiều log cho cùng một buổi/tuần. Hãy chọn khoảng ngày chỉ chứa một kết quả mỗi buổi.")
    seen.add(matches[0].sourceRow)
    const setNumbers = new Set<number>()
    for (const set of exercise.sets) {
      if (setNumbers.has(set.setNumber)) throw new BadRequestError("Số thứ tự set trong log không hợp lệ.")
      setNumbers.add(set.setNumber)
      setCount = Math.max(setCount, assertLoggedSet(set))
    }
    updates.push({ row: matches[0].sourceRow - 1, exercise, substitute: formatSubstitute(exercise) })
  }
  const requests: unknown[] = []
  if (setCount > oldSetCount) {
    requests.push({ insertDimension: { range: { sheetId, dimension: "COLUMNS", startIndex: oldRirColumn, endIndex: oldRirColumn + setCount - oldSetCount }, inheritFromBefore: true } })
    requests.push({ unmergeCells: { range: { sheetId, startRowIndex: headerIndex, endRowIndex: headerIndex + 1, startColumnIndex: 9, endColumnIndex: 9 + setCount } } })
    requests.push({ mergeCells: { range: { sheetId, startRowIndex: headerIndex, endRowIndex: headerIndex + 1, startColumnIndex: 9, endColumnIndex: 9 + setCount }, mergeType: "MERGE_ALL" } })
  }
  if (clearCopiedResults) requests.push({ repeatCell: { range: { sheetId, startRowIndex: headerIndex + 1, endRowIndex: rowCount, startColumnIndex: 8, endColumnIndex: 9 + setCount }, cell: {}, fields: "userEnteredValue" } })
  for (const { row, exercise, substitute } of updates) {
    const cells: string[] = [substitute, ...Array<string>(setCount).fill("")]
    for (const set of exercise.sets) if (set.completed) cells[set.setNumber] = formatSetResult(set)
    requests.push({ updateCells: { start: { sheetId, rowIndex: row, columnIndex: 8 }, rows: [{ values: cells.map((value) => value ? { userEnteredValue: { stringValue: value } } : {}) }], fields: "userEnteredValue" } })
    requests.push({ updateCells: {
      fields: "userEnteredValue",
      rows: [{ values: loggedTailCells(exercise, tailColumns, oldRirColumn) }],
      start: { sheetId, rowIndex: row, columnIndex: oldRirColumn },
    } })
  }
  return { requests, rowCount: updates.length, skippedExerciseCount }
}

function cellValue(value: string | number | null | undefined) {
  if (typeof value === "number" && Number.isFinite(value)) return { userEnteredValue: { numberValue: value } }
  const text = value == null ? "" : String(value)
  return text ? { userEnteredValue: { stringValue: text } } : {}
}

function buildReferenceTableRefreshRequests(
  sheetId: number,
  rowCount: number,
  referenceRows: string[][],
) {
  return [
    { repeatCell: {
      cell: {},
      fields: "userEnteredValue",
      range: { endColumnIndex: 6, endRowIndex: Math.max(rowCount, referenceRows.length), sheetId, startColumnIndex: 0, startRowIndex: 0 },
    } },
    { updateCells: {
      fields: "userEnteredValue",
      rows: referenceRows.map((row) => ({ values: row.map(cellValue) })),
      start: { columnIndex: 0, rowIndex: 0, sheetId },
    } },
  ]
}

/**
 * Trainees whose assignment or logs already tie `spreadsheetId` to a program
 * other than the ones behind `excludeUserIds` — a current assignment on any
 * program built from this spreadsheet, or a past one whose logs are still on
 * it. Excluding a set rather than one id lets the same query answer both "is
 * this trainee's export blocked" (exclude just them) and "is this program's
 * sheet shared with anything outside its own roster" (exclude its assignees).
 */
async function spreadsheetConflictUserIds(
  db: ExportDb,
  spreadsheetId: string,
  excludeUserIds: readonly string[],
): Promise<Set<string>> {
  const relatedPrograms = await db.program.findMany({
    where: { googleSpreadsheetId: spreadsheetId },
    select: { assignments: { select: { userId: true } }, id: true },
  })
  const relatedProgramIds = relatedPrograms.map((program) => program.id)
  const loggedByOthers = await db.workoutLog.findMany({
    distinct: ["userId"],
    select: { userId: true },
    where: { programId: { in: relatedProgramIds }, userId: { notIn: [...excludeUserIds] } },
  })
  const conflicting = new Set([
    ...relatedPrograms.flatMap((program) => program.assignments.map((assignment) => assignment.userId)),
    ...loggedByOthers.map((log) => log.userId),
  ])
  for (const userId of excludeUserIds) conflicting.delete(userId)
  return conflicting
}

/**
 * Names a conflict only with trainees on the calling coach's own roster. A
 * trainee under a different coach is still a real conflict — the export stays
 * blocked either way — but their name is that coach's roster to see, not
 * this one's; naming them across coaches would leak one coach's trainee to
 * another. `conflictingNames` can come back empty while `conflictingCount` is
 * not, and callers should read that as "blocked, but not by anyone on your
 * own roster".
 */
async function nameSpreadsheetConflict(db: ExportDb, coachId: string, conflictingUserIds: Set<string>) {
  if (conflictingUserIds.size === 0) return null

  const users = await db.user.findMany({
    select: { coachId: true, name: true },
    where: { id: { in: [...conflictingUserIds] } },
  })
  const conflictingNames = users
    .filter((user) => user.coachId === coachId)
    .map((user) => user.name)
    .sort((a, b) => a.localeCompare(b))

  return { conflictingCount: conflictingUserIds.size, conflictingNames }
}

/**
 * Export writes results straight into the sheet's cells, so a spreadsheet two
 * trainees share would have one's numbers overwrite the other's.
 */
async function assertSpreadsheetNotSharedWithAnotherTrainee(
  db: ExportDb,
  spreadsheetId: string,
  traineeId: string,
  coachId: string,
) {
  const conflictingUserIds = await spreadsheetConflictUserIds(db, spreadsheetId, [traineeId])
  const conflict = await nameSpreadsheetConflict(db, coachId, conflictingUserIds)
  if (!conflict) return

  const who = conflict.conflictingNames.length > 0 ? conflict.conflictingNames.join(", ") : "một học viên khác"

  throw new BadRequestError(
    `Spreadsheet này đang dùng chung với ${who}. Mỗi học viên cần một spreadsheet riêng — hãy nhân bản sheet này trên Google Drive rồi import lại cho học viên đang xem.`,
  )
}

/**
 * Read-only counterpart for the program page: is this program's own
 * spreadsheet shared with anything outside its own roster? Same risk model as
 * the export-time guard, checked ahead of time instead of on export failure,
 * so a coach can find and fix it — via `unlinkGoogleSpreadsheetFromCoachProgram`
 * — before a trainee ever hits the blocked export.
 */
export async function describeGoogleSpreadsheetConflict(
  db: ExportDb,
  coachId: string,
  program: { assignments: Array<{ userId: string }>; googleSpreadsheetId: string | null; id: string },
) {
  if (!program.googleSpreadsheetId) return null

  const ownAssigneeIds = program.assignments.map((assignment) => assignment.userId)
  const conflictingUserIds = await spreadsheetConflictUserIds(db, program.googleSpreadsheetId, ownAssigneeIds)
  return nameSpreadsheetConflict(db, coachId, conflictingUserIds)
}

/**
 * Whether a log was trained as a weekly session of the program. A workout pinned
 * to a calendar date has no week or day, and neither does a log from before
 * snapshots recorded them — the sheet has no row for either.
 */
function hasSheetPlacement(log: { exerciseSnapshot: unknown; workoutSnapshot: unknown }) {
  const snapshot = log.workoutSnapshot as { scheduledDay?: number; weekIndex?: number } | null
  return Boolean(snapshot && Number.isInteger(snapshot.weekIndex) && snapshot.weekIndex! >= 0 && Number.isInteger(snapshot.scheduledDay) && Array.isArray(log.exerciseSnapshot))
}

/**
 * Sorts completed logs into the week tab each belongs on, and counts how many
 * had one.
 *
 * The week is the calendar week of the program the session was planned for, as
 * in the report. The snapshot's own `weekIndex` is the week the coach *authored*:
 * a program written as one repeating week records 0 on every log, which would
 * pile the whole program onto "Week 1". A session trained late keeps its planned
 * date, so it still lands on the week it was prescribed for.
 *
 * A log with no row in the sheet, or trained before week 1, is left out.
 */
export function groupLogsIntoSessions<T extends { exerciseSnapshot: unknown; plannedDate?: Date | null; startedAt: Date; workoutSnapshot: unknown }>(
  logs: readonly T[],
  anchorDayOf: (log: T) => string | null,
) {
  const sessions = new Map<number, ExportSession[]>()
  let placedLogCount = 0

  for (const log of logs) {
    const anchorDay = anchorDayOf(log)
    if (!anchorDay || !hasSheetPlacement(log)) continue
    const week = logProgramWeek(log, anchorDay)
    if (week < 0) continue
    placedLogCount += 1
    const snapshot = log.workoutSnapshot as { scheduledDay: number }
    const exercises = log.exerciseSnapshot as unknown as ExportExercise[]
    if (exercises.some((exercise) => !exercise || !Array.isArray(exercise.sets))) throw new BadRequestError("Snapshot bài tập không hợp lệ.")
    sessions.set(week, [...(sessions.get(week) ?? []), { week, day: snapshot.scheduledDay, exercises }])
  }

  return { placedLogCount, sessions }
}

/**
 * Writes results into a program sheet, adding whatever `Week N` tabs are missing.
 *
 * Takes the spreadsheet as an argument rather than reading it off the program,
 * because the trainee's own copy of a program sheet has the same layout and the
 * same writes applied to it, just in a different file.
 */
export async function writeSessionsToSpreadsheet(
  token: string,
  spreadsheetId: string,
  sourceSheetName: string,
  sessions: ReadonlyMap<number, ExportSession[]>,
  options: {
    lenient?: boolean
    /** The program's plan for a week; when given, each tab is rewritten to it before results go in. */
    planForWeek?: (weekIndex: number) => PlanDay[]
    referenceRows?: string[][]
  } = {},
) {
  const meta = await fetchSpreadsheetMeta(token, spreadsheetId)
  const source = meta.sheetProperties.find((sheet) => sheet.title === sourceSheetName)
  if (!source) throw new BadRequestError("Sheet tuần mẫu không còn tồn tại.")
  const reference = meta.sheetProperties.find((sheet) => sheet.title === REFERENCE_SHEET_TITLE)
  if (!reference) throw new BadRequestError("Thiếu sheet Exercise Table để khôi phục dropdown bài tập.")
  const sourceValues = await fetchSheetValues(token, spreadsheetId, source.title)
  // Every new week must copy the same source layout used during preflight.
  // Duplicating after a Week 1 column insertion would shift the copied RIR/merge
  // ranges before the new week's independently planned requests are applied.
  const duplicateRequests: unknown[] = []
  const requests: unknown[] = []
  if (options.referenceRows) {
    requests.push(...buildReferenceTableRefreshRequests(
      reference.sheetId,
      reference.gridProperties?.rowCount ?? options.referenceRows.length,
      options.referenceRows,
    ))
  }
  let rowCount = 0
  let skippedExerciseCount = 0
  const ids = new Set(meta.sheetProperties.map((sheet) => sheet.sheetId))
  for (const [week, group] of sessions) {
    const title = week === 0 ? source.title : `Week ${week + 1}`
    const existing = meta.sheetProperties.find((sheet) => sheet.title === title)
    let sheetId = existing?.sheetId
    if (sheetId == null) {
      do { sheetId = randomInt(1, 2_000_000_000) } while (ids.has(sheetId))
      ids.add(sheetId)
      duplicateRequests.push({ duplicateSheet: { sourceSheetId: source.sheetId, newSheetId: sheetId, newSheetName: title } })
    }
    let values = existing ? (existing.title === source.title ? sourceValues : await fetchSheetValues(token, spreadsheetId, title)) : sourceValues
    let gridRowCount = (existing ?? source).gridProperties?.rowCount ?? values.length
    if (options.planForWeek) {
      const refreshed = refreshWeekPlan(values, sheetId, gridRowCount, options.planForWeek(week), `Week ${week + 1}`)
      requests.push(...refreshed.requests)
      values = refreshed.values
      gridRowCount = refreshed.rowCount
    }
    const built = buildGoogleResultRequests(values, group, sheetId, gridRowCount, !existing, options.lenient, Boolean(options.planForWeek))
    requests.push(...built.requests); rowCount += built.rowCount; skippedExerciseCount += built.skippedExerciseCount
    const headerIndex = values.findIndex((row) => row[0]?.trim() === "Day" && row[2]?.trim() === "Exercise")
    requests.push({ setDataValidation: {
      range: { sheetId, startRowIndex: headerIndex + 1, endRowIndex: gridRowCount, startColumnIndex: 2, endColumnIndex: 3 },
      rule: { condition: { type: "ONE_OF_RANGE", values: [{ userEnteredValue: `='${REFERENCE_SHEET_TITLE}'!$D$2:$D` }] }, strict: true, showCustomUi: true },
    } })
  }
  await batchUpdateSpreadsheet(token, spreadsheetId, [...duplicateRequests, ...requests])
  return { rowCount, skippedExerciseCount, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` }
}

/**
 * Writes the report to the app's own "Program Summary" tab. A coach's tab that
 * happens to have the name is left alone, and the report goes to one beside it.
 */
async function writeProgramSummary(token: string, spreadsheetId: string, report: ProgramReport, traineeName: string) {
  const { sheetProperties } = await fetchSpreadsheetMeta(token, spreadsheetId)
  const rows = buildProgramSummaryRows(report, traineeName)

  for (const title of [PROGRAM_SUMMARY_TITLE, PROGRAM_SUMMARY_FALLBACK_TITLE]) {
    const existing = sheetProperties.find((sheet) => sheet.title === title)
    if (existing && (await fetchSheetValues(token, spreadsheetId, title))[0]?.[0] !== PROGRAM_SUMMARY_MARKER) continue

    const usedIds = new Set(sheetProperties.map((sheet) => sheet.sheetId))
    let sheetId = existing?.sheetId ?? randomInt(1, 2_000_000_000)
    while (!existing && usedIds.has(sheetId)) sheetId = randomInt(1, 2_000_000_000)

    await batchUpdateSpreadsheet(token, spreadsheetId, buildProgramSummaryRequests(rows, {
      ...existing?.gridProperties,
      exists: Boolean(existing),
      sheetId,
      title,
    }))
    return
  }

  throw new BadRequestError(`File đã có sẵn hai tab "${PROGRAM_SUMMARY_TITLE}" và "${PROGRAM_SUMMARY_FALLBACK_TITLE}" không do YeahBuddy tạo.`)
}

/** `summaryProgramId` also writes that program's report to its own tab, once the results are in. */
export async function exportGoogleProgramLogs(
  profile: SerializedProfile,
  traineeId: string,
  logIds: string[],
  { summaryProgramId }: { summaryProgramId?: string } = {},
) {
  assertCoach(profile)
  const trainee = await assertCoachOwnsTrainee(profile.id, traineeId)
  const db = ensurePrisma()
  const logs = await db.workoutLog.findMany({ where: { id: { in: logIds }, userId: traineeId, completedAt: { not: null } }, orderBy: { startedAt: "asc" } })
  if (!logs.length) throw new BadRequestError("Không có buổi tập đã hoàn thành.")
  const programIds = [...new Set(logs.flatMap((log) => log.programId ? [log.programId] : []))]
  const programs = await db.program.findMany({
    include: { assignments: { select: { assignedAt: true }, where: { userId: traineeId } } },
    where: { createdById: profile.id, id: { in: programIds } },
  })
  if (programs.length !== programIds.length || logs.some((log) => !log.programId)) throw new BadRequestError("Log không thuộc chương trình của coach.")
  const spreadsheetIds = [...new Set(programs.map((program) => program.googleSpreadsheetId))]
  if (spreadsheetIds.length !== 1 || !spreadsheetIds[0] || programs.some((program) => !program.googleSheetName)) throw new BadRequestError("Chọn log của một spreadsheet đã import.")
  const spreadsheetId = spreadsheetIds[0]
  await assertSpreadsheetNotSharedWithAnotherTrainee(db, spreadsheetId, traineeId, profile.id)
  const anchors = new Map<string, string | null>()
  for (const program of programs) {
    const assignedAt = program.assignments[0]?.assignedAt
    const firstLog = program.startDate || assignedAt ? null : await db.workoutLog.findFirst({
      orderBy: { startedAt: "asc" },
      select: { plannedDate: true, startedAt: true },
      where: { programId: program.id, userId: traineeId },
    })
    anchors.set(program.id, programAnchorDay({ assignedAt, firstLog, startDate: program.startDate }))
  }
  const { placedLogCount, sessions } = groupLogsIntoSessions(logs, (log) => anchors.get(log.programId!) ?? null)
  if (placedLogCount === 0) {
    throw new BadRequestError("Không có buổi tập nào ghi được vào sheet: các buổi này gắn ngày cố định, thiếu tuần/ngày hoặc tập trước khi chương trình bắt đầu.")
  }
  const sourceNames = [...new Set(programs.map((program) => program.googleSheetName!))]
  if (sourceNames.length !== 1) throw new BadRequestError("Các chương trình dùng sheet tuần mẫu khác nhau.")
  // The program in the app is the plan: a coach edits it there after importing
  // the sheet, and the import never writes back, so each week tab is brought
  // up to date with it before the results go in.
  const workouts = await db.workout.findMany({
    select: {
      exercises: {
        select: {
          notes: true,
          order: true,
          restTime: true,
          sets: { orderBy: { setNumber: "asc" }, select: { intensityTag: true, rir: true, setNumber: true, targetReps: true, targetRepsMin: true, tempo: true, weight: true } },
          variation: { select: { exercise: { select: { muscleGroup: true, name: true } }, id: true, isDefault: true, name: true } },
        },
      },
      scheduledDate: true,
      scheduledDay: true,
      weekIndex: true,
    },
    where: { programId: programs[0].id },
  }) as SourceWorkout[]
  const token = await getGoogleAccessToken(profile)
  const planForWeek = (weekIndex: number) => toPlanDays(selectProgramWeekWorkouts(workouts, weekIndex))
  const writeOptions = { planForWeek, referenceRows: programReferenceRows(workouts) }
  // The results are already in the sheet by now, so a summary that cannot be
  // written is reported beside them instead of failing the export.
  const writeSummary = async (targetSpreadsheetId: string) => {
    if (!summaryProgramId) return {}
    try {
      const report = await getCoachProgramReport(profile, traineeId, summaryProgramId)
      await writeProgramSummary(token, targetSpreadsheetId, report, trainee.name)
      return {}
    } catch (error) {
      logger.warn("unable to write the Program Summary tab", { error, programId: summaryProgramId })
      return { summaryFailed: true }
    }
  }

  try {
    const { rowCount, skippedExerciseCount, spreadsheetUrl } = await writeSessionsToSpreadsheet(token, spreadsheetId, sourceNames[0], sessions, writeOptions)
    return { exported: true, logCount: placedLogCount, rowCount, skippedExerciseCount, spreadsheetUrl, ...(await writeSummary(spreadsheetId)) }
  } catch (error) {
    if (!isLostSpreadsheetAccess(error)) throw error
  }

  const created = await createProgramTemplateSpreadsheet(token, {
    referenceRows: programReferenceRows(workouts),
    title: `${programs[0].name} — replacement`,
    trainees: [],
  })
  const { rowCount, skippedExerciseCount, spreadsheetUrl } = await writeSessionsToSpreadsheet(token, created.spreadsheetId, WEEK_SHEET_TITLE, sessions, writeOptions)
  await db.program.updateMany({
    data: { googleSheetName: WEEK_SHEET_TITLE, googleSpreadsheetId: created.spreadsheetId },
    where: { createdById: profile.id, googleSpreadsheetId: spreadsheetId, id: { in: programIds } },
  })

  return {
    exported: true,
    logCount: placedLogCount,
    recreatedSpreadsheet: true,
    rowCount,
    skippedExerciseCount,
    spreadsheetUrl,
    ...(await writeSummary(created.spreadsheetId)),
  }
}
