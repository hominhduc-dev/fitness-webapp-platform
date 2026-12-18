"use client"

import { useLocale } from "@/components/providers/locale-provider"
import { buildPlannedSessions, type PlannedSession } from "@/components/workout-export-excel"
import {
  WorkoutExportDialog,
  type ExportContext,
  type ExportSelection,
  type ResolvedExportRange,
} from "@/components/workout/workout-export-dialog"
import { useCoachSheetsExport, useExportQueries } from "@/lib/queries/exports"
import { formatDateToISO, getProgramStartDate } from "@/lib/fitness/date-range"
import type { AssignedTrainee } from "@/lib/fitness/types"

type ExportProgramLogsDialogProps = {
  assignedTrainees: AssignedTrainee[]
  programDuration: number
  programId: string
  programName: string
  /** `YYYY-MM-DD`; anchors week 1 for every trainee when set. */
  programStartDate?: string
  /** Controlled open state, for opening it from elsewhere (e.g. a card menu). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  compactTrigger?: boolean
}

export function ExportProgramLogsDialog({
  assignedTrainees,
  programDuration,
  programId,
  programName,
  programStartDate,
  open,
  onOpenChange,
  compactTrigger = false,
}: ExportProgramLogsDialogProps) {
  const queries = useExportQueries()
  const sheetsExport = useCoachSheetsExport()
  const { messages } = useLocale()

  if (assignedTrainees.length === 0) return null

  const resolveProgramRange = (selection: ExportSelection): ResolvedExportRange | { error: string } => {
    const trainee = assignedTrainees.find((candidate) => candidate.id === selection.subjectId)
    if (!trainee) {
      return { error: messages.workoutPage.exportSelectProgramError }
    }

    // Program window opens on week 1: the program's start date when the coach
    // set one, otherwise the selected trainee's assignment date.
    const startDate = getProgramStartDate(trainee.assignedAt, programDuration, programStartDate)
    const from = formatDateToISO(startDate)
    const endDate = new Date(startDate)
    endDate.setDate(endDate.getDate() + programDuration * 7)
    // Tomorrow as upper bound so today's logs are included (query uses `lt`).
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const to = formatDateToISO(endDate < tomorrow ? endDate : tomorrow)

    return { from, label: programName, programStartDate: from, to }
  }

  // Program export is scoped by both programId and the assignment date window.
  // The backend still includes legacy null-program logs inside the date window,
  // but logs from other programs are excluded.
  const loadLogs = async (context: ExportContext) => {
    if (!context.subjectId) throw new Error("No trainee selected.")
    return queries.coachLogs(context.subjectId, { from: context.range.from, programId, to: context.range.to })
  }

  const loadBodyMetrics = async (context: ExportContext) => {
    if (!context.subjectId) throw new Error("No trainee selected.")
    return queries.coachBodyMetrics(context.subjectId, {
      from: context.range.from,
      to: context.range.to,
    })
  }

  const exportToSheets = async (context: ExportContext) => {
    if (!context.subjectId) throw new Error("No trainee selected.")
    return sheetsExport.mutateAsync({ traineeId: context.subjectId, options: {
      from: context.range.from,
      label: context.range.label,
      programId,
      to: context.range.to,
    } })
  }

  const loadProgramReport = async (context: ExportContext) => {
    if (!context.subjectId) throw new Error("No trainee selected.")
    return queries.coachProgramReport(context.subjectId, programId)
  }

  // Planned schedule from the program, anchored to the selected trainee's start.
  const resolvePlannedSessions = async (selection: ExportSelection): Promise<PlannedSession[]> => {
    const trainee = assignedTrainees.find((candidate) => candidate.id === selection.subjectId)
    if (!trainee) return []

    const program = await queries.coachProgram(programId)

    const start = formatDateToISO(getProgramStartDate(trainee.assignedAt, programDuration, programStartDate))
    return buildPlannedSessions(program.workouts, start, programDuration)
  }

  return (
    <WorkoutExportDialog
      defaultMode="program"
      description={messages.workoutPage.exportProgramSummary(programDuration)}
      dialogContentClassName="z-[90]"
      dialogOverlayClassName="z-[85]"
      exportToSheets={exportToSheets}
      loadBodyMetrics={loadBodyMetrics}
      loadLogs={loadLogs}
      loadProgramReport={loadProgramReport}
      resolvePlannedSessions={resolvePlannedSessions}
      resolveProgramRange={resolveProgramRange}
      subjectPlaceholder={messages.workoutPage.exportSelectTraineePlaceholder}
      subjectSelectLabel={messages.workoutPage.exportSelectTrainee}
      subjects={assignedTrainees.map((trainee) => ({
        id: trainee.id,
        label: `${trainee.name} (${trainee.email})`,
        name: trainee.name,
      }))}
      title={`${messages.workoutPage.exportLogs} - ${programName}`}
      triggerLabel={messages.workoutPage.exportLogs}
      triggerClassName={compactTrigger ? "h-9 min-w-0 flex-1 shrink gap-1 rounded-lg px-2 text-xs sm:h-10 sm:flex-none sm:gap-2 sm:px-3 sm:text-sm" : undefined}
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}
