import { ProgramDifficulty, UserRole } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { SerializedProfile } from "../auth.service"

const mocks = vi.hoisted(() => ({
  auditCreate: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
}))

vi.mock("../../lib/prisma", () => {
  const db = {
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(db)),
    adminAuditLog: { create: mocks.auditCreate },
    program: { findUnique: mocks.findUnique, update: mocks.update },
  }

  return { prisma: db }
})

import { setAdminProgramTemplate } from "./programs"

const admin = { id: "00000000-0000-4000-8000-000000000001", name: "Admin", role: UserRole.admin } as SerializedProfile
const coach = { id: "00000000-0000-4000-8000-000000000002", name: "Coach", role: UserRole.coach } as SerializedProfile

function program(overrides: Record<string, unknown> = {}) {
  return {
    _count: { workouts: 3 },
    archivedAt: null,
    createdBy: { name: "Coach" },
    createdById: coach.id,
    difficulty: ProgramDifficulty.beginner,
    id: "00000000-0000-4000-8000-000000000010",
    name: "Full Body 3 buổi",
    templateSourceId: null,
    ...overrides,
  }
}

describe("publishing a program as a template", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("publishes the program and records who did it", async () => {
    mocks.findUnique.mockResolvedValue(program())

    await expect(setAdminProgramTemplate(admin, program().id, true)).resolves.toEqual({ id: program().id, isTemplate: true })
    expect(mocks.update).toHaveBeenCalledWith({ data: { isTemplate: true }, where: { id: program().id } })
    expect(mocks.auditCreate.mock.calls[0][0].data).toMatchObject({
      action: "program.template_published",
      adminId: admin.id,
      entityId: program().id,
      metadata: { difficulty: ProgramDifficulty.beginner },
    })
  })

  it("unpublishes even an archived program, so a stale template can always be taken down", async () => {
    mocks.findUnique.mockResolvedValue(program({ archivedAt: new Date() }))

    await setAdminProgramTemplate(admin, program().id, false)

    expect(mocks.update).toHaveBeenCalledWith({ data: { isTemplate: false }, where: { id: program().id } })
    expect(mocks.auditCreate.mock.calls[0][0].data.action).toBe("program.template_unpublished")
  })

  it.each([
    ["an empty program", { _count: { workouts: 0 } }],
    ["an archived program", { archivedAt: new Date() }],
    ["a trainee's copy of another template", { templateSourceId: "00000000-0000-4000-8000-000000000020" }],
  ])("refuses to publish %s", async (_label, overrides) => {
    mocks.findUnique.mockResolvedValue(program(overrides))

    await expect(setAdminProgramTemplate(admin, program().id, true)).rejects.toMatchObject({ status: 409 })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("reports a missing program", async () => {
    mocks.findUnique.mockResolvedValue(null)

    await expect(setAdminProgramTemplate(admin, program().id, true)).rejects.toMatchObject({ status: 404 })
  })

  it("is for admins only", async () => {
    await expect(setAdminProgramTemplate(coach, program().id, true)).rejects.toMatchObject({ status: 403 })
    expect(mocks.findUnique).not.toHaveBeenCalled()
  })
})
