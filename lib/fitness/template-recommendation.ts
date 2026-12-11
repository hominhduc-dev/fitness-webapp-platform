import type { ProgramTemplate } from "@/lib/fitness/types"

type Level = ProgramTemplate["difficulty"]

type TemplateQuizAnswers = {
  /** How long they have lifted with some consistency. */
  experience: "new" | "some" | "long"
  /** Sessions a week they can keep up. */
  daysPerWeek: 3 | 4 | 6
  /** How sure they are of squat, bench and deadlift technique. */
  technique: "unsure" | "ok" | "solid"
}

const LEVEL_ORDER: Level[] = ["beginner", "intermediate", "advanced"]

const LEVEL_BY_EXPERIENCE: Record<TemplateQuizAnswers["experience"], Level> = {
  long: "advanced",
  new: "beginner",
  some: "intermediate",
}

/** Technique caps the level: years in the gym do not make a shaky squat safe. */
const LEVEL_CAP_BY_TECHNIQUE: Record<TemplateQuizAnswers["technique"], Level> = {
  ok: "intermediate",
  solid: "advanced",
  unsure: "beginner",
}

const DEFAULT_QUIZ_ANSWERS: TemplateQuizAnswers = { daysPerWeek: 3, experience: "new", technique: "unsure" }

function recommendLevel(answers: TemplateQuizAnswers): Level {
  const byExperience = LEVEL_ORDER.indexOf(LEVEL_BY_EXPERIENCE[answers.experience])
  const cap = LEVEL_ORDER.indexOf(LEVEL_CAP_BY_TECHNIQUE[answers.technique])
  return LEVEL_ORDER[Math.min(byExperience, cap)]
}

/**
 * The level the answers point to, and the plan there whose sessions a week
 * are closest to what the trainee can keep up (fewer wins a tie: missing
 * sessions hurts more than an extra rest day). When that level has no plan,
 * the next easier level that has one is used, never a harder one.
 */
function recommendTemplate(answers: TemplateQuizAnswers, templates: ProgramTemplate[]) {
  const wanted = recommendLevel(answers)

  for (let index = LEVEL_ORDER.indexOf(wanted); index >= 0; index -= 1) {
    const level = LEVEL_ORDER[index]
    const candidates = templates.filter((template) => template.difficulty === level)
    if (candidates.length === 0) continue

    const best = candidates.slice().sort((left, right) => {
      const leftGap = Math.abs(left.workoutsPerWeek - answers.daysPerWeek)
      const rightGap = Math.abs(right.workoutsPerWeek - answers.daysPerWeek)
      return leftGap - rightGap || left.workoutsPerWeek - right.workoutsPerWeek
    })[0]
    return { level, templateId: best.id }
  }

  return { level: wanted, templateId: null }
}

export { DEFAULT_QUIZ_ANSWERS, recommendLevel, recommendTemplate }
export type { TemplateQuizAnswers }
