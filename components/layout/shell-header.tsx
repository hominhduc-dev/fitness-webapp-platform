"use client"

import Link from "next/link"
import { Dumbbell, LogOut, Menu, Plus, Scale, Settings, Sparkles, User, Utensils, X } from "lucide-react"
import dynamic from "next/dynamic"
import { Fragment, Suspense, useEffect, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import type { AppRole } from "@/lib/auth/types"
import { BrandLogo } from "@/components/ui/brand-logo"
import { GlassSegmented } from "@/components/ui/glass-segmented"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { LanguageToggle } from "@/components/layout/language-toggle"
import { SyncStatusBadge } from "@/components/offline/sync-status-badge"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { NotificationBell } from "@/components/layout/notification-bell"
import { getShellHeaderContainerClass } from "@/components/layout/shell-container"
import { ActiveShellPageTitle, ShellPageTitle } from "@/components/layout/shell-page-title"
import { useAuth } from "@/components/providers/auth-provider"
import { useLocale } from "@/components/providers/locale-provider"
import {
  getAdminNavItems,
  getAdminNavSections,
  getCoachNavItems,
  getTraineeNavItems,
  isNavItemActive,
  type ShellNavItem,
} from "@/components/layout/shell-nav"
import { cn } from "@/lib/utils"
import { useExercises } from "@/lib/queries/exercises"

const loadExerciseModal = () =>
  import("@/components/exercises/add-exercise-modal").then((module) => module.AddExerciseModal)
const loadFoodDatabase = () =>
  import("@/components/meals/meals-client").then((module) => module.MealsClient)
const AddExerciseModal = dynamic(loadExerciseModal)
const FoodDatabase = dynamic(loadFoodDatabase)

function ExerciseSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { messages } = useLocale()
  const exercises = useExercises()

  if (!open) return null

  return (
    <AddExerciseModal
      exercises={exercises.data ?? []}
      existingVariationIds={[]}
      loading={exercises.isPending}
      error={exercises.isError ? messages.shell.exerciseSearchError : undefined}
      mobileSheet
      onClose={onClose}
      title={messages.shell.exerciseSearch}
    />
  )
}

const ROLE_BADGE: Partial<Record<AppRole, string>> = {
  admin: "Admin",
  coach: "Coach",
}

/* ------------------------------------------------------------------ */
/* NavItems — needs useSearchParams so must stay in its own component  */
/* ------------------------------------------------------------------ */
function NavItems({
  items,
  onSelect,
}: {
  items: ShellNavItem[]
  onSelect: () => void
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const currentSection = searchParams.get("s")

  function isActive(item: ShellNavItem): boolean {
    return isNavItemActive(pathname, item, currentSection)
  }

  return (
    <>
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={isActive(item) ? "page" : undefined}
          prefetch
          onClick={onSelect}
          className={cn(
            "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors",
            item.href.startsWith("/admin") && "min-h-11 gap-2 rounded-xl border border-border px-2",
            isActive(item)
              ? "bg-muted font-medium text-foreground"
              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
          )}
        >
          <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>{item.label}</span>
          {item.count != null ? (
            <span className="ml-auto rounded-full bg-muted px-2 py-0.5 font-mono text-micro leading-none text-muted-foreground">
              {item.count}
            </span>
          ) : null}
        </Link>
      ))}
    </>
  )
}

/* ------------------------------------------------------------------ */
/* ShellHeader                                                          */
/* ------------------------------------------------------------------ */
/* Bottom nav links — split out because useSearchParams needs its own   */
/* Suspense boundary; the query decides which admin tab is current.     */
/* ------------------------------------------------------------------ */
/** The floating nav's column gap (`gap-0.5`), in px. */
const NAV_GAP_PX = 2
const QUICK_ACTION_CLASS = "flex min-h-16 min-w-0 flex-col items-center justify-start gap-1.5 rounded-2xl px-1 py-1.5 text-center text-xs font-medium leading-tight hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
const QUICK_ACTION_ICON_CLASS = "grid size-8 shrink-0 place-items-center rounded-full bg-muted"

