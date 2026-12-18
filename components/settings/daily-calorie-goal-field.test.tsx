import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DailyCalorieGoalField } from "./daily-calorie-goal-field"

const day = vi.hoisted(() => ({ current: {} as { data?: unknown } }))

vi.mock("@/lib/queries/meals", () => ({ useNutritionDay: () => day.current }))
vi.mock("@/components/providers/locale-provider", async () => {
  const { getMessages } = await vi.importActual<typeof import("@/lib/i18n/messages")>("@/lib/i18n/messages")
  return { useLocale: () => ({ messages: getMessages("en") }) }
})

const renderField = () => render(<DailyCalorieGoalField max={10000} min={500} value="2000" onChange={vi.fn()} />)

afterEach(cleanup)

describe("DailyCalorieGoalField", () => {
  it("shows the coach's number for today read-only, and keeps the own goal in view", () => {
    day.current = { data: { dayType: "training", targets: { calories: 2500 } } }
    renderField()
    const input = screen.getByLabelText("Goal Calories Per Day")
    expect(input).toHaveValue(2500)
    expect(input).toHaveAttribute("readonly")
    expect(screen.getByText(/Your own goal \(2000 kcal\)/)).toBeInTheDocument()
  })

  it("stays editable without a coach's targets, and when they cannot be loaded", () => {
    for (const state of [{ data: { dayType: null, targets: { calories: 2000 } } }, {}]) {
      day.current = state
      renderField()
      const input = screen.getByLabelText("Goal Calories Per Day")
      expect(input).toHaveValue(2000)
      expect(input).not.toHaveAttribute("readonly")
      cleanup()
    }
  })
})
