"use client"

import { AlertCircle, AlertTriangle, ArrowLeft, Check, CheckCircle2, FileDown, FileSpreadsheet, ImagePlus, Loader2, Plus, Sparkles, Trash2, UserPlus, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { useCoachData, useCoachMutation } from "@/lib/queries/coach-data"
import { queryKeys } from "@/lib/queries/keys"
import { useAuth } from "@/components/providers/auth-provider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { GoogleIcon } from "@/components/ui/brand-icons"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AddExerciseModal } from "@/components/exercises/add-exercise-modal"
import { TraineeSelectList } from "@/components/coach/trainee-select-list"
import { DisclosureCard } from "@/components/ui/disclosure-card"
import { RoutineExerciseCard } from "@/components/workout/routine-exercise-card"
import { FileDropzone } from "@/components/ui/file-dropzone"
import { IconTile } from "@/components/ui/icon-tile"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Stepper } from "@/components/ui/stepper"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { AIProgramDraft } from "@/components/coach/coach-ai-program-assistant"
import type { ImportedProgramDraft } from "@/components/coach/program-excel"
import { buildWorkoutsFromRows, repeatWeekAcrossProgram } from "@/components/coach/program-import-rows"
import {
  normalizeSetIntensityAssignments,
  type SetIntensityAssignment,
} from "@/lib/workout/intensity-tag"
import { buildBackOffSetTargets, type BackOffTargetDraft } from "@/lib/workout/per-set-target"
import { createCoachProgram } from "@/lib/fitness/api"
import type {
  CoachProgram,
  CoachTrainee,
  CreateCoachProgramInput,
  ExerciseVariationOption,
} from "@/lib/fitness/types"
import { parseRepTargetText } from "@/lib/workout-reps"
import { cn } from "@/lib/utils"
import { GoogleProgramSource } from "./google-program-source"
import { fetchGoogleConnection, importProgramFromImages, overwriteGoogleProgram, type GoogleImportResult, type ProgramImageDraft } from "@/lib/fitness/api"
import { downscaleImage, type DownscaledImage } from "@/lib/images/downscale"
import { clearImportDraft, readImportDraft, writeImportDraft } from "@/lib/coach/program-import-draft"
import { useLocale } from "@/components/providers/locale-provider"
import { googleImportMessages } from "@/lib/i18n/messages/google-import"
import { programImportMessages } from "@/lib/i18n/messages/program-import"
import { normalizeTrainingGoal, TRAINING_GOAL_OPTIONS } from "@/lib/training-goals"

type ImportProgramDialogProps = {
  initialSource?: ImportSource
  /** Opens straight on Review with this AI draft; saving marks the draft used. */
  aiDraft?: AIProgramDraft | null
  exerciseOptions: ExerciseVariationOption[]
  onClose: () => void
  onImported: (program: CoachProgram) => void
  open: boolean
  token?: string
  trainees: CoachTrainee[]
}

type Step = "upload" | "review" | "done"
type Difficulty = CreateCoachProgramInput["difficulty"]
type ImportSource = "excel" | "image" | "google"

/** Photos a program is read from; up to three per import. */
const MAX_PROGRAM_IMAGES = 3

type SelectedImage = DownscaledImage & { id: string; name: string }

/** What an unfinished Review keeps across a close or reload; the images themselves are not kept. */
type PersistedImport = {
  addedExerciseIds: string[]
  description: string
  difficulty: CreateCoachProgramInput["difficulty"]
  draft: ImportedProgramDraft
  duration: number
  editableWorkouts: EditableWorkout[]
  fileName: string
  googleSource: GoogleImportResult | null
  programGoal: string
  programName: string
  selectedTraineeId: string | null
  source: ImportSource
  startDate: string
  unmatchedCount: number
}

const STEP_ORDER: Step[] = ["upload", "review", "done"]

const DIFFICULTIES: Difficulty[] = ["beginner", "intermediate", "advanced"]
const PROGRAM_GOALS = TRAINING_GOAL_OPTIONS

function ImportSourceIcon({ source }: { source: ImportSource }) {
  if (source === "excel") return <FileSpreadsheet className="size-5" />
  if (source === "image") return <ImagePlus className="size-5" />
  // The multicolour mark needs a light chip to stay legible on the selected tab.
  return (
    <IconTile size="sm" tone="surface" className="size-7 rounded-full [&_svg]:size-4">
      <GoogleIcon />
    </IconTile>
  )
}

// ─── Editable workout types ─────────────────────────────────────────────────

type EditableExercise = {
  id: string
  /** The name as read from an image, shown while it has no library match. */
  sourceName?: string
  notes: string
  restTime: string
  variationId: string
  /** Per-set methods imported from the sheet and editable in the shared card. */
  setIntensityTags?: SetIntensityAssignment[]
  /** The back-off sets' own target under a top set; undefined while they follow the top set. */
  backOff?: BackOffTargetDraft
  sets: string
  reps: string   // "8-12" or "10"
  weight: string
  rir: string
}

type EditableWorkout = {
  weekIndex?: number
  name: string
  scheduledDay?: number
  exercises: EditableExercise[]
}

