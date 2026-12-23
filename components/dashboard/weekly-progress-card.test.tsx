import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { getMessages } from "@/lib/i18n/messages"

import { WeeklyProgressCard } from "./weekly-progress-card"

// Seven days ending today, oldest first, as the API sends them.
const weeklyVolume = [900, 800, 700, 5000, 0, 3100, 0].map((volume) => ({ day: "", volume }))

vi.mock("@/lib/queries/progress", () => ({ useProgressAnalytics: () => ({ data: { weeklyVolume }, isPending: false }) }))
vi.mock("@/components/providers/locale-provider", () => ({ useLocale: () => ({ locale: "vi", messages: getMessages("vi") }) }))

afterEach(cleanup)

const props = { activeDays: 2, completedWorkouts: 2, nextWorkout: { name: "Pull A", when: "Ngày mai" }, scheduledWorkouts: 4, unit: "kg" } as const

describe("WeeklyProgressCard", () => {
  it("counts only this calendar week, Monday first", () => {
    // A Thursday: the three oldest days belong to last week.
    render(<WeeklyProgressCard {...props} today={new Date(2026, 11, 24)} />)

    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "T25.000 kg", "T30 kg", "T43.100 kg", "T50 kg", "T60 kg", "T70 kg", "CN0 kg",
    ])
    expect(screen.getByText("8.100 kg")).toBeInTheDocument()
    expect(screen.getByText("2/4")).toBeInTheDocument()
    expect(screen.getByText("Pull A")).toBeInTheDocument()
  })

  it("covers all seven days on a Sunday, in the trainee's unit", () => {
    render(<WeeklyProgressCard {...props} today={new Date(2026, 11, 27)} unit="lbs" />)
    expect(screen.getByText("23.149 lbs")).toBeInTheDocument()
  })
})
