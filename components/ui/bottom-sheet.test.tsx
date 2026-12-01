import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { BottomSheet } from "./bottom-sheet"

afterEach(() => {
  cleanup()
  document.body.style.overflow = ""
})

function escape() {
  fireEvent.keyDown(document, { key: "Escape" })
}

describe("BottomSheet", () => {
  it("closes on Escape", () => {
    const onClose = vi.fn()
    render(<BottomSheet onClose={onClose} ariaLabel="Sheet">body</BottomSheet>)

    escape()

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("closes on a click that lands on the overlay rather than the panel", () => {
    const onClose = vi.fn()
    const view = render(<BottomSheet onClose={onClose} ariaLabel="Sheet">body</BottomSheet>)

    fireEvent.click(view.getByRole("dialog"))
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(view.getByRole("presentation"))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("gives Escape to the sheet on top only", () => {
    const closeOuter = vi.fn()
    const closeInner = vi.fn()
    render(<BottomSheet onClose={closeOuter} ariaLabel="Outer">outer</BottomSheet>)
    const inner = render(<BottomSheet onClose={closeInner} ariaLabel="Inner">inner</BottomSheet>)

    // A sheet opened from inside another must not take the stack down with it.
    escape()
    expect(closeInner).toHaveBeenCalledTimes(1)
    expect(closeOuter).not.toHaveBeenCalled()

    inner.unmount()
    escape()
    expect(closeOuter).toHaveBeenCalledTimes(1)
    expect(closeInner).toHaveBeenCalledTimes(1)
  })

  it("keeps answering Escape after a parent re-render passes a new callback", () => {
    const onClose = vi.fn()
    function Host({ label }: { label: string }) {
      // An inline arrow, the way every call site writes it: a new function
      // identity on each render must not re-order the stack.
      return <BottomSheet onClose={() => onClose(label)} ariaLabel="Sheet">{label}</BottomSheet>
    }

    const view = render(<Host label="first" />)
    view.rerender(<Host label="second" />)
    escape()

    expect(onClose).toHaveBeenCalledExactlyOnceWith("second")
  })

  it("stands down when another layer has already handled the key", () => {
    const onClose = vi.fn()
    render(<BottomSheet onClose={onClose} ariaLabel="Sheet">body</BottomSheet>)

    const handled = new KeyboardEvent("keydown", { cancelable: true, key: "Escape" })
    handled.preventDefault()
    document.dispatchEvent(handled)

    expect(onClose).not.toHaveBeenCalled()
  })

  it("labels the panel as a modal dialog", () => {
    const view = render(<BottomSheet onClose={() => {}} labelledBy="title-id">body</BottomSheet>)
    const panel = view.getByRole("dialog")

    expect(panel).toHaveAttribute("aria-modal", "true")
    expect(panel).toHaveAttribute("aria-labelledby", "title-id")
  })
})
