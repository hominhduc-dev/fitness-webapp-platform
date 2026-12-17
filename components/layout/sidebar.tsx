"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { UserPlus } from "lucide-react"

import { BaseSidebar } from "@/components/layout/base-sidebar"
import { NotificationBell } from "@/components/layout/notification-bell"
import { getAdminNavItems, getCoachNavItems, getTraineeNavItems, isNavItemActive } from "@/components/layout/shell-nav"
import { SidebarAccountMenu } from "@/components/layout/sidebar-account-menu"
import { usePersistedCollapse } from "@/components/layout/use-persisted-collapse"
import { useLocale } from "@/components/providers/locale-provider"
import { BrandLogo } from "@/components/ui/brand-logo"
import { Button } from "@/components/ui/button"
import { getRoleLandingPath } from "@/lib/auth/roles"
import type { AppRole } from "@/lib/auth/types"
import { useCoachNavCounts } from "@/lib/queries/coach-data"

interface SidebarProps {
  role?: AppRole
}

export function Sidebar({ role = "trainee" }: SidebarProps) {
  const pathname = usePathname()
  const [collapsed, toggleCollapsed] = usePersistedCollapse("yeahbuddy-trainee-sidebar-collapsed")
  const { messages } = useLocale()

  if (role === "coach") {
    return <CoachSidebar pathname={pathname} />
  }

  if (role === "admin") {
    return <AdminSidebar pathname={pathname} />
  }

  const traineeNavItems = getTraineeNavItems(messages)

  return (
    <BaseSidebar
      collapsible
      collapsed={collapsed}
      onToggleCollapse={toggleCollapsed}
      sections={[{ items: traineeNavItems }]}
      isActiveItem={(item) => isNavItemActive(pathname, item)}
      activeStyle="primary"
      compactBrand={<BrandLogo markClassName="size-6" textClassName="hidden" />}
      accessibilityLabels={{ expand: messages.common.expandSidebar, collapse: messages.common.collapseSidebar }}
      headerAction={<NotificationBell align="start" side="right" />}
      brand={
        <Link href={getRoleLandingPath(role)} className="flex min-w-0 items-center">
          <BrandLogo />
        </Link>
      }
      footer={
        <SidebarAccountMenu
          collapsed={collapsed}
          extraActions={[{ href: "/coach/find", icon: UserPlus, label: messages.common.addCoach }]}
        />
      }
    />
  )
}

function AdminSidebar({ pathname }: { pathname: string }) {
  const { messages } = useLocale()
  const [collapsed, toggleCollapsed] = usePersistedCollapse("yeahbuddy-admin-sidebar-collapsed")
  const searchParams = useSearchParams()
  const currentSection = searchParams.get("s")
  // Exclude /profile: Settings already lives in SidebarAccountMenu directly below.
  const sectionItems = getAdminNavItems(messages).filter((item) => !item.href.startsWith("/profile"))

  return (
    <BaseSidebar
      collapsible
      collapsed={collapsed}
      onToggleCollapse={toggleCollapsed}
      compactBrand={<BrandLogo markClassName="size-6" textClassName="hidden" />}
      sections={[{ title: messages.shell.controlCenter, items: sectionItems }]}
      isActiveItem={(item) => isNavItemActive(pathname, item, currentSection)}
      activeStyle="primary"
      accessibilityLabels={{ expand: messages.common.expandSidebar, collapse: messages.common.collapseSidebar }}
      headerAction={<NotificationBell align="start" side="right" />}
      brand={
        <Link href={getRoleLandingPath("admin")} className="flex min-w-0 items-center">
          <BrandLogo />
        </Link>
      }
      footer={<SidebarAccountMenu collapsed={collapsed} />}
    />
  )
}

function CoachSidebar({ pathname }: { pathname: string }) {
  const { messages } = useLocale()
  const [collapsed, toggleCollapsed] = usePersistedCollapse("yeahbuddy-coach-sidebar-collapsed")
  const countsQuery = useCoachNavCounts()
  const counts: { programs?: number; trainees?: number } = countsQuery.data ?? {}

  const coachNavItems = getCoachNavItems(messages, counts)

  return (
    <BaseSidebar
      collapsible
      collapsed={collapsed}
      onToggleCollapse={toggleCollapsed}
      accessibilityLabels={{ expand: messages.common.expandSidebar, collapse: messages.common.collapseSidebar }}
      sections={[{ title: messages.shell.coach, items: coachNavItems }]}
      isActiveItem={(item) => isNavItemActive(pathname, item)}
      activeStyle="primary"
      headerAction={<NotificationBell align="start" side="right" />}
      compactBrand={<BrandLogo markClassName="size-6" textClassName="hidden" />}
      brand={
        <Link href={getRoleLandingPath("coach")} className="flex min-w-0 items-center">
          <BrandLogo />
        </Link>
      }
      cta={
        <Button
          asChild
          variant={collapsed ? "ghost" : "default"}
          className={collapsed ? "h-11 w-full justify-center rounded-xl px-0" : "w-full justify-start gap-2 rounded-xl"}
        >
          <Link href="/coach/trainees?add=1" aria-label={messages.shell.addClient} title={collapsed ? messages.shell.addClient : undefined}>
            <UserPlus className="size-4" />
            {!collapsed && messages.shell.addClient}
          </Link>
        </Button>
      }
      footer={
        <SidebarAccountMenu
          collapsed={collapsed}
          subtitle={
            counts.trainees === undefined ? undefined : (
              <span className="font-mono text-micro">
                {counts.trainees} {messages.shell.activeClients}
              </span>
            )
          }
        />
      }
    />
  )
}
