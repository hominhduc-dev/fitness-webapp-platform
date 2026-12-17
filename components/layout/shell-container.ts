/**
 * Shared horizontal container tiers for pages inside `app/(shell)`.
 * Both `ShellHeader` (desktop title) and page wrappers read from here so every
 * page's heading aligns flush with the left edge of its content cards.
 */
export const SHELL_CONTAINER = {
  /** Focused single-column settings & profile forms. */
  narrow: "mx-auto w-full max-w-3xl px-4 md:px-6",
  /** Standard trainee feature screens (workouts, meals, progress, weight). */
  compact: "mx-auto w-full max-w-5xl px-4 md:px-6",
  /** Default multi-column workspaces (coach home/programs/stats/exercises, admin console, exercise library). */
  default: "mx-auto w-full max-w-7xl px-4 md:px-6",
  /** Split-pane or dense overview screens (coach trainee hub, trainee dashboard). */
  wide: "mx-auto w-full max-w-[1500px] px-3 md:px-6",
} as const

export type ShellContainerSize = keyof typeof SHELL_CONTAINER

/** Matches a route pathname to the container width owned by that page. */
export function resolveShellContainerSize(pathname: string): ShellContainerSize {
  if (pathname === "/profile" || pathname.startsWith("/profile/")) {
    return "narrow"
  }
  if (
    pathname === "/workout"
    || pathname.startsWith("/workout/")
    || pathname === "/meals"
    || pathname.startsWith("/meals/")
    || pathname === "/progress"
    || pathname.startsWith("/progress/")
    || pathname === "/trackweight"
    || pathname.startsWith("/trackweight/")
    || pathname === "/coach/find"
    || pathname.startsWith("/coach/find/")
  ) {
    return "compact"
  }
  if (
    pathname === "/dashboard"
    || pathname === "/coach/trainees"
    || pathname.startsWith("/coach/trainees/")
  ) {
    return "wide"
  }
  return "default"
}

export function getShellHeaderContainerClass(pathname: string): string {
  return SHELL_CONTAINER[resolveShellContainerSize(pathname)]
}
