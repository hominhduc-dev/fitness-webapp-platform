import { ProgramDifficulty, SetIntensityTag, UserRole, WorkoutKind } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { SerializedProfile } from "../auth.service"

const mocks = vi.hoisted(() => ({
  programCreate: vi.fn(),
  programFindFirst: vi.fn(),
  programFindMany: vi.fn(),
}))

vi.mock("../../lib/prisma", () => ({
  prisma: {
    program: { create: mocks.programCreate, findFirst: mocks.programFindFirst, findMany: mocks.programFindMany },
  },
  retryTransaction: (fn: () => Promise<unknown>) => fn(),
}))

import { adoptProgramTemplateForTrainee, listProgramTemplatesForTrainee } from "./core"

const TRAINEE_ID = "00000000-0000-4000-8000-0000000000a0"
const COACH_ID = "00000000-0000-4000-8000-0000000000c0"
const trainee = { id: TRAINEE_ID, name: "Linh", role: UserRole.trainee } as SerializedProfile
const coach = { id: COACH_ID, name: "Huy", role: UserRole.coach } as SerializedProfile

function templateRecord(overrides: Record<string, unknown> = {}) {
  return {
    archivedAt: null,
    assignments: [{ assignedAt: new Date(), userId: "someone", user: { email: "private@example.com", id: "someone", name: "Private" } }],
    createdAt: new Date("2026-11-01T00:00:00Z"),
    createdById: COACH_ID,
    description: "Ba buổi toàn thân mỗi tuần",
    difficulty: ProgramDifficulty.beginner,
    duration: 4,
    forkedFromProgramId: null,
    goal: null,
    googleSheetName: "Sheet1",
    googleSpreadsheetId: "sheet-of-the-coach",
    id: "tpl-beginner",
    isTemplate: true,
    name: "Full Body 3 buổi",
    startDate: null,
    templateSourceId: null,
    workouts: [
      {
        duration: 45,
        exercises: [
          {
            id: "we-1",
            notes: "Giữ lưng thẳng",
            order: 1,
            restTime: 90,
            sets: [
              { actualReps: 9, completed: true, id: "s-1", intensityTag: null, notes: null, rir: 2, setNumber: 1, targetReps: 10, targetRepsMin: 8, tempo: "3-1-1-0", weight: 40 },
              { actualReps: null, completed: false, id: "s-2", intensityTag: SetIntensityTag.failure, notes: "Set cuối", rir: 0, setNumber: 2, targetReps: 10, targetRepsMin: 8, tempo: null, weight: 40 },
            ],
            variation: { exercise: { id: "ex-1", muscleGroup: "legs", name: "Squat" }, id: "var-1", muscleTargets: [], name: "Barbell" },
            variationId: "var-1",
          },
        ],
        id: "w-1",
        kind: WorkoutKind.full_body,
        name: "Buổi A",
        notes: null,
        scheduledDate: new Date("2026-11-02T00:00:00Z"),
        scheduledDay: 1,
        weekIndex: 0,
      },
    ],
    workoutsPerWeek: 3,
    ...overrides,
  }
}

