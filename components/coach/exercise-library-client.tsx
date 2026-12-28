"use client"

import { useMemo, useState, type ChangeEvent } from "react"
import { Download, Dumbbell, Loader2, Upload, UserRound } from "lucide-react"

import { ExerciseLibraryPanel, type ExerciseSaveData } from "@/components/admin/admin-exercises-panel"
import { useAuth } from "@/components/providers/auth-provider"
import { useCoachData, useCoachMutation } from "@/lib/queries/coach-data"
import { useExerciseAIDraft } from "@/lib/queries/exercises"
import { cn } from "@/lib/utils"
import { queryKeys } from "@/lib/queries/keys"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  fetchCoachExercises,
  fetchCoachExerciseImportRequests,
  createCoachExerciseRequest,
  deleteCoachExerciseRequest,
  importCoachExercisesRequest,
  requestCoachExerciseShareRequest,
  updateCoachExerciseRequest,
} from "@/lib/fitness/api"
import type { AdminExerciseItem, AdminExerciseImportRow } from "@/lib/admin/types"
import { EXERCISE_ACTIVITY_TYPES, MUSCLE_SLUGS, parseActivityType, parseMuscleSlugs } from "@/lib/fitness/muscle-profile"
import type { CoachExercise, CoachExerciseImportRequest } from "@/lib/fitness/types"

type ExerciseLibraryClientProps = {
  initialExercises?: CoachExercise[]
  initialImportRequests?: CoachExerciseImportRequest[]
}

type ExerciseImportIssue = {
  message: string
  rowNumber?: number
}

const EXERCISE_IMPORT_HEADERS = {
  activityType: ["activity type", "activity_type", "type", "loai hoat dong"],
  exerciseName: ["exercise name", "exercise_name", "exercise", "name", "ten bai tap", "ten"],
  equipment: ["equipment", "gear", "device", "dung cu", "thiet bi"],
  isDefault: ["is default", "is_default", "default", "mac dinh"],
  muscleGroup: ["muscle group", "musclegroup", "muscle_group", "body part", "bodypart", "nhom co"],
  primaryMuscles: ["primary muscles", "primary_muscles", "primary", "co chinh"],
  secondaryMuscles: ["secondary muscles", "secondary_muscles", "secondary", "co phu"],
  sortOrder: ["sort order", "sort_order", "order", "thu tu"],
  variationName: ["variation name", "variation_name", "variation", "bien the"],
} as const

const TEMPLATE_HEADERS = ["exercise_name", "muscle_group", "variation_name", "equipment", "activity_type", "primary_muscles", "secondary_muscles", "is_default", "sort_order"]

function normalizeImportHeader(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
}

function resolveImportColumn(value: unknown): keyof typeof EXERCISE_IMPORT_HEADERS | null {
  const normalizedValue = normalizeImportHeader(value)

  for (const [column, aliases] of Object.entries(EXERCISE_IMPORT_HEADERS) as ReadonlyArray<
    [keyof typeof EXERCISE_IMPORT_HEADERS, readonly string[]]
  >) {
    if (aliases.includes(normalizedValue)) {
      return column
    }
  }

  return null
}

function parseImportBoolean(value: unknown) {
  return ["1", "true", "yes", "y", "x"].includes(normalizeImportHeader(value))
}

function parseImportNumber(value: unknown) {
  const numericValue = Number(value)
  return Number.isFinite(numericValue) ? Math.max(0, Math.round(numericValue)) : undefined
}

function mapCoachExerciseToPanelItem(exercise: CoachExercise): AdminExerciseItem & { canManage: boolean } {
  return {
    activityType: exercise.activityType,
    canManage: exercise.canManage,
    createdAt: exercise.createdAt,
    createdBy: exercise.createdById
      ? {
          email: "",
          id: exercise.createdById,
          isActive: true,
          name: exercise.createdByName ?? "Coach",
          role: "coach",
        }
      : null,
    equipment: exercise.equipment,
    id: exercise.id,
    isDefault: exercise.variationName === "Default",
    media: exercise.media,
    movementPattern: exercise.movementPattern,
    muscleGroup: exercise.muscleGroup,
    name: exercise.name,
    // System exercises have no owner to share from; only the coach's own carry a status.
    shareReviewNote: exercise.shareReviewNote,
    shareStatus: exercise.source === "coach" ? exercise.shareStatus : undefined,
    updatedAt: exercise.updatedAt,
    usageCount: exercise.usageCount,
    variationName: exercise.variationName,
    primaryMuscles: exercise.primaryMuscles,
    secondaryMuscles: exercise.secondaryMuscles,
  }
}

