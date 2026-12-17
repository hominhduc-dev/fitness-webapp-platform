"use client"

import { useEffect } from "react"

import { isStandaloneWebApp } from "@/lib/pwa/push-support"

const ZOOM_KEYS = new Set(["+", "=", "-", "_", "0"])
const INTERACTIVE_TAP_SELECTOR =
  'button, a[href], input, select, textarea, label, summary, [role="button"], [role="link"], [contenteditable="true"]'
const DOUBLE_TAP_WINDOW_MS = 300

function isStandaloneMode() {
  if (typeof window === "undefined") return false
  return isStandaloneWebApp() || window.matchMedia("(display-mode: fullscreen)").matches
}

function syncStandaloneViewport(enabled: boolean) {
  const root = document.documentElement
  if (enabled) {
    root.dataset.pwa = "standalone"
  } else {
    delete root.dataset.pwa
  }

  const viewportMeta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (!viewportMeta) return

  const baseContent = viewportMeta.dataset.baseContent ?? viewportMeta.getAttribute("content") ?? ""
  if (!viewportMeta.dataset.baseContent) {
    viewportMeta.dataset.baseContent = baseContent
  }

  if (!enabled) {
    viewportMeta.setAttribute("content", baseContent)
    return
  }

  const parts = baseContent
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^(maximum-scale|user-scalable)\s*=/i.test(part))
  parts.push("maximum-scale=1", "user-scalable=no")
  viewportMeta.setAttribute("content", parts.join(", "))
}

/**
 * Disables pinch-zoom, double-tap zoom, and shortcut zoom exclusively when
 * running as an installed standalone PWA. Regular browser tabs keep zoom enabled.
 */
export function PwaZoomLock() {
  useEffect(() => {
    if (typeof window === "undefined") return

    let activeCleanup: (() => void) | null = null

    const attachLock = () => {
      syncStandaloneViewport(true)

      let lastTouchEndAt = 0

      const preventGesture = (event: Event) => {
        event.preventDefault()
      }

      const handleTouchStart = (event: TouchEvent) => {
        if (event.touches.length > 1) {
          event.preventDefault()
        }
      }

      const handleTouchMove = (event: TouchEvent) => {
        const scaledEvent = event as TouchEvent & { scale?: number }
        if (event.touches.length > 1 || (typeof scaledEvent.scale === "number" && scaledEvent.scale !== 1)) {
          event.preventDefault()
        }
      }

      const handleTouchEnd = (event: TouchEvent) => {
        if (event.touches.length > 0) return

        const now = Date.now()
        const withinDoubleTapWindow = now - lastTouchEndAt > 0 && now - lastTouchEndAt <= DOUBLE_TAP_WINDOW_MS
        lastTouchEndAt = now

        if (!withinDoubleTapWindow) return

        const target = event.target instanceof Element ? event.target : null
        // Interactive controls already opt out of double-tap zoom via CSS
        // `touch-action: manipulation`; skipping preventDefault preserves rapid
        // double taps on steppers and buttons.
        if (target?.closest(INTERACTIVE_TAP_SELECTOR)) return

        event.preventDefault()
      }

      const handleWheel = (event: WheelEvent) => {
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault()
        }
      }

      const handleKeyDown = (event: KeyboardEvent) => {
        if ((event.ctrlKey || event.metaKey) && ZOOM_KEYS.has(event.key)) {
          event.preventDefault()
        }
      }

      document.addEventListener("gesturestart", preventGesture, { passive: false })
      document.addEventListener("gesturechange", preventGesture, { passive: false })
      document.addEventListener("gestureend", preventGesture, { passive: false })
      document.addEventListener("touchstart", handleTouchStart, { passive: false })
      document.addEventListener("touchmove", handleTouchMove, { passive: false })
      document.addEventListener("touchend", handleTouchEnd, { passive: false })
      window.addEventListener("wheel", handleWheel, { passive: false })
      window.addEventListener("keydown", handleKeyDown)

      activeCleanup = () => {
        document.removeEventListener("gesturestart", preventGesture)
        document.removeEventListener("gesturechange", preventGesture)
        document.removeEventListener("gestureend", preventGesture)
        document.removeEventListener("touchstart", handleTouchStart)
        document.removeEventListener("touchmove", handleTouchMove)
        document.removeEventListener("touchend", handleTouchEnd)
        window.removeEventListener("wheel", handleWheel)
        window.removeEventListener("keydown", handleKeyDown)
        syncStandaloneViewport(false)
      }
    }

    const syncMode = () => {
      const standalone = isStandaloneMode()
      if (standalone && !activeCleanup) {
        attachLock()
      } else if (!standalone && activeCleanup) {
        activeCleanup()
        activeCleanup = null
      }
    }

    syncMode()

    const mediaQuery = window.matchMedia("(display-mode: standalone)")
    mediaQuery.addEventListener?.("change", syncMode)

    return () => {
      mediaQuery.removeEventListener?.("change", syncMode)
      activeCleanup?.()
      activeCleanup = null
    }
  }, [])

  return null
}
