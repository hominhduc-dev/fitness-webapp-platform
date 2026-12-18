import { CoachRequestStatus, UserRole } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { SerializedProfile } from "../auth.service"

const mocks = vi.hoisted(() => ({
  endNutritionTargets: vi.fn(),
  requestFindUnique: vi.fn(),
  requestUpdate: vi.fn(),
  userFindMany: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  userUpdateMany: vi.fn(),
}))

vi.mock("../../lib/prisma", () => {
  const db = {
    $transaction: async (run: (tx: unknown) => unknown) => run(db),
    adminAuditLog: { create: vi.fn() },
    coachRequest: { findUnique: mocks.requestFindUnique, update: mocks.requestUpdate, updateMany: vi.fn(), upsert: vi.fn() },
    user: { findMany: mocks.userFindMany, findUnique: mocks.userFindUnique, update: mocks.userUpdate, updateMany: mocks.userUpdateMany },
  }
  return { prisma: db, retryTransaction: (fn: () => Promise<unknown>) => fn() }
})
vi.mock("../../lib/supabase", () => ({ supabaseAdmin: null }))
vi.mock("../nutrition-targets.service", () => ({ endNutritionTargets: mocks.endNutritionTargets }))

import { assignAdminCoachToTrainee, removeAdminCoachFromTrainee, updateAdminCoachRequest, updateAdminUser } from "./core"

const admin = { id: "admin-1", role: UserRole.admin } as SerializedProfile
const user = (id: string, role: UserRole, coachId: string | null = null) => ({
  _count: { meals: 0, programAssignments: 0, programsCreated: 0, trainees: 0, workoutLogs: 0 },
  coach: coachId ? { id: coachId, name: "Coach" } : null, coachId, createdAt: new Date(0), email: `${id}@example.com`,
  fitnessGoals: [], id, isActive: true, name: id, role, updatedAt: new Date(0),
})
const endedFor = () => mocks.endNutritionTargets.mock.calls.map((call) => call[1])

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset()
  mocks.userUpdate.mockImplementation(async ({ where }) => user(where.id, UserRole.trainee))
})

describe("nutrition targets when a trainee's coach changes", () => {
  it("ends them when an admin removes the coach", async () => {
    mocks.userFindUnique.mockResolvedValue(user("trainee-1", UserRole.trainee, "coach-1"))
    await removeAdminCoachFromTrainee(admin, "trainee-1")
    expect(endedFor()).toEqual([["trainee-1"]])
  })

  it("ends them for every trainee of a coach who loses the role, before the link is cleared", async () => {
    mocks.userFindUnique.mockResolvedValue(user("coach-1", UserRole.coach))
    mocks.userFindMany.mockResolvedValue([{ id: "trainee-1" }, { id: "trainee-2" }])
    await updateAdminUser(admin, "coach-1", { role: UserRole.trainee })
    expect(endedFor()).toEqual([["trainee-1", "trainee-2"]])
    expect(mocks.userFindMany.mock.invocationCallOrder[0]).toBeLessThan(mocks.userUpdateMany.mock.invocationCallOrder[0])
  })

  it("ends them when a trainee becomes a coach, but not when an account is only locked", async () => {
    mocks.userFindUnique.mockResolvedValue(user("trainee-1", UserRole.trainee, "coach-1"))
    await updateAdminUser(admin, "trainee-1", { isActive: false })
    expect(endedFor()).toEqual([])
    await updateAdminUser(admin, "trainee-1", { role: UserRole.coach })
    expect(endedFor()).toEqual([["trainee-1"]])
  })

  it("clears what a deleted coach left running before the next coach is assigned", async () => {
    mocks.userFindUnique.mockImplementation(async ({ where }) => (where.id === "coach-2" ? user("coach-2", UserRole.coach) : user("trainee-1", UserRole.trainee)))
    await assignAdminCoachToTrainee(admin, { coachId: "coach-2", traineeId: "trainee-1" })
    expect(endedFor()).toEqual([["trainee-1"]])
  })

  it("keeps them running when the trainee moves straight to another coach", async () => {
    mocks.userFindUnique.mockImplementation(async ({ where }) => (where.id === "coach-2" ? user("coach-2", UserRole.coach) : user("trainee-1", UserRole.trainee, "coach-1")))
    await assignAdminCoachToTrainee(admin, { coachId: "coach-2", traineeId: "trainee-1" })
    expect(endedFor()).toEqual([])
  })

  it("does the same when an admin approves a connection request", async () => {
    const request = (coachId: string | null) => ({
      coach: user("coach-2", UserRole.coach), coachId: "coach-2", createdAt: new Date(0), id: "request-1", status: CoachRequestStatus.pending,
      trainee: user("trainee-1", UserRole.trainee, coachId), traineeId: "trainee-1", updatedAt: new Date(0),
    })
    for (const coachId of ["coach-1", null]) {
      mocks.requestFindUnique.mockResolvedValue(request(coachId))
      mocks.requestUpdate.mockResolvedValue(request(coachId))
      await updateAdminCoachRequest(admin, "request-1", CoachRequestStatus.approved)
    }
    expect(endedFor()).toEqual([["trainee-1"]])
  })
})
