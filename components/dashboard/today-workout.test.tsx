import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { getMessages } from "@/lib/i18n/messages"
import type { TrainingRecommendation } from "@/lib/fitness/types"
import type { Workout } from "@/lib/types"

import { TodayWorkout } from "./today-workout"

const state = vi.hoisted(() => ({ recommendation: undefined as unknown }))

vi.mock("@/lib/queries/progress", () => ({
  useTrainingRecommendation: () => ({ data: state.recommendation, isPending: false }),
}))
vi.mock("@/lib/workout/use-active-workout-sessions", () => ({
  useActiveWorkoutSessionList: () => ({ sessions: [] }),
}))
vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ messages: getMessages("vi") }),
}))

function exercise(id: string, name: string, sets = 3) {
  return {
    exercise: { id: `e-${id}`, muscleGroup: "chest", name },
    id,
    sets: Array.from({ length: sets }, (_, index) => ({ completed: false, id: `${id}-${index}`, setNumber: index + 1, targetReps: 10, targetRepsMin: 8 })),
    variation: { displayName: name, id: `v-${id}`, isDefault: true, name: "Default" },
  }
}

const workout = {
  exercises: [exercise("we-bench", "Bench Press"), exercise("we-fly", "Cable Fly")],
  id: "workout-1",
  name: "Upper A",
} as unknown as Workout

const recommendation: TrainingRecommendation = {
  day: { action: "proceed", focusMuscles: [], reasons: [], setAdjustmentPct: 0 },
  intensity: { phase: "accumulation", targetRir: 2 },
  muscles: [{ action: "decrease", currentSets: 18, muscleSlug: "chest", recommendedSets: 15.5 }],
  workout: {
    exercises: [{
      action: "maintain", engineAction: "add_load", heldBy: "muscle", muscleAction: "decrease", muscleSlug: "chest",
      name: "Bench Press", reasons: ["top_of_range_reached", "muscle_decrease"], setDelta: -1,
      sets: [{ previousReps: 10, previousWeight: 80, reps: 10, setNumber: 1, weight: 80 }],
      workoutExerciseId: "we-bench",
    }],
    id: "workout-1",
    isCompleted: false,
    name: "Upper A",
  },
}

afterEach(cleanup)

describe("TodayWorkout", () => {
  it("opens the displayed workout preview beside the start link", () => {
    const copy = getMessages("vi")
    render(<TodayWorkout workout={workout} />)

    expect(screen.getByRole("link", { name: copy.dashboard.startWorkout })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: `${copy.schedule.previewWorkout}: ${workout.name}` }))

    const preview = screen.getByRole("dialog", { name: workout.name })
    expect(within(preview).getByText("Cable Fly")).toBeInTheDocument()
  })

  it("names and draws the muscles the session trains, most sets first", () => {
    const legs = { ...workout, exercises: [
      { ...exercise("a", "Calf Raise", 2), exercise: { id: "a", muscleGroup: "calves", name: "Calf Raise" } },
      { ...exercise("b", "Leg Curl", 4), exercise: { id: "b", muscleGroup: "hamstrings", name: "Leg Curl" } },
    ] } as unknown as Workout
    const { container } = render(<TodayWorkout workout={legs} />)

    expect(screen.getByText("Đùi sau, bắp chân")).toBeInTheDocument()
    expect(container.querySelector('[data-muscle="hamstring"]')).toHaveAttribute("fill", "var(--primary-foreground)")
  })

  it("leaves the figure out when no muscle is known", () => {
    const cardio = { ...workout, exercises: [{ ...exercise("c", "Run"), exercise: { id: "c", muscleGroup: "Cardio", name: "Run" } }] } as unknown as Workout
    const { container } = render(<TodayWorkout workout={cardio} />)
    expect(container.querySelector("[data-muscle]")).toBeNull()
  })

  it("links to the displayed workout's program when available", () => {
    const { rerender } = render(<TodayWorkout workout={{ ...workout, programId: "program-1" }} />)
    fireEvent.click(screen.getByRole("button", { name: /Upper A/ }))
    const viewPlan = () => screen.getByRole("link", { name: getMessages("vi").dashboard.viewPlan })

    expect(viewPlan()).toHaveAttribute("href", "/workout/programs/program-1")

    rerender(<TodayWorkout workout={workout} />)
    expect(viewPlan()).toHaveAttribute("href", "/workout")
  })

  it("shows the coach's plan with today's adjustments folded in", () => {
    state.recommendation = recommendation
    render(<TodayWorkout workout={workout} />)

    // Training as planned is the default, so the card does not announce it.
    expect(screen.queryByText("Tập theo kế hoạch")).not.toBeInTheDocument()
    // The phase and target effort belong to this session, so it does show those.
    expect(screen.getByText("Tích lũy · RIR 2")).toBeInTheDocument()
    // Bench carries the reconciled target, set change and why.
    expect(screen.getByText("80×10")).toBeInTheDocument()
    expect(screen.getByText("-1 set")).toBeInTheDocument()
    expect(screen.getByText("Giữ nguyên · theo volume ngực")).toBeInTheDocument()
    // An exercise without an adjustment keeps the programmed sets × reps.
    expect(screen.getByText("3×8-10")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /Upper A/ }))
    const preview = within(screen.getByRole("dialog", { name: workout.name }))
    expect(preview.getByText("Tập theo kế hoạch")).toBeInTheDocument()
    expect(preview.getByText("Tích lũy · RIR 2")).toBeInTheDocument()
    expect(preview.getByText("Giữ nguyên · theo volume ngực · -1 set")).toBeInTheDocument()
    expect(preview.getByRole("cell", { name: "80" })).toBeInTheDocument()
    expect(preview.getByRole("cell", { name: "10" })).toBeInTheDocument()
  })

  it("puts the day's advice on the card when it changes the session", () => {
    state.recommendation = { ...recommendation, day: { ...recommendation.day, action: "light_session" } }
    render(<TodayWorkout workout={workout} />)

    expect(screen.getByText(getMessages("vi").trainingRecommendation.day.light_session)).toBeInTheDocument()
  })

  it("offers a review instead of a start once today is done", () => {
    const copy = getMessages("vi")
    render(<TodayWorkout workout={workout} completed />)

    expect(screen.getByRole("link", { name: copy.schedule.review })).toHaveAttribute("href", "/schedule")
    expect(screen.queryByRole("link", { name: copy.dashboard.startWorkout })).not.toBeInTheDocument()
  })

  it("keeps the programmed plan when the recommendation is for another workout", () => {
    state.recommendation = { ...recommendation, workout: { ...recommendation.workout!, id: "other" } }
    render(<TodayWorkout workout={workout} />)

    expect(screen.queryByText("80×10")).not.toBeInTheDocument()
    expect(screen.queryByText("Tích lũy · RIR 2")).not.toBeInTheDocument()
    expect(screen.getAllByText("3×8-10")).toHaveLength(2)
  })
})
