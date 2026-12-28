"use client"

import { useState } from "react"
import { Archive, ArchiveRestore, CalendarDays, Copy, Dumbbell, Download, ExternalLink, Eye, MoreHorizontal, Pencil, Trash2, UserPlus } from "lucide-react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useLocale } from "@/components/providers/locale-provider"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { programLibraryMessages } from "@/lib/i18n/messages/program-library"
import { programTemplatesMessages } from "@/lib/i18n/messages/program-templates"
import { normalizeTrainingGoal, TRAINING_GOAL_OPTIONS } from "@/lib/training-goals"
import { cn } from "@/lib/utils"
import type { CoachProgram } from "@/lib/fitness/types"

function getInitials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((value) => value[0])
    .join("")
    .slice(0, 2)
}

interface ProgramCardProps {
  program: CoachProgram
  busy?: boolean
  canAssign?: boolean
  onEdit: () => void
  onView: () => void
  onAssign: () => void
  onDuplicate: () => void
  onArchive: () => void
  onRestore: () => void
  onDelete: () => void
  /** Opens the log export. The item is only offered while someone is assigned. */
  onExportLogs?: () => void
  /** The pointer or focus reached the card: a chance to warm up what Edit opens. */
  onIntent?: () => void
}

/**
 * Additional actions live in the top-right menu.
 * Archived programs are dimmed, edit/assign/duplicate are hidden; the menu
 * exposes Restore + Delete (Delete only when no assignments — proxy for draft).
 *
 * A trainee's personalized copy is badged, and stays deletable while assigned:
 * the copy is that trainee's alone, and the backend still refuses once it
 * holds logs.
 */