function MobileNavLinkList({
  items,
  onSelect,
  open,
  pathname,
  section,
}: {
  items: ShellNavItem[]
  onSelect: () => void
  open: boolean
  pathname: string
  section: string | null
}) {
  const router = useRouter()
  const activeIndex = open ? -1 : items.findIndex((item) => isNavItemActive(pathname, item, section))

  return (
    <GlassSegmented
      activeIndex={activeIndex}
      columns={{ count: items.length, gapPx: NAV_GAP_PX }}
      lensClassName="rounded-[1.25rem]"
      onSlide={(index) => {
        onSelect()
        if (index !== activeIndex) router.push(items[index].href)
      }}
      className="grid gap-0.5"
      // One column per destination, so a role with four keeps its tabs full width.
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {(shownIndex) =>
        items.map((item, index) => {
          const active = index === activeIndex
          const visuallyActive = index === shownIndex
          return (
            // Close the More sheet on tap rather than waiting for the route
            // change: tapping the current page's icon never changes the
            // pathname, so the sheet used to stay open until "More" was
            // tapped again.
            <Link key={item.href} href={item.href} prefetch data-segment onClick={onSelect} aria-current={active ? "page" : undefined} title={item.label} className={cn("flex min-w-0 touch-none flex-col items-center justify-center gap-0.5 rounded-[1.25rem] px-0.5 py-1.5 transition-[color,transform] duration-200 ease-out active:scale-[0.96]", visuallyActive ? "text-primary" : "text-muted-foreground hover:text-foreground")}>
              <item.icon className="h-5 w-5" strokeWidth={visuallyActive ? 2 : 1.7} aria-hidden="true" />
              <span className={cn("max-w-full truncate text-[0.6875rem] leading-4", visuallyActive && "font-semibold")}>{item.label}</span>
            </Link>
          )
        })
      }
    </GlassSegmented>
  )
}

function MobileNavLinks(props: { items: ShellNavItem[]; onSelect: () => void; open: boolean; pathname: string }) {
  const searchParams = useSearchParams()
  return <MobileNavLinkList {...props} section={searchParams.get("s")} />
}

function initials(name: string | null | undefined) {
  return (name ?? "")
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase()
}

