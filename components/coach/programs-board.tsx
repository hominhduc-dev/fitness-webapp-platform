"use client"

import { useMemo, useState } from "react"
import { cn } from "@/lib/utils"

import { ProgramEditorLazy } from "@/components/coach/program-editor-lazy"
import { COACH_DATA_STALE_TIME_MS, useCoachData, useCoachMutation } from "@/lib/queries/coach-data"
import { useExercises } from "@/lib/queries/exercises"
import { queryKeys } from "@/lib/queries/keys"
import { useQueryClient } from "@tanstack/react-query"
import { userQueryKey } from "@/lib/queries/scoped"
import { requireAccessToken } from "@/lib/queries/token"
import { useLocale } from "@/components/providers/locale-provider"
import { useAuth } from "@/components/providers/auth-provider"
import { AssignClientsDialog } from "@/components/coach/assign-clients-dialog"
import { CoachAIProgramDialog, type AIProgramDraft } from "@/components/coach/coach-ai-program-assistant"
import { ExportProgramLogsDialog } from "@/components/coach/export-program-logs-dialog"
import { ProgramImportItems, type ProgramImportSource } from "./import-program-menu"
import { ImportProgramDialog } from "@/components/coach/import-program-dialog"
import { groupProgramsByClient } from "@/components/coach/program-client-groups"
import { ProgramCard } from "@/components/coach/program-card"
import { ProgramViewerDialog } from "@/components/coach/program-viewer-dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { Select, SelectTrigger, SelectContent, SelectItem } from "@/components/ui/select"
import { normalizeTrainingGoal, TRAINING_GOAL_OPTIONS } from "@/lib/training-goals"
import { normalizeExerciseSearchText as fold } from "@/lib/exercise-search"
import { programLibraryMessages } from "@/lib/i18n/messages/program-library"
import { Switch } from "@/components/ui/switch"
import {
  archiveCoachProgram,
  createCoachProgram,
  deleteCoachProgram,
  fetchCoachProgram,
  fetchCoachPrograms,
  fetchCoachTrainees,
  restoreCoachProgram,
} from "@/lib/fitness/api"
import type {
  AssignedTrainee,
  CoachProgram,
  CoachTrainee,
  CreateCoachProgramInput,
  ExerciseVariationOption,
} from "@/lib/fitness/types"
import { ArrowDownWideNarrow, ChevronDown, ChevronRight, Library, ListRestart, Search, Pencil, Sparkles, Plus, Target, UserCheck, Users, type LucideIcon } from "lucide-react"
import { readSetIntensityAssignments } from "@/lib/workout/intensity-tag"
import { readSetTargets } from "@/lib/workout/per-set-target"

