import { beforeEach, describe, expect, it, vi } from "vitest"

import type { SerializedProfile } from "./auth.service"
import { getExercisePoolForCoachTrainee } from "./exercise-pool.service"

const { findTrainee, findLogs } = vi.hoisted(() => ({
  findTrainee: vi.fn(),
  findLogs: vi.fn(),
}))

vi.mock("../lib/prisma", () => ({
  prisma: {
    user: { findFirst: findTrainee },
    workoutLog: { findMany: findLogs },
  },
}))

const coach = { id: "coach-1", role: "coach" } as SerializedProfile
const trainee = { id: "trainee-1", role: "trainee" } as SerializedProfile

describe("getExercisePoolForCoachTrainee", () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("reads logs only for the requested trainee owned by the coach", async () => {
    findTrainee.mockResolvedValue(trainee)
    findLogs.mockResolvedValue([])

    await expect(getExercisePoolForCoachTrainee(coach, trainee.id)).resolves.toEqual({ exercises: [] })
    expect(findTrainee).toHaveBeenCalledWith({ where: { coachId: coach.id, id: trainee.id, role: "trainee" } })
    expect(findLogs).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: trainee.id } }))
  })

  it("does not read logs when the trainee does not belong to this coach", async () => {
    findTrainee.mockResolvedValue(null)

    await expect(getExercisePoolForCoachTrainee(coach, trainee.id)).rejects.toMatchObject({ status: 404 })
    expect(findLogs).not.toHaveBeenCalled()
  })

  it("rejects trainee callers before looking up another user", async () => {
    await expect(getExercisePoolForCoachTrainee(trainee, "trainee-2")).rejects.toMatchObject({ status: 403 })
    expect(findTrainee).not.toHaveBeenCalled()
    expect(findLogs).not.toHaveBeenCalled()
  })
})
