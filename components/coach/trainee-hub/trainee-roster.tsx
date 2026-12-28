"use client"

import { AlertTriangle, ArrowDownWideNarrow, CalendarOff, CheckCircle2, ChevronRight, Loader2, Mail, Search, Send, UserPlus, Users, X } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useMemo, useState } from "react"

import {
  deriveTraineeStatus,
  getInitials,
  TRAINEE_STATUS_DOT,
  TRAINEE_STATUSES,
  traineeStatusLabel,
  weekPercent,
} from "@/components/coach/trainee-hub/trainee-status"
import { usePersistedCollapse } from "@/components/layout/use-persisted-collapse"
import { useLocale } from "@/components/providers/locale-provider"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { fetchCoachTrainees } from "@/lib/fitness/api"
import type { CoachTrainee } from "@/lib/fitness/types"
import { useInviteTrainee } from "@/lib/queries/coach"
import { useCoachData } from "@/lib/queries/coach-data"
import { queryKeys } from "@/lib/queries/keys"
import { cn } from "@/lib/utils"

import { selectRoster, type RosterFilter, type RosterSort, type ProgramFilter } from "./select-roster"

const statusStyle = {
  "on-track": "bg-success-soft text-success-text",
  behind: "bg-warning-soft text-warning-text",
  rest: "bg-muted text-muted-foreground",
}
const icons = { all: Users, "on-track": CheckCircle2, behind: AlertTriangle, rest: CalendarOff }
const rowLayout = "grid min-w-0 items-center gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_7rem_1rem] xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_9rem_8rem_1rem]"

