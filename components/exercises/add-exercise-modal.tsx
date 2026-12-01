"use client"

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { Check, Pencil, Plus, Search, SlidersHorizontal, X } from "lucide-react"
import type { ReactNode } from "react"

import type { ExerciseFormModalProps, ExerciseSaveData } from "@/components/admin/admin-exercises-panel"
import type { AdminExerciseItem } from "@/lib/admin/types"
import { useAuth } from "@/components/providers/auth-provider"
import { useToast } from "@/components/providers/toast-provider"

import { MuscleMapPair } from "@/components/body/muscle-map-pair"
import { ExerciseThumbnail } from "@/components/exercises/exercise-thumbnail"
import type { MuscleSlug as MapMuscleSlug } from "@/components/body/muscle-map"
import { useLocale } from "@/components/providers/locale-provider"
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogHeader } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import {
  compileExerciseSearch,
  createExerciseSearchDocument,
  filterExerciseSearch,
  matchesExerciseSearchDocument,
  sortByExerciseRelevance,
} from "@/lib/exercise-search"
import { EXERCISE_ACTIVITY_TYPES, MUSCLE_SLUGS } from "@/lib/fitness/muscle-profile"
import { muscleGroupFromSlug, muscleGroupToSlugs } from "@/lib/fitness/muscle-map"
import type { ExerciseActivityType, ExerciseVariationOption, MuscleSlug } from "@/lib/types"
import { cn } from "@/lib/utils"

// Loaded on demand: only coaches building a program ever open the form.
const ExerciseFormModal = dynamic(
  () => import("@/components/admin/admin-exercises-panel").then((module) => module.ExerciseFormModal),
  { ssr: false },
)

type AddExerciseModalProps = {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Full exercise library to browse. */
  exercises: ExerciseVariationOption[]
  /** Variation id of the exercise being swapped — highlighted as "current". */
  currentVariationId?: string
  /** Variation ids already in the routine — rendered as "added" and non-pickable. */
  existingVariationIds: string[]
  /** Omit selection callbacks to browse the library without adding an exercise. */
  onPick?: (option: ExerciseVariationOption) => void
  /** When supplied, stage multiple selections until the user confirms. */
  onPickMany?: (options: ExerciseVariationOption[]) => void
  onClose: () => void
  title?: string
  loading?: boolean
  error?: string
  mobileSheet?: boolean
  /** Optional footer slot (e.g. a "Create custom exercise" action). */
  footer?: ReactNode
  /**
   * Lets the user add an exercise the library lacks, prefilled with the search.
   * The new exercise is picked straight away (or selected, in multi-pick mode).
   */
  createExercise?: (data: ExerciseSaveData) => Promise<ExerciseVariationOption>
  /** Offers the AI pre-fill in the create form; only with `createExercise`. */
  draftExercise?: ExerciseFormModalProps["onAiDraft"]
  /**
   * Lets a coach edit an exercise of their own that is not shared yet
   * (`canManage`). Resolves with the updated option.
   */
  updateExercise?: (exerciseId: string, data: ExerciseSaveData) => Promise<ExerciseVariationOption>
  /** Told about an edited exercise, so a routine already holding it can refresh its card. */
  onExerciseUpdated?: (option: ExerciseVariationOption) => void
}

type ExerciseScope = "all" | "mine"
const MOBILE_SEARCH_PAGE_SIZE = 40

/** The edit form's starting values, from the option the picker lists. */
function toExerciseFormItem(option: ExerciseVariationOption): AdminExerciseItem {
  return {
    activityType: option.activityType,
    createdAt: new Date(),
    createdBy: null,
    equipment: option.equipment,
    id: option.exerciseId,
    isDefault: option.isDefault,
    media: option.media,
    movementPattern: option.movementPattern,
    muscleGroup: option.muscleGroup,
    name: option.exerciseName,
    primaryMuscles: option.primaryMuscles,
    secondaryMuscles: option.secondaryMuscles,
    updatedAt: new Date(),
    usageCount: 0,
    variationName: option.variationName,
  }
}

/**
 * Shared "browse library → pick an exercise" modal used by every routine /
 * workout builder (coach program editor, trainee routine board, weekly
 * schedule, in-session add). Renders as a fixed overlay so it works nested
 * inside both the custom routine dialogs and Radix dialogs.
 */