function workoutToEditable(workout: CreateCoachProgramInput["workouts"][number]): EditableWorkout {
  return {
    name: workout.name,
    weekIndex: workout.weekIndex,
    scheduledDay: workout.scheduledDay,
    exercises: workout.exercises.map((ex) => ({
      id: crypto.randomUUID(),
      notes: ex.notes ?? "",
      restTime: ex.restTime != null ? String(ex.restTime) : "",
      variationId: ex.variationId,
      setIntensityTags: ex.setIntensityTags,
      sets: String(ex.sets),
      reps: ex.repsMin != null && ex.repsMin !== ex.reps
        ? `${ex.repsMin}-${ex.reps}`
        : String(ex.reps),
      weight: ex.weight != null ? String(ex.weight) : "",
      rir: ex.rir != null ? String(ex.rir) : "",
    })),
  }
}

/**
 * An AI-read program is one week. It stays one set of sessions with no week
 * index, which repeats for every week of the program, so a coach who picks the
 * exercise for an unmatched row does it once rather than once per week.
 */
function imageDraftToEditable(draft: ProgramImageDraft): EditableWorkout[] {
  return draft.workouts.map((workout) => ({
    exercises: workout.exercises.map((exercise) => ({
      id: crypto.randomUUID(),
      notes: exercise.notes,
      reps: exercise.reps,
      restTime: exercise.restTime != null ? String(exercise.restTime) : "",
      rir: exercise.rir != null ? String(exercise.rir) : "",
      setIntensityTags: exercise.setIntensityTags?.length
        ? normalizeSetIntensityAssignments(exercise.setIntensityTags, exercise.sets)
        : undefined,
      backOff: exercise.backOff
        ? {
            reps: exercise.backOff.reps,
            rir: exercise.rir != null ? String(exercise.rir) : "",
            weight: exercise.backOff.weight != null ? String(exercise.backOff.weight) : "",
          }
        : undefined,
      sets: String(exercise.sets),
      sourceName: exercise.sourceName,
      variationId: exercise.variationId ?? "",
      weight: exercise.weight != null ? String(exercise.weight) : "",
    })),
    name: workout.name,
    scheduledDay: workout.scheduledDay,
  }))
}

function editableToPayloadWorkout(
  editable: EditableWorkout,
): CreateCoachProgramInput["workouts"][number] {
  return {
    name: editable.name,
    weekIndex: editable.weekIndex,
    scheduledDay: editable.scheduledDay,
    exercises: editable.exercises
      .map((ex) => {
        const repTarget = parseRepTargetText(ex.reps) ?? { reps: Math.max(1, Number(ex.reps) || 1) }
        const parsedWeight = Number(ex.weight)
        const parsedRir = Number(ex.rir)
        const sets = Math.max(1, Number(ex.sets) || 1)
        // A coach who edits the set count down here loses the tags on the sets
        // they removed, exactly as in the program editor.
        const setIntensityTags = normalizeSetIntensityAssignments(ex.setIntensityTags, sets)
        // Unreadable back-off reps fall back to the top set's, like the main reps field does.
        const backOff = buildBackOffSetTargets(ex.backOff, sets, setIntensityTags)
        return {
          notes: ex.notes,
          restTime: ex.restTime.trim() && Number.isFinite(Number(ex.restTime))
            ? Math.max(0, Math.round(Number(ex.restTime))) : undefined,
          variationId: ex.variationId,
          setIntensityTags: setIntensityTags.length ? setIntensityTags : undefined,
          setTargets: backOff.setTargets,
          sets,
          reps: repTarget.reps,
          repsMin: repTarget.repsMin,
          weight: ex.weight.trim() && Number.isFinite(parsedWeight) ? Math.max(0, parsedWeight) : undefined,
          rir: ex.rir.trim() && Number.isFinite(parsedRir) ? Math.max(0, Math.round(parsedRir)) : undefined,
        }
      }),
  }
}

// ─── Main dialog ─────────────────────────────────────────────────────────────

