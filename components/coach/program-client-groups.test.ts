import { expect, it } from "vitest"
import type { CoachProgram, CoachTrainee } from "@/lib/fitness/types"
import { groupProgramsByClient } from "./program-client-groups"

const program = (id: string, ...clients: string[]) => ({ id, name: `Plan ${id}`, assignedTrainees: clients.map((client) => ({ id: client })) }) as CoachProgram
const client = (id: string, ...assignedProgramIds: string[]) => ({ id, name: id, assignedProgramIds }) as CoachTrainee
const programs = [program("c", "An"), program("a"), program("b", "An", "Max")]
const ids = (trainees: CoachTrainee[], query = "") =>
  groupProgramsByClient(programs, trainees, (value) => value.includes(query)).map((group) => [group.trainee.id, ...group.programs.map((item) => item.id)])

it("joins both assignment sources once each, in the given program order", () => {
  expect(ids([client("An", "b", "a", "gone"), client("Max")])).toEqual([["An", "c", "a", "b"], ["Max", "b"]])
})

it("hides clients without a program", () => {
  expect(ids([client("Eve"), client("Max")])).toEqual([["Max", "b"]])
})

it("matches the client's name or individual program names", () => {
  const clients = [client("An"), client("Max")]
  expect(ids(clients, "An")).toEqual([["An", "c", "b"]])
  expect(ids(clients, "Plan b")).toEqual([["An", "b"], ["Max", "b"]])
})
