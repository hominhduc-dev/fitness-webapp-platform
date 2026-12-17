import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"

import { PwaZoomLock } from "./pwa-zoom-lock"

function mockDisplayMode(standalone: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: standalone && query.includes("standalone"),
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    })),
    writable: true,
  })
}

function createViewportMeta(content = "width=device-width, initial-scale=1, viewport-fit=cover") {
  const meta = document.createElement("meta")
  meta.name = "viewport"
  meta.content = content
  document.head.appendChild(meta)
  return meta
}

describe("PwaZoomLock", () => {
  beforeEach(() => {
    document.head.innerHTML = ""
    delete document.documentElement.dataset.pwa
    Object.defineProperty(navigator, "standalone", { configurable: true, value: undefined })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it("leaves zoom enabled in regular browser tabs", () => {
    mockDisplayMode(false)
    const meta = createViewportMeta()

    render(<PwaZoomLock />)

    expect(document.documentElement.dataset.pwa).toBeUndefined()
    expect(meta.getAttribute("content")).toBe("width=device-width, initial-scale=1, viewport-fit=cover")

    const wheelEvent = new WheelEvent("wheel", { cancelable: true, ctrlKey: true })
    window.dispatchEvent(wheelEvent)
    expect(wheelEvent.defaultPrevented).toBe(false)

    const keyEvent = new KeyboardEvent("keydown", { cancelable: true, ctrlKey: true, key: "+" })
    window.dispatchEvent(keyEvent)
    expect(keyEvent.defaultPrevented).toBe(false)
  })

  it("locks viewport and blocks pinch, wheel, and keyboard zoom in standalone PWA mode", () => {
    mockDisplayMode(true)
    const meta = createViewportMeta()

    const { unmount } = render(<PwaZoomLock />)

    expect(document.documentElement.dataset.pwa).toBe("standalone")
    expect(meta.getAttribute("content")).toBe(
      "width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no",
    )

    // iOS Safari gesture pinch
    const gestureEvent = new Event("gesturestart", { cancelable: true })
    document.dispatchEvent(gestureEvent)
    expect(gestureEvent.defaultPrevented).toBe(true)

    // Multi-touch touchstart/touchmove blocked; single-touch allowed
    const twoFingerStart = new Event("touchstart", { cancelable: true })
    Object.defineProperty(twoFingerStart, "touches", { value: [{}, {}] })
    document.dispatchEvent(twoFingerStart)
    expect(twoFingerStart.defaultPrevented).toBe(true)

    const oneFingerMove = new Event("touchmove", { cancelable: true })
    Object.defineProperty(oneFingerMove, "touches", { value: [{}] })
    document.dispatchEvent(oneFingerMove)
    expect(oneFingerMove.defaultPrevented).toBe(false)

    const twoFingerMove = new Event("touchmove", { cancelable: true })
    Object.defineProperty(twoFingerMove, "touches", { value: [{}, {}] })
    document.dispatchEvent(twoFingerMove)
    expect(twoFingerMove.defaultPrevented).toBe(true)

    // Desktop trackpad pinch (ctrl+wheel) blocked; normal scroll wheel allowed
    const pinchWheel = new WheelEvent("wheel", { cancelable: true, ctrlKey: true })
    window.dispatchEvent(pinchWheel)
    expect(pinchWheel.defaultPrevented).toBe(true)

    const scrollWheel = new WheelEvent("wheel", { cancelable: true, ctrlKey: false })
    window.dispatchEvent(scrollWheel)
    expect(scrollWheel.defaultPrevented).toBe(false)

    // Keyboard zoom shortcuts blocked
    const zoomInKey = new KeyboardEvent("keydown", { cancelable: true, ctrlKey: true, key: "+" })
    window.dispatchEvent(zoomInKey)
    expect(zoomInKey.defaultPrevented).toBe(true)

    const zoomOutKey = new KeyboardEvent("keydown", { cancelable: true, key: "-", metaKey: true })
    window.dispatchEvent(zoomOutKey)
    expect(zoomOutKey.defaultPrevented).toBe(true)

    // Unmounting restores viewport meta and dataset cleanly
    unmount()
    expect(document.documentElement.dataset.pwa).toBeUndefined()
    expect(meta.getAttribute("content")).toBe("width=device-width, initial-scale=1, viewport-fit=cover")
  })

  it("blocks double-tap zoom on plain content but preserves rapid double-taps on buttons", () => {
    mockDisplayMode(true)
    createViewportMeta()

    const nowSpy = vi.spyOn(Date, "now")
    const { container } = render(
      <div>
        <PwaZoomLock />
        <p id="plain">Plain text</p>
        <button type="button">Add set</button>
      </div>,
    )

    const plain = container.querySelector("#plain") as HTMLElement
    const button = container.querySelector("button") as HTMLButtonElement

    // Double-tap on plain text -> blocked
    nowSpy.mockReturnValue(1000)
    const tap1 = new Event("touchend", { bubbles: true, cancelable: true })
    Object.defineProperty(tap1, "touches", { value: [] })
    plain.dispatchEvent(tap1)
    expect(tap1.defaultPrevented).toBe(false)

    nowSpy.mockReturnValue(1150)
    const tap2 = new Event("touchend", { bubbles: true, cancelable: true })
    Object.defineProperty(tap2, "touches", { value: [] })
    plain.dispatchEvent(tap2)
    expect(tap2.defaultPrevented).toBe(true)

    // Rapid double-tap on interactive button -> NOT prevented
    nowSpy.mockReturnValue(2000)
    const btnTap1 = new Event("touchend", { bubbles: true, cancelable: true })
    Object.defineProperty(btnTap1, "touches", { value: [] })
    button.dispatchEvent(btnTap1)
    expect(btnTap1.defaultPrevented).toBe(false)

    nowSpy.mockReturnValue(2120)
    const btnTap2 = new Event("touchend", { bubbles: true, cancelable: true })
    Object.defineProperty(btnTap2, "touches", { value: [] })
    button.dispatchEvent(btnTap2)
    expect(btnTap2.defaultPrevented).toBe(false)
  })
})
