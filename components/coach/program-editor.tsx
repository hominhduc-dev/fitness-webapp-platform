"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  FileText,
  Info,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Target,
  UserPlus,
  X,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
  NEW_PROGRAM_SERVER_VERSION,
  clearProgramDraft,
  getProgramDraftStorageKey,
  getProgramServerVersion,
  getRoutineDraftKey,
  isSameRoutineDraft,
  pruneRoutineDrafts,
  readProgramDraft,
  stableStringify,
  writeProgramDraft,
  type ProgramDraftForm,
  type Routine,
  type RoutineExercise,
  type RoutineTag,
  type Schedule,
  type StoredProgramDraft,
} from "@/components/coach/program-draft-storage"
import { applyWeekScope, layoutLoadedSchedule, makeEmptySchedule, planWeekSave, resizeScheduleWeeks, resolveWeekPasteBlock } from "@/components/coach/program-schedule"
import { ProgramSaveScopeDialog } from "@/components/coach/program-save-scope-dialog"
import { useAuth } from "@/components/providers/auth-provider"
import { useCoachData, useCoachMutation } from "@/lib/queries/coach-data"
import { useExercises } from "@/lib/queries/exercises"
import { queryKeys } from "@/lib/queries/keys"
import { useLocale } from "@/components/providers/locale-provider"
import { TraineeSelectList } from "./trainee-select-list"
import { programSteps } from "@/lib/i18n/messages/program-steps"
import { programImportMessages } from "@/lib/i18n/messages/program-import"
import { Button } from "@/components/ui/button"
import { ImportProgramMenu, type ProgramImportSource } from "./import-program-menu"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  adjustCoachProgram,
  createCoachProgram,
  fetchCoachProgram,
  fetchCoachTrainees,
  restoreCoachProgram,
  unlinkGoogleSheetFromCoachProgram,
  updateCoachProgram,
} from "@/lib/fitness/api"
import {
  MAX_WEEKS,
  MIN_WEEKS,
  clampWeeks,
  resolveCurrentWeekProgress,
  resolveProgramAnchor,
} from "@/lib/fitness/program-week"
import { normalizeSetIntensityAssignments, readSetIntensityAssignments } from "@/lib/workout/intensity-tag"
import { buildBackOffSetTargets, readBackOffTarget } from "@/lib/workout/per-set-target"
import { formatRepTarget, parseRepTargetText } from "@/lib/workout-reps"
import type {
  AssignedTrainee,
  CoachProgram,
  CoachTrainee,
  CreateCoachProgramInput,
  ExerciseVariationOption,
} from "@/lib/fitness/types"
import type { AppLocale } from "@/lib/i18n/config"
import type { AppMessages } from "@/lib/i18n/messages"
import { cn } from "@/lib/utils"
import { ExportProgramLogsDialog } from "@/components/coach/export-program-logs-dialog"
import { RoutineBuilderDialog, type RoutineDraftData, type RoutineExerciseDraft } from "@/components/workout/routine-builder-dialog"
import { TAG_DOT_COLOR } from "@/lib/fitness/routine-tag"
import { ProgramWeekSheet } from "@/components/coach/program-week-sheet"
import { SessionSlotGrid, swapDaySlots, type SessionSlotView } from "@/components/coach/session-slot-grid"
import { useBodyScrollLock } from "@/components/ui/use-body-scroll-lock"
import { TRAINING_GOAL_OPTIONS } from "@/lib/training-goals"

type ProgramEditorProps = {
  initialExerciseOptions?: ExerciseVariationOption[]
  initialTraineeOptions?: CoachTrainee[]
  onClose?: () => void
  /** Offered on a new program: hands off to the AI draft, for the trainee picked so far. */
  onGenerateWithAI?: (traineeId: string | null) => void
  onImportProgram?: (source: ProgramImportSource) => void
  onSaved?: (program: CoachProgram) => void
  programId?: string
}

type PickerSlot = {
  dayIndex: number
  weekIndex: number
}

type BuilderMode =
  | { kind: "create" }
  | { kind: "edit-slot"; slot: PickerSlot }
  | { kind: "edit-library"; routineId: string }

const DIFFICULTY_OPTIONS: Array<CoachProgram["difficulty"]> = ["beginner", "intermediate", "advanced"]
const PROGRAM_GOAL_OPTIONS = TRAINING_GOAL_OPTIONS
const ROUTINE_TAGS: RoutineTag[] = ["push", "pull", "legs", "upper", "lower", "full"]
/** What the routine dialog opens with when it creates a new session. */
const EMPTY_ROUTINE_DRAFT: RoutineDraftData = { exercises: [], name: "", tag: "push" }

/**
 * The unsaved-draft state of one editor opening. `baseline` is the form as the
 * server holds it; the draft is written whenever the form differs from it.
 */
type DraftTracking = {
  baseline: string
  baselineForm: ProgramDraftForm
  key: string
  /** A draft edited before the program was saved again elsewhere, waiting for the coach's choice. */
  pending: StoredProgramDraft | null
  /** When the draft the editor opened with was last edited. */
  restoredAt: string | null
  /** The restored draft's content, which needs no rewrite until something changes. */
  restoredContent: string | null
  serverVersion: string
}

const DAY_OPTIONS = [
  { label: "Mon", scheduledDay: 1 },
  { label: "Tue", scheduledDay: 2 },
  { label: "Wed", scheduledDay: 3 },
  { label: "Thu", scheduledDay: 4 },
  { label: "Fri", scheduledDay: 5 },
  { label: "Sat", scheduledDay: 6 },
  { label: "Sun", scheduledDay: 0 },
]

function getDayLabels(locale: AppLocale) {
  const formatter = new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", { weekday: "short" })
  const start = new Date(2024, 0, 1)

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start)
    date.setDate(start.getDate() + index)
    return formatter.format(date)
  })
}

function getRoutineTagLabel(tag: RoutineTag, messages: AppMessages) {
  const keyByTag: Record<RoutineTag, keyof AppMessages["workoutPage"]> = {
    full: "tagFull",
    legs: "tagLegs",
    lower: "tagLower",
    pull: "tagPull",
    push: "tagPush",
    upper: "tagUpper",
  }

  return messages.workoutPage[keyByTag[tag]] as string
}

function createFormId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID()
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function resolveInitialActiveWeek(assignedAt: unknown, totalWeeks: number) {
  const progress = resolveCurrentWeekProgress(assignedAt, totalWeeks)

  if (progress?.kind === "active") {
    return progress.weekIndex
  }

  return progress?.kind === "completed" ? Math.max(0, clampWeeks(totalWeeks) - 1) : 0
}


function resolveExerciseOptionForEditor(
  workoutExercise: CoachProgram["workouts"][number]["exercises"][number],
  exerciseOptions: ExerciseVariationOption[],
) {
  const exactMatch = exerciseOptions.find((option) => option.id === workoutExercise.variation.id)

  if (exactMatch) {
    return exactMatch
  }

  const variationName = workoutExercise.variation.name.trim()
  const isDefaultVariation =
    workoutExercise.variation.isDefault || !variationName || variationName.toLowerCase() === "default"

  if (isDefaultVariation) {
    const defaultByExerciseId = exerciseOptions.find(
      (option) => option.exerciseId === workoutExercise.exercise.id && option.isDefault,
    )

    if (defaultByExerciseId) {
      return defaultByExerciseId
    }
  }

  const matchByNames = exerciseOptions.find(
    (option) =>
      option.exerciseName === workoutExercise.exercise.name &&
      option.variationName === workoutExercise.variation.name,
  )

  if (matchByNames) {
    return matchByNames
  }

  if (isDefaultVariation) {
    return exerciseOptions.find(
      (option) => option.exerciseName === workoutExercise.exercise.name && option.isDefault,
    )
  }

  return undefined
}

function mapWorkoutExerciseToRoutineExercise(
  workoutExercise: CoachProgram["workouts"][number]["exercises"][number],
  exerciseOptions: ExerciseVariationOption[],
): RoutineExercise {
  const resolvedOption = resolveExerciseOptionForEditor(workoutExercise, exerciseOptions)

  return {
    fallbackEquipment: resolvedOption?.equipment ?? workoutExercise.variation.equipment,
    fallbackExerciseName: workoutExercise.exercise.name,
    fallbackIsDefault: workoutExercise.variation.isDefault,
    fallbackMuscleGroup: resolvedOption?.muscleGroup ?? workoutExercise.exercise.muscleGroup,
    fallbackVariationName: workoutExercise.variation.name,
    id: workoutExercise.id || createFormId(),
    rir: workoutExercise.sets[0]?.rir,
    reps: formatRepTarget({
      reps: workoutExercise.sets[0]?.targetReps ?? 1,
      repsMin: workoutExercise.sets[0]?.targetRepsMin,
    }),
    restTime: workoutExercise.restTime != null ? String(workoutExercise.restTime) : "",
    setIntensityTags: readSetIntensityAssignments(workoutExercise.sets),
    backOff: readBackOffTarget(workoutExercise.sets, readSetIntensityAssignments(workoutExercise.sets)),
    sets: workoutExercise.sets.length || 1,
    variationId: resolvedOption?.id ?? workoutExercise.variation.id,
    weight: workoutExercise.sets[0]?.weight != null ? String(workoutExercise.sets[0].weight) : "",
  }
}