function FilterTrigger({ icon: Icon, label, active }: { icon: LucideIcon; label: string; active: boolean }) {
  return (
    <SelectTrigger
      aria-label={label}
      title={label}
      className={cn(
        "relative w-10 shrink-0 justify-center rounded-xl px-0 data-[size=default]:h-10 pointer-coarse:w-11 [&>svg:last-child]:hidden",
        active ? "border-primary/30 bg-primary-soft text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon aria-hidden="true" className="size-4.5 text-current" />
      {active && <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" aria-hidden="true" />}
    </SelectTrigger>
  )
}

function isoDate(value?: Date) {
  if (!value) return undefined
  const year = value.getFullYear()
  const month = String(value.getMonth() + 1).padStart(2, "0")
  const day = String(value.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

/** Build a CreateCoachProgramInput from an existing (fully-loaded) program. */
function toCreateInput(program: CoachProgram, name: string): CreateCoachProgramInput {
  return {
    name,
    description: program.description,
    difficulty: program.difficulty,
    duration: program.duration,
    goal: program.goal,
    assignToUserIds: [],
    workouts: program.workouts.map((workout) => ({
      name: workout.name,
      duration: workout.duration,
      scheduledDay: workout.scheduledDay,
      weekIndex: workout.weekIndex,
      scheduledDate: isoDate(workout.scheduledDate),
      exercises: workout.exercises.map((exercise) => ({
        variationId: exercise.variation.id,
        sets: exercise.sets.length || 3,
        reps: exercise.sets[0]?.targetReps ?? 8,
        repsMin: exercise.sets[0]?.targetRepsMin,
        weight: exercise.sets[0]?.weight,
        rir: exercise.sets[0]?.rir,
        restTime: exercise.restTime,
        // A copy keeps each set as it was: methods and the sets that differ from set 1.
        setIntensityTags: readSetIntensityAssignments(exercise.sets),
        setTargets: readSetTargets(exercise.sets),
      })),
    })),
  }
}

interface ProgramsBoardProps {
  exerciseOptions?: ExerciseVariationOption[]
  initialPrograms?: CoachProgram[]
  trainees?: CoachTrainee[]
}

export function ProgramsBoard({ exerciseOptions: initialExerciseOptions, initialPrograms, trainees: initialTrainees }: ProgramsBoardProps) {
  const { profile, session } = useAuth()
  const { messages, locale } = useLocale()
  const ui = programLibraryMessages[locale]
  const [search, setSearch] = useState("")
  const [goal, setGoal] = useState("all")
  const [status, setStatus] = useState("all")
  const [sort, setSort] = useState("newest")
  const [confirm, setConfirm] = useState<{ program: CoachProgram; action: "archive" | "delete" } | null>(null)
  const copy = messages.coach.programLibraryCopy
  const client = useQueryClient()
  const [assignTarget, setAssignTarget] = useState<CoachProgram | null>(null)
  const [viewTarget, setViewTarget] = useState<CoachProgram | null>(null)
  const [exportTarget, setExportTarget] = useState<CoachProgram | null>(null)
  const [editorTarget, setEditorTarget] = useState<"new" | string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importSource, setImportSource] = useState<ProgramImportSource | undefined>()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [viewMode, setViewMode] = useState<"library" | "clients">("library")
  const [expandedClientIds, setExpandedClientIds] = useState<Set<string>>(() => new Set())
  // Open with the trainee the editor had picked (null when none); undefined when closed.
  const [aiDialogTraineeId, setAiDialogTraineeId] = useState<string | null | undefined>(undefined)
  // The AI draft the import dialog reviews, until that dialog closes.
  const [aiDraft, setAiDraft] = useState<AIProgramDraft | null>(null)
  const closeEditor = () => setEditorTarget(null)
  const closeImport = () => {
    setImportOpen(false)
    setImportSource(undefined)
    setAiDraft(null)
  }
  const includePersonalized = viewMode === "clients"

  const programsQuery = useCoachData(
    queryKeys.coach.programs({ includeArchived: showArchived, includePersonalized }),
    (token) => fetchCoachPrograms(token, { includeArchived: showArchived, includePersonalized }),
    showArchived || includePersonalized ? undefined : initialPrograms,
  )
  const setPrograms = programsQuery.setData
  const traineesQuery = useCoachData(queryKeys.coach.trainees(), fetchCoachTrainees, initialTrainees)
  const trainees = traineesQuery.data ?? []
  // The 4k+ exercise catalogue is only needed by the import dialog. Program
  // cards and assignment actions should not pay that cost during initial load.
  const importExercisesQuery = useExercises(undefined, undefined, importOpen)
  const exerciseOptions = initialExerciseOptions?.length ? initialExerciseOptions : importExercisesQuery.data ?? []
  const createProgram = useCoachMutation(createCoachProgram)
  const archiveProgram = useCoachMutation(archiveCoachProgram)
  const restoreProgram = useCoachMutation(restoreCoachProgram)
  const deleteProgram = useCoachMutation(deleteCoachProgram)

  const clientsReady = traineesQuery.isSuccess
  const pending = programsQuery.isPending || (includePersonalized && traineesQuery.isPending)
  const query = fold(search)
  const filtered = Boolean(query || goal !== "all" || status !== "all")
  const resetFilters = () => {
    setSearch("")
    setGoal("all")
    setStatus("all")
    setSort("newest")
  }
  const programData = programsQuery.data
  const visiblePrograms = useMemo(() => {
    const matches = (value: string) => !query || fold(value).includes(query)
    return (programData ?? []).filter((program) => {
      if (program.archivedAt && !showArchived) return false
      if (goal !== "all" && normalizeTrainingGoal(program.goal) !== goal) return false
      if (status !== "all" && (status === "assigned") !== Boolean(program.assignedTrainees.length)) return false
      return includePersonalized || matches(program.name) || program.assignedTrainees.some((t) => matches(t.name))
    }).sort((a, b) => {
      if (sort === "alphabetical") return a.name.localeCompare(b.name, locale)
      const delta = b.createdAt.getTime() - a.createdAt.getTime()
      return sort === "oldest" ? -delta : delta
    })
  }, [programData, query, goal, status, sort, showArchived, includePersonalized, locale])
  const traineeData = traineesQuery.data
  // Only the "By client" view shows these groups.
  const clientProgramGroups = useMemo(
    () => includePersonalized
      ? groupProgramsByClient(visiblePrograms, traineeData ?? [], (value) => !query || fold(value).includes(query))
      : [],
    [includePersonalized, visiblePrograms, traineeData, query],
  )

  // The editor's own query, so a detail fetched ahead of time is the one it reads.
  const programDetailQuery = (programId: string) => ({
    queryKey: userQueryKey(queryKeys.coach.program(programId), profile?.id),
    queryFn: async () => fetchCoachProgram(await requireAccessToken(), programId),
    staleTime: COACH_DATA_STALE_TIME_MS,
  })

  // Opening the editor waits on its code and on the program's full detail, one
  // after the other. Starting both when the pointer reaches the card moves that
  // wait into the time it takes to reach the menu. The query is a no-op while
  // cached, and the import resolves once.
  const prefetchEditor = (programId: string) => {
    void import("@/components/coach/program-editor")
    void client.prefetchQuery(programDetailQuery(programId))
  }

  const handleDuplicate = async (program: CoachProgram) => {
    setBusyId(program.id)
    setError(null)
    try {
      // Re-fetch to make sure the full workout/exercise tree is loaded.
      const full = await client.fetchQuery(programDetailQuery(program.id))
      const created = await createProgram.mutateAsync([toCreateInput(full, ui.duplicate(program.name))])
      setPrograms((prev) => {
        const index = prev.findIndex((item) => item.id === program.id)
        const next = prev.slice()
        next.splice(index + 1, 0, created)
        return next
      })
    } catch (duplicateError) {
      setError(duplicateError instanceof Error ? duplicateError.message : ui.failed)
    } finally {
      setBusyId(null)
    }
  }

  const handleArchive = async (program: CoachProgram) => {
    setBusyId(program.id)
    setError(null)
    try {
      const updated = await archiveProgram.mutateAsync([program.id])
      setPrograms((prev) => {
        // If we're hiding archived, remove it from view; otherwise flip its state in place.
        if (!showArchived) return prev.filter((item) => item.id !== program.id)
        return prev.map((item) => (item.id === program.id ? updated : item))
      })
    } catch (archiveError) {
      setError(archiveError instanceof Error ? archiveError.message : ui.failed)
    } finally {
      setBusyId(null)
    }
  }

  const handleRestore = async (program: CoachProgram) => {
    setBusyId(program.id)
    setError(null)
    try {
      const updated = await restoreProgram.mutateAsync([program.id])
      setPrograms((prev) => prev.map((item) => (item.id === program.id ? updated : item)))
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : ui.failed)
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (program: CoachProgram) => {
    setBusyId(program.id)
    setError(null)
    try {
      await deleteProgram.mutateAsync([program.id])
      setPrograms((prev) => prev.filter((item) => item.id !== program.id))
    } catch (deleteError) {
      // 409 → backend refuses because program has assignments or logs.
      const fallback = ui.failed
      const message = deleteError instanceof Error ? deleteError.message : fallback
      setError(
        /assignment|log|archive/i.test(message)
          ? ui.blocked
          : message,
      )
    } finally {
      setBusyId(null)
    }
  }

  const handleAssigned = (programId: string, assignedTrainees: AssignedTrainee[]) => {
    setPrograms((prev) =>
      prev.map((item) => (item.id === programId ? { ...item, assignedTrainees, assignedTo: assignedTrainees.map(t => t.id) } : item)),
    )
  }

  const handleEditorSaved = (program: CoachProgram) => {
    setPrograms((prev) => {
      const existingIndex = prev.findIndex((item) => item.id === program.id)

      if (existingIndex < 0) {
        return [program, ...prev]
      }

      return prev.map((item) => (item.id === program.id ? program : item))
    })
  }

  const handleImported = (program: CoachProgram) => {
    setPrograms((prev) => [program, ...prev.filter((item) => item.id !== program.id)])
  }


  const toggleClientPrograms = (traineeId: string) => {
    setExpandedClientIds((current) => {
      const next = new Set(current)
      if (next.has(traineeId)) {
        next.delete(traineeId)
      } else {
        next.add(traineeId)
      }
      return next
    })
  }

  // One card for both views, so a client's program offers exactly the actions
  // the library does.
  const renderProgramCard = (program: CoachProgram) => (
    <ProgramCard
      key={program.id}
      program={program}
      busy={busyId === program.id}
      canAssign={clientsReady}
      onEdit={() => setEditorTarget(program.id)}
      onView={() => setViewTarget(program)}
      onAssign={() => setAssignTarget(program)}
      onDuplicate={() => void handleDuplicate(program)}
      onArchive={() => setConfirm({ program, action: "archive" })}
      onRestore={() => void handleRestore(program)}
      onDelete={() => setConfirm({ program, action: "delete" })}
      onExportLogs={() => setExportTarget(program)}
      onIntent={() => prefetchEditor(program.id)}
    />
  )

  const aiDialog = aiDialogTraineeId !== undefined && (
    <CoachAIProgramDialog
      initialTraineeId={aiDialogTraineeId}
      onClose={() => setAiDialogTraineeId(undefined)}
      onEditDraft={(draft) => {
        setAiDialogTraineeId(undefined)
        setAiDraft(draft)
        setImportOpen(true)
      }}
      open
      trainees={trainees}
    />
  )

  const editor =
    editorTarget === null ? null : (
      <ProgramEditorLazy
        initialExerciseOptions={exerciseOptions}
        initialTraineeOptions={trainees}
        programId={editorTarget === "new" ? undefined : editorTarget}
        onClose={closeEditor}
        onGenerateWithAI={
          clientsReady && editorTarget === "new"
            ? (traineeId) => {
                closeEditor()
                setAiDialogTraineeId(traineeId)
              }
            : undefined
        }
        onImportProgram={
          editorTarget === "new"
            ? (source) => {
                setImportSource(source)
                closeEditor()
                setImportOpen(true)
              }
            : undefined
        }
        onSaved={handleEditorSaved}
      />
    )

  const header = (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3" data-tour="coach-program-actions">
      <div className="grid w-full grid-cols-2 gap-1 rounded-xl bg-muted p-1 sm:mr-auto sm:w-auto" data-tour="coach-program-tabs">
        {(["library", "clients"] as const).map((mode) => {
          const Icon = mode === "library" ? Library : Users
          return (
            <Button
              key={mode}
              type="button"
              variant="ghost"
              aria-pressed={viewMode === mode}
              className="min-h-10 gap-1.5 whitespace-normal rounded-lg px-2 text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm sm:px-4 sm:text-sm"
              onClick={() => { setViewMode(mode); setStatus("all") }}
            >
              <Icon aria-hidden="true" className="size-4" />
              {mode === "library" ? copy.library : copy.byClient}
            </Button>
          )
        })}
      </div>
      <label className="flex min-h-10 select-none items-center gap-2 text-sm text-muted-foreground sm:mr-2">
        <Switch checked={showArchived} onCheckedChange={setShowArchived} />
        {copy.showArchived}
      </label>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button className="grow sm:grow-0"><Plus />{ui.create}<ChevronDown /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onSelect={() => setEditorTarget("new")}><Pencil />{ui.manual}</DropdownMenuItem>
          <DropdownMenuItem disabled={!clientsReady} onSelect={() => setAiDialogTraineeId(null)}><Sparkles />{ui.ai}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <ProgramImportItems onSelect={(source) => { setImportSource(source); setImportOpen(true) }} />
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="flex w-full min-w-0 items-center gap-1 sm:gap-2" role="group" aria-label={ui.filters}>
        <label className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 hidden size-4 -translate-y-1/2 text-muted-foreground sm:block" />
          <Input aria-label={ui.search} placeholder={ui.search} type="search" className="h-10 rounded-xl max-sm:px-2 max-sm:placeholder:text-transparent sm:pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          {!search && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-sm text-muted-foreground sm:hidden">{ui.shortSearch}</span>}
        </label>
        <Select value={goal} onValueChange={setGoal}>
          <FilterTrigger icon={Target} active={goal !== "all"} label={`${ui.goal} · ${goal === "all" ? ui.all : TRAINING_GOAL_OPTIONS.find(option => option.value === goal)?.[locale] ?? goal}`} />
          <SelectContent align="end">
            <SelectItem value="all">{ui.goal} · {ui.all}</SelectItem>
            {TRAINING_GOAL_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option[locale]}</SelectItem>)}
          </SelectContent>
        </Select>
        {!includePersonalized && (
          <Select value={status} onValueChange={setStatus}>
            <FilterTrigger icon={UserCheck} active={status !== "all"} label={`${ui.status} · ${status === "all" ? ui.all : status === "assigned" ? ui.assigned : ui.unassigned}`} />
            <SelectContent align="end">
              <SelectItem value="all">{ui.status} · {ui.all}</SelectItem>
              <SelectItem value="assigned">{ui.assigned}</SelectItem>
              <SelectItem value="unassigned">{ui.unassigned}</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Select value={sort} onValueChange={setSort}>
          <FilterTrigger icon={ArrowDownWideNarrow} active={sort !== "newest"} label={`${ui.sort} · ${sort === "newest" ? ui.newest : sort === "oldest" ? ui.oldest : ui.alphabetical}`} />
          <SelectContent align="end">
            <SelectItem value="newest">{ui.newest}</SelectItem>
            <SelectItem value="oldest">{ui.oldest}</SelectItem>
            <SelectItem value="alphabetical">{ui.alphabetical}</SelectItem>
          </SelectContent>
        </Select>
        {(filtered || sort !== "newest") && (
          <Button variant="ghost" size="icon" title={ui.reset} aria-label={ui.reset} onClick={resetFilters}>
            <ListRestart aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  )

  const noResults = includePersonalized ? !clientProgramGroups.length : !visiblePrograms.length
  return (
    <>
      {header}
      {error && <p role="alert" className="mb-4 rounded-xl bg-destructive-soft p-3 text-sm text-destructive-text">{error}</p>}
      {traineesQuery.isPending && <p role="status" className="mb-3 text-sm text-muted-foreground">{ui.loadingClients}</p>}
      {traineesQuery.isError && (
        <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-destructive-soft p-3 text-sm text-destructive-text">
          {ui.clientError}
          <Button variant="outline" onClick={() => void traineesQuery.refetch()}>{copy.retry}</Button>
        </div>
      )}
      {programsQuery.isError ? (
        <div role="alert" className="flex items-center justify-center gap-3 rounded-xl bg-destructive-soft p-4 text-destructive-text">
          {copy.error}
          <Button variant="outline" onClick={() => void programsQuery.refetch()}>{copy.retry}</Button>
        </div>
      ) : pending ? (
        <div role="status" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <span className="sr-only">{copy.loading}</span>
          {[0, 1, 2].map((key) => <Skeleton key={key} className="h-72 rounded-2xl" />)}
        </div>
      ) : includePersonalized && traineesQuery.isError ? null : noResults ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-4 py-12 text-center">
          <h3 className="mb-2 text-lg font-semibold">{filtered ? ui.noMatches : includePersonalized ? copy.noAssignments : messages.coach.noProgramsYet}</h3>
          {!filtered && <p className="mb-4 text-sm text-muted-foreground">{copy.empty}</p>}
          {filtered ? <Button variant="outline" onClick={resetFilters}>{ui.reset}</Button> : (
            <Button onClick={() => setEditorTarget("new")}>{ui.manual}</Button>
          )}
        </div>
      ) : viewMode === "library" ? (
        <div
          className="grid gap-4"
          data-tour="coach-program-library"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))" }}
        >
          {visiblePrograms.map(renderProgramCard)}
        </div>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {clientProgramGroups.map(({ trainee, programs: traineePrograms }) => {
              const isExpanded = expandedClientIds.has(trainee.id)

              return (
                <section key={trainee.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    aria-expanded={isExpanded}
                    onClick={() => toggleClientPrograms(trainee.id)}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                        {trainee.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-base font-bold">{trainee.name}</span>
                        <span className="mt-0.5 block truncate text-sm text-muted-foreground">{trainee.email}</span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <Badge variant="micro" className="bg-muted text-muted-foreground">
                        {ui.programs(traineePrograms.length)}
                      </Badge>
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      )}
                    </span>
                  </button>

                  {isExpanded && <div className="border-t border-border px-4 py-3">
                    <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }}>
                      {traineePrograms.map(renderProgramCard)}
                    </div>
                  </div>}
                </section>
              )
            })}

        </div>
      )}

      <Dialog open={Boolean(confirm)} onOpenChange={(open) => { if (!open) setConfirm(null) }}>
        {confirm && (
          <DialogContent className="sm:max-w-md">
            <DialogTitle>{confirm.action === "delete" ? ui.deleteTitle : ui.archiveTitle}</DialogTitle>
            <DialogDescription>
              <strong className="mb-2 block text-foreground [overflow-wrap:anywhere]">{confirm.program.name}</strong>
              {confirm.action === "delete" ? ui.deleteHint : ui.archiveHint}
            </DialogDescription>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirm(null)}>{messages.common.cancel}</Button>
              <Button variant={confirm.action === "delete" ? "destructive" : "default"} onClick={() => {
                if (confirm.action === "delete") void handleDelete(confirm.program)
                else void handleArchive(confirm.program)
                setConfirm(null)
              }}>
                {confirm.action === "delete" ? copy.deletePermanently : ui.archive}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <ProgramViewerDialog program={viewTarget} onClose={() => setViewTarget(null)} />

      {exportTarget ? (
        <ExportProgramLogsDialog
          key={exportTarget.id}
          assignedTrainees={exportTarget.assignedTrainees}
          programDuration={exportTarget.duration}
          programId={exportTarget.id}
          programName={exportTarget.name}
          programStartDate={exportTarget.startDate}
          open
          onOpenChange={(next) => {
            if (!next) setExportTarget(null)
          }}
        />
      ) : null}

      <AssignClientsDialog
        program={assignTarget}
        trainees={trainees}
        onClose={() => setAssignTarget(null)}
        onAssigned={handleAssigned}
      />

      {editor}
      {aiDialog}

      <ImportProgramDialog
        aiDraft={aiDraft}
        initialSource={importSource}
        exerciseOptions={exerciseOptions}
        onClose={closeImport}
        onImported={handleImported}
        open={importOpen}
        token={session?.access_token ?? ""}
        trainees={trainees}
      />
    </>
  )
}
