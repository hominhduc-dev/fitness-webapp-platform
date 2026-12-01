import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ProgramEditor } from "./program-editor"
import { getProgramDraftStorageKey, NEW_PROGRAM_SERVER_VERSION, readProgramDraft, writeProgramDraft } from "./program-draft-storage"
import { messages } from "@/lib/i18n/messages"
import type { CoachProgram, ExerciseVariationOption } from "@/lib/fitness/types"

const { save, push, replace } = vi.hoisted(() => ({ save: vi.fn(), push: vi.fn(), replace: vi.fn() }))

const program = {
  assignedTo: [],
  assignedTrainees: [],
  createdAt: "2026-09-01T00:00:00.000Z",
  createdBy: "coach",
  description: "",
  difficulty: "beginner",
  duration: 1,
  goal: "hypertrophy",
  id: "program-1",
  name: "Bulking",
  workouts: [
    {
      exercises: [
        {
          exercise: { id: "bench", muscleGroup: "chest", name: "Bench" },
          id: "we-1",
          restTime: 90,
          sets: [{ rir: 2, targetReps: 10, weight: 50 }],
          variation: { equipment: "barbell", id: "bench-default", isDefault: true, name: "Default" },
        },
      ],
      id: "workout-1",
      name: "Push",
      scheduledDay: 1,
      weekIndex: 0,
    },
  ],
  workoutsPerWeek: 3,
} as unknown as CoachProgram

