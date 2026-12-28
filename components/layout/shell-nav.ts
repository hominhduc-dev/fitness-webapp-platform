import type { ElementType } from "react"
import { MessageSquare, KeyRound } from "lucide-react"
import { Activity, BarChart3, Calendar, ClipboardList, Dumbbell, Home, LayoutDashboard, Link2, ListChecks, Megaphone, ScrollText, Settings, ShieldCheck, UserPlus, UserRoundCheck, Users, Utensils } from "lucide-react"

import type { AppMessages } from "@/lib/i18n/messages"

export type ShellNavItem = {
  count?: number
  exact?: boolean
  href: string
  icon: ElementType
  label: string
  subtitle?: string
}

type CoachCounts = {
  programs?: number
  trainees?: number
}

export function isNavItemActive(pathname: string, item: Pick<ShellNavItem, "exact" | "href">, section?: string | null) {
  // Admin keeps every section on /admin and switches with ?s=, so the query
  // string is what tells the items apart.
  if (item.href.startsWith("/admin")) {
    const itemSection = new URLSearchParams(item.href.split("?")[1] ?? "").get("s")
    return pathname === "/admin" && itemSection === (section === "dashboard" ? null : section ?? null)
  }

  if (pathname === item.href) {
    return true
  }

  if (item.exact || item.href === "/coach" || item.href === "/admin" || item.href === "/dashboard") {
    return false
  }

  return pathname.startsWith(`${item.href}/`)
}

export function getTraineeNavItems(messages: AppMessages, options?: { compactLabels?: boolean }): ShellNavItem[] {
  const sub = messages.shell.subtitles
  return [
    // Keep the first five stable: mobile reorders Schedule into the center.
    // Additional destinations live in the account/More menu and desktop sidebar.
    { exact: true, href: "/dashboard", icon: Home, label: options?.compactLabels ? messages.shell.home : messages.shell.dashboard, subtitle: sub.dashboard },
    { href: "/workout", icon: Dumbbell, label: options?.compactLabels ? messages.shell.workouts : messages.shell.workout, subtitle: sub.workout },
    { href: "/meals", icon: Utensils, label: options?.compactLabels ? messages.shell.nutrition : messages.shell.mealTracking, subtitle: sub.meals },
    { href: "/progress", icon: BarChart3, label: messages.shell.progress, subtitle: sub.progress },
    { href: "/schedule", icon: Calendar, label: options?.compactLabels ? messages.shell.schedule : messages.shell.weeklySchedule, subtitle: sub.schedule },
    { href: "/exercises", icon: Activity, label: messages.shell.exercises, subtitle: sub.exercises },
    { href: "/coach/find", icon: UserPlus, label: messages.common.addCoach, subtitle: sub.findCoach },
  ]
}

export function getCoachNavItems(messages: AppMessages, counts?: CoachCounts): ShellNavItem[] {
  const sub = messages.shell.subtitles
  return [
    { exact: true, href: "/coach", icon: Home, label: messages.shell.home, subtitle: sub.coachHome },
    { count: counts?.trainees, href: "/coach/trainees", icon: Users, label: messages.shell.clients, subtitle: sub.coachTrainees },
    { count: counts?.programs, href: "/coach/programs", icon: ListChecks, label: messages.shell.programs, subtitle: sub.coachPrograms },
    { href: "/coach/exercises", icon: Activity, label: messages.shell.exercises, subtitle: sub.coachExercises },
    { href: "/coach/stats", icon: BarChart3, label: messages.shell.stats, subtitle: sub.coachStats },
  ]
}

export function getAdminNavSections(messages: AppMessages, options?: { compactLabels?: boolean }) {
  const sub = messages.shell.subtitles
  return [
    { title: messages.shell.controlCenter, items: [
      { exact: true, href: "/admin", icon: LayoutDashboard, label: messages.shell.overview, subtitle: sub.adminOverview },
      { href: "/admin?s=users", icon: Users, label: messages.shell.users, subtitle: sub.adminUsers },
      { href: "/admin?s=coach-signups", icon: ShieldCheck, label: options?.compactLabels ? messages.shell.signups : messages.shell.coachSignups, subtitle: sub.adminCoachSignups },
      { href: "/admin?s=requests", icon: UserRoundCheck, label: options?.compactLabels ? messages.shell.requests : messages.shell.coachRequests, subtitle: sub.adminCoachRequests },
      { href: "/admin?s=connections", icon: Link2, label: messages.shell.connections, subtitle: sub.adminConnections },
    ] },
    { title: messages.shell.adminLibrary, items: [
      { href: "/admin?s=programs", icon: ClipboardList, label: messages.shell.programs, subtitle: sub.adminPrograms },
      { href: "/admin?s=exercises", icon: Dumbbell, label: messages.shell.exercises, subtitle: sub.adminExercises },
      { href: "/admin?s=foods", icon: Utensils, label: options?.compactLabels ? messages.shell.nutrition : messages.shell.foodDatabase, subtitle: sub.adminFoods },
    ] },
    { title: messages.shell.adminSystem, items: [
      { href: "/admin?s=notifications", icon: Megaphone, label: messages.shell.broadcasts, subtitle: sub.adminBroadcasts },
      { href: "/admin?s=integrations", icon: KeyRound, label: messages.shell.integrations, subtitle: sub.adminIntegrations },
      { href: "/admin?s=audit", icon: ScrollText, label: messages.shell.audit, subtitle: sub.adminAudit },
      { href: "/admin?s=feedback", icon: MessageSquare, label: messages.feedback.adminTitle, subtitle: sub.adminFeedback },
    ] },
  ]
}

export function getAdminNavItems(messages: AppMessages, options?: { compactLabels?: boolean }): ShellNavItem[] {
  return [
    ...getAdminNavSections(messages, options).flatMap(section => section.items),
    { href: "/profile", icon: Settings, label: messages.common.settings, subtitle: messages.shell.subtitles.profile },
  ]
}
