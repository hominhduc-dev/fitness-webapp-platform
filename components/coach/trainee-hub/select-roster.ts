import type { CoachTrainee } from "@/lib/fitness/types"
import { deriveTraineeStatus, weekPercent, type TraineeStatus } from "./trainee-status"

export type RosterFilter = "all" | TraineeStatus
export type ProgramFilter = "all" | "assigned" | "unassigned"
export type RosterSort = "priority" | "name" | "recent"

const priority = { behind: 0, rest: 1, "on-track": 2 }

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase()
}

/** Counts follow the search and program scope, independent of the active status. */
export function selectRoster(trainees: CoachTrainee[], query: string, scope: ProgramFilter, filter: RosterFilter, sort: RosterSort, locale: string) {
  const term = normalize(query.trim())
  const phone = /^[+\d .()-]+$/.test(term) ? term.replace(/\D/g, "") : ""
  const counts: Record<RosterFilter, number> = { all: 0, "on-track": 0, behind: 0, rest: 0 }
  const visible = trainees.filter((person) => {
    // Historic assignments include archived programs. Match the current program shown in the row.
    const assigned = Boolean(person.activeProgramName)
    if (scope !== "all" && assigned !== (scope === "assigned")) return false
    if (term && !(phone && person.phone?.replace(/\D/g, "").includes(phone)) &&
      ![person.name, person.email, person.activeProgramName].some(value => value && normalize(value).includes(term))) return false

    const status = deriveTraineeStatus(person)
    counts.all++
    counts[status]++
    return filter === "all" || filter === status
  })
  const byName = new Intl.Collator(locale, { sensitivity: "base", numeric: true })
  visible.sort((a, b) => {
    if (sort === "recent") {
      const delta = (b.lastCheckInAt?.getTime() ?? 0) - (a.lastCheckInAt?.getTime() ?? 0)
      if (delta) return delta
    }
    if (sort === "priority") {
      const delta = priority[deriveTraineeStatus(a)] - priority[deriveTraineeStatus(b)]
      const progress = (weekPercent(a) ?? 0) - (weekPercent(b) ?? 0)
      if (delta || progress) return delta || progress
    }
    return byName.compare(a.name, b.name)
  })
  return { counts, visible }
}
