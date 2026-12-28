import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ProgramEditor } from "./program-editor"
import { getProgramDraftStorageKey, NEW_PROGRAM_SERVER_VERSION, readProgramDraft, writeProgramDraft } from "./program-draft-storage"
import { messages } from "@/lib/i18n/messages"
import type { CoachProgram, ExerciseVariationOption } from "@/lib/fitness/types"

const { save, push, replace } = vi.hoisted(() => ({ save: vi.fn(), push: vi.fn(), replace: vi.fn() }))

const detail = { isFetching: false, error: null as Error | null, refetch: vi.fn() }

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
      ? { data: program, isPending: false, ...detail }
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

function goToStep(name: string) {
  fireEvent.click(screen.getByRole("button", { name }))
}

function programNameInput() {
  goToStep("Details")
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
  detail.error = null
  detail.isFetching = false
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

  goToStep("Review")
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
    goToStep("Review")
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

describe("saving a schedule across weeks", () => {
  const original = { duration: program.duration, workouts: program.workouts }
  beforeEach(() => {
    program.duration = 5
    program.workouts = [0, 1, 2, 3, 4].map(weekIndex => ({
      ...original.workouts[0], id: String(weekIndex), name: "Push " + (weekIndex + 1), weekIndex,
    }))
  })
  afterEach(() => { Object.assign(program, original) })

  it("does not propose replacing weeks after saving an unchanged session", async () => {
    renderEditor()
    goToStep("3")
    await openMonday()
    goToStep(messages.en.workoutPage.saveChanges)
    await waitFor(() => expect(screen.queryByPlaceholderText(messages.en.workoutPage.routineNamePlaceholder)).toBeNull())
    goToStep("Review")
    await act(async () => goToStep(messages.en.common.saveChanges))
    expect(save).toHaveBeenCalledOnce()
  })

  async function editWeekThree() {
    renderEditor()
    goToStep("3")
    fireEvent.change(await openMonday(), { target: { value: "Push heavy" } })
    goToStep(messages.en.workoutPage.saveChanges)
    await waitFor(() => expect(screen.queryByPlaceholderText(messages.en.workoutPage.routineNamePlaceholder)).toBeNull())
    goToStep("Review")
    goToStep(messages.en.common.saveChanges)
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByRole("radio", { name: "Week 3 and all following weeks" })).toBeChecked()
  }

  it.each([
    ["forward", ["Push 1", "Push 2", "Push heavy", "Push heavy", "Push heavy"]],
    ["single", ["Push 1", "Push 2", "Push heavy", "Push 4", "Push 5"]],
    ["custom", ["Push 1", "Push 2", "Push heavy", "Push 4", "Push heavy"]],
  ] as const)("sends the confirmed %s schedule", async (scope, expected) => {
    await editWeekThree()
    if (scope === "single") fireEvent.click(screen.getByRole("radio", { name: "Week 3 only" }))
    if (scope === "custom") {
      fireEvent.click(screen.getByRole("radio", { name: "Choose additional weeks" }))
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled()
      fireEvent.click(screen.getByRole("checkbox", { name: "Week 5" }))
    }
    await act(async () => goToStep("Save"))
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0][1].workouts.map((w: { name: string }) => w.name)).toEqual(expected)
  })

  it("cancels without applying the default to the draft", async () => {
    await editWeekThree()
    goToStep(messages.en.common.cancel)
    expect(save).not.toHaveBeenCalled()
    await waitFor(() => expect(readProgramDraft(storageKey)?.form.schedule[3][0]?.routine?.name).toBe("Push 4"))
  })
})

