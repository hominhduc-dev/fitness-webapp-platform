import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { getAdminNavItems, getAdminNavSections, getCoachNavItems, getTraineeNavItems, isNavItemActive } from "@/components/layout/shell-nav"
import { getShellHeaderContainerClass, resolveShellContainerSize } from "@/components/layout/shell-container"
import { ShellPageTitle } from "@/components/layout/shell-page-title"
import { getMessages } from "@/lib/i18n/messages"

afterEach(cleanup)

describe("shared shell layout contracts", () => {
  it("maps every role route to the matching container tier for header alignment", () => {
    expect(resolveShellContainerSize("/profile")).toBe("narrow")
    expect(resolveShellContainerSize("/workout")).toBe("compact")
    expect(resolveShellContainerSize("/meals")).toBe("compact")
    expect(resolveShellContainerSize("/progress")).toBe("compact")
    expect(resolveShellContainerSize("/coach/find")).toBe("compact")
    expect(resolveShellContainerSize("/coach")).toBe("default")
    expect(resolveShellContainerSize("/coach/programs")).toBe("default")
    expect(resolveShellContainerSize("/admin")).toBe("default")
    expect(resolveShellContainerSize("/dashboard")).toBe("wide")
    expect(resolveShellContainerSize("/coach/trainees/123")).toBe("wide")
    expect(getShellHeaderContainerClass("/coach")).toContain("max-w-7xl")
  })

  it("provides contextual localized subtitles across trainee, coach, and admin nav items", () => {
    for (const locale of ["en", "vi"] as const) {
      const messages = getMessages(locale)
      for (const item of [
        ...getTraineeNavItems(messages),
        ...getCoachNavItems(messages),
        ...getAdminNavItems(messages),
      ]) {
        expect(item.subtitle, `${locale}:${item.href} subtitle`).toBeTruthy()
        expect(item.subtitle).not.toBe(messages.dashboard.welcomeBack)
      }
    }
  })

  it("matches admin query-section routes cleanly via shared isNavItemActive", () => {
    const items = getAdminNavItems(getMessages("en"))
    const users = items.find((item) => item.href === "/admin?s=users")!
    const overview = items.find((item) => item.href === "/admin")!

    expect(isNavItemActive("/admin", overview, null)).toBe(true)
    expect(isNavItemActive("/admin", overview, "dashboard")).toBe(true)
    expect(isNavItemActive("/admin", users, null)).toBe(false)
    expect(isNavItemActive("/admin", overview, "users")).toBe(false)
    expect(isNavItemActive("/admin", users, "users")).toBe(true)
  })

  it.each(["vi", "en"] as const)("groups all admin links once, keeping settings separate (%s)", (locale) => {
    const messages = getMessages(locale)
    const sections = getAdminNavSections(messages)
    expect(sections.map(section => section.items.length)).toEqual([5, 3, 4])
    const links = sections.flatMap(section => section.items.map(item => item.href))
    expect(new Set(links).size).toBe(12)
    expect([...links, "/profile"]).toEqual(getAdminNavItems(messages).map(item => item.href))
    expect(getAdminNavItems(messages).find(item => item.href === "/admin?s=foods")?.label).toBe(messages.shell.foodDatabase)
  })

  it("lets nested detail pages demote the shell title from h1 to p to preserve one h1 per page", () => {
    const { rerender } = render(<ShellPageTitle title="Clients" subtitle="Manage trainees" />)
    expect(screen.getByRole("heading", { level: 1, name: "Clients" })).toBeInTheDocument()

    rerender(<ShellPageTitle as="p" title="Clients" subtitle="Manage trainees" />)
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument()
    expect(screen.getByText("Clients")).toBeInTheDocument()
  })
})
