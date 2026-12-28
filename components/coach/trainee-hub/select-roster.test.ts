import { describe, expect, it } from "vitest"

import type { CoachTrainee } from "@/lib/fitness/types"
import { selectRoster } from "./select-roster"

function trainee(name: string, fields: Partial<CoachTrainee>): CoachTrainee {
  return {
    name, id: name, email: name + "@example.test", createdAt: new Date(), fitnessGoals: [],
    programCount: 0, thisWeekWorkouts: 0, totalWorkoutLogs: 0, ...fields,
  }
}

const onTrack = trainee("An", {
  activeProgramName: "Tăng cơ", programCount: 1, thisWeekWorkouts: 4, plannedSessionsPerWeek: 5,
  lastCheckInAt: new Date("2026-06-12"),
})
const behind = trainee("Đỗ Bình", {
  activeProgramName: "Tăng cơ", programCount: 1, thisWeekWorkouts: 1, plannedSessionsPerWeek: 4,
  phone: "090 123-4567", lastCheckInAt: new Date("2026-06-13"),
})
const archived = trainee("Chi", { programCount: 1, assignedProgramIds: ["old"] })
const clients = [onTrack, archived, behind]

describe("selectRoster", () => {
  it("prioritizes clients behind schedule without changing the cached array", () => {
    expect(selectRoster(clients, "", "all", "all", "priority", "vi").visible).toEqual([behind, archived, onTrack])
    expect(clients).toEqual([onTrack, archived, behind])
  })

  it("keeps status counts for the whole search scope, including the 80% boundary", () => {
    const result = selectRoster(clients, "tang co", "assigned", "behind", "name", "vi")
    expect(result.visible).toEqual([behind])
    expect(result.counts).toEqual({ all: 2, "on-track": 1, behind: 1, rest: 0 })
  })

  it("treats an archived assignment without a current program as unassigned", () => {
    expect(selectRoster(clients, "", "unassigned", "all", "name", "en").visible).toEqual([archived])
  })

  it.each([" do binh ", "0901234", "BÌNH@example"])("finds a client by %s", term => {
    expect(selectRoster(clients, term, "all", "all", "name", "vi").visible).toEqual([behind])
  })

  it("sorts by latest check-in, with missing dates last", () => {
    expect(selectRoster(clients, "", "all", "all", "recent", "vi").visible).toEqual([behind, onTrack, archived])
  })
})
