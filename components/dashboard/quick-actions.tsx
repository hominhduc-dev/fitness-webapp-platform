"use client"

import Link from "next/link"
import { Calendar, Scale, Sparkles, TrendingUp, Utensils } from "lucide-react"
import type { LucideIcon } from "lucide-react"

import { useLocale } from "@/components/providers/locale-provider"
import { cn } from "@/lib/utils"

export function QuickActions({ onOpenAIChat }: { onOpenAIChat: () => void }) {
  const { messages } = useLocale()
  const copy = messages.dashboard

  const actions: Array<
    | { featured?: boolean; href: string; icon: LucideIcon; label: string; onClick?: never }
    | { featured?: boolean; href?: never; icon: LucideIcon; label: string; onClick: () => void }
  > = [
    { href: "/trackweight", icon: Scale, label: copy.quickLogWeight },
    { href: "/meals", icon: Utensils, label: copy.logMeal },
    { href: "/schedule", icon: Calendar, label: copy.schedule },
    { href: "/progress", icon: TrendingUp, label: copy.progress },
    { featured: true, icon: Sparkles, label: copy.aiCoach, onClick: onOpenAIChat },
  ]

  const getActionClassName = (featured?: boolean) =>
    cn(
      "group flex min-h-[4.5rem] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border px-1 py-2 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      "md:min-h-10 md:flex-row md:gap-2 md:rounded-xl md:px-3.5 md:py-2 md:text-left",
      featured
        ? "border-primary/25 bg-primary-soft hover:border-primary/40 hover:bg-primary/15"
        : "border-transparent bg-surface-subtle hover:border-primary/20 hover:bg-surface-hover md:border-border md:bg-card",
    )

  return (
    <section aria-labelledby="dashboard-quick-actions" className="md:flex md:items-center md:justify-between md:gap-3">
      <h2
        id="dashboard-quick-actions"
        className="mb-2 text-base font-semibold text-foreground md:mb-0 md:shrink-0 md:text-xs md:font-medium md:uppercase md:tracking-[0.08em] md:text-muted-foreground"
      >
        {copy.quickActions}
      </h2>
      <div className="grid grid-cols-5 gap-1.5 md:flex md:flex-wrap md:items-center md:gap-2">
        {actions.map((action) => {
          const content = (
            <>
              <span
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-transform group-hover:-translate-y-0.5",
                  "md:size-6 md:rounded-lg md:shadow-none md:group-hover:translate-y-0",
                  !action.featured && "md:bg-primary-soft md:text-primary",
                )}
              >
                <action.icon className="size-4 md:size-3.5" strokeWidth={2} aria-hidden="true" />
              </span>
              <span
                className={cn(
                  "line-clamp-2 text-[0.6875rem] font-medium leading-tight text-foreground md:line-clamp-1 md:text-xs",
                  action.featured && "md:font-semibold md:text-primary",
                )}
              >
                {action.label}
              </span>
            </>
          )

          return action.href ? (
            <Link key={action.label} href={action.href} className={getActionClassName(action.featured)}>
              {content}
            </Link>
          ) : (
            <button key={action.label} type="button" onClick={action.onClick} className={getActionClassName(action.featured)}>
              {content}
            </button>
          )
        })}
      </div>
    </section>
  )
}