export function ImportProgramDialog({
  aiDraft,
  initialSource,
  exerciseOptions,
  onClose,
  onImported,
  open,
  trainees,
}: ImportProgramDialogProps) {
  const { locale, messages } = useLocale()
  const t = programImportMessages[locale]
  const googleText = googleImportMessages[locale]
  const { profile } = useAuth()
  const authenticated = Boolean(profile?.id)
  const googleQuery = useCoachData(queryKeys.coach.googleConnection(), fetchGoogleConnection, undefined, open, 30_000)
  const googleConnection = googleQuery.data ?? { configured: false, connected: false, email: null }
  const setGoogleConnection = googleQuery.setData
  const [googleSource, setGoogleSource] = useState<GoogleImportResult | null>(null)
  const createProgram = useCoachMutation(createCoachProgram)
  const readImages = useCoachMutation(importProgramFromImages, [])
  const imageRequestVersion = useRef(0)
  // Closing externally or unmounting also invalidates work still in flight.
  useEffect(() => () => { imageRequestVersion.current += 1 }, [open])
  const [images, setImages] = useState<SelectedImage[]>([])
  const [unmatchedCount, setUnmatchedCount] = useState(0)
  const [restoreChecked, setRestoreChecked] = useState(false)
  /** When the Review on screen was brought back from a saved draft. */
  const [restoredAt, setRestoredAt] = useState<number | null>(null)
  const overwriteGoogle = useCoachMutation(overwriteGoogleProgram)
  const [step, setStep] = useState<Step>("upload")
  const [fileName, setFileName] = useState("")
  const [draft, setDraft] = useState<ImportedProgramDraft | null>(null)
  const [editableWorkouts, setEditableWorkouts] = useState<EditableWorkout[]>([])
  const [pickerTarget, setPickerTarget] = useState<{ workoutIdx: number; exerciseId?: string } | null>(null)
  // Imported rows are for scanning, so their cards start collapsed — but a card
  // the coach just added by hand has nothing to scan and everything to fill in.
  const [addedExerciseIds, setAddedExerciseIds] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isParsing, setIsParsing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [savedName, setSavedName] = useState("")
  const [programName, setProgramName] = useState("")
  const [difficulty, setDifficulty] = useState<Difficulty>("intermediate")
  const [duration, setDuration] = useState(4)
  const [programGoal, setProgramGoal] = useState("hypertrophy")
  const [description, setDescription] = useState("")
  const [startDate, setStartDate] = useState("")
  const [selectedTraineeId, setSelectedTraineeId] = useState<string | null>(null)
  const [source, setSource] = useState<ImportSource>("excel")
  const [didOverwrite, setDidOverwrite] = useState(false)
  const sourceText = t.sources[source]
  const steps = STEP_ORDER.map((value) => ({ label: t.steps[value], value }))
  const visibleSources: ImportSource[] = [
    "excel",
    "image",
    ...(googleConnection.configured ? (["google"] as const) : []),
  ]
  const workbookSheets = [
    { columns: "name · description · duration_weeks · difficulty · assign_to_emails", name: "Program" },
    { columns: "Day · Exercise · Sets · Rep Range · Weight (kg) · RIR · Rest (s) · Note", name: "Week 1" },
    { columns: googleText.library, name: "Exercise Table" },
    { columns: t.excel.traineeColumns, name: "Trainees" },
  ]
  const difficultyLabel = (value: string) => t.difficulty[value as Difficulty] ?? value

  const variationById = useMemo(
    () => new Map(exerciseOptions.map((exercise) => [exercise.id, exercise] as const)),
    [exerciseOptions],
  )

  const payload = useMemo((): CreateCoachProgramInput | null => {
    if (!draft) return null
    const name = programName.trim() || draft.name?.trim() || fileName.replace(/\.[^.]+$/, "") || "Imported program"
    const reviewedWorkouts = editableWorkouts.map(editableToPayloadWorkout).filter((w) => w.exercises.length > 0)
    return {
      ...(aiDraft ? { aiGenerationId: aiDraft.generationId } : {}),
      assignToUserIds: selectedTraineeId ? [selectedTraineeId] : [],
      description: description.trim() || undefined,
      difficulty,
      duration,
      goal: programGoal,
      name,
      startDate: startDate.trim() || null,
      ...(googleSource ? { googleSpreadsheetId: googleSource.spreadsheetId, googleSheetName: googleSource.sheetName } : {}),
      workouts: draft.repeatsWeekly ? repeatWeekAcrossProgram(reviewedWorkouts, duration) : reviewedWorkouts,
    }
  }, [aiDraft, description, difficulty, draft, duration, editableWorkouts, fileName, googleSource, programGoal, programName, selectedTraineeId, startDate])

  const exerciseCount = useMemo(
    () => editableWorkouts.reduce((sum, w) => sum + w.exercises.length, 0),
    [editableWorkouts],
  )

  const invalidVariationCount = useMemo(() => {
    return editableWorkouts.reduce(
      (sum, w) => sum + w.exercises.filter((ex) => !variationById.has(ex.variationId)).length,
      0,
    )
  }, [editableWorkouts, variationById])

  const reset = () => {
    imageRequestVersion.current += 1
    setGoogleSource(null)
    setStep("upload")
    setFileName("")
    setDraft(null)
    setEditableWorkouts([])
    setPickerTarget(null)
    setAddedExerciseIds([])
    setError(null)
    setIsParsing(false)
    setIsSaving(false)
    setSavedName("")
    setProgramName("")
    setDifficulty("intermediate")
    setDuration(4)
    setDescription("")
    setProgramGoal("hypertrophy")
    setStartDate("")
    setSelectedTraineeId(null)
    setSource("excel")
    setDidOverwrite(false)
    setImages([])
    setUnmatchedCount(0)
    setRestoredAt(null)
    readImages.reset()
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (isSaving) return
    if (!nextOpen) {
      reset()
      onClose()
    }
  }

  // An AI draft skips the upload step: it lands on Review like a read sheet,
  // with every session already on its week, for the trainee it was made for.
  const [seededDraftId, setSeededDraftId] = useState<string | null>(null)
  if (open && aiDraft && seededDraftId !== aiDraft.generationId) {
    const workouts: CreateCoachProgramInput["workouts"] = aiDraft.program.workouts.map((workout) => ({
      duration: workout.duration,
      exercises: workout.exercises.map((exercise) => ({
        reps: exercise.reps,
        repsMin: exercise.repsMin,
        restTime: exercise.restTime,
        rir: exercise.rir,
        sets: exercise.sets,
        variationId: exercise.variationId,
        weight: exercise.weight,
      })),
      name: workout.name,
      scheduledDay: workout.scheduledDay,
      weekIndex: workout.weekIndex,
    }))
    setSeededDraftId(aiDraft.generationId)
    setDraft({ workouts })
    setEditableWorkouts(workouts.map(workoutToEditable))
    setFileName(aiDraft.program.name)
    setProgramName(aiDraft.program.name)
    setDescription(aiDraft.program.description ?? "")
    setDuration(Math.min(52, Math.max(1, Math.round(aiDraft.program.duration || 4))))
    setDifficulty(DIFFICULTIES.find((value) => value === aiDraft.program.difficulty) ?? "intermediate")
    setProgramGoal(normalizeTrainingGoal(aiDraft.goal) ?? "hypertrophy")
    setSelectedTraineeId(aiDraft.traineeId)
    setError(null)
    setStep("review")
  } else if (!open && seededDraftId !== null) {
    setSeededDraftId(null)
  }

  // An unfinished Review comes back when the dialog reopens, until the program
  // is created or the coach discards it. An AI draft from the assistant keeps
  // its own record, so it is left out.
  const coachId = profile?.id ?? null
  if (open && !aiDraft && coachId && !restoreChecked) {
    setRestoreChecked(true)
    setSource(initialSource ?? "excel")
    const saved = readImportDraft<PersistedImport>(coachId)
    if (saved && (!initialSource || saved.state.source === initialSource)) {
      const state = saved.state
      setAddedExerciseIds(state.addedExerciseIds ?? [])
      setDescription(state.description)
      setDifficulty(state.difficulty)
      // Image reviews saved before `repeatsWeekly` existed hold one week as well.
      setDraft(state.source === "image" ? { ...state.draft, repeatsWeekly: true } : state.draft)
      setDuration(state.duration)
      setEditableWorkouts(state.editableWorkouts)
      setFileName(state.fileName)
      setGoogleSource(state.googleSource)
      setProgramGoal(state.programGoal)
      setProgramName(state.programName)
      setSelectedTraineeId(state.selectedTraineeId)
      setSource(state.source)
      setStartDate(state.startDate)
      setUnmatchedCount(state.unmatchedCount)
      setRestoredAt(saved.savedAt)
      setStep("review")
    }
  } else if (!open && restoreChecked) {
    setRestoreChecked(false)
    setRestoredAt(null)
  }

  useEffect(() => {
    if (!coachId || aiDraft) return
    if (step === "done") {
      clearImportDraft(coachId)
      return
    }
    if (step !== "review" || !draft) return
    writeImportDraft<PersistedImport>(coachId, {
      addedExerciseIds,
      description,
      difficulty,
      draft,
      duration,
      editableWorkouts,
      fileName,
      googleSource,
      programGoal,
      programName,
      selectedTraineeId,
      source,
      startDate,
      unmatchedCount,
    })
  }, [addedExerciseIds, aiDraft, coachId, description, difficulty, draft, duration, editableWorkouts, fileName, googleSource, programGoal, programName, selectedTraineeId, source, startDate, step, unmatchedCount])

  const discardSavedDraft = () => {
    if (coachId) clearImportDraft(coachId)
    reset()
  }

  const handleFile = async (file?: File | null) => {
    if (!file) return
    imageRequestVersion.current += 1
    readImages.reset()
    setGoogleSource(null)
    setUnmatchedCount(0)
    setIsParsing(true)
    setError(null)
    setDraft(null)
    setEditableWorkouts([])
    setFileName(file.name)

    try {
      const { importCoachProgramTemplate } = await import("@/components/coach/program-excel")
      const importedDraft = await importCoachProgramTemplate(file, exerciseOptions, trainees)
      setDraft(importedDraft)
      setEditableWorkouts(importedDraft.workouts.map(workoutToEditable))
      setProgramName(importedDraft.name?.trim() || file.name.replace(/\.[^.]+$/, ""))
      setDifficulty(importedDraft.difficulty ?? "intermediate")
      setDuration(importedDraft.duration ?? 4)
      setProgramGoal(importedDraft.goal ?? "hypertrophy")
      setDescription(importedDraft.description?.trim() ?? "")
      // The sheet's assign_to_emails column seeds the trainee; the coach can
      // still change it before the program is created.
      setSelectedTraineeId(importedDraft.assignToUserIds?.[0] ?? null)
      setStep("review")
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : t.errors.excelRead)
      setStep("review")
    } finally {
      setIsParsing(false)
    }
  }

  const handleImageFile = async (file?: File | null) => {
    if (!file) return
    if (images.length >= MAX_PROGRAM_IMAGES) {
      setError(t.image.tooMany)
      return
    }
    setError(null)
    const version = imageRequestVersion.current
    try {
      const image = await downscaleImage(file)
      if (version !== imageRequestVersion.current) return
      setImages((current) => [...current, { ...image, id: crypto.randomUUID(), name: file.name }].slice(0, MAX_PROGRAM_IMAGES))
    } catch {
      if (version !== imageRequestVersion.current) return
      setError(t.image.unreadable)
    }
  }

  const handleReadImages = async () => {
    if (images.length === 0 || readImages.isPending) return
    setError(null)
    setGoogleSource(null)
    const version = ++imageRequestVersion.current
    try {
      const imageDraft = await readImages.mutateAsync([
        { images: images.map(({ data, mediaType }) => ({ data, mediaType })), locale: locale === "en" ? "en" : "vi" },
      ])
      if (version !== imageRequestVersion.current) return
      const workouts = imageDraftToEditable(imageDraft)
      // A photo shows one week; the program repeats it on every week.
      setDraft({ repeatsWeekly: true, workouts: workouts.map(editableToPayloadWorkout) })
      setEditableWorkouts(workouts)
      setUnmatchedCount(imageDraft.unmatchedCount)
      setFileName(images[0]?.name ?? "")
      setProgramName(imageDraft.programName?.trim() || "")
      setStep("review")
    } catch (readError) {
      if (version !== imageRequestVersion.current) return
      setError(readError instanceof Error && readError.message ? readError.message : t.errors.imageRead)
    }
  }

  const handleGoogleImport = (result: GoogleImportResult, name: string, weeks: number) => {
    imageRequestVersion.current += 1
    readImages.reset()
    const built = buildWorkoutsFromRows(result.rows, exerciseOptions, { duration: weeks })
    if (built.issues.length) {
      setError(built.issues.map((issue) => issue.message).join("\n"))
      return
    }
    setGoogleSource(result)
    setUnmatchedCount(0)
    setError(null)
    setDraft({ workouts: built.workouts, weekTemplate: true })
    setEditableWorkouts(built.workouts.map(workoutToEditable))
    setFileName(name)
    setProgramName(name)
    setDuration(weeks)
    setDescription("")
    setSelectedTraineeId(null)
    setStep("review")
  }

  const handleDownloadTemplate = async () => {
    setError(null)
    try {
      const { downloadCoachProgramTemplate } = await import("@/components/coach/program-excel")
      await downloadCoachProgramTemplate(exerciseOptions, trainees)
    } catch (templateError) {
      setError(templateError instanceof Error ? templateError.message : t.errors.template)
    }
  }

  const handleCreate = async () => {
    if (!authenticated || !payload || !payload.workouts.length || invalidVariationCount > 0 || isSaving) return
    setIsSaving(true)
    setError(null)
    try {
      const program = await createProgram.mutateAsync([payload])
      setSavedName(program.name)
      onImported(program)
      setStep("done")
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t.errors.create)
    } finally {
      setIsSaving(false)
    }
  }

  // ── Exercise edit helpers ──────────────────────────────────────────────────

  const updateExercise = (
    workoutIdx: number,
    exerciseIdx: number,
    patch: Partial<EditableExercise>,
  ) => {
    if (isSaving) return
    setEditableWorkouts((prev) =>
      prev.map((w, wi) =>
        wi !== workoutIdx
          ? w
          : {
              ...w,
              exercises: w.exercises.map((ex, ei) =>
                ei !== exerciseIdx ? ex : {
                  ...ex,
                  ...patch,
                  setIntensityTags: normalizeSetIntensityAssignments(
                    patch.setIntensityTags ?? ex.setIntensityTags,
                    Math.max(1, Number(patch.sets ?? ex.sets) || 1),
                  ),
                },
              ),
            },
      ),
    )
  }

  const removeExercise = (workoutIdx: number, exerciseIdx: number) => {
    setEditableWorkouts((prev) =>
      prev
        .map((w, wi) =>
          wi !== workoutIdx
            ? w
            : { ...w, exercises: w.exercises.filter((_, ei) => ei !== exerciseIdx) },
        ),
    )
  }

  const moveExercise = (workoutIdx: number, exerciseIdx: number, direction: -1 | 1) => {
    setEditableWorkouts((previous) => previous.map((workout, index) => {
      if (index !== workoutIdx) return workout
      const destination = exerciseIdx + direction
      if (destination < 0 || destination >= workout.exercises.length) return workout
      const exercises = [...workout.exercises]
      ;[exercises[exerciseIdx], exercises[destination]] = [exercises[destination], exercises[exerciseIdx]]
      return { ...workout, exercises }
    }))
  }

  const pickExercise = (option: ExerciseVariationOption) => {
    if (!pickerTarget || isSaving) return
    const addedId = pickerTarget.exerciseId ? null : crypto.randomUUID()
    setEditableWorkouts((previous) => previous.map((workout, index) => {
      if (index !== pickerTarget.workoutIdx) return workout
      return {
        ...workout,
        exercises: addedId === null
          ? workout.exercises.map((exercise) => exercise.id === pickerTarget.exerciseId
            ? { ...exercise, variationId: option.id } : exercise)
          : [...workout.exercises, {
              id: addedId, variationId: option.id,
              sets: "3", reps: "10", weight: "", rir: "", restTime: "90", notes: "",
            }],
      }
    }))
    if (addedId) setAddedExerciseIds((current) => [...current, addedId])
    setPickerTarget(null)
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        // A stray click beside the dialog must not throw away a Review in progress.
        onInteractOutside={(event) => {
          if (step === "review") event.preventDefault()
        }}
        className="left-0 top-0 flex h-dvh max-h-dvh min-h-0 max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-border p-0 shadow-2xl sm:left-1/2 sm:top-1/2 sm:h-[92svh] sm:max-h-[92svh] sm:max-w-[920px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <DialogHeader className="shrink-0 gap-0 border-b border-border px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] text-left sm:px-8 sm:pb-5 sm:pt-7">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="label-micro">{t.eyebrow}</p>
              <DialogTitle className="mt-1 text-xl font-semibold tracking-[-0.02em] sm:text-3xl">
                {aiDraft ? messages.coach.aiProgramTitle : sourceText.title}
              </DialogTitle>
              <DialogDescription className="mt-1 text-sm leading-5 sm:text-base">
                {aiDraft ? messages.coach.aiProgramReviewDescription : sourceText.description}
              </DialogDescription>
            </div>
            <Button type="button" variant="ghost" size="icon" disabled={isSaving} onClick={() => handleOpenChange(false)} aria-label={t.close}>
              <X className="size-5" />
            </Button>
          </div>
          <Stepper
            className="mt-3 max-sm:justify-between max-sm:gap-1 max-sm:[&>li]:gap-1 max-sm:[&>li[aria-hidden]]:w-3 max-sm:[&>li:not([aria-current])>span:last-child]:sr-only"
            current={step}
            steps={aiDraft ? steps.filter(({ value }) => value !== "upload") : steps}
          />
        </DialogHeader>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-8">
          {/* ── Upload step ── */}
          {step === "upload" ? (
            <Tabs
              value={source}
              onValueChange={(value) => {
                imageRequestVersion.current += 1
                readImages.reset()
                setSource(value as ImportSource)
                setError(null)
              }}
              className="gap-5"
            >
              {visibleSources.length > 1 ? (
                <TabsList variant="segmented" className="w-full" aria-label={t.sourceTabs}>
                  {visibleSources.map((value) => (
                    <TabsTrigger key={value} value={value} className="min-w-0 flex-1 px-1">
                      <span className="hidden sm:inline-flex"><ImportSourceIcon source={value} /></span>
                      <span className="min-w-0 truncate">{t.sources[value].label}</span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              ) : null}

              {error ? (
                <Alert role="alert" variant="destructive">
                  <AlertCircle />
                  <AlertDescription className="whitespace-pre-line">{error}</AlertDescription>
                </Alert>
              ) : null}

              <TabsContent value="excel" className="space-y-4">
                <FileDropzone
                  accept=".xlsx,.xls"
                  actionLabel={t.excel.choose}
                  busy={isParsing}
                  footnote={t.excel.supported}
                  hint={t.excel.dropHint}
                  icon={<FileSpreadsheet />}
                  onFile={(file) => void handleFile(file)}
                  title={t.excel.dropTitle}
                />

                <Button type="button" variant="outline" onClick={() => void handleDownloadTemplate()}>
                  <FileDown />
                  {t.excel.downloadTemplate}
                </Button>

                <Card className="shadow-none">
                  <CardHeader className="p-4 pb-3 md:p-5 md:pb-3">
                    <p className="label-micro">{t.excel.workbookSheets}</p>
                  </CardHeader>
                  <CardContent className="space-y-3 px-4 pb-4 md:px-5 md:pb-5">
                    <dl className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                      {workbookSheets.map((sheet) => (
                        <SheetHint key={sheet.name} name={sheet.name} columns={sheet.columns} />
                      ))}
                    </dl>
                    <p className="text-xs leading-5 text-muted-foreground">{googleText.templateHelp}</p>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="image" className="space-y-4">
                {images.length < MAX_PROGRAM_IMAGES ? (
                  <FileDropzone
                    accept="image/jpeg,image/png,image/webp"
                    actionLabel={images.length > 0 ? t.image.add : t.image.choose}
                    busy={readImages.isPending}
                    footnote={t.image.supported}
                    hint={t.image.dropHint}
                    icon={<ImagePlus />}
                    onFile={(file) => void handleImageFile(file)}
                    title={t.image.dropTitle}
                  />
                ) : null}

                {images.length > 0 ? (
                  <ul className="grid grid-cols-3 gap-3">
                    {images.map((image) => (
                      <li key={image.id} className="relative overflow-hidden rounded-lg border border-border bg-muted">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL preview */}
                        <img alt={image.name} className="aspect-[3/4] w-full object-cover object-top" src={`data:${image.mediaType};base64,${image.data}`} />
                        <button
                          aria-label={`${t.image.remove}: ${image.name}`}
                          className="absolute right-1.5 top-1.5 flex size-8 items-center justify-center rounded-full bg-card/90 text-foreground shadow-sm hover:bg-card disabled:opacity-50"
                          disabled={readImages.isPending}
                          type="button"
                          onClick={() => setImages((current) => current.filter((item) => item.id !== image.id))}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <p className="text-xs leading-5 text-muted-foreground">{t.image.help}</p>

                <Button type="button" className="w-full sm:w-auto" disabled={images.length === 0 || readImages.isPending || !authenticated} onClick={() => void handleReadImages()}>
                  {readImages.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  {readImages.isPending ? t.image.analyzing : t.image.analyze}
                </Button>
              </TabsContent>

              <TabsContent value="google">
                {authenticated ? (
                  <GoogleProgramSource
                    connection={googleConnection}
                    onConnection={setGoogleConnection}
                    onImport={handleGoogleImport}
                  />
                ) : null}
              </TabsContent>
            </Tabs>
          ) : null}

          {/* ── Review step ── */}
          {step === "review" ? (
            <div className="space-y-4">
              {restoredAt !== null ? (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-foreground">{t.draft.restored(new Date(restoredAt).toLocaleString(locale === "vi" ? "vi-VN" : "en-US", { dateStyle: "short", timeStyle: "short" }))}</span>
                  <Button type="button" size="sm" variant="outline" disabled={isSaving} onClick={discardSavedDraft}>
                    <Trash2 className="size-4" />
                    {t.draft.discard}
                  </Button>
                </div>
              ) : null}
              {googleSource?.existingProgram ? <div className="space-y-2 rounded-md border border-border p-3">
                <p className="text-sm">{googleText.duplicate} {googleSource.existingProgram.name}</p>
                <Button variant="outline" disabled={isSaving || !payload || !payload.workouts.length || invalidVariationCount > 0 || !authenticated || !!googleSource.existingProgram.archivedAt} onClick={() => {
                  if (!authenticated || !payload || !googleSource.existingProgram) return
                  setIsSaving(true); setError(null)
                  void overwriteGoogle.mutateAsync([googleSource.existingProgram.id, payload]).then((program) => { setDidOverwrite(true); setSavedName(program.name); onImported(program); setStep("done") }).catch((error) => setError(error instanceof Error ? error.message : googleText.failed)).finally(() => setIsSaving(false))
                }}>{googleText.overwrite}</Button>
              </div> : null}
              {/* Program name + weeks on one row; difficulty and goal under them,
                  so the chips never squeeze the name field to nothing. */}
              <div className="space-y-3">
              <div className="flex items-end gap-3">
                <div className="min-w-0 flex-1">
                  <Label className="label-micro mb-1.5 block">{t.review.programName}</Label>
                  <Input value={programName} onChange={(event) => setProgramName(event.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="label-micro block">{t.review.weeks}</Label>
                  <Input
                    type="number"
                    min={1}
                    max={52}
                    value={duration}
                    onChange={(e) => {
                      const nextDuration = Math.min(52, Math.max(1, Math.round(Number(e.target.value) || 1)))
                      if (draft?.weekTemplate) setEditableWorkouts((current) => {
                        const next = current.filter((workout) => (workout.weekIndex ?? 0) < nextDuration)
                        const template = current.filter((workout) => (workout.weekIndex ?? 0) === 0)
                        for (let week = 1; week < nextDuration; week++) if (!next.some((workout) => workout.weekIndex === week)) {
                          next.push(...template.map((workout) => ({ ...workout, weekIndex: week, exercises: workout.exercises.map((exercise) => ({ ...exercise })) })))
                        }
                        return next
                      })
                      setDuration(nextDuration)
                    }}
                    className="w-24 text-center font-mono"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:gap-x-6">
                <div>
                  <Label className="label-micro mb-1.5 block">{t.review.difficulty}</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {DIFFICULTIES.map((item) => (
                      <button
                        key={item}
                        type="button"
                        className={cn(
                          "h-9 rounded-full border px-3 font-mono text-micro font-semibold uppercase tracking-[0.06em] transition-colors",
                          difficulty === item
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                        onClick={() => setDifficulty(item)}
                      >
                        {difficultyLabel(item)}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Label className="label-micro mb-1.5 block">{locale === "vi" ? "Mục tiêu" : "Goal"}</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {PROGRAM_GOALS.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        className={cn(
                          "h-9 rounded-full border px-3 text-micro font-semibold transition-colors",
                          programGoal === item.value
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                        onClick={() => setProgramGoal(item.value)}
                      >
                        {item[locale]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              </div>

              {/* Everything else the program carries, editable before it exists */}
              <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
                <div className="min-w-0">
                  <Label className="label-micro mb-1.5 block" htmlFor="import-start-date">
                    {messages.coach.programStartDate}
                  </Label>
                  <Input
                    id="import-start-date"
                    type="date"
                    value={startDate}
                    onChange={(event) => setStartDate(event.target.value)}
                    aria-describedby="import-start-date-hint"
                    className="tnum"
                  />
                  <p id="import-start-date-hint" className="mt-1.5 text-xs leading-5 text-muted-foreground">
                    {messages.coach.programStartDateHint}
                  </p>
                </div>
                <div className="min-w-0">
                  <Label className="label-micro mb-1.5 block" htmlFor="import-description">
                    {messages.coach.programFocus}
                  </Label>
                  <Input
                    id="import-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder={messages.coach.descriptionPlaceholder}
                  />
                </div>
              </div>

              {error ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive-text">
                  <div className="mb-1 flex items-center gap-2 font-medium">
                    <AlertTriangle className="h-4 w-4" />
                    {t.review.invalidTitle}
                  </div>
                  {error}
                </div>
              ) : null}

              {payload && draft ? (
                <>
                  {/* Stats summary */}
                  <div className="flex flex-wrap gap-5">
                    <Stat value={duration} label={t.review.statWeeks} />
                    <Stat value={payload?.workouts.length ?? editableWorkouts.length} label={t.review.statSessions} />
                    <Stat value={exerciseCount} label={t.review.statExercises} />
                  </div>

                  {/* Who it goes to, straight from the coach's roster */}
                  <DisclosureCard
                    defaultOpen={selectedTraineeId !== null}
                    description={
                      trainees.find((trainee) => trainee.id === selectedTraineeId)?.name
                        ?? (trainees.length > 0 ? messages.coach.noTraineeSelected : messages.coach.noTrainees)
                    }
                    icon={<IconTile size="sm" tone="primary"><UserPlus /></IconTile>}
                    title={messages.coach.assignClients}
                  >
                    <TraineeSelectList
                      disabled={isSaving}
                      listClassName="max-h-64"
                      onSelect={setSelectedTraineeId}
                      selectedId={selectedTraineeId}
                      trainees={trainees}
                    />
                  </DisclosureCard>

                  {/* Validation badge */}
                  {exerciseCount > 0 && variationById.size === 0 ? (
                    <div role="status" className="flex items-start gap-2 rounded-lg bg-warn-soft px-4 py-3 text-sm text-warning-text">
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                      <span>{t.review.libraryUnavailable}</span>
                    </div>
                  ) : unmatchedCount > 0 && invalidVariationCount > 0 ? (
                    <div className="flex items-start gap-2 rounded-lg bg-warn-soft px-4 py-3 text-sm text-warning-text">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{t.image.unmatched(invalidVariationCount)}</span>
                    </div>
                  ) : invalidVariationCount > 0 ? (
                    <div className="flex items-center gap-2 rounded-lg bg-warn-soft px-4 py-3 text-sm text-warning-text">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>
                        <b>{invalidVariationCount}</b> {t.review.invalidVariations}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-lg bg-ok-soft px-4 py-3 text-sm text-success-text">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{t.review.allValid}</span>
                    </div>
                  )}

                  {/* Editable workout list */}
                  <div className="space-y-3">
                    {editableWorkouts.map((workout, workoutIdx) => (
                      <div
                        key={`${workout.scheduledDay}-${workoutIdx}`}
                        className="rounded-lg border border-border px-4 py-3"
                      >
                        {/* Workout header */}
                        <div className="mb-3 flex flex-wrap items-center gap-2">
                          <span className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-micro uppercase tracking-[0.08em] text-muted-foreground">
                            {typeof workout.scheduledDay === "number" ? t.days[workout.scheduledDay] : t.review.day}
                          </span>
                          <h3 className="text-sm font-semibold text-foreground">{workout.name}</h3>
                          <span className="font-mono text-micro text-muted-foreground">
                            {t.review.exerciseCount(workout.exercises.length)}
                          </span>
                        </div>

                        <div className="space-y-3">
                          {workout.exercises.map((ex, exerciseIdx) => {
                            const option = variationById.get(ex.variationId)
                            return (
                              <div key={ex.id}>
                                <RoutineExerciseCard
                                  defaultExpanded={addedExerciseIds.includes(ex.id)}
                                  index={exerciseIdx}
                                  total={workout.exercises.length}
                                  title={option?.displayName ?? option?.name ?? ex.sourceName ?? t.review.unknownExercise}
                                  meta={[option?.muscleGroup, option?.equipment].filter(Boolean).join(" · ") || ex.variationId}
                                  media={option?.media}
                                  values={ex}
                                  messages={messages}
                                  disabled={isSaving}
                                  swapDisabled={exerciseOptions.length === 0}
                                  setIntensityTags={ex.setIntensityTags}
                                  onSetIntensityTagsChange={(setIntensityTags) => updateExercise(workoutIdx, exerciseIdx, { setIntensityTags })}
                                  backOff={ex.backOff}
                                  onBackOffChange={(backOff) => updateExercise(workoutIdx, exerciseIdx, { backOff })}
                                  onFieldChange={(field, value) => updateExercise(workoutIdx, exerciseIdx, { [field]: value })}
                                  onMove={(direction) => moveExercise(workoutIdx, exerciseIdx, direction)}
                                  onRemove={() => removeExercise(workoutIdx, exerciseIdx)}
                                  onSwap={() => setPickerTarget({ workoutIdx, exerciseId: ex.id })}
                                />
                                {!option && (
                                  <p className="mt-1 flex items-center gap-1 text-xs text-destructive-text">
                                    <AlertCircle className="size-3.5" />
                                    {ex.sourceName ? `${t.image.sourceName}: ${ex.sourceName}` : `${t.review.unknownExercise}: ${ex.variationId}`}
                                  </p>
                                )}
                              </div>
                            )
                          })}
                          <Button
                            type="button"
                            variant="outline"
                            className="w-full border-dashed"
                            disabled={isSaving || exerciseOptions.length === 0}
                            onClick={() => setPickerTarget({ workoutIdx })}
                          >
                            <Plus className="size-4" />
                            {messages.workoutPage.addExercise}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}

          {/* ── Done step ── */}
          {step === "done" ? (
            <div className="py-10 text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-ok-soft">
                <CheckCircle2 className="h-7 w-7 text-success-text" />
              </span>
              <h3 className="mt-4 text-xl font-semibold">
                {didOverwrite ? t.done.overwritten(savedName) : t.done.created(savedName)}
              </h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {didOverwrite ? t.done.overwrittenHelp : t.done.createdHelp}
              </p>
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
          {step === "review" && fileName && <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground max-sm:basis-full">{fileName}</p>}
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            {step === "upload" ? (
              <Button type="button" variant="secondary" onClick={() => handleOpenChange(false)}>
                {t.actions.cancel}
              </Button>
            ) : null}
            {step === "review" ? (
              <>
                {aiDraft ? null : (
                  <Button type="button" variant="ghost" onClick={() => { setRestoredAt(null); setStep("upload") }} disabled={isSaving}>
                    <ArrowLeft className="h-4 w-4" />
                    {t.actions.back}
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={() => void handleCreate()}
                  disabled={!payload || !payload.workouts.length || invalidVariationCount > 0 || Boolean(error) || isSaving || !authenticated}
                >
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {isSaving ? t.actions.creating : t.actions.create}
                </Button>
              </>
            ) : null}
            {step === "done" ? (
              <Button type="button" onClick={() => handleOpenChange(false)}>
                {t.actions.finish}
              </Button>
            ) : null}
          </div>
        </div>
        {pickerTarget && (
          <AddExerciseModal
            exercises={exerciseOptions}
            currentVariationId={editableWorkouts[pickerTarget.workoutIdx]?.exercises.find((exercise) => exercise.id === pickerTarget.exerciseId)?.variationId}
            existingVariationIds={(editableWorkouts[pickerTarget.workoutIdx]?.exercises ?? [])
              .filter((exercise) => exercise.id !== pickerTarget.exerciseId)
              .map((exercise) => exercise.variationId)}
            onPick={pickExercise}
            onClose={() => setPickerTarget(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

// ─── Small helper components ─────────────────────────────────────────────────

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="font-mono text-xl font-semibold text-foreground tnum">{value}</span>
      <span className="label-micro">{label}</span>
    </div>
  )
}

function SheetHint({ columns, name }: { columns: string; name: string }) {
  return (
    <div className="grid gap-1.5 bg-card p-2.5 sm:grid-cols-[160px_minmax(0,1fr)] sm:items-center sm:gap-4">
      <dt>
        <code className="inline-block rounded-md bg-surface-subtle px-2.5 py-1 font-mono text-xs font-semibold text-foreground">
          {name}
        </code>
      </dt>
      <dd className="text-sm text-muted-foreground">{columns}</dd>
    </div>
  )
}
