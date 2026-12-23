import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

const RADIUS = 42
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/**
 * A round gauge in the current text colour, with optional content in the
 * middle. The ring itself is decorative: show the figure as text next to it or
 * inside it.
 */
export function ProgressRing({
  children,
  className,
  strokeWidth = 8,
  value,
}: {
  children?: ReactNode
  /** Size and colour, e.g. `size-11 text-primary`. */
  className?: string
  strokeWidth?: number
  /** 0–1; values outside are clamped. */
  value: number
}) {
  const share = Math.min(1, Math.max(0, value))

  return (
    <div className={cn("relative size-11 shrink-0 text-primary", className)}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth={strokeWidth} />
        {/* A round cap would still draw a dot at zero. */}
        {share > 0 ? (
          <circle
            cx="50"
            cy="50"
            r={RADIUS}
            fill="none"
            stroke="currentColor"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - share)}
            strokeLinecap="round"
            strokeWidth={strokeWidth}
          />
        ) : null}
      </svg>
      {children ? <div className="absolute inset-0 flex items-center justify-center">{children}</div> : null}
    </div>
  )
}
