import type { CoachProgram, CoachTrainee } from "@/lib/fitness/types"

/**
 * Programs per client for the "By client" view, keeping the order `programs`
 * came in. A search matches the client (all their programs) or a program name.
 */
export function groupProgramsByClient(programs: CoachProgram[], trainees: CoachTrainee[], matches: (value: string) => boolean) {
  const positionById = new Map(programs.map((program, position) => [program.id, position]))
  const positionsByTrainee = new Map<string, number[]>()
  programs.forEach((program, position) => {
    for (const { id } of program.assignedTrainees) {
      const positions = positionsByTrainee.get(id)
      if (positions) positions.push(position)
      else positionsByTrainee.set(id, [position])
    }
  })
  const nameMatches = programs.map((program) => matches(program.name))

  return trainees.flatMap((trainee) => {
    const positions = new Set(positionsByTrainee.get(trainee.id))
    for (const id of trainee.assignedProgramIds ?? []) {
      const position = positionById.get(id)
      if (position !== undefined) positions.add(position)
    }
    const clientMatches = matches(trainee.name)
    const own = [...positions].filter((position) => clientMatches || nameMatches[position]).sort((a, b) => a - b)
    return own.length ? [{ trainee, programs: own.map((position) => programs[position]) }] : []
  })
}
