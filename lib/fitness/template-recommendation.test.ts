import { describe, expect, it } from "vitest"

import type { ProgramTemplate } from "@/lib/fitness/types"
import { recommendLevel, recommendTemplate } from "./template-recommendation"

function template(id: string, difficulty: ProgramTemplate["difficulty"], workoutsPerWeek: number) {
  return { difficulty, id, workoutsPerWeek } as ProgramTemplate
}

const catalog = [
  template("full-body-3", "beginner", 3),
  template("upper-lower-4", "beginner", 4),
  template("ppl-6", "intermediate", 6),
  template("hit-4", "advanced", 4),
]

describe("recommendLevel", () => {
  it("follows experience", () => {
    expect(recommendLevel({ daysPerWeek: 4, experience: "new", technique: "solid" })).toBe("beginner")
    expect(recommendLevel({ daysPerWeek: 4, experience: "some", technique: "solid" })).toBe("intermediate")
    expect(recommendLevel({ daysPerWeek: 4, experience: "long", technique: "solid" })).toBe("advanced")
  })

  it("lets shaky technique cap the level, whatever the years", () => {
    expect(recommendLevel({ daysPerWeek: 4, experience: "long", technique: "unsure" })).toBe("beginner")
    expect(recommendLevel({ daysPerWeek: 4, experience: "long", technique: "ok" })).toBe("intermediate")
  })
})

describe("recommendTemplate", () => {
  it("picks the plan at that level closest to the sessions they can keep up", () => {
    expect(recommendTemplate({ daysPerWeek: 4, experience: "new", technique: "unsure" }, catalog)).toEqual({
      level: "beginner",
      templateId: "upper-lower-4",
    })
    expect(recommendTemplate({ daysPerWeek: 3, experience: "new", technique: "unsure" }, catalog).templateId).toBe("full-body-3")
  })

  it("prefers fewer sessions on a tie", () => {
    const tied = [template("three", "beginner", 3), template("five", "beginner", 5)]
    expect(recommendTemplate({ daysPerWeek: 4, experience: "new", technique: "unsure" }, tied).templateId).toBe("three")
  })

  it("falls back to an easier level, never a harder one", () => {
    const noIntermediate = catalog.filter((item) => item.difficulty !== "intermediate")
    expect(recommendTemplate({ daysPerWeek: 6, experience: "some", technique: "ok" }, noIntermediate)).toEqual({
      level: "beginner",
      templateId: "upper-lower-4",
    })
    expect(recommendTemplate({ daysPerWeek: 3, experience: "new", technique: "unsure" }, [template("hit-4", "advanced", 4)])).toEqual({
      level: "beginner",
      templateId: null,
    })
  })
})
