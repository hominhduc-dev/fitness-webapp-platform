import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { getMessages } from "@/lib/i18n/messages"

import { TodayGlance } from "./today-glance"

const state = vi.hoisted(() => ({ checkIn: null as unknown, readiness: { label: "ready", score: 75 as number | null } }))

vi.mock("@/lib/queries/progress", () => ({
  useVolumeRecovery: () => ({ data: { checkIn: state.checkIn, readiness: state.readiness }, isPending: false }),
}))
vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ locale: "vi", messages: getMessages("vi") }),
}))

afterEach(cleanup)

describe("TodayGlance", () => {
  it("links each number to the page that explains it", () => {
    render(<TodayGlance nutrition={{ meals: [], targetCalories: 2200, totalCalories: 960 }} />)

    const [readiness, nutrition] = screen.getAllByRole("link")
    expect(readiness).toHaveAttribute("href", "/progress?tab=volume")
    expect(readiness).toHaveTextContent("75Tốt")
    expect(nutrition).toHaveAttribute("href", "/meals")
    expect(nutrition).toHaveTextContent("960Còn lại1.240 kcal")
  })

  it("breaks both numbers down: the check-in's answers and calories per meal", () => {
    state.checkIn = { fatigue: 2, muscles: [{ muscleSlug: "chest", soreness: 1 }, { muscleSlug: "calves", soreness: 3 }], sleepMinutes: 440, stress: 42 }
    const meal = (type: "lunch" | "snack", calories: number) => ({ calories, name: type, type })
    render(<TodayGlance nutrition={{ meals: [meal("snack", 150), meal("lunch", 650), meal("snack", 200)], targetCalories: 2200, totalCalories: 1000 }} />)

    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Giấc ngủ7h20", "Mệt mỏi2/5", "Căng thẳng42", "Đau mỏi cơ3/5",
      "Sáng—", "Trưa650", "Tối—", "Snack350",
    ])
    state.checkIn = null
  })

  it("says how far over target the day is", () => {
    render(<TodayGlance nutrition={{ meals: [], targetCalories: 2000, totalCalories: 2150 }} />)
    expect(screen.getAllByRole("link")[1]).toHaveTextContent("2.150Vượt150 kcal")
  })

  it("shows calories eaten when there is no target, and a dash without a check-in", () => {
    state.readiness = { label: "insufficient", score: null }
    render(<TodayGlance nutrition={{ meals: [], targetCalories: 0, totalCalories: 480 }} />)

    const [readiness, nutrition] = screen.getAllByRole("link")
    expect(readiness).toHaveTextContent("—Chưa có")
    expect(nutrition).toHaveTextContent("Đã nạp480 kcal")
  })
})
