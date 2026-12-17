"use client"

import { useQueryClient } from "@tanstack/react-query"
import { RefreshCw } from "lucide-react"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"

const THRESHOLD = 72 // px pulled (after resistance) needed to trigger a refresh
const MAX_PULL = 120 // px — visual cap so the spinner never flies off
const RESISTANCE = 0.5 // finger travel → visual travel (rubber-band feel)
const WORKOUT_START_PATTERN = /^\/workout\/[^/]+\/start(\/|$)/

interface PullToRefreshProps {
  children: ReactNode
  /**
   * Custom refresh handler. By default revalidates active client queries.
   */
  onRefresh?: () => Promise<void> | void
  className?: string
}

/**
 * Touch-only pull-to-refresh. iOS standalone PWAs lose Safari's native
 * pull-to-refresh, so we rebuild it. Only arms when the active scroll
 * container is already at the top; skips focused screens (`/chat` and live
 * workout logging) so scroll gestures inside them are never hijacked.
 */
export function PullToRefresh({ children, onRefresh, className }: PullToRefreshProps) {
  const queryClient = useQueryClient()
  const pathname = usePathname()
  const disabled = pathname === "/chat" || Boolean(pathname && WORKOUT_START_PATTERN.test(pathname))

  const [busy, setBusy] = useState(false)
  const [pull, setPull] = useState(0)
  const [dragging, setDragging] = useState(false)

  const refreshing = busy
  const refreshingRef = useRef(false)

  const wrapRef = useRef<HTMLDivElement>(null)
  const startY = useRef<number | null>(null)
  const pullRef = useRef(0)
  const crossedThresholdRef = useRef(false)

  useEffect(() => {
    const el = wrapRef.current
    if (!el || disabled) return

    // Returns true if the node (or any ancestor up to body) is position:fixed.
    // Used to skip PTR arming when the touch lands inside a modal overlay.
    const isInsideFixedOverlay = (node: EventTarget | null): boolean => {
      let cur = node as HTMLElement | null
      while (cur && cur.nodeType === 1 && cur !== document.body) {
        if (getComputedStyle(cur).position === "fixed") return true
        cur = cur.parentElement
      }
      return false
    }

    // Scroll offset of the nearest scrollable ancestor (handles both
    // document-scroll and an inner `overflow-auto` container).
    const scrollTopOf = (node: EventTarget | null): number => {
      let cur = node as HTMLElement | null
      while (cur && cur.nodeType === 1 && cur !== document.body) {
        const oy = getComputedStyle(cur).overflowY
        if ((oy === "auto" || oy === "scroll") && cur.scrollHeight > cur.clientHeight + 1) {
          return cur.scrollTop
        }
        cur = cur.parentElement
      }
      return window.scrollY || document.documentElement.scrollTop || 0
    }

    const run = async () => {
      refreshingRef.current = true
      setBusy(true)
      try {
        if (onRefresh) {
          await onRefresh()
        } else {
          await queryClient.invalidateQueries()
        }
      } finally {
        refreshingRef.current = false
        pullRef.current = 0
        crossedThresholdRef.current = false
        setBusy(false)
        setPull(0)
      }
    }

    const onStart = (e: TouchEvent) => {
      if (refreshingRef.current || e.touches.length !== 1) return
      if (isInsideFixedOverlay(e.target)) return
      crossedThresholdRef.current = false
      startY.current = scrollTopOf(e.target) <= 0 ? e.touches[0].clientY : null
    }

    const onMove = (e: TouchEvent) => {
      if (startY.current === null || refreshingRef.current) return
      const dy = e.touches[0].clientY - startY.current
      if (dy <= 0) {
        if (pullRef.current !== 0) {
          pullRef.current = 0
          crossedThresholdRef.current = false
          setPull(0)
          setDragging(false)
        }
        return
      }
      const dist = Math.min(MAX_PULL, dy * RESISTANCE)
      if (dist >= THRESHOLD && !crossedThresholdRef.current) {
        crossedThresholdRef.current = true
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(10)
        }
      } else if (dist < THRESHOLD) {
        crossedThresholdRef.current = false
      }
      pullRef.current = dist
      setPull(dist)
      setDragging(true)
      if (dist > 4 && e.cancelable) e.preventDefault() // suppress native bounce
    }

    const onEnd = () => {
      if (startY.current === null) return
      const triggered = pullRef.current >= THRESHOLD
      startY.current = null
      crossedThresholdRef.current = false
      setDragging(false)
      if (triggered) {
        pullRef.current = THRESHOLD
        setPull(THRESHOLD)
        void run()
      } else {
        pullRef.current = 0
        setPull(0)
      }
    }

    el.addEventListener("touchstart", onStart, { passive: true })
    el.addEventListener("touchmove", onMove, { passive: false })
    el.addEventListener("touchend", onEnd, { passive: true })
    el.addEventListener("touchcancel", onEnd, { passive: true })
    return () => {
      el.removeEventListener("touchstart", onStart)
      el.removeEventListener("touchmove", onMove)
      el.removeEventListener("touchend", onEnd)
      el.removeEventListener("touchcancel", onEnd)
    }
  }, [disabled, onRefresh, queryClient])

  const visualPull = refreshing ? THRESHOLD : pull
  const progress = Math.min(1, visualPull / THRESHOLD)
  const armed = refreshing || pull >= THRESHOLD

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      {!disabled ? (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center motion-reduce:transition-none"
          style={{
            top: "env(safe-area-inset-top)",
            transform: `translateY(${visualPull - 44}px)`,
            opacity: visualPull > 4 ? 1 : 0,
            transition: dragging ? "none" : "transform .25s ease, opacity .2s ease",
          }}
        >
          <div
            className={cn(
              "mt-2 flex size-10 items-center justify-center rounded-full border shadow-md transition-all duration-150 motion-reduce:transition-none",
              armed
                ? "scale-105 border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-primary",
            )}
          >
            <RefreshCw
              className={cn("size-4", refreshing && "motion-safe:animate-spin")}
              style={{
                transform: refreshing ? undefined : `rotate(${progress * 270}deg)`,
                opacity: armed ? 1 : 0.55 + progress * 0.45,
              }}
            />
          </div>
        </div>
      ) : null}

      {children}
    </div>
  )
}