export function ProgramCard({
  program,
  busy,
  canAssign = true,
  onEdit,
  onView,
  onAssign,
  onDuplicate,
  onArchive,
  onRestore,
  onDelete,
  onExportLogs,
  onIntent,
}: ProgramCardProps) {
  const { locale, messages } = useLocale()
  const copy = programLibraryMessages[locale]
  const goal = TRAINING_GOAL_OPTIONS.find((option) => option.value === normalizeTrainingGoal(program.goal))?.[locale] ?? program.goal
  const level = programTemplatesMessages[locale].programTemplates.levels[program.difficulty]
  const [menuOpen, setMenuOpen] = useState(false)
  const assigned = program.assignedTrainees ?? []
  const isArchived = Boolean(program.archivedAt)
  const isPersonalizedCopy = Boolean(program.forkedFromProgramId)
  const canHardDelete = assigned.length === 0 || isPersonalizedCopy
  const spreadsheetId = program.googleSpreadsheetId
  const sheetUrl = spreadsheetId && /^[a-zA-Z0-9_-]{20,}$/.test(spreadsheetId)
    ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`
    : null

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/30 sm:p-5",
        busy && "pointer-events-none opacity-60",
        isArchived && "opacity-70",
      )}
      aria-busy={busy}
      inert={busy}
      onPointerEnter={onIntent}
      onFocus={onIntent}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 title={program.name} className="line-clamp-2 break-words text-lg font-bold leading-snug tracking-tight [overflow-wrap:anywhere]">{program.name}</h3>
            {isPersonalizedCopy ? (
              <Badge variant="micro" className="shrink-0 border-primary/20 bg-primary-soft text-primary">
                {messages.coach.programLibraryCopy.personalized}
              </Badge>
            ) : null}
            {isArchived ? (
              <Badge variant="micro" className="shrink-0 bg-muted text-muted-foreground">
                {copy.archived}
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{[goal, level].filter(Boolean).join(" · ")}</p>
        </div>

        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="-mr-1 -mt-1 text-muted-foreground hover:bg-muted" aria-label={`${copy.actions} · ${program.name}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {isArchived ? (
              <DropdownMenuItem onSelect={onRestore}>
                <ArchiveRestore className="h-4 w-4" />
                {messages.coach.restoreProgram}
              </DropdownMenuItem>
            ) : (
              <>
                <DropdownMenuItem onSelect={onDuplicate}>
                  <Copy className="h-4 w-4" />
                  {messages.coach.duplicate}
                </DropdownMenuItem>
                {onExportLogs && assigned.length > 0 ? (
                  <DropdownMenuItem onSelect={onExportLogs}>
                    <Download className="h-4 w-4" />
                    {copy.export}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onArchive}>
                  <Archive className="h-4 w-4" />
                  {copy.archive}
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem
              variant="destructive"
              disabled={!canHardDelete}
              onSelect={canHardDelete ? onDelete : undefined}
            >
              <Trash2 className="h-4 w-4" />
              {messages.coach.programLibraryCopy.deletePermanently}
            </DropdownMenuItem>
            {!canHardDelete && <p className="px-2 py-1.5 text-xs text-muted-foreground">{copy.blocked}</p>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Description */}
      <p className="line-clamp-2 [overflow-wrap:anywhere] text-sm leading-relaxed text-muted-foreground">
        {program.description || messages.coach.noDescription}
      </p>

      <div className="mt-auto grid grid-cols-2 divide-x divide-border rounded-xl bg-primary-soft py-3 text-primary">
        <span className="flex flex-wrap items-center justify-center gap-1.5 px-1 text-sm font-semibold tnum">
          <CalendarDays className="size-4" aria-hidden="true" />
          {messages.coach.weeks(program.duration)}
        </span>
        <span className="flex flex-wrap items-center justify-center gap-1.5 px-1 text-sm font-semibold tnum">
          <Dumbbell className="size-4" aria-hidden="true" />
          {messages.coach.daysPerWeek(program.workoutsPerWeek)}
        </span>
      </div>

      <div className="flex min-h-7 flex-wrap items-center gap-2.5">
        {assigned.length > 0 ? (
          <>
            <div className="flex -space-x-2">
              {assigned.slice(0, 4).map((trainee) => (
                <Avatar key={trainee.id} className="h-6 w-6 border-2 border-muted">
                  <AvatarImage alt="" src={trainee.avatar || undefined} />
                  <AvatarFallback className="bg-primary-soft text-micro font-semibold text-primary">
                    {getInitials(trainee.name)}
                  </AvatarFallback>
                </Avatar>
              ))}
            </div>
            <span className="min-w-0 truncate text-xs font-medium tnum text-muted-foreground">
              {assigned.length === 1 ? assigned[0].name : messages.coach.activeClientsCount(assigned.length)}
            </span>
          </>
        ) : (
          <span className="label-micro">{copy.unassigned}</span>
        )}
      </div>

      <time className="text-xs text-muted-foreground tnum" dateTime={program.createdAt.toISOString()}>
        {copy.created(program.createdAt.toLocaleDateString(locale === "vi" ? "vi-VN" : "en-US"))}
      </time>
      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        {isArchived ? (
          <Button variant="outline" className="flex-1 gap-1.5" onClick={onRestore}>
            <ArchiveRestore className="h-3.5 w-3.5" />
            {messages.coach.restoreProgram}
          </Button>
        ) : (
          <>
            <Button className="flex-1 gap-1.5 px-2" onClick={onEdit}>
              <Pencil aria-hidden="true" />
              {copy.edit}
            </Button>
            <Button variant="outline" className="flex-1 gap-1.5 px-2" onClick={onView}>
              <Eye aria-hidden="true" />
              {messages.coach.viewProgram}
            </Button>
            <Button variant="outline" disabled={!canAssign} className="flex-1 gap-1.5 px-2" onClick={onAssign}>
              <UserPlus aria-hidden="true" />
              {messages.coach.assign}
            </Button>
          </>
        )}
      </div>

      {sheetUrl ? (
        <Button variant="outline" className="w-full gap-1.5" asChild>
          <a href={sheetUrl} target="_blank" rel="noopener noreferrer" aria-label={`${messages.coach.openSourceSheet}: ${program.name}`}>
            <ExternalLink className="h-3.5 w-3.5" />
            {messages.coach.openSourceSheet}
          </a>
        </Button>
      ) : null}
    </div>
  )
}