describe("program templates for trainees", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("lists only live templates, easiest level first, and marks the ones already adopted", async () => {
    mocks.programFindMany
      .mockResolvedValueOnce([
        templateRecord({ difficulty: ProgramDifficulty.advanced, id: "tpl-advanced", name: "PPL 6 buổi", workouts: [] }),
        templateRecord({ difficulty: ProgramDifficulty.intermediate, id: "tpl-intermediate", name: "Upper Lower", workouts: [] }),
        templateRecord({ workouts: [] }),
      ])
      .mockResolvedValueOnce([{ id: "my-copy", templateSourceId: "tpl-intermediate" }])

    const templates = await listProgramTemplatesForTrainee(trainee)

    expect(mocks.programFindMany.mock.calls[0][0].where).toEqual({ archivedAt: null, isTemplate: true })
    expect(mocks.programFindMany.mock.calls[1][0].where).toEqual({
      archivedAt: null,
      createdById: TRAINEE_ID,
      templateSourceId: { in: ["tpl-advanced", "tpl-intermediate", "tpl-beginner"] },
    })
    expect(templates.map((template) => [template.id, template.adoptedProgramId])).toEqual([
      ["tpl-beginner", null],
      ["tpl-intermediate", "my-copy"],
      ["tpl-advanced", null],
    ])
  })

  it("never leaks who the author assigned the original to, nor the author's sheet", async () => {
    mocks.programFindMany.mockResolvedValueOnce([templateRecord({ workouts: [] })]).mockResolvedValueOnce([])

    const [template] = await listProgramTemplatesForTrainee(trainee)

    expect(template.assignedTo).toEqual([])
    expect(template.assignedTrainees).toEqual([])
    expect(template.googleSpreadsheetId).toBeUndefined()
    expect(template.googleSheetName).toBeUndefined()
  })

  it("clones the plan into a program the trainee owns and is assigned to", async () => {
    mocks.programFindFirst.mockResolvedValueOnce(templateRecord()).mockResolvedValueOnce(null)
    mocks.programCreate.mockResolvedValue({ ...templateRecord({ createdById: TRAINEE_ID, id: "copy-1", isTemplate: false }), assignments: [] })

    await adoptProgramTemplateForTrainee(trainee, "tpl-beginner")

    const data = mocks.programCreate.mock.calls[0][0].data
    expect(data).toMatchObject({
      assignments: { create: { userId: TRAINEE_ID } },
      createdById: TRAINEE_ID,
      difficulty: ProgramDifficulty.beginner,
      duration: 4,
      name: "Full Body 3 buổi",
      templateSourceId: "tpl-beginner",
      workoutsPerWeek: 3,
    })
    // A clone is never itself a template, and the author's sheet stays with the author.
    expect(data.isTemplate).toBeUndefined()
    expect(data.googleSpreadsheetId).toBeUndefined()

    const [workout] = data.workouts.create
    expect(workout).toMatchObject({ kind: WorkoutKind.full_body, name: "Buổi A", scheduledDay: 1, weekIndex: 0 })
    expect(workout.scheduledDate).toBeUndefined()

    const [exercise] = workout.exercises.create
    expect(exercise).toMatchObject({ notes: "Giữ lưng thẳng", order: 1, restTime: 90, variationId: "var-1" })
    // Targets travel; whatever was logged on the template does not.
    expect(exercise.sets.create).toEqual([
      { intensityTag: null, notes: null, rir: 2, setNumber: 1, targetReps: 10, targetRepsMin: 8, tempo: "3-1-1-0", weight: 40 },
      { intensityTag: SetIntensityTag.failure, notes: "Set cuối", rir: 0, setNumber: 2, targetReps: 10, targetRepsMin: 8, tempo: null, weight: 40 },
    ])
  })

  it("refuses a second live copy of the same template", async () => {
    mocks.programFindFirst.mockResolvedValueOnce(templateRecord()).mockResolvedValueOnce({ id: "my-copy" })

    await expect(adoptProgramTemplateForTrainee(trainee, "tpl-beginner")).rejects.toMatchObject({
      details: { programId: "my-copy" },
      status: 409,
    })
    expect(mocks.programCreate).not.toHaveBeenCalled()
  })

  it("only adopts a program that is a live, published template", async () => {
    mocks.programFindFirst.mockResolvedValueOnce(null)

    await expect(adoptProgramTemplateForTrainee(trainee, "some-coach-program")).rejects.toMatchObject({ status: 404 })
    expect(mocks.programFindFirst.mock.calls[0][0].where).toEqual({ archivedAt: null, id: "some-coach-program", isTemplate: true })
    expect(mocks.programCreate).not.toHaveBeenCalled()
  })

  it("is for trainees only", async () => {
    await expect(listProgramTemplatesForTrainee(coach)).rejects.toMatchObject({ status: 403 })
    await expect(adoptProgramTemplateForTrainee(coach, "tpl-beginner")).rejects.toMatchObject({ status: 403 })
  })
})
