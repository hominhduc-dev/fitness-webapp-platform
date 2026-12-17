"use client"

import { Play, X } from "lucide-react"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import { useLocale } from "@/components/providers/locale-provider"
import { useAuth } from "@/components/providers/auth-provider"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { queueWorkoutSessionDraftDelete } from "@/lib/offline/workout-log-queue"
import { cn } from "@/lib/utils"
import { clearStoredWorkoutSession } from "@/lib/workout/session-storage"
import { useActiveWorkoutSessionList } from "@/lib/workout/use-active-workout-sessions"

const START_PATH_PATTERN = /^\/workout\/[^/]+\/start(\/|$)/

function formatElapsed(startedAt: string, now: number): string {
  const startMs = Date.parse(startedAt)
  if (!Number.isFinite(startMs)) return "0:00"
  const elapsed = Math.max(0, Math.floor((now - startMs) / 1000))
  const hours = Math.floor(elapsed / 3600)
  const mins = Math.floor((elapsed % 3600) / 60)
  const secs = elapsed % 60
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
  }
  return `${mins}:${String(secs).padStart(2, "0")}`
}

function formatStartedAgo(startedAt: string, now: number): string {
  const startMs = Date.parse(startedAt)
  if (!Number.isFinite(startMs)) return ""
  const seconds = Math.max(0, Math.floor((now - startMs) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const remMins = minutes % 60
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`
}

export function ResumeWorkoutCard() {
  const { messages } = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const { profile } = useAuth()
  const { refresh, sessions } = useActiveWorkoutSessionList()
  const session = sessions[0] ?? null
  const workoutId = session?.workoutId
  const [now, setNow] = useState(() => Date.now())
  const [visible, setVisible] = useState(false)
  const [inlineResume, setInlineResume] = useState<string | null>(null)
  const [discardWorkoutId, setDiscardWorkoutId] = useState<string | null>(null)

  // The dashboard CTA streams in independently of this shell-level component.
  useEffect(() => {
    if (pathname !== "/dashboard" || !workoutId || typeof IntersectionObserver === "undefined") return
    let target: Element | undefined
    const intersection = new IntersectionObserver(([entry]) => {
      setInlineResume(entry?.isIntersecting && entry.intersectionRatio >= 0.5 ? workoutId : null)
    }, { threshold: 0.5, rootMargin: "-64px 0px -120px 0px" })
    const observeTarget = () => {
      const next = Array.from(document.querySelectorAll("[data-workout-resume-id]"))
        .find((element) => element.getAttribute("data-workout-resume-id") === workoutId)
      if (next === target) return
      intersection.disconnect()
      target = next
      setInlineResume(null)
      if (target) intersection.observe(target)
    }
    const mutations = new MutationObserver(observeTarget)
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-workout-resume-id"] })
    observeTarget()
    return () => {
      mutations.disconnect()
      intersection.disconnect()
      setInlineResume(null)
    }
  }, [pathname, workoutId])

  // Rescan whenever the route changes (e.g. after leaving /start)
  useEffect(() => {
    refresh()
  }, [pathname, refresh])

  const onStartPage = pathname ? START_PATH_PATTERN.test(pathname) : false
  const hiddenByInline = pathname === "/dashboard" && inlineResume === session?.workoutId
  const shouldShow = !!session && !onStartPage && pathname !== "/chat" && !hiddenByInline

  // Drive the fade transition
  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(shouldShow))
    return () => cancelAnimationFrame(id)
  }, [shouldShow])

  // Tick the elapsed timer every second while visible
  useEffect(() => {
    if (!shouldShow) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [shouldShow])

  if (!session || onStartPage || pathname === "/chat") return null

  const handleResume = () => {
    const href = `/workout/${session.workoutId}/start`
    if (navigator.onLine === false) {
      window.location.assign(new URL(href, window.location.href).href)
      return
    }
    router.push(href, { scroll: true })
  }

  const handleDiscard = () => {
    if (!discardWorkoutId) return
    clearStoredWorkoutSession(discardWorkoutId)
    // Queued so discarding works offline; the server draft goes on the next sync.
    if (profile?.id) void queueWorkoutSessionDraftDelete(profile.id, discardWorkoutId).catch(() => undefined)
    setVisible(false)
    setDiscardWorkoutId(null)
  }

  const name = session.workoutName?.trim() || messages.workoutPage.workoutInProgress
  const elapsed = formatElapsed(session.startedAt, now)
  const startedAgo = formatStartedAgo(session.startedAt, now)

  return (
    <Dialog open={discardWorkoutId === session.workoutId} onOpenChange={(open) => setDiscardWorkoutId(open ? session.workoutId : null)}>
    <div
      hidden={hiddenByInline}
      className={cn(
        "workout-floating-chip fixed z-40 pointer-events-auto",
        "bottom-[calc(var(--mobile-nav-offset)+4.5rem)] left-1/2 w-[calc(100%-2rem-env(safe-area-inset-left)-env(safe-area-inset-right))] max-w-[390px] -translate-x-1/2",
        "md:bottom-6 md:left-auto md:right-6 md:w-[min(560px,calc(100vw-6rem))] md:max-w-none md:translate-x-0",
        "transition-opacity duration-[400ms] motion-reduce:transition-none",
        visible ? "opacity-100" : "opacity-0",
      )}
    >
      <div
        className={cn(
          "flex items-center gap-2 md:gap-5",
          "glass-frost rounded-3xl border md:rounded-xl",
          "px-2.5 py-2 md:px-5 md:py-[14px]",
        )}
      >
        {/* Left: label + workout name */}
        <div className="min-w-0 flex-1 md:flex-none md:min-w-[160px] md:max-w-[240px]">
          <div className="mb-0.5 flex items-center gap-1.5 font-mono text-micro uppercase tracking-[0.08em] text-muted-foreground md:text-micro">
            <span className="h-1.5 w-1.5 motion-safe:animate-pulse rounded-full bg-success" />
            {messages.workoutPage.inProgress}
          </div>
          <div className="truncate text-sm font-semibold leading-tight text-foreground md:text-base">
            {name}
          </div>
        </div>

        {/* Middle: elapsed + caption */}
        <div className="shrink-0 text-right md:min-w-0 md:flex-1 md:text-left">
          <div
            className="font-mono text-lg font-semibold leading-none text-primary md:text-2xl"
          >
            {elapsed}
          </div>
          <p className="mt-1 whitespace-nowrap text-micro text-muted-foreground md:mt-1.5 md:overflow-hidden md:text-ellipsis md:text-xs">
            <span className="font-mono">
              {messages.workoutPage.setsProgress(session.completedSets, session.totalSets)}
            </span>
            {startedAgo && (
              <span className="hidden md:inline">
                {" · "}
                {messages.workoutPage.startedAgo(startedAgo)}
              </span>
            )}
          </p>
        </div>

        {/* Right: actions */}
        <div className="ml-0.5 flex shrink-0 items-center gap-1.5 md:ml-auto md:gap-2">
          <button
            onClick={handleResume}
            aria-label={messages.workoutPage.resume}
            className={cn(
              "flex min-h-11 items-center gap-1 rounded-full px-2.5 text-xs font-medium md:rounded-md md:px-3 md:text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
              "bg-primary text-primary-foreground hover:bg-primary/90 transition-colors duration-150",
            )}
          >
            <Play className="h-3.5 w-3.5" fill="currentColor" />
            {messages.workoutPage.resume}
          </button>
          <DialogTrigger asChild><button
            aria-label={messages.workoutPage.discard}
            className={cn(
              "flex min-h-11 min-w-11 items-center justify-center rounded-full text-sm font-medium md:rounded-md md:px-3 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
              "bg-transparent text-destructive-text hover:bg-destructive-soft transition-colors duration-150",
            )}
          >
            <X className="h-3.5 w-3.5" />
            <span className="sr-only md:not-sr-only">{messages.workoutPage.discard}</span>
          </button></DialogTrigger>
        </div>
      </div>
    </div>
    <DialogContent showCloseButton={false} className="motion-reduce:animate-none" overlayClassName="motion-reduce:animate-none">
      <DialogHeader>
        <DialogTitle>{messages.workoutPage.discardSessionTitle}</DialogTitle>
        <DialogDescription>{messages.workoutPage.discardSessionDescription}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <DialogClose asChild><Button variant="outline" className="min-h-11" autoFocus>{messages.workoutPage.keepSession}</Button></DialogClose>
        <Button variant="destructive" className="min-h-11" onClick={handleDiscard}>{messages.workoutPage.discard}</Button>
      </DialogFooter>
    </DialogContent>
    </Dialog>
  )
}
