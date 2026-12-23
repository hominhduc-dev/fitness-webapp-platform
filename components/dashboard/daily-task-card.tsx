import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { IconTile } from "@/components/ui/icon-tile"
import { cn } from "@/lib/utils"

interface DailyTaskCardProps {
  icon: LucideIcon
  title: string
  /** One line; truncated rather than wrapped so the card keeps its height. */
  description?: ReactNode
  /** The task's action, on the right: a button or a small inline form. */
  children: ReactNode
  className?: string
  "data-tour"?: string
}

/**
 * One compact row in the dashboard's Today tasks (`TodayTasks`): something the
 * trainee should do today, done in place, that disappears once it is done. It
 * sits on a plain card above the workout, whose block stays the page's one accent.
 */
export function DailyTaskCard({ icon: Icon, title, description, children, className, ...rest }: DailyTaskCardProps) {
  return (
    <section
      className={cn("relative flex min-h-16 min-w-0 items-center gap-3 rounded-2xl border border-border bg-card py-2.5 pl-3 pr-2.5", className)}
      {...rest}
    >
      <IconTile tone="primary" className="max-[359px]:hidden">
        <Icon />
      </IconTile>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold leading-snug text-foreground md:text-base">{title}</h2>
        {description ? <p className="truncate text-xs text-muted-foreground md:text-sm">{description}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </section>
  )
}