export function AddExerciseModal({
  open = true,
  onOpenChange,
  exercises: libraryExercises,
  currentVariationId,
  existingVariationIds,
  onPick,
  onPickMany,
  onClose,
  title,
  loading = false,
  error,
  mobileSheet = false,
  footer,
  createExercise,
  draftExercise,
  updateExercise,
  onExerciseUpdated,
}: AddExerciseModalProps) {
  const { locale, messages } = useLocale()
  const profileId = useAuth().profile?.id
  const { toast } = useToast()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<ExerciseVariationOption | null>(null)
  const [savingExercise, setSavingExercise] = useState(false)
  // A coach's own exercises get their own tab; only coaches can create them.
  const offersOwnExercises = Boolean(createExercise || updateExercise)
  const [scope, setScope] = useState<ExerciseScope>("all")
  // Shown until the refetched catalogue includes them.
  const [createdOptions, setCreatedOptions] = useState<ExerciseVariationOption[]>([])
  // Edited exercises, shown over the catalogue's copy until it refetches.
  const [editedOptions, setEditedOptions] = useState<Record<string, ExerciseVariationOption>>({})
  const exercises = useMemo(
    () => {
      const pending = createdOptions.filter((created) => !libraryExercises.some((exercise) => exercise.id === created.id))
      const all = pending.length > 0 ? [...pending, ...libraryExercises] : libraryExercises
      return Object.keys(editedOptions).length > 0 ? all.map((exercise) => editedOptions[exercise.id] ?? exercise) : all
    },
    [createdOptions, editedOptions, libraryExercises],
  )
  const isOwnExercise = (exercise: ExerciseVariationOption) =>
    Boolean(profileId && exercise.createdById === profileId)
  const exerciseById = useMemo(() => new Map(exercises.map((exercise) => [exercise.id, exercise])), [exercises])
  const handleClose = () => { setSelectedIds([]); onOpenChange?.(false); onClose?.(); }
  const selectedExercises = useMemo(
    () => selectedIds
      .filter((id) => !existingVariationIds.includes(id))
      .map((id) => exerciseById.get(id))
      .filter((exercise): exercise is ExerciseVariationOption => Boolean(exercise)),
    [exerciseById, existingVariationIds, selectedIds],
  )
  const confirmSelection = () => {
    if (loading || selectedExercises.length === 0) return
    onPickMany?.(selectedExercises)
    handleClose()
  }
  const [query, setQuery] = useState("")
  const deferredQuery = useDeferredValue(query)
  const [muscle, setMuscle] = useState<"all" | MuscleSlug>("all")
  const [equipment, setEquipment] = useState("all")
  const [activityType, setActivityType] = useState<"all" | ExerciseActivityType>("all")
  const [showFilters, setShowFilters] = useState(false)
  const [resultLimit, setResultLimit] = useState(MOBILE_SEARCH_PAGE_SIZE)
  const inputRef = useRef<HTMLInputElement>(null)
  const currentRef = useRef<HTMLButtonElement>(null)
  const existingSet = useMemo(() => new Set(existingVariationIds), [existingVariationIds])
  const searchableExercises = useMemo(
    () => exercises.map((exercise) => ({
      document: createExerciseSearchDocument([
        exercise.displayName,
        exercise.name,
        exercise.exerciseName,
        exercise.variationName,
        exercise.muscleGroup,
        exercise.equipment,
      ]),
      exercise,
    })),
    [exercises],
  )
  const filterCopy = locale === "vi"
    ? {
        activity: "Hoạt động",
        allMuscles: "Tất cả nhóm cơ",
        done: "Áp dụng",
        equipment: "Thiết bị",
        filter: "Lọc bài tập",
        hint: "Chạm trực tiếp vào vùng cơ trên hình để lọc bài tập.",
        muscle: "Nhóm cơ",
        reset: "Đặt lại",
      }
    : {
        activity: "Activity",
        allMuscles: "All muscles",
        done: "Apply",
        equipment: "Equipment",
        filter: "Filter exercises",
        hint: "Tap a muscle region on the map to filter exercises.",
        muscle: "Muscle",
        reset: "Reset",
      }

  useEffect(() => {
    if (!mobileSheet) inputRef.current?.focus()
    requestAnimationFrame(() => {
      currentRef.current?.scrollIntoView({ block: "center" })
    })
  }, [mobileSheet])


  const NONE_EQUIPMENT = "__none__"

  const equipmentList = useMemo(() => {
    const set = new Set(exercises.map((exercise) => exercise.equipment))
    const hasNone = set.has(undefined) || set.has("")
    const named = Array.from(set).filter(Boolean).sort() as string[]
    return ["all", ...(hasNone ? [NONE_EQUIPMENT] : []), ...named]
  }, [exercises])

  const { visible, closeMatchesOnly } = useMemo(() => {
    const search = compileExerciseSearch(deferredQuery)
    const passesFilters = (exercise: ExerciseVariationOption) => {
      if (scope === "mine" && !(profileId && exercise.createdById === profileId)) return false
      if (muscle !== "all") {
        const explicitMuscles = [...exercise.primaryMuscles, ...exercise.secondaryMuscles]
        const targetMuscles = explicitMuscles.length > 0
          ? explicitMuscles
          : muscleGroupToSlugs(exercise.muscleGroup)
        if (!targetMuscles.includes(muscle)) return false
      }
      if (activityType !== "all" && exercise.activityType !== activityType) return false
      if (equipment !== "all") {
        if (equipment === NONE_EQUIPMENT) { if (exercise.equipment) return false }
        else if (exercise.equipment !== equipment) return false
      }
      return true
    }
    // Exact matches first; typo-tolerant only when they find nothing.
    const result = filterExerciseSearch(
      searchableExercises,
      search,
      ({ document, exercise }, fuzzy) => passesFilters(exercise) && matchesExerciseSearchDocument(document, search, { fuzzy }),
    )
    return {
      closeMatchesOnly: result.fuzzy,
      visible: sortByExerciseRelevance(result.items.map(({ exercise }) => exercise), deferredQuery, (exercise) => exercise.displayName ?? exercise.name),
    }
  }, [activityType, deferredQuery, equipment, muscle, profileId, scope, searchableExercises])

  const isSearchPending = query !== deferredQuery
  // Checked by exercise name: every variation of a match is the same exercise to the coach.
  const duplicateCandidates = useMemo(
    () => exercises.map((exercise) => ({ id: exercise.id, name: exercise.exerciseName })),
    [exercises],
  )

  /** "Use this one" from the create form: pick the library exercise instead of a copy. */
  function useExistingExercise(id: string) {
    const option = exercises.find((exercise) => exercise.id === id)
    if (!option) return
    setCreating(false)
    setQuery("")
    if (onPickMany) setSelectedIds((current) => (current.includes(id) ? current : [...current, id]))
    else onPick?.(option)
  }

  async function handleCreateExercise(data: ExerciseSaveData) {
    if (!createExercise) return
    setSavingExercise(true)
    try {
      const option = await createExercise(data)
      setCreatedOptions((current) => [option, ...current])
      setCreating(false)
      setQuery("")
      if (onPickMany) setSelectedIds((current) => [...current, option.id])
      else onPick?.(option)
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : messages.workoutPage.createExerciseError, tone: "error" })
    } finally {
      setSavingExercise(false)
    }
  }

  async function handleUpdateExercise(data: ExerciseSaveData) {
    if (!updateExercise || !editing) return
    setSavingExercise(true)
    try {
      const option = await updateExercise(editing.exerciseId, data)
      setEditedOptions((current) => ({ ...current, [option.id]: option }))
      setCreatedOptions((current) => current.map((created) => (created.id === option.id ? option : created)))
      onExerciseUpdated?.(option)
      setEditing(null)
      toast({ title: messages.workoutPage.exerciseUpdated(option.displayName ?? option.name), tone: "success" })
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : messages.workoutPage.updateExerciseError, tone: "error" })
    } finally {
      setSavingExercise(false)
    }
  }

  const createButton = createExercise ? (
    <button
      type="button"
      onClick={() => setCreating(true)}
      className="flex w-full items-center gap-3 px-[22px] py-3 text-left text-sm font-medium text-primary transition-colors hover:bg-muted"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-md border border-dashed border-primary/40">
        <Plus aria-hidden className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block truncate">{messages.workoutPage.createExercise(query.trim())}</span>
        <span className="block text-xs font-normal text-muted-foreground">{messages.workoutPage.createExerciseHint}</span>
      </span>
    </button>
  ) : null

  function toggleMuscle(slug: MapMuscleSlug) {
    if (!(MUSCLE_SLUGS as readonly string[]).includes(slug)) return
    setMuscle((current) => current === slug ? "all" : slug as MuscleSlug)
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[95]"
        className={cn(
          "z-[100] flex max-h-[82vh] w-full max-w-[480px] flex-col overflow-hidden p-0",
          mobileSheet && "mobile-sheet-rise max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-h-[min(780px,calc(100dvh-0.75rem-env(safe-area-inset-top)))] max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-2xl max-md:rounded-b-none max-md:pb-[env(safe-area-inset-bottom)]",
        )}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{title ?? messages.workoutPage.addExercise}</DialogTitle>
          <DialogDescription>{messages.workoutPage.searchShortPlaceholder}</DialogDescription>
        </DialogHeader>

        {/* Header */}
        <div className="border-b border-border px-[22px] pb-3 pt-5">
          <div className="mb-3.5 flex items-center justify-between">
            <h3 className="text-lg font-semibold text-foreground">{title ?? messages.workoutPage.addExercise}</h3>
            <div className="flex items-center gap-3">
              {onPickMany && (
                <Button type="button" size="sm" onClick={confirmSelection} disabled={loading || selectedExercises.length === 0}>
                  {messages.workoutPage.createSelection}
                </Button>
              )}
              <button
                type="button"
                aria-label={messages.workoutPage.cancel}
                onClick={handleClose}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="h-[18px] w-[18px]" />
              </button>
            </div>
          </div>
          <div className="mb-2.5 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-busy={isSearchPending}
                placeholder={messages.workoutPage.searchShortPlaceholder}
                className="pl-9"
              />
            </div>
            <button
              type="button"
              aria-label={filterCopy.filter}
              onClick={() => setShowFilters(true)}
              className={cn(
                "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors",
                showFilters || muscle !== "all" || equipment !== "all" || activityType !== "all"
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <SlidersHorizontal className="h-4 w-4" />
              {(muscle !== "all" || equipment !== "all" || activityType !== "all") && (
                <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-primary" />
              )}
            </button>
          </div>
          {offersOwnExercises ? (
            <div role="tablist" aria-label={messages.workoutPage.myExercisesTab} className="grid grid-cols-2 rounded-xl border-2 border-primary/40 bg-muted/40 p-1">
              {(["all", "mine"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={scope === value}
                  onClick={() => setScope(value)}
                  className={cn(
                    "h-8 pointer-coarse:h-10 rounded-lg text-sm transition-colors",
                    scope === value
                      ? "bg-primary font-semibold text-primary-foreground hover:bg-primary/90"
                      : "font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground",
                  )}
                >
                  {value === "all"
                    ? messages.workoutPage.allExercisesTab
                    : `${messages.workoutPage.myExercisesTab} (${exercises.filter(isOwnExercise).length})`}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* List */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
              {messages.workoutPage.loadingExercises}
            </div>
          ) : error && exercises.length === 0 ? (
            <p role="alert" className="px-[22px] py-12 text-center text-sm text-destructive-text">{error}</p>
          ) : visible.length === 0 ? (
            <>
              <div className="flex items-center justify-center px-[22px] py-12 text-center text-sm text-muted-foreground">
                {scope === "mine" && !query.trim() ? messages.workoutPage.noMyExercises : messages.workoutPage.noExercisesFound}
              </div>
              {createButton}
            </>
          ) : (
            <>
            {/* Offered first while searching, where a miss is most likely. */}
            {query.trim() && createButton ? <div className="border-b border-border">{createButton}</div> : null}
            {closeMatchesOnly ? (
              <p className="border-b border-border px-[22px] py-2 text-xs text-muted-foreground" aria-live="polite">
                {messages.workoutPage.closeExerciseMatches(deferredQuery.trim())}
              </p>
            ) : null}
            {
            (mobileSheet ? visible.slice(0, resultLimit) : visible).map((exercise, index) => {
              const added = existingSet.has(exercise.id)
              const selected = selectedIds.includes(exercise.id)
              const isCurrent = exercise.id === currentVariationId
              // Only the coach's own, not yet shared: once shared, other coaches rely on it.
              const canEdit = Boolean(updateExercise && exercise.canManage && isOwnExercise(exercise))
              const details = (
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-medium", isCurrent ? "text-primary" : "text-foreground")}>{exercise.displayName ?? exercise.name}</p>
                  <p className="mt-0.5 font-mono text-micro uppercase tracking-[0.08em] text-muted-foreground">
                    {exercise.muscleGroup}
                    {exercise.equipment ? ` · ${exercise.equipment}` : ""}
                    {!exercise.isDefault && exercise.variationName ? ` · ${exercise.variationName}` : ""}
                  </p>
                </div>
              )
              return (
                // The thumbnail is its own button (it opens the GIF/video), so it
                // sits beside the pick button rather than inside it.
                <div
                  key={exercise.id}
                  style={{ contentVisibility: "auto", containIntrinsicSize: "64px" }}
                  className={cn(
                    "flex w-full items-center gap-3 pl-[22px] transition-colors",
                    index < visible.length - 1 && "border-b border-border",
                    isCurrent || selected ? "bg-primary/8 ring-1 ring-inset ring-primary/25" : added ? "opacity-50" : "hover:bg-muted",
                  )}
                >
                <ExerciseThumbnail media={exercise.media} name={exercise.displayName ?? exercise.name} previewable />
                {onPick || onPickMany ? (
                <button
                  ref={isCurrent ? currentRef : undefined}
                  type="button"
                  disabled={added}
                  aria-pressed={onPickMany ? selected : undefined}
                  onClick={() => {
                    if (added) return
                    if (onPickMany) {
                      setSelectedIds((previous) => previous.includes(exercise.id)
                        ? previous.filter((id) => id !== exercise.id)
                        : [...previous, exercise.id])
                    } else onPick?.(exercise)
                  }}
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-3 py-3 text-left",
                    canEdit ? "pr-1" : "pr-[22px]",
                    added && "cursor-default",
                  )}
                >
                  {details}
                  {selected ? (
                    <Check aria-hidden className="size-5 shrink-0 text-primary" />
                  ) : isCurrent ? (
                    <span className="shrink-0 rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-micro font-medium uppercase tracking-wider text-primary">{messages.workoutPage.current}</span>
                  ) : added ? (
                    <span className="text-xs font-medium text-success-text">{messages.workoutPage.added}</span>
                  ) : (
                    <span className="text-lg leading-none text-muted-foreground">+</span>
                  )}
                </button>
                ) : <div className="min-w-0 flex-1 py-3 pr-[22px]">{details}</div>}
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => setEditing(exercise)}
                    aria-label={messages.workoutPage.editExercise(exercise.displayName ?? exercise.name)}
                    title={messages.workoutPage.editExercise(exercise.displayName ?? exercise.name)}
                    className="mr-3 inline-flex size-9 pointer-coarse:size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                  >
                    <Pencil aria-hidden className="size-4" />
                  </button>
                ) : null}
                </div>
              )
            })}
            {mobileSheet && visible.length > resultLimit ? (
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full"
                onClick={() => setResultLimit((limit) => limit + MOBILE_SEARCH_PAGE_SIZE)}
              >
                {messages.shell.moreExerciseResults}
              </Button>
            ) : null}
            {!query.trim() && createButton ? <div className="border-t border-border">{createButton}</div> : null}
            </>
          )}
        </div>

        {onPickMany && (
          <div className="shrink-0 border-t border-border px-[22px] py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button type="button" className="w-full" onClick={confirmSelection} disabled={loading || selectedExercises.length === 0}>
              {messages.workoutPage.addSelectedExercises(selectedExercises.length)}
            </Button>
          </div>
        )}
        {footer ? <div className="border-t border-border px-[22px] py-3">{footer}</div> : null}
      </DialogContent>

      {creating ? (
        <ExerciseFormModal
          allowMedia={false}
          initial={null}
          initialName={query.trim()}
          duplicateCandidates={duplicateCandidates}
          onUseExisting={useExistingExercise}
          locale={locale}
          offerShare
          onAiDraft={draftExercise}
          saving={savingExercise}
          stacked
          onClose={() => { if (!savingExercise) setCreating(false) }}
          onSave={(data) => void handleCreateExercise(data)}
        />
      ) : null}

      {editing ? (
        <ExerciseFormModal
          allowMedia={false}
          initial={toExerciseFormItem(editing)}
          locale={locale}
          saving={savingExercise}
          stacked
          onClose={() => { if (!savingExercise) setEditing(null) }}
          onSave={(data) => void handleUpdateExercise(data)}
        />
      ) : null}

      <Dialog open={showFilters} onOpenChange={setShowFilters}>
        <DialogContent
          showCloseButton={false}
          overlayClassName="z-[105]"
          className="z-[110] flex max-h-[92dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-3xl border border-border bg-background p-0 shadow-2xl sm:rounded-2xl"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{filterCopy.filter}</DialogTitle>
            <DialogDescription>{filterCopy.hint}</DialogDescription>
          </DialogHeader>
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <h4 id="exercise-filter-title" className="text-lg font-semibold text-foreground">{filterCopy.filter}</h4>
                <p className="mt-1 text-sm text-muted-foreground">{filterCopy.hint}</p>
              </div>
              <button
                type="button"
                aria-label={messages.workoutPage.cancel}
                onClick={() => setShowFilters(false)}
                className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4">
              <section>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="font-mono text-micro font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    {filterCopy.muscle}
                  </p>
                  <button
                    type="button"
                    onClick={() => setMuscle("all")}
                    className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:cursor-default disabled:opacity-40"
                    disabled={muscle === "all"}
                  >
                    {filterCopy.reset}
                  </button>
                </div>
                <div className="rounded-xl border border-border bg-card px-4 py-4">
                  <MuscleMapPair
                    size="md"
                    label={filterCopy.hint}
                    highlights={muscle === "all" ? {} : { [muscle]: "var(--primary)" }}
                    onMuscleClick={toggleMuscle}
                    className="mx-auto"
                  />
                </div>
                <p className="mt-2 text-center text-sm font-medium text-foreground">
                  {muscle === "all"
                    ? filterCopy.allMuscles
                    : `${muscleGroupFromSlug(muscle) ?? filterCopy.muscle} · ${muscle.replaceAll("-", " ")}`}
                </p>
              </section>

              <section>
                <p className="mb-2 font-mono text-micro font-medium uppercase tracking-[0.08em] text-muted-foreground">
                  {filterCopy.activity}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(["all", ...EXERCISE_ACTIVITY_TYPES] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setActivityType(type)}
                      className={cn(
                        "inline-flex h-8 items-center rounded-full border px-3 text-xs font-medium capitalize transition-colors",
                        activityType === type
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-background text-foreground hover:border-foreground/30",
                      )}
                    >
                      {type === "all" ? messages.workoutPage.all : type}
                    </button>
                  ))}
                </div>
              </section>

              {equipmentList.length > 2 ? (
                <section>
                  <p className="mb-2 font-mono text-micro font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    {filterCopy.equipment}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {equipmentList.map((eq) => (
                      <button
                        key={eq}
                        type="button"
                        onClick={() => setEquipment(eq)}
                        className={cn(
                          "inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-xs font-medium capitalize transition-colors",
                          equipment === eq
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-background text-foreground hover:border-foreground/30",
                        )}
                      >
                        {eq === "all" ? messages.workoutPage.all : eq === NONE_EQUIPMENT ? messages.workoutPage.bodyweight : eq}
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-border px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => {
                  setMuscle("all")
                  setActivityType("all")
                  setEquipment("all")
                }}
                className="h-10 rounded-lg border border-border bg-background text-sm font-semibold text-foreground transition-colors hover:bg-muted"
              >
                {filterCopy.reset}
              </button>
              <button
                type="button"
                onClick={() => setShowFilters(false)}
                className="h-10 rounded-lg bg-foreground text-sm font-semibold text-background transition-opacity hover:opacity-90"
              >
                {filterCopy.done}
              </button>
            </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  )
}