/* ------------------------------------------------------------------ */
export function ShellHeader({ role = "trainee" }: { role?: AppRole }) {
  const { messages } = useLocale()
  const { profile, signOut } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const [quickActionsOpen, setQuickActionsOpen] = useState(false)
  const [exerciseSearchOpen, setExerciseSearchOpen] = useState(false)
  const [foodDatabaseOpen, setFoodDatabaseOpen] = useState(false)
  const quickActionsArea = useRef<HTMLDivElement>(null)
  const quickActionsTrigger = useRef<HTMLButtonElement>(null)
  const [isSigningOut, setIsSigningOut] = useState(false)

  useEffect(() => {
    if (!open) return
    const desktop = window.matchMedia("(min-width: 768px)")
    function closeMenu() { setOpen(false) }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return
      closeMenu()
      menuTrigger.current?.focus()
    }
    desktop.addEventListener("change", closeMenu)
    window.addEventListener("keydown", escape)
    return () => {
      desktop.removeEventListener("change", closeMenu)
      window.removeEventListener("keydown", escape)
    }
  }, [open])

  // Auto-close when the route changes (e.g. after clicking a nav link)
  useEffect(() => {
    setOpen(false)
    setQuickActionsOpen(false)
    setExerciseSearchOpen(false)
    setFoodDatabaseOpen(false)
  }, [pathname])

  useEffect(() => {
    function handleOpenMobileMore() {
      setQuickActionsOpen(false)
      setOpen(true)
    }

    window.addEventListener("yeahbuddy:open-mobile-more", handleOpenMobileMore)
    return () => window.removeEventListener("yeahbuddy:open-mobile-more", handleOpenMobileMore)
  }, [])

  useEffect(() => {
    if (!quickActionsOpen) return

    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !quickActionsArea.current?.contains(event.target)) {
        setQuickActionsOpen(false)
      }
    }

    function dismissWithEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      event.preventDefault()
      setQuickActionsOpen(false)
      quickActionsTrigger.current?.focus()
    }

    document.addEventListener("pointerdown", dismissOutside)
    document.addEventListener("keydown", dismissWithEscape)
    return () => {
      document.removeEventListener("pointerdown", dismissOutside)
      document.removeEventListener("keydown", dismissWithEscape)
    }
  }, [quickActionsOpen])

  // Build nav items per role
  // For admin, exclude /profile from the nav list — it's shown in the footer section
  const navItems =
    role === "admin"
      ? getAdminNavItems(messages).filter((item) => !item.href.startsWith("/profile"))
      : role === "coach"
        ? getCoachNavItems(messages)
        : getTraineeNavItems(messages)

  const badge = ROLE_BADGE[role]
  const sub = messages.shell.subtitles
  // Pages opened from menus rather than the nav still get a title and subtitle.
  const titleItems = [
    ...navItems,
    { href: "/chat", label: messages.dashboard.aiCoach, subtitle: sub.chat },
    { href: "/profile", label: messages.profile.title, subtitle: sub.profile },
    { href: "/trackweight", label: messages.progressPage.title, subtitle: sub.trackweight },
  ]
  const profileName = profile?.name ?? profile?.email ?? "YeahBuddy"
  const primaryItems = role === "trainee"
    ? (() => {
        const traineeItems = getTraineeNavItems(messages, { compactLabels: true })

        return [
          traineeItems[0],
          { ...traineeItems[4], label: messages.shell.routine },
          traineeItems[3],
          traineeItems[2],
        ]
      })()
    : role === "admin"
      ? (() => {
          const adminItems = getAdminNavItems(messages, { compactLabels: true })
          const bottomNavHrefs = ["/admin", "/admin?s=users", "/admin?s=coach-signups", "/admin?s=requests", "/admin?s=exercises"]

          return bottomNavHrefs
            .map((href) => adminItems.find((item) => item.href === href))
            .filter((item): item is ShellNavItem => Boolean(item))
        })()
      : navItems.slice(0, 5)

  const primaryHrefs = new Set(primaryItems.map((item) => item.href))
  const moreItems = navItems.filter((item) => !primaryHrefs.has(item.href))

  const handleSignOut = async () => {
    setIsSigningOut(true)
    setOpen(false)
    try {
      await signOut()
      router.push("/")
    } finally {
      setIsSigningOut(false)
    }
  }

  // The trainee dashboard opens with its own greeting, so neither title bar shows there.
  const isChat = pathname === "/chat"
  const hideTitle = role === "trainee" && pathname === "/dashboard"
  // Detail pages render the entity name as their own h1; keep the shell label as a section heading.
  const pageOwnsH1 = /^\/coach\/trainees\/[^/]+/.test(pathname)
  const desktopContainerClass = getShellHeaderContainerClass(pathname)

  return (
    <Fragment>
      {/* Desktop: aligned with the page container so the heading sits flush above the cards. */}
      <header className={cn("hidden pb-1 pt-6 md:block", hideTitle && "md:hidden")}>
        <div className={cn(desktopContainerClass, "flex items-center justify-between gap-4")}>
          <Suspense fallback={<ShellPageTitle as={pageOwnsH1 ? "p" : "h1"} size="large" title="YeahBuddy" />}>
            <ActiveShellPageTitle
              as={pageOwnsH1 ? "p" : "h1"}
              badge={badge}
              items={titleItems}
              pathname={pathname}
              size="large"
            />
          </Suspense>
          <SyncStatusBadge />
        </div>
      </header>

      {/* Pinned: the page scrolls under it, so the account menu and the
          notification bell stay reachable without scrolling back up. */}
      <header className={cn(
        "sticky top-0 z-40 bg-background pb-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[calc(0.45rem+env(safe-area-inset-top))] md:hidden",
        (hideTitle || isChat) && "hidden",
      )}>
        <div className="mx-auto flex w-full max-w-[96rem] items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <button
              type="button"
              aria-label={open ? messages.common.closeNavigation : messages.common.openNavigation}
              aria-controls="mobile-more-navigation"
              ref={menuTrigger}
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
              className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {role === "admin" ? (
                <span className="grid size-11 place-items-center rounded-xl border border-border bg-card">
                  <Menu aria-hidden className="size-5" />
                </span>
              ) : <Avatar className="size-11 border border-border bg-muted">
                {profile?.avatar ? <AvatarImage src={profile.avatar} alt={profileName} className="object-cover" /> : null}
                <AvatarFallback className="bg-muted text-sm font-semibold text-foreground">
                  {initials(profileName) || <User className="size-5" strokeWidth={1.7} aria-hidden="true" />}
                </AvatarFallback>
              </Avatar>}
            </button>
            <Suspense fallback={<ShellPageTitle as={pageOwnsH1 ? "p" : "h1"} className="pt-1" title="YeahBuddy" />}>
              <ActiveShellPageTitle
                as={pageOwnsH1 ? "p" : "h1"}
                badge={badge}
                className="pt-1"
                items={titleItems}
                pathname={pathname}
              />
            </Suspense>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <SyncStatusBadge />
            <NotificationBell
              className="size-10 bg-transparent text-foreground hover:bg-muted/40 [&_svg]:size-6"
              side="bottom"
            />
          </div>
        </div>
      </header>

      <div className="mobile-liquid-glass-root fixed bottom-[var(--mobile-nav-offset)] left-1/2 z-50 flex w-[calc(100%-2rem-env(safe-area-inset-left)-env(safe-area-inset-right))] max-w-[390px] -translate-x-1/2 items-stretch gap-2 md:hidden">
        <div className="relative min-w-0 flex-1">
          <div aria-hidden="true" className="mobile-liquid-glass-scene pointer-events-none absolute inset-0 rounded-full" />
          <nav className="mobile-floating-nav glass-surface relative w-full rounded-full border p-1.5">
            <Suspense
              fallback={<MobileNavLinkList items={primaryItems} onSelect={() => setOpen(false)} open={open} pathname={pathname} section={null} />}
            >
              <MobileNavLinks items={primaryItems} onSelect={() => setOpen(false)} open={open} pathname={pathname} />
            </Suspense>
          </nav>
        </div>
        {role === "trainee" ? (
          <div ref={quickActionsArea} className="flex shrink-0 items-center">
            <button
              ref={quickActionsTrigger}
              type="button"
              aria-controls="mobile-quick-actions"
              data-tour="mobile-quick-actions"
              aria-expanded={quickActionsOpen}
              aria-label={quickActionsOpen ? messages.shell.closeQuickActions : messages.dashboard.quickActions}
              onClick={() => {
                setOpen(false)
                if (!quickActionsOpen) {
                  void loadExerciseModal().catch(() => {})
                  void loadFoodDatabase().catch(() => {})
                }
                setQuickActionsOpen((value) => !value)
              }}
              className="mobile-floating-nav glass-surface relative grid size-14 place-items-center rounded-full border text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus aria-hidden="true" className={cn("size-6 transition-transform duration-200 motion-reduce:transition-none", quickActionsOpen && "rotate-45")} strokeWidth={1.8} />
            </button>
            {quickActionsOpen ? (
              <div
                id="mobile-quick-actions"
                role="group"
                aria-label={messages.dashboard.quickActions}
                className="glass-sheet absolute inset-x-0 bottom-full mb-2.5 grid grid-cols-4 gap-1 rounded-3xl border p-2 shadow-xl motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150"
              >
                <Link href="/trackweight?log=1" onClick={() => setQuickActionsOpen(false)} className={QUICK_ACTION_CLASS}>
                  <span className={QUICK_ACTION_ICON_CLASS}>
                    <Scale aria-hidden="true" className="size-5" strokeWidth={1.7} />
                  </span>
                  {messages.dashboard.quickLogWeight}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionsOpen(false)
                    setFoodDatabaseOpen(true)
                  }}
                  className={QUICK_ACTION_CLASS}
                >
                  <span className={QUICK_ACTION_ICON_CLASS}>
                    <Utensils aria-hidden="true" className="size-5" strokeWidth={1.7} />
                  </span>
                  {messages.shell.foodDatabase}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionsOpen(false)
                    setExerciseSearchOpen(true)
                  }}
                  className={QUICK_ACTION_CLASS}
                >
                  <span className={QUICK_ACTION_ICON_CLASS}>
                    <Dumbbell aria-hidden="true" className="size-5" strokeWidth={1.7} />
                  </span>
                  {messages.shell.exerciseSearch}
                </button>
                <Link href="/chat" onClick={() => setQuickActionsOpen(false)} className={QUICK_ACTION_CLASS}>
                  <span className={QUICK_ACTION_ICON_CLASS}>
                    <Sparkles aria-hidden="true" className="size-5" strokeWidth={1.7} />
                  </span>
                  {messages.dashboard.aiCoach}
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {quickActionsOpen || exerciseSearchOpen ? (
        <ExerciseSearch open={exerciseSearchOpen} onClose={() => {
          setExerciseSearchOpen(false)
          requestAnimationFrame(() => quickActionsTrigger.current?.focus())
        }} />
      ) : null}
      {foodDatabaseOpen ? (
        <Suspense fallback={null}>
          <FoodDatabase onCloseFoodDatabase={() => {
            setFoodDatabaseOpen(false)
            requestAnimationFrame(() => quickActionsTrigger.current?.focus())
          }} />
        </Suspense>
      ) : null}

      {/* ── Dropdown ── */}
      {open ? (
        <>
          <button
            type="button"
            aria-label={messages.common.closeNavigation}
            onClick={() => setOpen(false)}
            className={cn("fixed inset-0 z-40", role === "admin" ? "bg-overlay" : "bg-background/45 backdrop-blur-[2px]")}
          />
          <nav id="mobile-more-navigation" className={cn("fixed bottom-[calc(var(--mobile-nav-offset)+5.25rem)] left-3 right-3 z-50 max-h-[calc(100dvh-var(--mobile-nav-offset)-8.25rem)] overflow-y-auto rounded-3xl border border-border bg-background p-2.5 shadow-2xl", role === "admin" ? "bg-card" : "glass-surface")}>
            <div className="mb-2 flex items-center justify-between px-2 py-1.5">
              <div className="flex min-w-0 items-center gap-2"><BrandLogo markClassName="size-7 rounded-none" textClassName="text-base" />{badge ? <span className="label-micro">{badge}</span> : null}</div>
              <button type="button" aria-label={messages.common.closeNavigation} onClick={() => setOpen(false)} className="grid size-11 place-items-center rounded-full text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
            </div>
            {/* Role nav items */}
            <Suspense fallback={null}>
              {role === "admin" ? getAdminNavSections(messages).map(({ title, items }) => (
                <div key={title} className="mb-3 px-1">
                  <p className="label-micro mb-1.5 text-muted-foreground">{title}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <NavItems items={items.filter(item => !primaryHrefs.has(item.href))} onSelect={() => setOpen(false)} />
                  </div>
                </div>
              )) : <NavItems items={moreItems} onSelect={() => setOpen(false)} />}
            </Suspense>

            {/* ── Footer section: settings + logout ── */}
            <div className="my-2 h-px bg-border" />

            <div className="px-3 py-2">
              <p className="mb-1.5 font-mono text-micro font-medium uppercase tracking-[0.08em] text-muted-foreground">
                {messages.common.language}
              </p>
              <LanguageToggle variant="select" />
            </div>

            <div className="px-3 py-2">
              <p className="mb-1.5 font-mono text-micro font-medium uppercase tracking-[0.08em] text-muted-foreground">
                {messages.common.theme}
              </p>
              <ThemeToggle variant="select" />
            </div>

            <Link
              href="/profile"
              prefetch
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            >
              <Settings className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>{messages.common.settings}</span>
            </Link>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={isSigningOut}
              className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive-text disabled:opacity-50"
            >
              <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>{isSigningOut ? messages.common.signingOut : messages.common.signOut}</span>
            </button>
          </nav>
        </>
      ) : null}
    </Fragment>
  )
}