function sortExercises(exercises: CoachExercise[]) {
  return exercises
    .slice()
    .sort((left, right) => left.muscleGroup.localeCompare(right.muscleGroup) || left.name.localeCompare(right.name))
}

export function ExerciseLibraryClient({ initialExercises, initialImportRequests }: ExerciseLibraryClientProps) {
  const { locale, messages } = useLocale()
  const copy = {
    downloadTemplateError: locale === "en" ? "Unable to create template file." : "Không thể tạo file mẫu.",
    emptyFile: locale === "en" ? "Selected file is empty." : "File được chọn đang trống.",
    missingColumns: (columns: string) =>
      locale === "en" ? `Missing required columns: ${columns}.` : `Thiếu cột bắt buộc: ${columns}.`,
    missingExerciseRow:
      locale === "en" ? "Missing exercise_name or muscle_group." : "Thiếu exercise_name hoặc muscle_group.",
    noRows: locale === "en" ? "No exercise rows found in this file." : "Không tìm thấy dòng bài tập nào trong file.",
    readFileError: locale === "en" ? "Unable to read selected file." : "Không thể đọc file đã chọn.",
    importDone: (created: number, skipped: number) =>
      locale === "en"
        ? `Added ${created} to your library${skipped ? `, skipped ${skipped} already in the library` : ""}. An admin will review them for the shared library.`
        : `Đã thêm ${created} bài vào thư viện của bạn${skipped ? `, bỏ qua ${skipped} bài đã có` : ""}. Admin sẽ duyệt để dùng chung.`,
    submitImportError: locale === "en" ? "Unable to import these exercises." : "Không thể import các bài tập này.",
    exerciseCreatedNotShared: (name: string) =>
      locale === "en"
        ? `Exercise created as private: the shared library already has "${name}", so it was not suggested for sharing.`
        : `Đã tạo bài riêng. Thư viện chung đã có "${name}" nên bài này không được gửi đề xuất dùng chung.`,
    exerciseCreatedAndOffered:
      locale === "en"
        ? "Exercise created. You can use it now; an admin will review it for the shared library."
        : "Đã tạo bài tập. Bạn dùng được ngay; admin sẽ duyệt để dùng chung.",
    shareRequested:
      locale === "en" ? "Sent for review. It stays yours until an admin shares it." : "Đã gửi admin duyệt. Bài vẫn là của riêng bạn cho tới khi được duyệt.",
    shareRequestError: locale === "en" ? "Unable to send this exercise for review." : "Không thể gửi bài tập này để duyệt.",
    exerciseUpdated: locale === "en" ? "Personal exercise updated." : "Đã cập nhật bài tập cá nhân.",
    exerciseCreated: locale === "en" ? "Personal exercise created." : "Đã tạo bài tập cá nhân.",
    saveExerciseError: locale === "en" ? "Unable to save personal exercise." : "Không thể lưu bài tập cá nhân.",
    exerciseDeleted: locale === "en" ? "Personal exercise deleted." : "Đã xoá bài tập cá nhân.",
    deleteExerciseError: locale === "en" ? "Unable to delete this exercise." : "Không thể xoá bài tập này.",
    pendingApproval: locale === "en" ? "Pending admin approval" : "Đang chờ admin duyệt",
    pendingRequestCount: (count: number) =>
      locale === "en"
        ? `${count} Excel import request${count === 1 ? "" : "s"} pending admin approval.`
        : `${count} yêu cầu import Excel đang chờ admin duyệt.`,
    importTitle: locale === "en" ? "Import exercises from Excel" : "Import bài tập từ Excel",
    importDescription:
      locale === "en"
        ? "The exercises go straight into your own library, ready for your programs. An admin then reviews them for the shared library."
        : "Bài tập vào thẳng thư viện riêng của bạn, dùng được ngay trong giáo án. Sau đó admin duyệt để đưa vào thư viện chung.",
    selectFile: locale === "en" ? "Select file" : "Chọn file",
    importHelp:
      locale === "en"
        ? "Required: exercise_name, muscle_group. Optional: variation_name, equipment, is_default, sort_order."
        : "Bắt buộc: exercise_name, muscle_group. Có thể thêm variation_name, equipment, is_default, sort_order.",
    downloadExcelTemplate: locale === "en" ? "Download Excel template" : "Tải file mẫu Excel",
    file: "File",
    validRows: locale === "en" ? "Valid rows" : "Dòng hợp lệ",
    issues: locale === "en" ? "Issues" : "Lỗi",
    readingFile: locale === "en" ? "Reading file..." : "Đang đọc file...",
    validationIssues: locale === "en" ? "Validation issues" : "Lỗi cần sửa",
    rowPrefix: (row: number) => (locale === "en" ? `Row ${row}: ` : `Dòng ${row}: `),
    preview: locale === "en" ? "Preview" : "Xem trước",
    previewDescription:
      locale === "en"
        ? "Rows naming an exercise the library already has are skipped."
        : "Dòng trùng với bài đã có trong thư viện sẽ được bỏ qua.",
    row: locale === "en" ? "Row" : "Dòng",
    exercise: locale === "en" ? "Exercise" : "Bài tập",
    muscleGroup: locale === "en" ? "Muscle group" : "Nhóm cơ",
    variation: "Variation",
    equipment: locale === "en" ? "Equipment" : "Thiết bị",
    noEquipment: locale === "en" ? "No equipment" : "Không có thiết bị",
    submitImport: locale === "en" ? "Import" : "Import",
    loadingExercises: locale === "en" ? "Loading exercise library..." : "Đang tải thư viện bài tập...",
    loadExercisesError: locale === "en" ? "Unable to load the exercise library." : "Không thể tải thư viện bài tập.",
    tryAgain: locale === "en" ? "Try again" : "Thử lại",
    allExercisesTab: locale === "en" ? "All" : "Tất cả",
    myExercisesTab: locale === "en" ? "My exercises" : "Bài tập của tôi",
    noMyExercises:
      locale === "en"
        ? "You haven't created any exercises yet. Use New exercise or Import Excel to add your own."
        : "Bạn chưa tạo bài tập nào. Dùng New exercise hoặc Import Excel để thêm bài của bạn.",
  }
  const profileId = useAuth().profile?.id
  // The coach's own exercises (private, pending, shared or declined) get their own tab.
  const [scope, setScope] = useState<"all" | "mine">("all")
  const exercisesQuery = useCoachData(queryKeys.coach.exercises(), fetchCoachExercises, initialExercises)
  const setExercises = exercisesQuery.setData
  const createExercise = useCoachMutation(createCoachExerciseRequest, ["coach", "exercises"])
  const updateExercise = useCoachMutation(updateCoachExerciseRequest, ["coach", "exercises"])
  const deleteExercise = useCoachMutation(deleteCoachExerciseRequest, ["coach", "exercises"])
  const importExercises = useCoachMutation(importCoachExercisesRequest, ["coach", "exercises"])
  const requestShare = useCoachMutation(requestCoachExerciseShareRequest, ["coach", "exercises"])
  const aiDraft = useExerciseAIDraft()
  const importRequestsQuery = useCoachData(queryKeys.coach.exerciseImportRequests(), fetchCoachExerciseImportRequests, initialImportRequests)
  const importRequests = importRequestsQuery.data ?? []
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false)
  const [importFileName, setImportFileName] = useState("")
  const [importRows, setImportRows] = useState<AdminExerciseImportRow[]>([])
  const [importIssues, setImportIssues] = useState<ExerciseImportIssue[]>([])
  const [importInputKey, setImportInputKey] = useState(0)
  const [actionKey, setActionKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const ownExerciseCount = useMemo(
    () => (exercisesQuery.data ?? []).filter((exercise) => profileId && exercise.createdById === profileId).length,
    [exercisesQuery.data, profileId],
  )
  const panelExercises = useMemo(
    () =>
      (exercisesQuery.data ?? [])
        .filter((exercise) => scope === "all" || (profileId && exercise.createdById === profileId))
        .map(mapCoachExerciseToPanelItem),
    [exercisesQuery.data, profileId, scope],
  )

  function resetImportState() {
    setImportFileName("")
    setImportRows([])
    setImportIssues([])
    setImportInputKey((key) => key + 1)
  }

  async function handleDownloadExerciseTemplate() {
    setActionKey("exercise-template-download")
    setError(null)

    try {
      const XLSX = await import("xlsx")
      const workbook = XLSX.utils.book_new()
      const exercisesSheet = XLSX.utils.aoa_to_sheet([
        TEMPLATE_HEADERS,
        ["Tempo Hack Squat", "Legs", "Default", "Machine", "strength", "quadriceps,gluteal", "hamstring", "TRUE", 0],
        ["Cable Row", "Back", "Wide Grip", "Cable", "strength", "upper-back", "biceps,forearm", "TRUE", 0],
      ])
      exercisesSheet["!cols"] = [{ wch: 28 }, { wch: 18 }, { wch: 20 }, { wch: 18 }, { wch: 16 }, { wch: 28 }, { wch: 28 }, { wch: 12 }, { wch: 12 }]
      XLSX.utils.book_append_sheet(workbook, exercisesSheet, "Exercises")
      XLSX.writeFile(workbook, "coach-exercise-import-template.xlsx")
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : copy.downloadTemplateError)
    } finally {
      setActionKey(null)
    }
  }

  async function handleImportFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return

    setActionKey("exercise-import-parse")
    setError(null)
    setNotice(null)

    try {
      const XLSX = await import("xlsx")
      const buffer = await file.arrayBuffer()
      const workbook = XLSX.read(buffer, { type: "array" })
      const worksheets = workbook.SheetNames.map((sheetName) => {
        const sheet = workbook.Sheets[sheetName]
        const rows = XLSX.utils.sheet_to_json<Array<string | number | null | undefined>>(sheet, {
          blankrows: false,
          defval: "",
          header: 1,
        })
        const header = rows[0] ?? []
        const columnMap = header.reduce<Partial<Record<keyof typeof EXERCISE_IMPORT_HEADERS, number>>>((result, cell, index) => {
          const column = resolveImportColumn(cell)
          if (column && typeof result[column] !== "number") result[column] = index
          return result
        }, {})
        return { columnMap, rows, sheetName }
      })
      const worksheet =
        worksheets.find((item) => item.sheetName.trim().toLowerCase() === "exercises") ??
        worksheets.find((item) => typeof item.columnMap.exerciseName === "number" && typeof item.columnMap.muscleGroup === "number")

      if (!worksheet || !worksheet.rows.length) {
        throw new Error(copy.emptyFile)
      }

      const { columnMap, rows } = worksheet
      const missingColumns = [
        typeof columnMap.exerciseName !== "number" ? "exercise_name" : null,
        typeof columnMap.muscleGroup !== "number" ? "muscle_group" : null,
        typeof columnMap.activityType !== "number" ? "activity_type" : null,
        typeof columnMap.primaryMuscles !== "number" ? "primary_muscles" : null,
        typeof columnMap.secondaryMuscles !== "number" ? "secondary_muscles" : null,
      ].filter(Boolean)

      if (missingColumns.length > 0) {
        throw new Error(copy.missingColumns(missingColumns.join(", ")))
      }

      const nextRows: AdminExerciseImportRow[] = []
      const nextIssues: ExerciseImportIssue[] = []

      rows.slice(1).forEach((row, index) => {
        const rowNumber = index + 2
        const exerciseName = String(row[columnMap.exerciseName as number] ?? "").trim()
        const muscleGroup = String(row[columnMap.muscleGroup as number] ?? "").trim()
        const variationNameIndex = columnMap.variationName
        const equipmentIndex = columnMap.equipment
        const isDefaultIndex = columnMap.isDefault
        const sortOrderIndex = columnMap.sortOrder
        const activityType = parseActivityType(row[columnMap.activityType as number])
        const primary = parseMuscleSlugs(row[columnMap.primaryMuscles as number])
        const secondary = parseMuscleSlugs(row[columnMap.secondaryMuscles as number])
        const rawVariationName = typeof variationNameIndex === "number" ? String(row[variationNameIndex] ?? "").trim() : ""
        const variationName = rawVariationName || "Default"
        const equipment = typeof equipmentIndex === "number" ? String(row[equipmentIndex] ?? "").trim() : ""
        const isDefault = typeof isDefaultIndex === "number" ? parseImportBoolean(row[isDefaultIndex]) : variationName === "Default"
        const sortOrder = typeof sortOrderIndex === "number" ? parseImportNumber(row[sortOrderIndex]) : undefined
        const isBlankRow = !exerciseName && !muscleGroup && !rawVariationName && !equipment && !activityType && !primary.muscles.length && !secondary.muscles.length

        if (isBlankRow) return

        if (!exerciseName || !muscleGroup) {
          nextIssues.push({ message: copy.missingExerciseRow, rowNumber })
          return
        }

        const overlap = primary.muscles.filter((slug) => secondary.muscles.includes(slug))
        if (!activityType || primary.invalid.length || secondary.invalid.length || overlap.length || (activityType === "strength" && !primary.muscles.length)) {
          nextIssues.push({
            message: `Muscle profile không hợp lệ${primary.invalid.length || secondary.invalid.length ? ` (slug lạ: ${[...primary.invalid, ...secondary.invalid].join(", ")})` : ""}${overlap.length ? ` (trùng primary/secondary: ${overlap.join(", ")})` : ""}. Activity types: ${EXERCISE_ACTIVITY_TYPES.join(", ")}; muscle slugs: ${MUSCLE_SLUGS.join(", ")}.`,
            rowNumber,
          })
          return
        }

        nextRows.push({
          activityType,
          exerciseName,
          equipment: equipment || undefined,
          isDefault,
          muscleGroup,
          primaryMuscles: primary.muscles,
          rowNumber,
          sortOrder,
          secondaryMuscles: secondary.muscles,
          variationName,
        })
      })

      if (!nextRows.length && !nextIssues.length) {
        nextIssues.push({ message: copy.noRows })
      }

      setImportFileName(file.name)
      setImportRows(nextRows)
      setImportIssues(nextIssues)
    } catch (importError) {
      setImportFileName(file.name)
      setImportRows([])
      setImportIssues([{ message: importError instanceof Error ? importError.message : copy.readFileError }])
    } finally {
      setActionKey(null)
    }
  }

  async function handleSubmitImportRequest() {
    if (!importRows.length || importIssues.length > 0) return

    setActionKey("exercise-import")
    setError(null)
    setNotice(null)

    try {
      const result = await importExercises.mutateAsync([importRows])
      await exercisesQuery.refetch()
      setNotice(copy.importDone(result.createdCount, result.skippedCount))
      setIsImportDialogOpen(false)
      resetImportState()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : copy.submitImportError)
    } finally {
      setActionKey(null)
    }
  }

  async function handleSaveExercise(data: ExerciseSaveData) {

    setActionKey(data.id ? `exercise-update-${data.id}` : "exercise-create")
    setError(null)
    setNotice(null)

    try {
      const payload = {
        activityType: data.activityType,
        equipment: data.equipment?.trim() || undefined,
        muscleGroup: data.muscleGroup.trim(),
        name: data.name.trim(),
        primaryMuscles: data.primaryMuscles,
        movementPattern: data.movementPattern,
        secondaryMuscles: data.secondaryMuscles,
        shareRequested: data.id ? undefined : data.shareRequested,
      }
      const savedExercise = data.id
        ? await updateExercise.mutateAsync([data.id, payload])
        : await createExercise.mutateAsync([payload])

      setExercises((current) =>
        sortExercises(data.id ? current.map((exercise) => (exercise.id === savedExercise.id ? savedExercise : exercise)) : [savedExercise, ...current]),
      )
      setNotice(
        data.id
          ? copy.exerciseUpdated
          : savedExercise.shareSkippedDuplicateOf
            ? copy.exerciseCreatedNotShared(savedExercise.shareSkippedDuplicateOf)
            : data.shareRequested
              ? copy.exerciseCreatedAndOffered
              : copy.exerciseCreated,
      )
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : copy.saveExerciseError)
      throw saveError
    } finally {
      setActionKey(null)
    }
  }

  async function handleRequestShare(exercise: AdminExerciseItem) {
    setActionKey(`exercise-share-${exercise.id}`)
    setError(null)
    setNotice(null)

    try {
      const updated = await requestShare.mutateAsync([exercise.id])
      setExercises((current) => current.map((item) => (item.id === updated.id ? updated : item)))
      setNotice(copy.shareRequested)
    } catch (shareError) {
      setError(shareError instanceof Error ? shareError.message : copy.shareRequestError)
    } finally {
      setActionKey(null)
    }
  }

  async function handleBulkDeleteExercises(ids: string[]) {
    if (!ids.length) return
    setActionKey("exercise-bulk-delete")
    setError(null)
    setNotice(null)
    try {
      const results = await Promise.allSettled(
        ids.map((id) => deleteExercise.mutateAsync([id])),
      )
      const deletedCount = results.filter((r) => r.status === "fulfilled").length
      const skippedCount = results.length - deletedCount
      const deletedIds = ids.filter((_, i) => results[i].status === "fulfilled")
      const deletedSet = new Set(deletedIds)
      setExercises((current) => current.filter((item) => !deletedSet.has(item.id)))
      setNotice(
        locale === "en"
          ? `Deleted ${deletedCount} exercise(s)${skippedCount ? `, skipped ${skippedCount} in use` : ""}.`
          : `Đã xóa ${deletedCount} bài tập${skippedCount ? `, bỏ qua ${skippedCount} đang dùng` : ""}.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.deleteExerciseError)
    } finally {
      setActionKey(null)
    }
  }

  async function handleDeleteExercise(exercise: AdminExerciseItem) {

    setActionKey(`exercise-delete-${exercise.id}`)
    setError(null)
    setNotice(null)

    try {
      await deleteExercise.mutateAsync([exercise.id])
      setExercises((current) => current.filter((item) => item.id !== exercise.id))
      setNotice(copy.exerciseDeleted)
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : copy.deleteExerciseError)
      throw deleteError
    } finally {
      setActionKey(null)
    }
  }

  const pendingImportRequests = importRequests.filter((request) => request.status === "pending")

  return (
    <div className="space-y-4">
      {error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive-text">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="rounded-lg border border-primary/20 bg-primary-soft px-4 py-3 text-sm text-primary">
          {notice}
        </div>
      ) : null}
      {pendingImportRequests.length > 0 ? (
        <div className="rounded-lg border border-border bg-card px-4 py-3">
          <p className="label-micro text-muted-foreground">{copy.pendingApproval}</p>
          <p className="mt-1 text-sm text-foreground">
            {copy.pendingRequestCount(pendingImportRequests.length)}
          </p>
        </div>
      ) : null}

      {exercisesQuery.isPending ? (
        <div className="flex min-h-56 items-center justify-center rounded-lg border border-border bg-card" role="status">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {copy.loadingExercises}
          </div>
        </div>
      ) : exercisesQuery.isError ? (
        <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-lg border border-destructive/30 bg-destructive-soft px-4 text-center">
          <p className="text-sm text-destructive-text">{copy.loadExercisesError}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void exercisesQuery.refetch()}>
            {copy.tryAgain}
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4" role="group" aria-label={messages.coach.exerciseLibraryTitle}>
            {(["all", "mine"] as const).map((value) => {
              const Icon = value === "all" ? Dumbbell : UserRound
              const count = value === "all" ? exercisesQuery.data?.length ?? 0 : ownExerciseCount
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={scope === value}
                  onClick={() => setScope(value)}
                  className={cn(
                    "flex min-w-0 items-center gap-2 rounded-2xl border bg-card p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring sm:gap-3 sm:p-4",
                    scope === value ? "border-primary/50 ring-1 ring-primary/20" : "border-border hover:border-primary/30",
                  )}
                >
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl sm:size-11", scope === value ? "bg-primary text-primary-foreground" : "bg-primary-soft text-primary")}>
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-muted-foreground sm:text-sm">
                      {value === "all" ? copy.allExercisesTab : copy.myExercisesTab}
                    </span>
                    <span className="block text-xl font-bold tracking-tight tnum sm:text-2xl">{count.toLocaleString(locale)}</span>
                  </span>
                </button>
              )
            })}
          </div>
          {scope === "mine" && ownExerciseCount === 0 ? (
            <p className="rounded-lg border border-dashed border-border bg-card px-4 py-3 text-sm text-muted-foreground">{copy.noMyExercises}</p>
          ) : null}
          <ExerciseLibraryPanel
            hideLibraryHeading
            actionKey={actionKey}
            exercises={panelExercises}
            locale={locale}
            onDelete={handleDeleteExercise}
            onBulkDelete={handleBulkDeleteExercises}
            onDownloadTemplate={() => void handleDownloadExerciseTemplate()}
            onImport={() => setIsImportDialogOpen(true)}
            onRequestShare={handleRequestShare}
            onAiDraft={aiDraft.mutateAsync}
            onSave={handleSaveExercise}
          />
        </>
      )}

      <Dialog
        open={isImportDialogOpen}
        onOpenChange={(open) => {
          setIsImportDialogOpen(open)
          if (!open) resetImportState()
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{copy.importTitle}</DialogTitle>
            <DialogDescription>
              {copy.importDescription}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4">
              <Label htmlFor="coach-exercise-import-file">{copy.selectFile}</Label>
              <Input
                key={importInputKey}
                id="coach-exercise-import-file"
                type="file"
                accept=".xlsx,.xls,.csv"
                className="mt-2"
                onChange={(event) => void handleImportFileChange(event)}
              />
              <p className="mt-2 text-xs text-muted-foreground">
                {copy.importHelp}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3 bg-transparent"
                onClick={() => void handleDownloadExerciseTemplate()}
                disabled={actionKey === "exercise-template-download"}
              >
                {actionKey === "exercise-template-download" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {copy.downloadExcelTemplate}
              </Button>
            </div>

            {importFileName ? (
              <div className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{copy.file}</p>
                  <p className="mt-1 truncate text-sm font-medium">{importFileName}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{copy.validRows}</p>
                  <p className="mt-1 text-sm font-medium">{importRows.length}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{copy.issues}</p>
                  <p className="mt-1 text-sm font-medium">{importIssues.length}</p>
                </div>
              </div>
            ) : null}

            {actionKey === "exercise-import-parse" ? (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{copy.readingFile}</span>
              </div>
            ) : null}

            {importIssues.length ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive-soft p-4">
                <h4 className="text-sm font-semibold">{copy.validationIssues}</h4>
                <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                  {importIssues.slice(0, 8).map((issue, index) => (
                    <p key={`${issue.rowNumber ?? "general"}-${index}`}>
                      {issue.rowNumber ? copy.rowPrefix(issue.rowNumber) : ""}
                      {issue.message}
                    </p>
                  ))}
                </div>
              </div>
            ) : null}

            {importRows.length ? (
              <div className="rounded-lg border border-border bg-card">
                <div className="border-b border-border px-4 py-3">
                  <h4 className="text-sm font-semibold">{copy.preview}</h4>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {copy.previewDescription}
                  </p>
                </div>
                <div className="max-h-80 overflow-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-muted/30 text-left text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">{copy.row}</th>
                        <th className="px-4 py-2">{copy.exercise}</th>
                        <th className="px-4 py-2">{copy.muscleGroup}</th>
                        <th className="px-4 py-2">{copy.variation}</th>
                        <th className="px-4 py-2">{copy.equipment}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importRows.slice(0, 8).map((row) => (
                        <tr key={`${row.rowNumber}-${row.exerciseName}-${row.variationName}`} className="border-t border-border">
                          <td className="px-4 py-2 text-muted-foreground">{row.rowNumber}</td>
                          <td className="px-4 py-2 font-medium">{row.exerciseName}</td>
                          <td className="px-4 py-2">{row.muscleGroup}</td>
                          <td className="px-4 py-2">{row.variationName}</td>
                          <td className="px-4 py-2 text-muted-foreground">{row.equipment ?? copy.noEquipment}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsImportDialogOpen(false)} disabled={actionKey === "exercise-import"}>
              {messages.common.cancel}
            </Button>
            <Button onClick={() => void handleSubmitImportRequest()} disabled={actionKey === "exercise-import" || !importRows.length || importIssues.length > 0}>
              {actionKey === "exercise-import" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {copy.submitImport}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