const exerciseOptions = [
  { equipment: "barbell", exerciseId: "bench", exerciseName: "Bench", id: "bench-default", isDefault: true, muscleGroup: "chest", name: "Bench", variationName: "Default" },
] as ExerciseVariationOption[]

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ isLoading: false, profile: { id: "coach" }, session: { access_token: "token" } }),
}))
vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ locale: "en", messages: messages.en }),
}))
vi.mock("@/lib/queries/coach-data", () => ({
  useCoachData: (queryKey: unknown[]) =>
    queryKey.includes("program-1")
      ? { data: program, error: null, isPending: false }
      : { data: queryKey[1] === "program" ? undefined : [], error: null, isPending: false },
  useCoachMutation: () => ({ mutateAsync: save }),
}))
vi.mock("@/lib/queries/exercises", () => ({
  useCreateExerciseFromPicker: () => ({ mutateAsync: vi.fn() }),
  useExerciseAIDraft: () => ({ mutateAsync: vi.fn() }),
  useExercises: () => ({ data: exerciseOptions, isFetching: false }),
  useUpdateExerciseFromPicker: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("@/lib/queries/workouts", () => ({
  useCreateWorkout: () => ({ mutateAsync: vi.fn() }),
  useUpdateWorkout: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("@/lib/queries/exercise-pool", () => ({
  useExercisePool: () => ({ data: undefined, isError: false, isSuccess: false }),
}))
vi.mock("@/components/exercises/add-exercise-modal", () => ({ AddExerciseModal: () => null }))
vi.mock("@/components/body/muscle-map-pair", () => ({ MuscleMapPair: () => null }))
vi.mock("@/components/coach/export-program-logs-dialog", () => ({ ExportProgramLogsDialog: () => null }))
vi.mock("./session-slot-grid", () => ({
  SessionSlotGrid: ({ onEdit, views }: { onEdit: (dayIndex: number) => void; views: Array<{ kind: string }> }) => (
    <div>
      <button type="button" onClick={() => onEdit(0)}>Edit Monday</button>
      <ol aria-label="Week days">
        {views.map((view, dayIndex) => <li key={dayIndex}>{view.kind}</li>)}
      </ol>
    </div>
  ),
  swapDaySlots: <T,>(slots: T[]) => slots,
}))

const storageKey = getProgramDraftStorageKey("coach", "program-1")
const coach = messages.en.coach

function renderEditor() {
  return render(<ProgramEditor programId="program-1" initialExerciseOptions={exerciseOptions} onClose={vi.fn()} onSaved={vi.fn()} />)
}

function programNameInput() {
  return screen.getByPlaceholderText(coach.programNamePlaceholder)
}

async function openMonday() {
  fireEvent.click(screen.getByRole("button", { name: "Edit Monday" }))
  return screen.findByPlaceholderText(messages.en.workoutPage.routineNamePlaceholder)
}

async function closeDialogWithoutSaving() {
  fireEvent.click(screen.getByRole("button", { name: messages.en.common.cancel, hidden: false }))
  await waitFor(() => expect(screen.queryByPlaceholderText(messages.en.workoutPage.routineNamePlaceholder)).toBeNull())
}

beforeEach(() => {
  save.mockReset()
  save.mockResolvedValue(program)
  push.mockClear()
  replace.mockClear()
})
afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

it.each(["page", "modal"])("opens the saved program when creating from the %s", async (entry) => {
  const routine = {
    id: "routine-1", name: "Push", tag: "push" as const,
    exercises: [{ id: "exercise-1", variationId: "bench-default", sets: 1, reps: "10", weight: "50" }],
  }
  writeProgramDraft(getProgramDraftStorageKey("coach"), {
    form: {
      description: "", difficulty: "beginner", duration: "1", programGoal: "hypertrophy",
      programName: "Bulking", routineLibrary: [routine], schedule: [[{ routine }, null, null, null, null, null, null]],
      selectedTraineeIds: [], startDate: "",
    },
    routineDrafts: {}, savedAt: "2026-09-29T08:00:00.000Z", serverVersion: NEW_PROGRAM_SERVER_VERSION,
  })
  const onClose = vi.fn()
  const onSaved = vi.fn()
  render(<ProgramEditor initialExerciseOptions={exerciseOptions} {...(entry === "modal" ? { onClose, onSaved } : {})} />)

  fireEvent.click(screen.getByRole("button", { name: coach.saveProgram }))

  await waitFor(() => expect(entry === "modal" ? push : replace).toHaveBeenCalledWith("/coach/programs/program-1"))
  expect(save).toHaveBeenCalledTimes(1)
  if (entry === "modal") {
    expect(onSaved).toHaveBeenCalledWith(program)
    expect(onClose).toHaveBeenCalledTimes(1)
  }
})

describe("program editor schedule", () => {
  it("shows the days of a week with sessions but no workout as rest days, not empty slots", () => {
    renderEditor()
    // Three days a week puts Mon, Wed and Fri in the pattern; only Monday has a session.
    const days = screen.getAllByRole("listitem").map((item) => item.textContent)
    expect(days).toEqual(["session", "rest", "rest", "rest", "rest", "rest", "rest"])
  })
})

describe("program editor per-set targets", () => {
  // Bench as a top set (6-8 @65) and one back-off set (5-10 @50).
  const original = program.workouts
  beforeEach(() => {
    const [workout] = original
    const [exercise] = workout.exercises
    Object.assign(program, {
      workouts: [{
        ...workout,
        exercises: [{
          ...exercise,
          sets: [
            { intensityTag: "top_set", rir: 1, setNumber: 1, targetReps: 8, targetRepsMin: 6, weight: 65 },
            { intensityTag: "back_off", rir: 2, setNumber: 2, targetReps: 10, targetRepsMin: 5, weight: 50 },
          ],
        }],
      }],
    })
  })
  afterEach(() => {
    Object.assign(program, { workouts: original })
  })

  it("saves the back-off set's own target back as it was loaded", async () => {
    renderEditor()
    fireEvent.change(programNameInput(), { target: { value: "Bulking v2" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: messages.en.common.saveChanges }))
    })

    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0][1].workouts[0].exercises[0]).toMatchObject({
      reps: 8,
      repsMin: 6,
      rir: 1,
      setIntensityTags: [{ setNumber: 1, tag: "top_set" }, { setNumber: 2, tag: "back_off" }],
      setTargets: [{ reps: 10, repsMin: 5, rir: 2, setNumber: 2, weight: 50 }],
      weight: 65,
    })
  })
})

describe("program editor copy and paste week", () => {
  // Three weeks, sessions only in week 1, and a trainee one week in: week 2 is in progress and empty.
  const assignedAt = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const original = { assignedTrainees: program.assignedTrainees, duration: program.duration }
  beforeEach(() => {
    Object.assign(program, {
      assignedTrainees: [{ assignedAt, avatar: null, email: "minh@example.com", id: "trainee-1", name: "Minh" }],
      duration: 3,
    })
  })
  afterEach(() => {
    Object.assign(program, original)
  })

  const weekTab = (week: number) =>
    screen.getAllByRole("button").find((button) => button.textContent?.replace(coach.currentWeekBadge, "").trim() === String(week))!
  const days = () => screen.getAllByRole("listitem").map((item) => item.textContent)

  it("fills the empty week the trainee is in with a copied week", () => {
    renderEditor()
    // The editor opens on the trainee's week, empty.
    expect(days()).not.toContain("session")

    fireEvent.click(weekTab(1))
    fireEvent.click(screen.getByRole("button", { name: coach.copyWeek(1) }))
    fireEvent.click(weekTab(2))
    const paste = screen.getByRole("button", { name: coach.pasteWeekHere(1) })
    expect(paste).toBeEnabled()
    fireEvent.click(paste)

    expect(days()).toEqual(["session", "rest", "rest", "rest", "rest", "rest", "rest"])
    expect(screen.getByText(coach.pasteWeekNotice(1, 2))).toBeInTheDocument()
  })

  it("says on the page why a week already trained cannot be pasted over", () => {
    renderEditor()
    fireEvent.click(weekTab(3))
    fireEvent.click(screen.getByRole("button", { name: coach.copyWeek(3) }))
    fireEvent.click(weekTab(1))

    expect(screen.getByRole("button", { name: coach.pasteWeekHere(3) })).toBeDisabled()
    expect(screen.getByText(coach.pasteWeekLocked)).toBeInTheDocument()
  })
})

describe("program editor unsaved draft", () => {
  it("keeps program edits after the editor is closed without saving", async () => {
    const first = renderEditor()
    fireEvent.change(programNameInput(), { target: { value: "Bulking v2" } })
    expect(readProgramDraft(storageKey)?.form.programName).toBe("Bulking v2")
    first.unmount()

    renderEditor()
    expect(programNameInput()).toHaveValue("Bulking v2")
    expect(screen.getByText(/Restored your unsaved changes/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: coach.discardProgramDraft }))
    expect(programNameInput()).toHaveValue("Bulking")
    expect(readProgramDraft(storageKey)).toBeNull()
  })

  it("writes nothing while the form still matches the saved program", () => {
    renderEditor()
    fireEvent.change(programNameInput(), { target: { value: "Bulking v2" } })
    fireEvent.change(programNameInput(), { target: { value: "Bulking" } })
    expect(window.localStorage.getItem(storageKey)).toBeNull()
  })

  it("keeps a day's edits when its dialog is closed without saving, across reopening and reloads", async () => {
    const first = renderEditor()
    fireEvent.change(await openMonday(), { target: { value: "Push heavy" } })
    await closeDialogWithoutSaving()

    // Reopening the same day shows the unsaved fields.
    expect(await openMonday()).toHaveValue("Push heavy")
    expect(screen.getByText(coach.routineDraftRestored)).toBeInTheDocument()
    await closeDialogWithoutSaving()
    first.unmount()

    // So does a new editor, after the page was left or reloaded.
    renderEditor()
    expect(await openMonday()).toHaveValue("Push heavy")
    fireEvent.click(screen.getByRole("button", { name: coach.revertRoutineDraft }))
    expect(screen.getByPlaceholderText(messages.en.workoutPage.routineNamePlaceholder)).toHaveValue("Push")
    await waitFor(() => expect(readProgramDraft(storageKey)).toBeNull())
  })

  it("moves a saved day into the program draft and clears everything once the program is saved", async () => {
    renderEditor()
    fireEvent.change(await openMonday(), { target: { value: "Push heavy" } })
    fireEvent.click(screen.getByRole("button", { name: messages.en.workoutPage.saveChanges }))

    await waitFor(() => expect(readProgramDraft(storageKey)?.routineDrafts).toEqual({}))
    expect(readProgramDraft(storageKey)?.form.schedule[0]?.[0]?.routine?.name).toBe("Push heavy")

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: messages.en.common.saveChanges }))
    })
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0][1].workouts[0].name).toBe("Push heavy")
    expect(window.localStorage.getItem(storageKey)).toBeNull()
  })

  it("asks before restoring a draft edited before the program was saved again", () => {
    writeProgramDraft(storageKey, {
      form: {
        description: "", difficulty: "beginner", duration: "1", programGoal: "hypertrophy",
        programName: "Old draft name", routineLibrary: [], schedule: [[null, null, null, null, null, null, null]],
        selectedTraineeIds: [], startDate: "",
      },
      routineDrafts: {},
      savedAt: "2026-09-29T08:00:00.000Z",
      serverVersion: "an-older-version",
    })

    renderEditor()
    expect(programNameInput()).toHaveValue("Bulking")
    expect(screen.getByText(/has been saved again since then/)).toBeInTheDocument()
    // The waiting draft is not overwritten by the editor's own writes.
    fireEvent.change(programNameInput(), { target: { value: "Bulking v3" } })
    expect(readProgramDraft(storageKey)?.form.programName).toBe("Old draft name")

    fireEvent.click(screen.getByRole("button", { name: coach.restoreProgramDraft }))
    expect(programNameInput()).toHaveValue("Old draft name")
    expect(screen.getByText(/Restored your unsaved changes/)).toBeInTheDocument()
  })
})