function inferTag(name: string, index: number): RoutineTag {
  const normalized = name.toLowerCase()

  if (normalized.includes("push")) return "push"
  if (normalized.includes("pull")) return "pull"
  if (normalized.includes("leg")) return "legs"
  if (normalized.includes("upper")) return "upper"
  if (normalized.includes("lower")) return "lower"
  if (normalized.includes("full")) return "full"

  return ROUTINE_TAGS[index % ROUTINE_TAGS.length]
}

function mapWorkoutToRoutine(
  workout: CoachProgram["workouts"][number],
  index: number,
  exerciseOptions: ExerciseVariationOption[],
  messages: AppMessages,
): Routine {
  return {
    exercises: workout.exercises.map((exercise) => mapWorkoutExerciseToRoutineExercise(exercise, exerciseOptions)),
    id: workout.id || createFormId(),
    name: workout.name || messages.coach.dayFallbackName(index + 1),
    tag: inferTag(workout.name, index),
  }
}

function getDayIndexFromScheduledDay(scheduledDay?: number) {
  if (typeof scheduledDay !== "number") {
    return 0
  }

  const index = DAY_OPTIONS.findIndex((day) => day.scheduledDay === scheduledDay)
  return index >= 0 ? index : 0
}

function mapProgramToSchedule(
  program: CoachProgram,
  weeks: number,
  exerciseOptions: ExerciseVariationOption[],
  messages: AppMessages,
) {
  const schedule = makeEmptySchedule(weeks)
  const occurrenceByDay = new Map<number, number>()
  const routines = program.workouts.map((workout, index) => mapWorkoutToRoutine(workout, index, exerciseOptions, messages))

  program.workouts.forEach((workout, index) => {
    const dayIndex = getDayIndexFromScheduledDay(workout.scheduledDay)
    const nextOccurrence = occurrenceByDay.get(dayIndex) ?? 0
    const explicitWeekIndex =
      typeof workout.weekIndex === "number" && Number.isFinite(workout.weekIndex)
        ? Math.max(0, Math.min(weeks - 1, Math.round(workout.weekIndex)))
        : undefined
    const weekIndex = explicitWeekIndex ?? Math.min(nextOccurrence, weeks - 1)

    occurrenceByDay.set(dayIndex, nextOccurrence + 1)
    schedule[weekIndex][dayIndex] = { routine: routines[index] }
  })

  return {
    routines,
    schedule: layoutLoadedSchedule(schedule),
  }
}

function estimateWorkoutDuration(exercises: RoutineExercise[]) {
  if (exercises.length === 0) {
    return 30
  }

  return Math.max(30, Math.round(exercises.reduce((sum, exercise) => sum + exercise.sets * 3, 0)))
}

function cloneRoutineForSlot(routine: Routine): Routine {
  return {
    ...routine,
    id: createFormId(),
    exercises: routine.exercises.map((exercise) => ({
      ...exercise,
      id: createFormId(),
    })),
  }
}

function RoutineDot({ tag }: { tag: RoutineTag }) {
  return <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: TAG_DOT_COLOR[tag] }} />
}


// ─── Converters: coach Routine ↔ shared RoutineDraftData ────────────────────

const DRAFT_WRITE_DELAY_MS = 400

function getDraftContent(formSnapshot: string, routineDrafts: Record<string, RoutineDraftData>) {
  return `${formSnapshot}\n${stableStringify(routineDrafts)}`
}

function routineToDraft(routine: Routine): RoutineDraftData {
  return {
    id: routine.id,
    name: routine.name,
    tag: routine.tag,
    exercises: routine.exercises.map((ex): RoutineExerciseDraft => ({
      id: ex.id,
      variationId: ex.variationId,
      displayName: ex.fallbackExerciseName
        ? ex.fallbackVariationName
          ? `${ex.fallbackExerciseName} — ${ex.fallbackVariationName}`
          : ex.fallbackExerciseName
        : ex.variationId,
      muscleGroup: ex.fallbackMuscleGroup ?? "",
      equipment: ex.fallbackEquipment,
      sets: ex.sets,
      reps: ex.reps,
      weight: ex.weight,
      rir: ex.rir != null ? String(ex.rir) : "",
      restTime: ex.restTime ?? "",
      setIntensityTags: ex.setIntensityTags,
      backOff: ex.backOff,
    })),
  }
}

function draftToRoutine(draft: RoutineDraftData): Routine {
  return {
    id: draft.id ?? createFormId(),
    name: draft.name,
    tag: draft.tag,
    exercises: draft.exercises.map((ex): RoutineExercise => {
      const parts = ex.displayName.split(" — ")
      const parsedRir = Number(ex.rir)
      const parsedRest = Number(ex.restTime)
      return {
        id: ex.id,
        variationId: ex.variationId,
        fallbackExerciseName: parts[0] ?? ex.displayName,
        fallbackVariationName: parts.length > 1 ? parts[1] : undefined,
        fallbackMuscleGroup: ex.muscleGroup,
        fallbackEquipment: ex.equipment,
        fallbackIsDefault: parts.length === 1,
        rir: ex.rir.trim() && Number.isFinite(parsedRir) ? Math.max(0, Math.round(parsedRir)) : undefined,
        restTime: ex.restTime?.trim() && Number.isFinite(parsedRest) ? String(Math.max(0, Math.round(parsedRest))) : undefined,
        setIntensityTags: ex.setIntensityTags,
        backOff: ex.backOff,
        sets: ex.sets,
        reps: ex.reps,
        weight: ex.weight,
      }
    }),
  }
}

function normalizeOptionalWholeNumber(value: number | string | undefined) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.max(0, Math.round(value)) : undefined
  }

  if (typeof value === "string") {
    const parsedValue = Number(value)
    return value.trim() && Number.isFinite(parsedValue) ? Math.max(0, Math.round(parsedValue)) : undefined
  }

  return undefined
}