function DirectoryRow({ trainee, showLast }: { trainee: CoachTrainee; showLast: boolean }) {
  const { locale, messages } = useLocale()
  const copy = messages.traineeHub
  const status = deriveTraineeStatus(trainee)
  const percent = weekPercent(trainee)
  const last = trainee.lastCheckInAt
  const label = traineeStatusLabel(status, messages)
  return (
    <li className="flex items-center gap-2 px-3 transition-colors hover:bg-surface-hover sm:px-5">
      <Link href={`/coach/trainees/${trainee.id}`} prefetch={false}
        className={cn(rowLayout, "flex-1 grid-cols-[minmax(0,1fr)_auto] gap-y-2 py-4 focus-visible:ring-2 focus-visible:ring-ring")}>
        <div className="flex min-w-0 items-center gap-3 max-lg:col-span-2">
          <Avatar className="size-10 shrink-0">
            <AvatarImage src={trainee.avatar || undefined} alt="" />
            <AvatarFallback className="bg-primary-soft text-sm font-semibold text-primary">{getInitials(trainee.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold">{trainee.name}</h3>
            <p className="truncate text-xs text-muted-foreground lg:hidden">{trainee.activeProgramName || copy.noProgram}</p>
            <p className="hidden truncate text-xs text-muted-foreground lg:block">{trainee.email}</p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground lg:hidden" aria-hidden />
        </div>
        <span className="hidden truncate text-sm lg:block" title={trainee.activeProgramName}>
          {trainee.activeProgramName || copy.noProgram}
        </span>
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap justify-between gap-x-2 text-xs tnum">
            <span>{percent === null ? copy.noSessionsThisWeek : copy.sessionsOf(trainee.thisWeekWorkouts, trainee.plannedSessionsPerWeek ?? 0)}</span>
            {percent !== null && <span className="font-semibold">{percent}%</span>}
          </div>
          {percent !== null && <Progress value={percent} aria-hidden className="h-1.5" />}
        </div>
        <div className={cn("text-xs text-muted-foreground xl:block xl:text-sm", showLast ? "max-xl:order-last max-xl:col-span-full" : "hidden")}>
          <span className="xl:hidden">{copy.lastCheckIn} · </span>
          {last ? <time dateTime={last.toISOString()}>{last.toLocaleDateString(locale === "vi" ? "vi-VN" : "en-US")}</time> : copy.never}
        </div>
        <span className={cn("inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", statusStyle[status])}>
          <span className={cn("size-1.5 shrink-0 rounded-full", TRAINEE_STATUS_DOT[status])} />{label}
        </span>
        <ChevronRight className="hidden size-4 text-muted-foreground lg:block" aria-hidden />
      </Link>
      <Button variant="ghost" size="icon" className="hidden shrink-0 rounded-xl text-muted-foreground lg:inline-flex" asChild>
        <a href={`mailto:${trainee.email}`} title={trainee.email} aria-label={copy.directory.email(trainee.name)}><Mail /></a>
      </Button>
    </li>
  )
}

function RosterRow({ active, trainee, compact = false }: { active: boolean; trainee: CoachTrainee; compact?: boolean }) {
  const { messages } = useLocale()
  const copy = messages.traineeHub
  const status = deriveTraineeStatus(trainee)
  const percent = weekPercent(trainee)

  return (
    <Link
      href={`/coach/trainees/${trainee.id}`}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      aria-label={compact ? trainee.name : undefined}
      title={compact ? trainee.name : undefined}
      className={cn(
        "group flex items-center gap-3 rounded-xl border px-3 py-3 transition-colors",
        active ? "border-primary/30 bg-primary-soft/60" : "border-transparent hover:bg-surface-hover",
        compact && "lg:justify-center lg:px-1 lg:py-2",
      )}
    >
      <Avatar className={cn("size-11 shrink-0", compact && "lg:size-9")}>
        <AvatarImage src={trainee.avatar ?? undefined} alt="" />
        <AvatarFallback className="bg-primary-soft text-sm font-semibold text-primary">{getInitials(trainee.name)}</AvatarFallback>
      </Avatar>
      <div className={cn("min-w-0 flex-1 space-y-1", compact && "lg:hidden")}>
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-foreground">{trainee.name}</span>
          <span
            className={cn("size-2 shrink-0 rounded-full", TRAINEE_STATUS_DOT[status])}
            title={traineeStatusLabel(status, messages)}
          />
        </span>
        <span className="block truncate text-xs text-muted-foreground">{trainee.activeProgramName ?? copy.noProgram}</span>
        <div className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
          {percent !== null ? <Progress aria-hidden="true" value={percent} className="h-1.5 min-w-0 max-w-20 flex-1 bg-border" /> : null}
          <span className="truncate tnum">{percent === null ? copy.noSessionsThisWeek : copy.percentThisWeek(percent)}</span>
        </div>
      </div>
      <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5", compact && "lg:hidden")} aria-hidden="true" />
    </Link>
  )
}

/**
 * The coach's trainees, searchable and filterable by this week's status. Sits
 * beside the open trainee on large screens and is the whole page on a phone.
 */
export function TraineeRoster({ initialTrainees }: { initialTrainees?: CoachTrainee[] }) {
  const { locale, messages } = useLocale()
  const copy = messages.traineeHub
  const ui = copy.directory
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()
  const traineesQuery = useCoachData(queryKeys.coach.trainees(), fetchCoachTrainees, initialTrainees)
  const inviteTrainee = useInviteTrainee()
  const trainees = traineesQuery.data
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<RosterFilter>("all")
  const [scope, setScope] = useState<ProgramFilter>("all")
  const [sort, setSort] = useState<RosterSort>("priority")
  const [manualInviteOpen, setManualInviteOpen] = useState(false)
  const [inviteIdentifier, setInviteIdentifier] = useState("")
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null)
  const inviteOpen = manualInviteOpen || searchParams.get("add") === "1"
  const activeId = pathname.match(/^\/coach\/trainees\/([^/]+)/)?.[1] ?? null
  const [collapsed] = usePersistedCollapse("yeahbuddy-coach-roster-collapsed")
  const compact = Boolean(activeId && collapsed)

  const closeInvite = () => {
    if (inviteTrainee.isPending) return
    setInviteIdentifier("")
    setInviteSuccess(null)
    setManualInviteOpen(false)
    setInviteError(null)
    if (searchParams.get("add")) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete("add")
      router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false })
    }
  }

  const handleInvite = async () => {
    if (!inviteIdentifier.trim() || inviteTrainee.isPending) return
    setInviteError(null)
    setInviteSuccess(null)
    try {
      const request = await inviteTrainee.mutateAsync(inviteIdentifier.trim())
      setInviteIdentifier("")
      setInviteSuccess(ui.sent(request.trainee.name))
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : ui.failed)
    }
  }

  const { counts, visible } = useMemo(
    () => selectRoster(trainees ?? [], query, scope, filter, sort, locale),
    [trainees, query, scope, filter, sort, locale],
  )
  const hasFilters = Boolean(query || filter !== "all" || scope !== "all")
  const reset = () => {
    setQuery("")
    setFilter("all")
    setScope("all")
  }
  const sidebar = Boolean(activeId)
  const total = trainees?.length ?? 0
  const summary = (
    <div role="group" aria-label={copy.hubSummaryTitle}
      className={cn("grid grid-cols-2", sidebar ? "gap-1.5" : "gap-2 lg:grid-cols-4 sm:gap-3")}>
      {(["all", ...TRAINEE_STATUSES] as const).map((key) => {
        const Icon = icons[key]
        const selected = filter === key
        return (
          <button key={key} type="button" aria-pressed={selected} onClick={() => setFilter(key)}
            className={cn("flex min-w-0 items-center rounded-2xl border text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              sidebar ? "min-h-11 gap-1.5 rounded-xl px-2 text-xs" : "gap-2 px-2 py-3 text-xs sm:px-3 lg:p-4 xl:gap-3 xl:text-sm",
              selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary/50")}>
            {!sidebar && <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl xl:size-11",
              selected ? "bg-primary-foreground/15" : key === "all" ? "bg-primary-soft text-primary" : statusStyle[key])}>
              <Icon aria-hidden className="size-5" />
            </span>}
            <span className={cn("flex min-w-0 flex-1", sidebar ? "items-center justify-between gap-1" : "flex-col gap-1")}>
              <span className={cn("font-medium", !selected && "text-muted-foreground")}>
                {key === "all" ? sidebar ? copy.filterAll : ui.all : traineeStatusLabel(key, messages)}
              </span>
              <span className={cn("font-bold tnum", !sidebar && "text-2xl leading-none xl:text-3xl")}>
                {traineesQuery.isPending ? "—" : counts[key]}
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )

  return (
    <div className={sidebar ? "flex max-h-[calc(100dvh-6rem)] flex-col" : "space-y-4"}>
      {!sidebar && summary}
      <div className={cn("flex min-h-0 flex-col bg-card", !sidebar && "overflow-hidden rounded-2xl border border-border")}>
        <div className={cn("space-y-3 border-b border-border p-3 sm:p-4", compact && "hidden")}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="flex flex-wrap items-center gap-x-2 text-base font-bold tracking-tight">
                {copy.listTitle}
                <span role="status" className="text-xs font-medium text-muted-foreground tnum">
                  {ui.results(visible.length, total)}
                </span>
              </h2>
              {!sidebar && <p className="mt-1 hidden text-xs text-muted-foreground lg:block">{ui.threshold}</p>}
            </div>
            <Button className={cn("shrink-0 rounded-xl", sidebar ? "size-11 p-0" : "max-sm:size-11 max-sm:p-0")}
              onClick={() => setManualInviteOpen(true)} aria-label={messages.shell.addClient} title={messages.shell.addClient}>
              <UserPlus />{!sidebar && <span className="hidden sm:inline">{messages.shell.addClient}</span>}
            </Button>
          </div>
          <div className={cn("grid min-w-0 grid-cols-2 items-center gap-2", !sidebar && "lg:grid-cols-[minmax(0,1fr)_11rem_12rem]")}>
            <div className={cn("relative col-span-2 min-w-0", !sidebar && "lg:col-span-1")}>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} type="search"
                placeholder={sidebar ? copy.searchPlaceholder : ui.hint} className="h-11 rounded-xl pl-9" aria-label={ui.search} />
            </div>
            <Select value={scope} onValueChange={(value) => setScope(value as ProgramFilter)}>
              <SelectTrigger aria-label={ui.program} className="w-full min-w-0 rounded-xl px-2 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{ui.programs}</SelectItem>
                <SelectItem value="assigned">{ui.assigned}</SelectItem>
                <SelectItem value="unassigned">{ui.unassigned}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={(value) => setSort(value as RosterSort)}>
              <SelectTrigger aria-label={ui.sort} className="w-full min-w-0 rounded-xl px-2 text-xs">
                {!sidebar && <ArrowDownWideNarrow className="hidden lg:block" aria-hidden />}<SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="priority">{ui.priority}</SelectItem>
                <SelectItem value="name">{ui.name}</SelectItem>
                <SelectItem value="recent">{ui.recent}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {sidebar && summary}
          {hasFilters && <Button variant="ghost" size="sm" className="text-primary" onClick={reset}><X />{ui.reset}</Button>}
        </div>
        <div className={cn(sidebar && "min-h-0 overflow-y-auto p-2")}>
          {traineesQuery.isPending ? (
            <div role="status" className="space-y-3 p-3">
              <span className="sr-only">{messages.common.loading}</span>
              {[1, 2, 3, 4].map(key => <Skeleton key={key} className="h-16 rounded-xl" />)}
            </div>
          ) : traineesQuery.isError ? (
            <div role="alert" className="space-y-3 p-4 text-center text-sm">
              {!compact && <p>{ui.loadError}</p>}
              <Button variant="outline" size="sm" className="px-1" onClick={() => void traineesQuery.refetch()}>{ui.retry}</Button>
            </div>
          ) : visible.length === 0 ? (
            <div className="space-y-3 px-2 py-10 text-center text-sm text-muted-foreground">
              {!compact && <p>{total === 0 ? messages.coach.noTrainees : messages.coach.noClientsMatch}</p>}
              {!total && <Button onClick={() => setManualInviteOpen(true)} aria-label={messages.shell.addClient}><UserPlus />{!compact && messages.shell.addClient}</Button>}
              {compact && hasFilters && <Button variant="ghost" size="icon" aria-label={ui.reset} onClick={reset}><X /></Button>}
            </div>
          ) : sidebar ? (
            <div className="space-y-1">
              {visible.map(trainee => <RosterRow key={trainee.id} active={trainee.id === activeId} trainee={trainee} compact={compact} />)}
            </div>
          ) : (
            <>
              <div aria-hidden className={cn(rowLayout, "hidden bg-muted/50 py-3 pl-5 pr-[4.5rem] text-xs font-semibold text-muted-foreground lg:grid")}>
                <span>{copy.title}</span><span>{ui.program}</span><span>{ui.progress}</span>
                <span className="hidden xl:inline">{copy.lastCheckIn}</span><span>{ui.status}</span>
              </div>
              <ul className="divide-y divide-border">
                {visible.map(trainee => <DirectoryRow key={trainee.id} trainee={trainee} showLast={sort === "recent"} />)}
              </ul>
            </>
          )}
        </div>
      </div>
      <Dialog open={inviteOpen} onOpenChange={(open) => { if (!open) closeInvite() }}>
        <DialogContent showCloseButton={!inviteTrainee.isPending} className="grid-cols-1 sm:max-w-md">
          <DialogHeader className="text-left">
            <DialogTitle>{messages.shell.addClient}</DialogTitle>
            <DialogDescription>{ui.invite}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void handleInvite() }}>
            <Input autoFocus aria-label={ui.contact} placeholder={ui.contact} value={inviteIdentifier}
              disabled={inviteTrainee.isPending} autoCapitalize="none"
              onChange={(event) => { setInviteIdentifier(event.target.value); setInviteSuccess(null); setInviteError(null) }} />
            {inviteError && <p role="alert" className="rounded-xl bg-destructive-soft p-3 text-sm text-destructive-text">{inviteError}</p>}
            {inviteSuccess && <p role="status" className="rounded-xl bg-success-soft p-3 text-sm text-success-text">{inviteSuccess}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={closeInvite} disabled={inviteTrainee.isPending}>{messages.common.cancel}</Button>
              <Button type="submit" disabled={!inviteIdentifier.trim() || inviteTrainee.isPending}>
                {inviteTrainee.isPending ? <Loader2 className="animate-spin" /> : <Send />}{ui.send}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