describe("program editor unsaved draft", () => {
  it("keeps program edits after the editor is closed without saving", async () => {
    const first = renderEditor()
    fireEvent.change(programNameInput(), { target: { value: "Bulking v2" } })
    first.unmount()
    expect(readProgramDraft(storageKey)?.form.programName).toBe("Bulking v2")

    renderEditor()
    expect(programNameInput()).toHaveValue("Bulking v2")
    expect(screen.getByText(/Restored your unsaved changes/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: coach.discardProgramDraft }))
    expect(programNameInput()).toHaveValue("Bulking")
    expect(readProgramDraft(storageKey)).toBeNull()
  })

  it("writes a burst of edits once, or at once when the page is hidden", () => {
    vi.useFakeTimers()
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    const writes = () => setItem.mock.calls.filter(([key]) => key === storageKey).length
    try {
      renderEditor()
      for (const value of ["B", "Bu", "Bulk"]) fireEvent.change(programNameInput(), { target: { value } })
      expect(writes()).toBe(0)
      vi.advanceTimersByTime(1000)
      expect(writes()).toBe(1)
      expect(readProgramDraft(storageKey)?.form.programName).toBe("Bulk")

      fireEvent.change(programNameInput(), { target: { value: "Bulk v2" } })
      fireEvent(window, new Event("pagehide"))
      expect(writes()).toBe(2)
      expect(readProgramDraft(storageKey)?.form.programName).toBe("Bulk v2")
      vi.advanceTimersByTime(1000)
      expect(writes()).toBe(2)
    } finally {
      setItem.mockRestore()
      vi.useRealTimers()
    }
  })

  it("writes nothing while the form still matches the saved program", () => {
    const editor = renderEditor()
    fireEvent.change(programNameInput(), { target: { value: "Bulking v2" } })
    fireEvent.change(programNameInput(), { target: { value: "Bulking" } })
    editor.unmount()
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
    const editor = renderEditor()
    fireEvent.change(await openMonday(), { target: { value: "Push heavy" } })
    fireEvent.click(screen.getByRole("button", { name: messages.en.workoutPage.saveChanges }))

    await waitFor(() => expect(readProgramDraft(storageKey)?.routineDrafts).toEqual({}))
    expect(readProgramDraft(storageKey)?.form.schedule[0]?.[0]?.routine?.name).toBe("Push heavy")

    goToStep("Review")
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: messages.en.common.saveChanges }))
    })
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0][1].workouts[0].name).toBe("Push heavy")
    expect(window.localStorage.getItem(storageKey)).toBeNull()
    // Closing right after the save must not write the draft back.
    editor.unmount()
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

it("reviews exercises and returns to the selected week", () => {
  renderEditor()
  goToStep("Exercises")
  // Laid out like the Excel report: one row per exercise under its headers.
  const expectBenchRow = () => {
    expect(screen.getByRole("columnheader", { name: "Muscle Group" })).toBeInTheDocument()
    const row = screen.getByRole("cell", { name: "Bench" }).closest("tr")!
    expect(within(row).getByRole("cell", { name: "chest" })).toBeInTheDocument()
    return within(row).getByRole("textbox", { name: "Reps · Bench" })
  }
  const reps = expectBenchRow()
  expect(reps).toHaveValue("10")
  // Typed straight into the cell, it stays in the program.
  fireEvent.change(reps, { target: { value: "8-12" } })
  fireEvent.blur(reps)
  goToStep("Review")
  fireEvent.click(screen.getByRole("button", { name: /Week 1.*1 workout/ }))
  expect(expectBenchRow()).toHaveValue("8-12")
})

it("does not replace several existing clients on save", () => {
  const original = program.assignedTo
  try {
    program.assignedTo = ["a", "b"]
    renderEditor()
    goToStep("Review")
    expect(screen.getByRole("button", { name: messages.en.common.saveChanges })).toBeDisabled()
    expect(screen.getByRole("alert")).toHaveTextContent(/multiple clients/)
  } finally {
    program.assignedTo = original
  }
})

it("keeps the editor dismissible after a failed detail refresh", () => {
  detail.error = new Error("offline")
  const close = vi.fn()
  render(<ProgramEditor programId="program-1" onClose={close} />)
  expect(screen.getByRole("alert")).toHaveTextContent(coach.loadProgramError)
  fireEvent.click(screen.getByRole("button", { name: coach.programLibraryCopy.retry }))
  expect(detail.refetch).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole("button", { name: messages.en.common.cancel }))
  expect(close).toHaveBeenCalledOnce()
})

it("waits for invalidated program details before seeding and shows the localized level", () => {
  detail.isFetching = true
  const editor = renderEditor()
  expect(screen.getByRole("status")).toHaveTextContent(coach.loadingProgram)
  detail.isFetching = false
  editor.rerender(<ProgramEditor programId="program-1" onClose={vi.fn()} />)
  goToStep("Details")
  expect(screen.getAllByRole("combobox")[0]).toHaveTextContent("Beginner")
})