function RoutinePickerDialog({
  library,
  onClose,
  onCreateNew,
  onEditLibraryRoutine,
  onPick,
  open,
}: {
  library: Routine[]
  onClose: () => void
  onCreateNew: () => void
  onEditLibraryRoutine: (routine: Routine) => void
  onPick: (routine: Routine) => void
  open: boolean
}) {
  const { messages } = useLocale()
  const [query, setQuery] = useState("")
  const visibleRoutines = useMemo(() => {
    const normalized = query.trim().toLowerCase()

    return library.filter((routine) => {
      if (!normalized) {
        return true
      }

      return [routine.name, routine.tag].join(" ").toLowerCase().includes(normalized)
    })
  }, [library, query])

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[85] bg-foreground/25 backdrop-blur-[2px]"
        className="z-[90] flex max-h-[72svh] min-h-0 flex-col overflow-hidden rounded-xl border-border p-0 shadow-[var(--glass-shadow)] sm:max-w-[400px]"
      >
        <DialogHeader className="border-b border-border px-5 pb-3 pt-5 text-left">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="text-base font-semibold">{messages.coach.pickRoutine}</DialogTitle>
            <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label={messages.common.cancel} className="-mr-1 -mt-1">
              <X className="h-4 w-4" />
            </Button>
          </div>
          {library.length > 0 && (
            <div className="relative pt-2">
              <Search className="pointer-events-none absolute left-3 top-[1.35rem] h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={messages.coach.searchRoutines}
                className="h-9 bg-background pl-8 text-sm"
                autoFocus
              />
            </div>
          )}
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {visibleRoutines.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-muted-foreground">
              {library.length === 0 ? messages.coach.noRoutinesYet : messages.coach.noRoutineMatches}
            </div>
          ) : (
            visibleRoutines.map((routine, index) => (
              <div
                key={routine.id}
                className={cn(
                  "group flex w-full items-center gap-3 px-5 py-3",
                  index < visibleRoutines.length - 1 && "border-b border-border",
                )}
              >
                <button
                  type="button"
                  onClick={() => onPick(routine)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:text-foreground"
                >
                  <RoutineDot tag={routine.tag} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{routine.name}</span>
                    <span className="label-micro mt-0.5 block uppercase">
                      {getRoutineTagLabel(routine.tag, messages)} · {messages.coach.exerciseCount(routine.exercises.length)}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  title={messages.coach.editRoutine}
                  onClick={() => onEditLibraryRoutine(routine)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <DialogFooter className="border-t border-border px-5 py-3 sm:justify-center">
          <Button type="button" variant={library.length === 0 ? "default" : "ghost"} size="sm" className={cn(library.length > 0 && "text-primary")} onClick={onCreateNew}>
            <Plus className="h-3.5 w-3.5" />
            {messages.schedule.createNewRoutine}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ProgramEditor({
  initialExerciseOptions = [],
  initialTraineeOptions = [],
  onClose,
  onGenerateWithAI,
  onImportProgram,
  onSaved,
  programId,
}: ProgramEditorProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { locale, messages } = useLocale()
  const adjustForTraineeId = programId ? searchParams.get("adjustTrainee") ?? undefined : undefined
  const isAdjustMode = Boolean(programId && adjustForTraineeId)

  const [programName, setProgramName] = useState("")
  const [startDate, setStartDate] = useState("")
  const [step, setStep] = useState(programId ? 1 : 0)
  const copy = programSteps[locale]
  const levels = programImportMessages[locale].difficulty
  const bodyRef = useRef<HTMLDivElement>(null)
  const navigate = (index: number) => {
    setStep(index)
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0
      bodyRef.current.focus()
    }
  }
  // As a modal the editor covers the page: the list behind it must stay put,
  // and only the editor's own body scroll.
  useBodyScrollLock(Boolean(onClose))
  const [description, setDescription] = useState("")
  const [duration, setDuration] = useState("8")
  const [durationDraft, setDurationDraft] = useState("8")
  const [difficulty, setDifficulty] = useState<CoachProgram["difficulty"]>("beginner")
  const [programGoal, setProgramGoal] = useState("hypertrophy")
  const { data: traineeOptions = initialTraineeOptions } = useCoachData(queryKeys.coach.trainees(), fetchCoachTrainees, initialTraineeOptions)
  // `/api/exercises` already lists every variation this coach can see; the
  // grouped `/library` response holds the same rows, so it is not fetched here.
  const rawExercisesQuery = useExercises()
  const exercisesQuery = { data: rawExercisesQuery.data ?? initialExerciseOptions }
  const programQuery = useCoachData(queryKeys.coach.program(programId ?? ""), (token) => fetchCoachProgram(token, programId!), undefined, Boolean(programId))
  const createProgram = useCoachMutation(createCoachProgram)
  const updateProgram = useCoachMutation(updateCoachProgram)
  const adjustProgram = useCoachMutation(adjustCoachProgram)
  const restoreProgram = useCoachMutation(restoreCoachProgram)
  const unlinkGoogleSheet = useCoachMutation(unlinkGoogleSheetFromCoachProgram)
  const [initializedProgram, setInitializedProgram] = useState<string | null>(null)
  const [selectedTraineeIds, setSelectedTraineeIds] = useState<string[]>([])
  const [assignedTrainees, setAssignedTrainees] = useState<AssignedTrainee[]>([])
  const [archivedAt, setArchivedAt] = useState<Date | null>(null)
  const [googleSheetConflict, setGoogleSheetConflict] = useState<CoachProgram["googleSheetConflict"]>(null)
  const [routineLibrary, setRoutineLibrary] = useState<Routine[]>([])
  const [schedule, setSchedule] = useState<Schedule>(() => makeEmptySchedule(8))
  const [originalSchedule, setOriginalSchedule] = useState<Schedule>([])
  const [saveScope, setSaveScope] = useState<ReturnType<typeof planWeekSave>>(null)
  const [activeWeek, setActiveWeek] = useState(0)
  const activeWeekButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const button = activeWeekButton.current
    const strip = button?.parentElement
    if (!button || !strip || strip.scrollWidth <= strip.clientWidth) return
    const { left, right } = button.getBoundingClientRect()
    const bounds = strip.getBoundingClientRect()
    if (left < bounds.left || right > bounds.right) {
      strip.scrollLeft += left - bounds.left - (strip.clientWidth - button.offsetWidth) / 2
    }
  }, [activeWeek, step, schedule.length])
  const [copiedWeekIndex, setCopiedWeekIndex] = useState<number | null>(null)
  const [pickerSlot, setPickerSlot] = useState<PickerSlot | null>(null)
  const [builderMode, setBuilderMode] = useState<BuilderMode | null>(null)

  // The saved fields of the session the RoutineBuilderDialog edits (slot or library edit)
  const builderSavedDraft = useMemo((): RoutineDraftData | undefined => {
    if (!builderMode) return undefined
    if (builderMode.kind === "edit-slot") {
      const routine = schedule[builderMode.slot.weekIndex]?.[builderMode.slot.dayIndex]?.routine
      return routine ? routineToDraft(routine) : undefined
    }
    if (builderMode.kind === "edit-library") {
      const routine = routineLibrary.find((r) => r.id === builderMode.routineId)
      return routine ? routineToDraft(routine) : undefined
    }
    return undefined  // "create" mode → empty form
  }, [builderMode, schedule, routineLibrary])
  const [isSaving, setIsSaving] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)
  const [isUnlinkingGoogleSheet, setIsUnlinkingGoogleSheet] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Initialize the editable draft once per program/adjustment target. Background
  // refetches update the query cache without replacing unsaved form values.
  const draftIdentity = `${programId ?? "new"}:${adjustForTraineeId ?? ""}`
  // A prefetched detail can be invalidated by reassignment. Never seed the
  // editor with the previous assignee while its replacement is loading.
  const needsDetail = Boolean(programId && initializedProgram !== draftIdentity)
  if (needsDetail && programQuery.data && !programQuery.isFetching && !programQuery.error) {
    const program = programQuery.data
    const nextExerciseOptions = exercisesQuery.data ?? initialExerciseOptions
    setInitializedProgram(draftIdentity)
          const nextWeeks = clampWeeks(program.duration || 8)
          const mapped = mapProgramToSchedule(program, nextWeeks, nextExerciseOptions, messages)

          setProgramName(program.name)
          setStartDate(program.startDate ?? "")
          setDescription(program.description ?? "")
          setDuration(String(nextWeeks))
          setDurationDraft(String(nextWeeks))
          setDifficulty(program.difficulty)
          setProgramGoal(program.goal ?? "hypertrophy")
          setSelectedTraineeIds(
            adjustForTraineeId
              ? [adjustForTraineeId]
              : (program.assignedTo ?? program.assignedTrainees.map((trainee) => trainee.id)),
          )
          setAssignedTrainees(program.assignedTrainees)
          setArchivedAt(program.archivedAt ?? null)
          setGoogleSheetConflict(program.googleSheetConflict ?? null)
          setRoutineLibrary(mapped.routines)
          setSchedule(mapped.schedule)
          setOriginalSchedule(mapped.schedule)
          setSaveScope(null)

          // Default to the trainee's current week of progress so coaches land on the right week.
          const targetTrainee = adjustForTraineeId
            ? program.assignedTrainees.find((t) => t.id === adjustForTraineeId)
            : program.assignedTrainees[0]
          setActiveWeek(resolveInitialActiveWeek(
            resolveProgramAnchor(program.startDate, targetTrainee?.assignedAt),
            nextWeeks,
          ))
  }

  // ─── Unsaved draft ───────────────────────────────────────────────────────
  // Edits live in memory until "Save". A copy goes to localStorage shortly
  // after each change, so closing the editor, a reload or leaving the page keeps them,
  // and the next opening of this program restores them.
  const { profile } = useAuth()
  const [draftTracking, setDraftTracking] = useState<DraftTracking | null>(null)
  const [routineDrafts, setRoutineDrafts] = useState<Record<string, RoutineDraftData>>({})
  const lastWrittenDraftRef = useRef<{ content: string; key: string } | null>(null)
  const scheduledDraftWriteRef = useRef<{ key: string; write: () => void } | null>(null)
  const draftStorageKey = profile?.id ? getProgramDraftStorageKey(profile.id, programId, adjustForTraineeId) : null
  const serverVersion = useMemo(
    () => (programId ? (programQuery.data ? getProgramServerVersion(programQuery.data) : null) : NEW_PROGRAM_SERVER_VERSION),
    [programId, programQuery.data],
  )
  const draftForm = useMemo<ProgramDraftForm>(
    () => ({
      description,
      difficulty,
      duration,
      programGoal,
      programName,
      routineLibrary,
      schedule,
      selectedTraineeIds,
      startDate,
    }),
    [description, difficulty, duration, programGoal, programName, routineLibrary, schedule, selectedTraineeIds, startDate],
  )

  const applyDraftForm = (form: ProgramDraftForm) => {
    setProgramName(form.programName)
    setStartDate(form.startDate)
    setDescription(form.description)
    setDuration(form.duration)
    setDurationDraft(form.duration)
    setDifficulty(form.difficulty)
    setProgramGoal(form.programGoal)
    setSelectedTraineeIds(form.selectedTraineeIds)
    setRoutineLibrary(form.routineLibrary)
    setSchedule(form.schedule)
    setActiveWeek((current) => Math.min(current, Math.max(0, form.schedule.length - 1)))
  }

  // Runs once the form holds the server's program (the render after the
  // initialization above), so that form is the baseline a draft differs from.
  const isFormInitialized = !programId || initializedProgram === draftIdentity
  if (draftStorageKey && serverVersion && isFormInitialized && draftTracking?.key !== draftStorageKey) {
    const draftFormSnapshot = stableStringify(draftForm)
    const stored = readProgramDraft(draftStorageKey)
    const storedRoutineDrafts = stored ? pruneRoutineDrafts(stored.form, stored.routineDrafts) : {}
    const storedHasChanges = Boolean(
      stored && (stableStringify(stored.form) !== draftFormSnapshot || Object.keys(storedRoutineDrafts).length > 0),
    )
    const canRestore = Boolean(stored && storedHasChanges && stored.serverVersion === serverVersion)

    setDraftTracking({
      baseline: draftFormSnapshot,
      baselineForm: draftForm,
      key: draftStorageKey,
      pending: stored && storedHasChanges && !canRestore ? stored : null,
      restoredAt: canRestore && stored ? stored.savedAt : null,
      restoredContent: canRestore && stored ? getDraftContent(stableStringify(stored.form), storedRoutineDrafts) : null,
      serverVersion,
    })
    if (canRestore && stored) {
      applyDraftForm(stored.form)
      setRoutineDrafts(storedRoutineDrafts)
    }
  }

  const flushDraftWrite = useCallback(() => {
    const scheduled = scheduledDraftWriteRef.current
    scheduledDraftWriteRef.current = null
    scheduled?.write()
  }, [])

  // Serializing a long program takes a while, so a burst of edits is written
  // once, shortly after it ends.
  useEffect(() => {
    // Edits still waiting for another program are written, not replaced.
    if (scheduledDraftWriteRef.current && scheduledDraftWriteRef.current.key !== draftTracking?.key) flushDraftWrite()
    // While a conflicting draft waits for the coach, it is not overwritten.
    if (!draftTracking || draftTracking.pending) return

    const { key } = draftTracking
    const write = () => {
      const drafts = pruneRoutineDrafts(draftForm, routineDrafts)
      const formSnapshot = stableStringify(draftForm)
      if (formSnapshot === draftTracking.baseline && Object.keys(drafts).length === 0) {
        clearProgramDraft(key)
        lastWrittenDraftRef.current = null
        return
      }

      const content = getDraftContent(formSnapshot, drafts)
      const previousContent =
        lastWrittenDraftRef.current?.key === key ? lastWrittenDraftRef.current.content : draftTracking.restoredContent
      // Unchanged content keeps its `savedAt`, which is when the coach last edited.
      if (content === previousContent) return

      writeProgramDraft(key, { form: draftForm, routineDrafts: drafts, savedAt: new Date().toISOString(), serverVersion: draftTracking.serverVersion })
      lastWrittenDraftRef.current = { content, key }
    }
    scheduledDraftWriteRef.current = { key, write }
    const timer = setTimeout(flushDraftWrite, DRAFT_WRITE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [draftForm, draftTracking, flushDraftWrite, routineDrafts])

  // Closing the editor, reloading or switching apps (iOS may then end the page
  // without another event) must not lose the edits still waiting.
  useEffect(() => {
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushDraftWrite()
    }
    window.addEventListener("pagehide", flushDraftWrite)
    document.addEventListener("visibilitychange", flushWhenHidden)
    return () => {
      window.removeEventListener("pagehide", flushDraftWrite)
      document.removeEventListener("visibilitychange", flushWhenHidden)
      flushDraftWrite()
    }
  }, [flushDraftWrite])

  const discardProgramDraft = () => {
    if (!draftTracking) return
    scheduledDraftWriteRef.current = null
    applyDraftForm(draftTracking.baselineForm)
    setRoutineDrafts({})
    clearProgramDraft(draftTracking.key)
    setDraftTracking({ ...draftTracking, pending: null, restoredAt: null, restoredContent: null })
  }

  const restorePendingProgramDraft = () => {
    const pending = draftTracking?.pending
    if (!draftTracking || !pending) return
    applyDraftForm(pending.form)
    setRoutineDrafts(pruneRoutineDrafts(pending.form, pending.routineDrafts))
    // Kept against the current server version, so the next opening restores it without asking.
    setDraftTracking({ ...draftTracking, pending: null, restoredAt: pending.savedAt, restoredContent: null })
  }

  const formatDraftTime = (value: string) =>
    new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", { dateStyle: "short", timeStyle: "short" }).format(new Date(value))

  // The session open in the routine dialog, and its unsaved fields from an earlier opening.
  const builderDraftKey = (() => {
    if (!builderMode) return null
    if (builderMode.kind === "create") return getRoutineDraftKey(undefined)
    const routineId =
      builderMode.kind === "edit-slot"
        ? schedule[builderMode.slot.weekIndex]?.[builderMode.slot.dayIndex]?.routine?.id
        : builderMode.routineId
    return routineId ? getRoutineDraftKey(routineId) : null
  })()
  const builderUnsavedDraft = builderDraftKey ? routineDrafts[builderDraftKey] : undefined

  const handleRoutineDraftChange = (data: RoutineDraftData) => {
    if (!builderDraftKey) return
    const key = builderDraftKey
    const saved = builderSavedDraft ?? EMPTY_ROUTINE_DRAFT
    setRoutineDrafts((current) => {
      if (!isSameRoutineDraft(data, saved)) return { ...current, [key]: data }
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const totalWeeks = Number(duration) || 8
  const filledSessions = schedule.reduce(
    (sum, week) => sum + week.filter((slot) => Boolean(slot?.routine?.exercises.length)).length,
    0,
  )
  const totalProgramSlots = schedule.reduce((sum, week) => sum + week.filter((slot) => slot !== null).length, 0)
  const completion = totalProgramSlots > 0 ? Math.min(100, Math.round((filledSessions / totalProgramSlots) * 100)) : 0
  const isArchived = archivedAt !== null
  const hasProgramName = programName.trim().length > 0
  const multiple = !isAdjustMode && (assignedTrainees.length > 1 || (programQuery.data?.assignedTo?.length ?? 0) > 1)
  const canSave = !multiple && hasProgramName && filledSessions > 0 && !isSaving && !isArchived
  const saveHint = !hasProgramName && filledSessions === 0
    ? messages.coach.programSaveNeedsNameAndSession
    : !hasProgramName
      ? messages.coach.programSaveNeedsName
      : filledSessions === 0 ? messages.coach.programSaveNeedsSession : null
  const activeWeekSlots = useMemo(() => schedule[activeWeek] ?? schedule[0] ?? [], [activeWeek, schedule])
  const sessionViews = useMemo<SessionSlotView[]>(
    () =>
      DAY_OPTIONS.map((_day, dayIndex) => {
        const slot = activeWeekSlots[dayIndex] ?? null

        if (slot === null) {
          return { kind: "rest" }
        }

        const routine = slot.routine

        return routine
          ? {
              exerciseCount: routine.exercises.length,
              exerciseNames: routine.exercises.map((exercise) => exercise.fallbackExerciseName ?? exercise.fallbackVariationName ?? copy.fallbackExercise),
              kind: "session",
              name: routine.name,
              tag: routine.tag,
            }
          : { kind: "empty" }
      }),
    [activeWeekSlots, copy.fallbackExercise],
  )
  const dayLabels = useMemo(() => getDayLabels(locale), [locale])

  // Compute the trainee's progress through the program (which week they're "currently" in).
  // Uses the adjust-mode trainee when set; otherwise the first assigned trainee.
  // Returns null if no assignment / before start / after program end.
  const progressTrainee = adjustForTraineeId
    ? assignedTrainees.find((t) => t.id === adjustForTraineeId)
    : assignedTrainees[0]
  const currentWeekProgress = resolveCurrentWeekProgress(
    resolveProgramAnchor(startDate || undefined, progressTrainee?.assignedAt),
    totalWeeks,
  )

  const currentWeekIndex = currentWeekProgress?.kind === "active" ? currentWeekProgress.weekIndex : null
  const pasteBlock = resolveWeekPasteBlock({
    copiedWeekIndex,
    currentWeekIndex,
    isArchived,
    isProgramCompleted: currentWeekProgress?.kind === "completed",
    schedule,
    targetWeekIndex: activeWeek,
  })
  const canPasteCopiedWeek = pasteBlock === null

  const commitDuration = (rawValue: string) => {
    const parsed = Number(rawValue)
    const nextWeeks = rawValue.trim() && Number.isFinite(parsed) ? clampWeeks(parsed) : totalWeeks

    setDuration(String(nextWeeks))
    setDurationDraft(String(nextWeeks))
    setSchedule((current) => resizeScheduleWeeks(current, nextWeeks))
    setActiveWeek((current) => Math.min(current, nextWeeks - 1))
  }

  const assignRoutineToPickerSlot = (routine: Routine) => {
    if (!pickerSlot) {
      return
    }

    setSchedule((current) =>
      current.map((week, weekIndex) =>
        weekIndex === pickerSlot.weekIndex
          ? week.map((slot, dayIndex) =>
              dayIndex === pickerSlot.dayIndex ? { routine: cloneRoutineForSlot(routine) } : slot,
            )
          : week,
      ),
    )
    setPickerSlot(null)
  }

  /** Central handler for RoutineBuilderDialog save — handles all 3 modes */
  const handleBuilderSave = (routine: Routine) => {
    if (!builderMode) return

    // The session's fields are in the program now; its dialog draft is done.
    if (builderDraftKey) {
      const savedKey = builderDraftKey
      setRoutineDrafts((current) => {
        if (!(savedKey in current)) return current
        const next = { ...current }
        delete next[savedKey]
        return next
      })
    }

    if (builderMode.kind === "create") {
      // New routine: add to library and assign to the pending picker slot
      setRoutineLibrary((current) => [routine, ...current])
      assignRoutineToPickerSlot(routine)
    } else if (builderMode.kind === "edit-slot") {
      // Edit a routine in-place for a specific slot
      const { slot } = builderMode
      setSchedule((current) =>
        current.map((week, weekIndex) =>
          weekIndex === slot.weekIndex
            ? week.map((s, dayIndex) => (dayIndex === slot.dayIndex ? { routine } : s))
            : week,
        ),
      )
      // Also sync to library if the same routine exists there
      setRoutineLibrary((current) => current.map((r) => (r.id === routine.id ? routine : r)))
    } else if (builderMode.kind === "edit-library") {
      // Edit a routine from the library — update library and all schedule slots using it
      setRoutineLibrary((current) => current.map((r) => (r.id === routine.id ? routine : r)))
      setSchedule((current) =>
        current.map((week) =>
          week.map((slot) =>
            slot?.routine?.id === routine.id ? { routine } : slot,
          ),
        ),
      )
    }

    setBuilderMode(null)
    setNotice(
      builderMode.kind === "create"
        ? messages.coach.routineCreatedAssigned(routine.name)
        : messages.coach.routineUpdated(routine.name),
    )
  }

  const toggleRestDay = (weekIndex: number, dayIndex: number) => {
    setSchedule((current) =>
      current.map((week, currentWeekIndex) =>
        currentWeekIndex === weekIndex
          ? week.map((slot, currentDayIndex) =>
              currentDayIndex === dayIndex ? (slot === null ? { routine: null } : null) : slot,
            )
          : week,
      ),
    )
  }

  const moveSessionToDay = (fromDayIndex: number, toDayIndex: number) => {
    setSchedule((current) =>
      current.map((week, weekIndex) =>
        weekIndex === activeWeek ? swapDaySlots(week, fromDayIndex, toDayIndex) : week,
      ),
    )
  }

  const openSlot = (dayIndex: number) => {
    if ((schedule[activeWeek] ?? [])[dayIndex] === null) {
      toggleRestDay(activeWeek, dayIndex)
      return
    }

    setPickerSlot({ dayIndex, weekIndex: activeWeek })
  }

  // A cell typed into the exercises sheet: the same write the session dialog makes, for one field.
  const updateSlotExercise = (dayIndex: number, exerciseId: string, patch: Partial<RoutineExercise>) => {
    const routine = schedule[activeWeek]?.[dayIndex]?.routine
    if (!routine) return
    const updated: Routine = {
      ...routine,
      exercises: routine.exercises.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise
        const next = { ...exercise, ...patch }
        return patch.sets != null
          ? { ...next, setIntensityTags: normalizeSetIntensityAssignments(next.setIntensityTags, next.sets) }
          : next
      }),
    }
    setSchedule((current) =>
      current.map((week, weekIndex) =>
        weekIndex === activeWeek ? week.map((slot, index) => (index === dayIndex ? { routine: updated } : slot)) : week,
      ),
    )
    setRoutineLibrary((current) => current.map((item) => (item.id === updated.id ? updated : item)))
  }

  const editSlot = (dayIndex: number) =>
    setBuilderMode({ kind: "edit-slot", slot: { dayIndex, weekIndex: activeWeek } })

  const toggleRestForDay = (dayIndex: number) => toggleRestDay(activeWeek, dayIndex)

  const cloneWeekSlots = (sourceWeek: Schedule[number]) =>
    sourceWeek.map((slot) =>
      slot?.routine ? { routine: cloneRoutineForSlot(slot.routine) } : slot === null ? null : { routine: null },
    )

  const copyActiveWeek = () => {
    const sourceWeek = schedule[activeWeek]

    if (!sourceWeek) {
      return
    }

    setCopiedWeekIndex(activeWeek)
    setNotice(messages.coach.copyWeekNotice(activeWeek + 1))
  }

  const pasteCopiedWeekToActive = () => {
    if (!canPasteCopiedWeek || copiedWeekIndex === null) {
      return
    }

    const sourceWeek = schedule[copiedWeekIndex]

    if (!sourceWeek) {
      return
    }

    setSchedule((current) =>
      current.map((week, weekIndex) =>
        weekIndex === activeWeek ? cloneWeekSlots(sourceWeek) : week,
      ),
    )
    setNotice(messages.coach.pasteWeekNotice(copiedWeekIndex + 1, activeWeek + 1))
  }

  const selectedTraineeName = [...traineeOptions, ...assignedTrainees].find((t) => t.id === selectedTraineeIds[0])?.name
  const goal = PROGRAM_GOAL_OPTIONS.find((option) => option.value === programGoal)?.[locale] ?? programGoal
  const buildProgramPayload = (weeks: Schedule): CreateCoachProgramInput => {
    const workouts = weeks.flatMap((week, weekIndex) =>
      week.flatMap((slot, dayIndex) => {
        const routine = slot?.routine

        if (!routine || routine.exercises.length === 0) {
          return []
        }

        return [
          {
            duration: estimateWorkoutDuration(routine.exercises),
            exercises: routine.exercises.map((exercise, exerciseIndex) => {
              if (!exercise.variationId.trim()) {
                const routineLabel = routine.name.trim() || messages.coach.weekDayLabel(weekIndex + 1, dayIndex + 1)
                throw new Error(messages.coach.exerciseRequiredError(routineLabel, exerciseIndex + 1))
              }

              const repTarget = parseRepTargetText(exercise.reps)

              if (!repTarget) {
                const routineLabel = routine.name.trim() || messages.coach.weekDayLabel(weekIndex + 1, dayIndex + 1)
                throw new Error(messages.coach.invalidRepRangeError(routineLabel, exerciseIndex + 1))
              }

              const parsedWeight = Number(exercise.weight)
              const parsedRest = Number(exercise.restTime)
              const normalizedRir = normalizeOptionalWholeNumber(exercise.rir)
              const setIntensityTags = normalizeSetIntensityAssignments(exercise.setIntensityTags, exercise.sets)
              const backOff = buildBackOffSetTargets(exercise.backOff, exercise.sets, setIntensityTags)

              if (backOff.error) {
                const routineLabel = routine.name.trim() || messages.coach.weekDayLabel(weekIndex + 1, dayIndex + 1)
                throw new Error(messages.coach.invalidBackOffRepsError(routineLabel, exerciseIndex + 1))
              }

              return {
                reps: repTarget.reps,
                repsMin: repTarget.repsMin,
                rir: normalizedRir,
                restTime: exercise.restTime?.trim() && Number.isFinite(parsedRest) ? Math.max(0, Math.round(parsedRest)) : undefined,
                setIntensityTags: setIntensityTags.length ? setIntensityTags : undefined,
                setTargets: backOff.setTargets,
                sets: exercise.sets,
                variationId: exercise.variationId,
                weight:
                  exercise.weight.trim() && Number.isFinite(parsedWeight)
                    ? Math.max(0, parsedWeight)
                    : undefined,
              }
            }),
            name: routine.name.trim() || messages.coach.weekDayFallback(weekIndex + 1, dayLabels[dayIndex] ?? DAY_OPTIONS[dayIndex].label),
            scheduledDay: DAY_OPTIONS[dayIndex].scheduledDay,
            weekIndex,
          },
        ]
      }),
    )

    return {
      assignToUserIds: selectedTraineeIds,
      description: description.trim() || undefined,
      difficulty,
      duration: totalWeeks,
      goal: programGoal,
      name: programName.trim(),
      startDate: startDate.trim() || null,
      workouts,
    }
  }

  const handleRestoreFromEditor = async () => {
    if (!programId || !isArchived || isRestoring) return
    setIsRestoring(true)
    setError(null)
    try {
      const restored = await restoreProgram.mutateAsync([programId])
      setArchivedAt(restored.archivedAt ?? null)
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : messages.coach.programSaveError)
    } finally {
      setIsRestoring(false)
    }
  }

  const handleUnlinkGoogleSheet = async () => {
    if (!programId || isUnlinkingGoogleSheet) return
    setIsUnlinkingGoogleSheet(true)
    setError(null)
    try {
      const updated = await unlinkGoogleSheet.mutateAsync([programId])
      setGoogleSheetConflict(updated.googleSheetConflict ?? null)
      setNotice(messages.coach.googleSheetUnlinked)
    } catch (unlinkError) {
      setError(unlinkError instanceof Error ? unlinkError.message : messages.coach.unlinkGoogleSheetError)
    } finally {
      setIsUnlinkingGoogleSheet(false)
    }
  }

  const handleSaveProgram = async (selectedWeeks?: number[]) => {
    if (!canSave) {
      return
    }

    if (builderMode) {
      setError(messages.coach.programEditorOpenUnsaved)
      return
    }

    const scope = selectedWeeks ? saveScope : programId && schedule.length > 1
      ? planWeekSave(originalSchedule, schedule, activeWeek,
          currentWeekProgress?.kind === "completed" ? schedule.length : currentWeekIndex)
      : null
    if (scope && !selectedWeeks && (scope.targets.length || scope.emptied.length)) {
      setSaveScope(scope)
      return
    }
    setSaveScope(null)
    let payload: CreateCoachProgramInput

    try {
      payload = buildProgramPayload(scope
        ? applyWeekScope(originalSchedule, schedule, scope.source, selectedWeeks ?? [])
        : schedule)
    } catch (buildError) {
      setError(buildError instanceof Error ? buildError.message : messages.coach.programNormalizeError)
      return
    }

    setIsSaving(true)
    setError(null)
    setNotice(null)

    try {
      const savedProgram =
        programId && adjustForTraineeId
          ? await adjustProgram.mutateAsync([programId, adjustForTraineeId, payload])
          : programId
            ? await updateProgram.mutateAsync([programId, payload])
            : await createProgram.mutateAsync([payload])

      if (draftTracking) {
        // Closing the editor would otherwise write the saved edits back as a draft.
        scheduledDraftWriteRef.current = null
        clearProgramDraft(draftTracking.key)
        // Re-reads the (now empty) draft and takes the saved form as the new baseline.
        setDraftTracking(null)
        setRoutineDrafts({})
      }

      onSaved?.(savedProgram)
      onClose?.()

      if (!programId) {
        const savedHref = `/coach/programs/${encodeURIComponent(savedProgram.id)}`
        if (onClose) {
          router.push(savedHref)
        } else {
          router.replace(savedHref)
        }
      } else if (!onSaved && !onClose) {
        router.push(adjustForTraineeId ? `/coach/trainees/${adjustForTraineeId}` : "/coach/programs")
      }

      return savedProgram
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : messages.coach.programSaveError)
    } finally {
      setIsSaving(false)
    }
  }

  const isModal = Boolean(onClose)

  if (needsDetail) {
    const failure = programQuery.error
    return (
      <div className={cn("grid place-items-center p-4", isModal ? "fixed inset-0 z-[80] bg-overlay-soft" : "min-h-[50vh]")}>
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-5">
          {failure ? (
            <p role="alert" className="text-sm text-destructive-text">{messages.coach.loadProgramError}</p>
          ) : (
            <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" />{messages.coach.loadingProgram}</p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {onClose && <Button variant="outline" onClick={onClose}>{messages.common.cancel}</Button>}
            {failure && <Button onClick={() => void programQuery.refetch()}>{messages.coach.programLibraryCopy.retry}</Button>}
          </div>
        </div>
      </div>
    )
  }

  const weekPicker = (
    <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto px-0.5 pb-0.5 pt-2 [scrollbar-width:none] sm:gap-2 [&::-webkit-scrollbar]:hidden">
      {Array.from({ length: totalWeeks }).map((_, index) => {
        const week = schedule[index] ?? []
        const weekTotal = week.filter((slot) => slot !== null).length
        const weekFilled = week.filter((slot) => Boolean(slot?.routine?.exercises.length)).length
        const isActive = activeWeek === index
        const isComplete = weekTotal > 0 && weekFilled === weekTotal
        const isCurrentWeek = currentWeekIndex === index

        return (
          <button
            key={index}
            type="button"
            ref={isActive ? activeWeekButton : undefined}
            aria-pressed={isActive}
            onClick={() => setActiveWeek(index)}
            title={isCurrentWeek ? messages.coach.currentlyOnWeek(index + 1, totalWeeks) : undefined}
            className={cn(
              "relative flex h-10 min-w-11 items-center justify-center rounded-xl border px-1 font-mono text-sm font-semibold transition-colors sm:min-w-[60px] sm:px-4",
              isActive
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-input bg-background/70 text-foreground hover:bg-muted",
              isCurrentWeek && "ring-1 ring-primary ring-offset-1 ring-offset-muted",
            )}
          >
            {isCurrentWeek ? (
              <span className="absolute -top-1.5 right-1 rounded-sm bg-primary px-1 py-px text-micro font-semibold tracking-[0.08em] text-primary-foreground">
                {messages.coach.currentWeekBadge}
              </span>
            ) : null}
            {index + 1}
            {isComplete ? <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-success" /> : null}
          </button>
        )
      })}
    </div>
  )

  return (
    <div
      className={cn(
        // A full-screen backdrop filter is expensive to composite while the sheet scrolls.
        isModal
          ? "fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto overscroll-contain bg-background/85 p-2 sm:p-6"
          : "mx-auto w-full max-w-[1480px] pb-8",
      )}
      aria-busy={isSaving}
    >
      {isSaving ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-background/80 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-[var(--glass-shadow)]">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
            <h2 className="mt-5 text-xl font-semibold">{messages.coach.savingProgram}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{messages.coach.updateProgramDetails}</p>
          </div>
        </div>
      ) : null}

      <div
        data-tour={programId ? "coach-workout-builder" : undefined}
        className={cn(
          "flex w-full flex-col overflow-hidden rounded-3xl border border-border/80 bg-(--glass-solid) shadow-[var(--glass-shadow)]",
          step === 1 || step === 2 ? "max-w-7xl" : "max-w-4xl",
          isModal && "max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-3rem)]",
        )}
      >
        <div className="shrink-0 bg-background/25 px-4 pb-3 pt-4 sm:px-6 md:px-8 md:pb-2.5 md:pt-3.5">
          <div className="mb-4 flex items-start justify-between gap-4 md:mb-3 md:items-center">
            <div className="min-w-0 flex-1">
              <div className="md:flex md:items-baseline md:gap-3">
              <h1 className="mt-2 truncate text-2xl font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-3xl md:mt-1 md:text-2xl">
                {programId ? programName.trim() || messages.coach.untitledProgram : messages.coach.createProgram}
              </h1>
              {currentWeekProgress ? (
                <p className="mt-1 shrink-0 font-mono text-xs text-primary tnum md:mt-0">
                  {currentWeekProgress.kind === "active"
                    ? messages.coach.currentlyOnWeek(currentWeekProgress.weekIndex + 1, totalWeeks)
                    : currentWeekProgress.kind === "not-started"
                      ? messages.coach.currentWeekNotStarted
                      : messages.coach.currentWeekCompleted}
                </p>
              ) : null}
              </div>
            </div>
            <div className="hidden shrink-0 flex-wrap items-center gap-2 md:flex">
              {!programId && onImportProgram ? (
                <ImportProgramMenu onSelect={onImportProgram} />
              ) : null}
              {!programId && onGenerateWithAI ? (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl bg-transparent"
                  onClick={() => onGenerateWithAI(selectedTraineeIds[0] ?? null)}
                >
                  <Sparkles className="h-4 w-4" />
                  {messages.coach.generateWithAI}
                </Button>
              ) : null}
              {programId && assignedTrainees.length > 0 && (
                <ExportProgramLogsDialog
                  assignedTrainees={assignedTrainees}
                  programDuration={Number(duration) || 8}
                  programId={programId}
                  programName={programName || messages.coach.program}
                  programStartDate={startDate || undefined}
                />
              )}
            </div>
            {onClose ? (
              <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label={messages.coach.closeEditor}>
                <X className="h-4 w-4" />
              </Button>
            ) : (
              <Button variant="ghost" size="icon-sm" asChild>
                <Link href={adjustForTraineeId ? `/coach/trainees/${adjustForTraineeId}` : "/coach/programs"} aria-label={messages.coach.closeEditor}>
                  <X className="h-4 w-4" />
                </Link>
              </Button>
            )}
          </div>
          <nav aria-label={messages.coach.programDetails} className="grid grid-cols-4 gap-1 rounded-2xl bg-muted p-1">
            {copy.steps.map((label, index) => (
              <button key={index} type="button" aria-current={step === index ? "step" : undefined}
                onClick={() => navigate(index)}
                className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl py-1 text-micro font-medium text-muted-foreground hover:bg-card/60 aria-[current=step]:bg-primary aria-[current=step]:text-primary-foreground sm:flex-row sm:gap-2 sm:text-sm">
                <span aria-hidden="true" className="grid size-5 place-items-center rounded-full border border-current text-xs">{index + 1}</span>
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div ref={bodyRef} tabIndex={-1} aria-label={copy.steps[step]} role="region" className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-4 outline-none sm:px-6 md:px-8">
          {multiple && <p role="alert" className="mb-3 rounded-xl bg-warning-soft p-3 text-sm text-warning-text">{copy.multiple}</p>}
          {isArchived ? (
            <div className="mb-4 rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
              {copy.archived}
            </div>
          ) : null}
          {googleSheetConflict ? (
            <div className="mb-4 flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive-text sm:flex-row sm:items-center sm:justify-between">
              <span>
                {messages.coach.googleSheetConflictBanner(
                  googleSheetConflict.conflictingNames.length > 0
                    ? googleSheetConflict.conflictingNames.join(", ")
                    : messages.coach.genericConflictingTrainee,
                )}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0 rounded-xl border-destructive/30 bg-background/70 text-destructive-text hover:bg-destructive-soft"
                disabled={isUnlinkingGoogleSheet}
                onClick={() => void handleUnlinkGoogleSheet()}
              >
                {isUnlinkingGoogleSheet ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {isUnlinkingGoogleSheet ? messages.coach.unlinkingGoogleSheet : messages.coach.unlinkGoogleSheet}
              </Button>
            </div>
          ) : null}
          {draftTracking?.pending ? (
            <div className="mb-4 flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between">
              <span>{messages.coach.programDraftConflict(formatDraftTime(draftTracking.pending.savedAt))}</span>
              <div className="flex shrink-0 gap-2">
                <Button type="button" size="sm" variant="outline" className="rounded-xl bg-background/70" onClick={discardProgramDraft}>
                  {messages.coach.discardProgramDraft}
                </Button>
                <Button type="button" size="sm" className="rounded-xl" onClick={restorePendingProgramDraft}>
                  {messages.coach.restoreProgramDraft}
                </Button>
              </div>
            </div>
          ) : draftTracking?.restoredAt ? (
            <div className="mb-4 flex flex-col gap-2 rounded-lg border border-primary/25 bg-primary-soft px-4 py-3 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between">
              <span>{messages.coach.programDraftRestored(formatDraftTime(draftTracking.restoredAt))}</span>
              <Button type="button" size="sm" variant="outline" className="shrink-0 rounded-xl bg-background/70" onClick={discardProgramDraft}>
                {messages.coach.discardProgramDraft}
              </Button>
            </div>
          ) : null}
          {error ? (
            <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive-text">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="mb-4 rounded-lg border border-success/20 bg-ok-soft px-4 py-3 text-sm text-success-text">
              {notice}
            </div>
          ) : null}

          {step === 0 && (
            <fieldset disabled={isArchived} className="min-w-0 rounded-2xl border border-border p-3 sm:p-5">
              <legend className="px-2 font-semibold">{messages.coach.programDetails}</legend>
            <div className="mt-2 flex min-w-0 items-center gap-1.5 md:hidden">
              {!programId && onImportProgram ? (
                <ImportProgramMenu compact onSelect={onImportProgram} />
              ) : null}
              {!programId && onGenerateWithAI ? (
                <Button
                  type="button"
                  variant="outline"
                  aria-label={messages.coach.generateWithAI}
                  className="h-9 min-w-0 flex-1 shrink gap-1 rounded-lg bg-transparent px-2 text-xs sm:h-10 sm:flex-none sm:gap-2 sm:px-3 sm:text-sm"
                  onClick={() => onGenerateWithAI(selectedTraineeIds[0] ?? null)}
                  title={messages.coach.generateWithAI}
                >
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 truncate sm:hidden">{messages.coach.generateWithAICompact}</span>
                  <span className="hidden min-w-0 truncate sm:inline">{messages.coach.generateWithAI}</span>
                </Button>
              ) : null}
              {programId && assignedTrainees.length > 0 ? (
                <ExportProgramLogsDialog
                  assignedTrainees={assignedTrainees}
                  compactTrigger
                  programDuration={Number(duration) || 8}
                  programId={programId}
                  programName={programName || messages.coach.program}
                  programStartDate={startDate || undefined}
                />
              ) : null}
            </div>
              <div className="mt-3 grid grid-cols-2 items-start gap-x-2 gap-y-3 md:grid-cols-4 md:gap-x-4 md:gap-y-3">
                <label className="col-span-2 space-y-0.5 md:col-span-2 md:space-y-1" data-tour={programId ? undefined : "coach-workout-builder"}>
                  <span className="text-xs font-medium text-muted-foreground">{messages.coach.programName} <span className="text-destructive-text">*</span></span>
                  <span className="relative block">
                    <FileText className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={programName}
                    onChange={(event) => setProgramName(event.target.value)}
                    placeholder={messages.coach.programNamePlaceholder}
                      className="h-9 bg-background/65 pl-10 md:h-10"
                  />
                  </span>
                </label>
                <label className="space-y-0.5 md:space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">{messages.coach.programDuration} <span className="text-destructive-text">*</span></span>
                  <div className="relative">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={MIN_WEEKS}
                      max={MAX_WEEKS}
                      value={durationDraft}
                      onChange={(event) => setDurationDraft(event.target.value)}
                      onBlur={(event) => commitDuration(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault()
                          commitDuration(event.currentTarget.value)
                          event.currentTarget.blur()
                        }
                      }}
                      aria-label={messages.coach.weeks(totalWeeks)}
                      className="h-9 bg-background/65 pr-14 tnum md:h-10 md:pr-16"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-micro text-muted-foreground md:text-xs">
                      {messages.coach.weeksUnit}
                    </span>
                  </div>
                </label>
                <label className="space-y-0.5 md:space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">{messages.coach.programDifficulty} <span className="text-destructive-text">*</span></span>
                  <Select value={difficulty} onValueChange={(value) => setDifficulty(value as CoachProgram["difficulty"])}>
                    <SelectTrigger className="h-9 w-full bg-background/65 md:h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="z-[100] border-border bg-card">
                      {DIFFICULTY_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {levels[option]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="space-y-0.5 md:space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    {messages.coach.programGoalLabel} <span className="text-destructive-text">*</span>
                  </span>
                  <Select value={programGoal} onValueChange={setProgramGoal}>
                    <SelectTrigger className="h-9 w-full bg-background/65 md:h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="z-[100] border-border bg-card">
                      {PROGRAM_GOAL_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option[locale]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="space-y-0.5 md:space-y-1">
                  <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                    {messages.coach.programStartDate}
                    <span className="hidden md:inline-flex" title={messages.coach.programStartDateHint}>
                      <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </span>
                  </span>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(event) => setStartDate(event.target.value)}
                    aria-describedby="program-start-date-hint"
                    className="h-9 bg-background/65 tnum md:h-10"
                  />
                  <span id="program-start-date-hint" className="sr-only">
                    {messages.coach.programStartDateHint}
                  </span>
                </label>
                <label className="col-span-2 space-y-0.5 md:col-span-2 md:space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">{messages.coach.programFocus}</span>
                  <span className="relative block">
                    <Target className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  {/* pr clears the counter below: `200/200` is the widest it ever
                      gets (font-mono + tnum, so the width is fixed) at 49px, plus
                      its right-3 offset — 61px. pr-16 left 3px of that, which a
                      font fallback would swallow. */}
                  <Input
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder={messages.coach.descriptionPlaceholder}
                      className="h-9 bg-background/65 pl-10 pr-[4.5rem] text-sm md:h-10"
                    disabled={isArchived}
                    maxLength={200}
                  />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-muted-foreground tnum">
                      {description.length}/200
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>
          )}
          {(step === 1 || step === 2) && (
          <section className={step === 2 ? "min-w-0" : "rounded-2xl border border-border bg-card/80 p-3.5 shadow-sm sm:p-4 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:py-3"} data-tour="coach-workout-exercises">
            {/* One row from lg up (title, week picker, actions) so the day grid
                below gets the height instead of the chrome around it. */}
            <div className={step === 2 ? "mb-3 flex min-w-0 items-center gap-4" : "mb-4 flex flex-col gap-3 lg:mb-3 xl:flex-row xl:flex-wrap xl:items-center xl:justify-between lg:gap-4"}>
              <div className={cn("flex min-w-0 items-start gap-3 lg:max-w-xs lg:items-center", step === 2 && "hidden lg:flex")}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary lg:h-8 lg:w-8">
                  <CalendarDays className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span
                    className="block text-base font-semibold text-foreground"
                    title={`${messages.coach.dragToRearrangeHint} ${step === 1 ? copy.chooseDays : copy.exercises}`}
                  >
                    {step === 1 ? messages.coach.weeklyStructure : copy.steps[2]}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    {step === 1 ? copy.chooseDays : copy.exercises}
                  </span>
                </span>
              </div>
              <div className={cn("flex min-w-0 items-center gap-3 xl:min-w-60 xl:flex-1", step === 2 && "flex-1")}>
                <p className="shrink-0 text-sm font-semibold text-muted-foreground">{messages.coach.week}</p>
                {weekPicker}
              </div>
              {step === 1 && (
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" className="rounded-xl bg-background/70" disabled={isArchived} onClick={copyActiveWeek}>
                  <Copy className="h-4 w-4" />
                  {messages.coach.copyWeek(activeWeek + 1)}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl bg-background/70"
                  disabled={!canPasteCopiedWeek}
                  aria-describedby={pasteBlock === "started" ? "paste-week-locked" : undefined}
                  onClick={pasteCopiedWeekToActive}
                >
                  <ClipboardPaste className="h-4 w-4" />
                  {copiedWeekIndex === null ? messages.coach.pasteWeek : messages.coach.pasteWeekHere(copiedWeekIndex + 1)}
                </Button>
              </div>
              )}
            </div>
            {/* A tooltip never shows on a phone: say on the page why paste is off. */}
            {step === 1 && pasteBlock === "started" ? (
              <p id="paste-week-locked" className="-mt-2 mb-4 text-sm text-muted-foreground lg:-mt-1 lg:mb-3">
                {messages.coach.pasteWeekLocked}
              </p>
            ) : null}

            {step === 1 ? (
            <SessionSlotGrid
              className={cn("xl:min-h-0 xl:flex-1", isArchived && "opacity-70")}
              dayLabels={dayLabels}
              disabled={isArchived}
              onEdit={editSlot}
              onMove={moveSessionToDay}
              onOpen={openSlot}
              onToggleRest={toggleRestForDay}
              views={sessionViews}
            />
            ) : (
              <ProgramWeekSheet
                copy={copy}
                dayLabels={dayLabels}
                disabled={isArchived}
                onAdd={openSlot}
                onEdit={editSlot}
                onExerciseChange={updateSlotExercise}
                slots={activeWeekSlots}
              />
            )}
          </section>
          )}
          {step === 3 && (
            <div className="grid gap-4 md:grid-cols-2">
              <section className="min-w-0 rounded-2xl border border-border p-4">
                <h2 className="break-words text-lg font-bold">{programName || messages.coach.untitledProgram}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{goal} · {levels[difficulty]} · {messages.coach.weeks(totalWeeks)}</p>
                {startDate && <p className="mt-2 text-sm">{messages.coach.programStartDate} · {startDate}</p>}
                {description && <p className="mt-2 break-words text-sm">{description}</p>}
                {filledSessions < totalProgramSlots && <p className="mt-3 text-xs text-warning-text">{copy.unfilled}</p>}
                {schedule.map((week, index) => (
                  <button key={index} type="button" className="mt-3 flex w-full flex-wrap justify-between gap-2 rounded-xl bg-muted p-3 text-sm hover:bg-primary-soft"
                    onClick={() => { setActiveWeek(index); navigate(2) }}>
                    <span>{messages.coach.programWeek(index + 1)}</span>
                    <span className="flex items-center gap-2">{copy.sessionCount(week.filter(slot => slot?.routine?.exercises.length).length)}<ChevronRight className="size-4" /></span>
                  </button>
                ))}
              </section>
              <section className="min-w-0 self-start rounded-2xl border border-border p-4">
                <h2 className="flex items-center gap-2 font-semibold"><UserPlus className="size-4 text-primary" />{messages.coach.assignClients}</h2>
                <p className="my-2 break-words text-sm text-muted-foreground">{multiple ? assignedTrainees.map(t => t.name).join(", ") : selectedTraineeName ?? messages.coach.oneTraineePerProgram}</p>
                {!multiple && !isAdjustMode && !isArchived && (
                  <>
                    {assignedTrainees[0] && assignedTrainees[0].id !== selectedTraineeIds[0] && (
                      <p role="status" className="mb-2 text-sm text-warning-text">{copy.replace(assignedTrainees[0].name)}</p>
                    )}
                    <TraineeSelectList selectedId={selectedTraineeIds[0] ?? null} listClassName="max-h-64"
                      onSelect={id => setSelectedTraineeIds(id ? [id] : [])} trainees={traineeOptions} />
                  </>
                )}
              </section>
            </div>
          )}
        </div>

        <div className="grid shrink-0 grid-cols-1 gap-3 border-t border-border/70 bg-background/85 px-4 pb-[calc(0.9rem+env(safe-area-inset-bottom))] pt-4 sm:grid-cols-[1fr_auto] sm:items-center sm:px-6 md:px-8">
          {step !== 3 ? <p role="status" className={cn("text-sm text-muted-foreground", step === 2 && "max-sm:sr-only")}>{step + 1} / 4 · {copy.steps[step]}</p> : (
          !isArchived && saveHint ? (
            <p className="text-sm text-muted-foreground" role="status">{saveHint}</p>
          ) : (
            <div className="flex min-w-0 items-center gap-3">
              <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
              <span className="shrink-0 text-sm text-muted-foreground tnum">{messages.coach.filledSessionsCount(filledSessions, totalProgramSlots)}</span>
              <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-border sm:max-w-sm">
                <div
                  className={cn("h-full transition-[width] duration-200", completion === 100 ? "bg-success" : "bg-primary")}
                  style={{ width: `${completion}%` }}
                />
              </div>
            </div>
          )
          )}
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:justify-end" data-tour="coach-workout-save">
          {step > 0 ? (
            <Button type="button" variant="outline" onClick={() => navigate(step - 1)}><ChevronLeft />{copy.back}</Button>
          ) : onClose ? (
            <Button type="button" variant="outline" className="w-full rounded-xl bg-background/70 sm:w-auto" onClick={onClose}>
              {messages.common.cancel}
            </Button>
          ) : (
            <Button variant="outline" asChild className="w-full rounded-xl bg-background/70 sm:w-auto">
              <Link href={adjustForTraineeId ? `/coach/trainees/${adjustForTraineeId}` : "/coach/programs"}>{messages.common.cancel}</Link>
            </Button>
          )}
          {step < 3 ? (
            <Button type="button" onClick={() => navigate(step + 1)}>{copy.next}<ChevronRight /></Button>
          ) : isArchived ? (
            <Button
              type="button"
              className="w-full rounded-xl sm:w-auto"
              disabled={isRestoring}
              onClick={() => void handleRestoreFromEditor()}
            >
              {isRestoring ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {messages.coach.restoreProgram}
            </Button>
          ) : (
            <Button type="button" className="w-full rounded-xl sm:w-auto" onClick={() => void handleSaveProgram()} disabled={!canSave}>
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {!isSaving ? <Check className="h-4 w-4" /> : null}
              {isSaving ? messages.common.saving : programId ? messages.common.saveChanges : messages.coach.saveProgram}
            </Button>
          )}
          </div>
        </div>
      </div>

      {saveScope && (
        <ProgramSaveScopeDialog
          {...saveScope}
          total={schedule.length}
          onCancel={() => setSaveScope(null)}
          onConfirm={weeks => void handleSaveProgram(weeks)}
        />
      )}
      <RoutinePickerDialog
        open={Boolean(pickerSlot) && !builderMode}
        library={routineLibrary}
        onClose={() => setPickerSlot(null)}
        onPick={assignRoutineToPickerSlot}
        onCreateNew={() => setBuilderMode({ kind: "create" })}
        onEditLibraryRoutine={(routine) => setBuilderMode({ kind: "edit-library", routineId: routine.id })}
      />

      <RoutineBuilderDialog
        open={Boolean(builderMode)}
        onOpenChange={(v) => { if (!v) setBuilderMode(null) }}
        draftToEdit={builderUnsavedDraft ?? builderSavedDraft}
        savedDraft={builderUnsavedDraft ? builderSavedDraft ?? EMPTY_ROUTINE_DRAFT : undefined}
        onDraftChange={handleRoutineDraftChange}
        onSaveDraft={(draft) => handleBuilderSave(draftToRoutine(draft))}
        statsTraineeId={adjustForTraineeId ?? (selectedTraineeIds.length === 1 ? selectedTraineeIds[0] : undefined)}
        allowCreateExercise
      />

    </div>
  )
}
