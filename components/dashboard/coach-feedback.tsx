"use client"

import { ChevronRight } from "lucide-react"

import { useLocale } from "@/components/providers/locale-provider"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { WorkoutLogComments } from "@/components/workout/workout-log-comments"
import { WorkoutLogReview } from "@/components/workout/workout-log-review"
import type { WorkoutLog } from "@/lib/types"

const RECENT_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The coach's newest comment on a finished session. Nothing else tells the
 * trainee about it, so it surfaces here for a week; after that it stays with
 * the session in Progress → History.
 */
export function CoachFeedback({ logs }: { logs: WorkoutLog[] }) {
  const { locale, messages } = useLocale()
  const cutoff = new Date().getTime() - RECENT_MS
  const latest = logs
    .flatMap((log) => log.comments.map((comment) => ({ comment, log })))
    .filter(({ comment }) => comment.createdAt.getTime() >= cutoff)
    .sort((left, right) => right.comment.createdAt.getTime() - left.comment.createdAt.getTime())[0]

  if (!latest) return null
  const { comment, log } = latest

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="flex w-full min-w-0 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs text-muted-foreground">{comment.authorName} · {log.workout.name}</span>
            <span className="mt-0.5 line-clamp-2 text-sm text-foreground">{comment.content}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[calc(100svh-2rem)] min-h-0 flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b border-border px-4 py-4 pr-12 text-left sm:px-6 sm:pr-12">
          <DialogTitle>{log.workout.name}</DialogTitle>
          <DialogDescription>
            {log.startedAt.toLocaleDateString(locale === "vi" ? "vi-VN" : "en-US", {
              day: "numeric",
              month: "short",
              weekday: "short",
              year: "numeric",
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-48 shrink-0 overflow-y-auto border-b border-border px-4 py-3 sm:px-6">
          <p className="sr-only">{messages.dashboard.coachNotes(log.comments.length)}</p>
          <WorkoutLogComments comments={log.comments} />
        </div>
        <WorkoutLogReview log={log} />
      </DialogContent>
    </Dialog>
  )
}
