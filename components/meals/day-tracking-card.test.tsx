import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { DayTracking, DayType } from "@/lib/fitness/api"
import { renderWithProviders } from "@/lib/queries/test-utils"

import { DayTrackingCard } from "./day-tracking-card"

const api = vi.hoisted(() => ({ save: vi.fn() }))

vi.mock("@/lib/fitness/api", () => ({ saveDayTracking: api.save }))
vi.mock("@/lib/queries/token", () => ({ requireAccessToken: async () => "token" }))
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ profile: { id: "user-1" } }) }))
vi.mock("@/components/providers/locale-provider", async () => {
  const { getMessages } = await vi.importActual<typeof import("@/lib/i18n/messages")>("@/lib/i18n/messages")
  return { useLocale: () => ({ locale: "vi", messages: getMessages("vi"), setLocale: vi.fn() }) }
})

const DAY = "2027-01-05"
const nothing: DayTracking = { cardio: null, steps: null, stepsSource: null }

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { disconnect() {} observe() {} unobserve() {} })
  api.save.mockReset()
  api.save.mockResolvedValue({ dayType: "rest", targets: {}, tracking: nothing })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show(tracking: Partial<DayTracking> = {}, options: { dayType?: DayType | null; isFuture?: boolean } = {}) {
  const { dayType = "training", isFuture = false } = options
  const user = userEvent.setup()
  const view = renderWithProviders(
    <DayTrackingCard dateKey={DAY} dayType={dayType} isFuture={isFuture} tracking={{ ...nothing, ...tracking }} />,
  )
  return { ...view, open: () => user.click(screen.getByRole("button", { name: /^Nhập số bước và cardio/ })), user }
}
const field = (name: string) => screen.getByRole("textbox", { name })
const submit = () => screen.getByRole("button", { name: "Lưu thay đổi" })

describe("day type", () => {
  it("saves the other type, and does nothing for the one already chosen", async () => {
    const { user } = show()
    expect(screen.getByRole("radio", { name: "Ngày tập" }).getAttribute("aria-checked")).toBe("true")
    await user.click(screen.getByRole("radio", { name: "Ngày tập" }))
    expect(api.save).not.toHaveBeenCalled()
    await user.click(screen.getByRole("radio", { name: "Ngày nghỉ" }))
    await waitFor(() => expect(api.save).toHaveBeenCalledWith("token", DAY, { dayType: "rest" }))
  })

  it("goes back to the saved type and says why when saving fails", async () => {
    api.save.mockRejectedValue(new Error("Mất kết nối."))
    const { user } = show()
    await user.click(screen.getByRole("radio", { name: "Ngày nghỉ" }))
    expect((await screen.findByRole("alert")).textContent).toBe("Mất kết nối.")
    expect(screen.getByRole("radio", { name: "Ngày tập" }).getAttribute("aria-checked")).toBe("true")
  })

  it("is left out when every day has the same goal", () => {
    show({}, { dayType: null })
    expect(screen.queryByRole("radiogroup")).toBeNull()
    expect(screen.getByRole("button", { name: /^Nhập số bước và cardio/ })).toBeTruthy()
  })

  it("is all there is for a day to come", () => {
    show({}, { isFuture: true })
    expect(screen.getByRole("radiogroup")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Nhập số bước và cardio/ })).toBeNull()
    cleanup()
    expect(show({}, { dayType: null, isFuture: true }).container.textContent).toBe("")
  })
})

describe("steps and cardio", () => {
  it("saves both together and closes", async () => {
    const { open, user } = show()
    await open()
    await user.type(field("Số bước"), "8000")
    await user.type(field("Cardio (phút)"), "30")
    await user.click(screen.getByRole("radio", { name: "Vừa" }))
    await user.click(submit())
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(api.save).toHaveBeenCalledWith("token", DAY, { cardio: { intensity: "moderate", minutes: 30 }, steps: 8000 })
  })

  it("shows the watch's steps but never saves them as typed", async () => {
    const { open, user } = show({ steps: 9100, stepsSource: "watch" })
    expect(screen.getByRole("button", { name: /9.100.*đồng hồ/ })).toBeTruthy()
    await open()
    expect((field("Số bước") as HTMLInputElement).value).toBe("")
    await user.type(field("Cardio (phút)"), "20")
    await user.click(submit())
    await waitFor(() => expect(api.save).toHaveBeenCalledWith("token", DAY, { cardio: { intensity: null, minutes: 20 } }))
  })

  it("clears what is emptied and keeps the rest", async () => {
    const { open, user } = show({ cardio: { intensity: "low", minutes: 20 }, steps: 8000, stepsSource: "manual" })
    await open()
    await user.clear(field("Cardio (phút)"))
    await user.click(submit())
    await waitFor(() => expect(api.save).toHaveBeenCalledWith("token", DAY, { cardio: null }))
  })

  it("sends nothing when nothing changed", async () => {
    const { open, user } = show({ steps: 0, stepsSource: "manual" })
    await open()
    expect((field("Số bước") as HTMLInputElement).value).toBe("0")
    await user.click(submit())
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(api.save).not.toHaveBeenCalled()
  })

  it.each([["Số bước", "12.5"], ["Số bước", "100001"], ["Số bước", "abc"], ["Cardio (phút)", "0"], ["Cardio (phút)", "601"]])(
    "does not accept %s = %s",
    async (name, text) => {
      const { open, user } = show()
      await open()
      await user.type(field(name), text)
      expect(field(name).getAttribute("aria-invalid")).toBe("true")
      expect((submit() as HTMLButtonElement).disabled).toBe(true)
    },
  )

  it("stays open with the reason when saving fails", async () => {
    api.save.mockRejectedValue(new Error("Mất kết nối."))
    const { open, user } = show()
    await open()
    await user.type(field("Số bước"), "8000")
    await user.click(submit())
    expect((await screen.findByRole("alert")).textContent).toBe("Mất kết nối.")
    expect((field("Số bước") as HTMLInputElement).value).toBe("8000")
  })
})
