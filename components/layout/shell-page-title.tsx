"use client"

import { useSearchParams } from "next/navigation"

import { isNavItemActive, type ShellNavItem } from "@/components/layout/shell-nav"
import { cn } from "@/lib/utils"

type TitleSize = "compact" | "large"

/**
 * The page's title in the app shell: the active destination's name, the role
 * badge and a one-line contextual subtitle. Uses `h1` by default; nested detail
 * pages that render their own entity `h1` pass `as="p"` so each document keeps
 * a single top-level heading.
 */
export function ShellPageTitle({
  as = "h1",
  badge,
  className,
  size = "compact",
  subtitle,
  title,
}: {
  as?: "h1" | "p"
  badge?: string
  className?: string
  size?: TitleSize
  subtitle?: string
  title: string
}) {
  const large = size === "large"
  const Heading = as

  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex min-w-0 items-center gap-2">
        <Heading
          className={cn(
            "truncate font-semibold text-foreground",
            large ? "text-2xl leading-tight tracking-[-0.02em]" : "text-base leading-tight",
          )}
        >
          {title}
        </Heading>
        {badge ? (
          <span className="shrink-0 rounded-full bg-primary-soft px-2 py-0.5 font-mono text-micro font-semibold uppercase tracking-[0.08em] text-primary">
            {badge}
          </span>
        ) : null}
      </div>
      {subtitle ? (
        <p className={cn("truncate leading-tight text-muted-foreground", large ? "mt-1 text-sm" : "mt-0.5 text-xs")}>
          {subtitle}
        </p>
      ) : null}
    </div>
  )
}

/**
 * `ShellPageTitle` for whichever nav item matches the current route. Reads
 * `?s=` (admin sections), so it has to sit inside a Suspense boundary.
 */
export function ActiveShellPageTitle({
  items,
  pathname,
  subtitle,
  ...props
}: {
  as?: "h1" | "p"
  badge?: string
  className?: string
  /** Nav destinations, plus any page reached from elsewhere that still needs a title. */
  items: Array<Pick<ShellNavItem, "exact" | "href" | "label" | "subtitle">>
  pathname: string
  size?: TitleSize
  subtitle?: string
}) {
  const section = useSearchParams().get("s")
  const activeItem = items.find((item) => isNavItemActive(pathname, item, section))
  return (
    <ShellPageTitle
      {...props}
      subtitle={activeItem?.subtitle ?? subtitle}
      title={activeItem?.label ?? "YeahBuddy"}
    />
  )
}
