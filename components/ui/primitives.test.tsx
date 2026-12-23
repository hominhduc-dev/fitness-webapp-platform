import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { LocaleContext } from "@/components/providers/locale-context"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Progress } from "@/components/ui/progress"
import { getMessages } from "@/lib/i18n/messages"

afterEach(cleanup)

function OpenDialog() {
  return (
    <Dialog open>
      <DialogContent>
        <DialogTitle>Title</DialogTitle>
        <DialogDescription>Description</DialogDescription>
      </DialogContent>
    </Dialog>
  )
}

describe("Progress", () => {
  it.each([
    [40, "40"],
    [140, "100"],
    [undefined, "0"],
  ])("reports %s to assistive tech as %s", (value, expected) => {
    render(<Progress aria-label="Goal" value={value} />)
    expect(screen.getByRole("progressbar", { name: "Goal" })).toHaveAttribute("aria-valuenow", expected)
  })
})

describe("DialogContent", () => {
  it("names its close button in the active language", () => {
    render(
      <LocaleContext.Provider value={{ locale: "vi", messages: getMessages("vi"), setLocale: vi.fn() }}>
        <OpenDialog />
      </LocaleContext.Provider>,
    )
    expect(screen.getByRole("button", { name: "Đóng" })).toBeInTheDocument()
  })

  it("still renders without a locale provider", () => {
    render(<OpenDialog />)
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument()
  })
})
