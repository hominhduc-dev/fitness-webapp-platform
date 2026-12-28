"use client"

import {
  Activity,
  AlertCircle,
  ClipboardList,
  Download,
  Dumbbell,
  Flame,
  KeyRound,
  LayoutTemplate,
  Link2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ScrollText,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  Upload,
  UserRoundCheck,
  Users,
  Utensils,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useState, type ChangeEvent, type ReactNode } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { AdminExercisesPanel, type ExerciseSaveData } from "@/components/admin/admin-exercises-panel"
import { ExerciseShareReviewPanel } from "@/components/admin/exercise-share-review-panel"
import { AdminBroadcastPanel } from "@/components/admin/admin-broadcast-panel"
import { AdminIntegrationsPanel } from "@/components/admin/admin-integrations-panel"
import { FeedbackPanel } from "@/components/admin/feedback-panel"
import { AdminFoodsPanel } from "@/components/admin/admin-foods-panel"
import { CoachSignupsPanel } from "@/components/admin/coach-signups-panel"
import { ExerciseSyncReviewModal } from "@/components/admin/exercise-sync-review-modal"
import { useLocale } from "@/components/providers/locale-provider"
import { programTemplatesMessages } from "@/lib/i18n/messages/program-templates"
import { useToast } from "@/components/providers/toast-provider"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { FilterChip } from "@/components/ui/filter-chip"
import { IconTile } from "@/components/ui/icon-tile"
import { MetricCard } from "@/components/ui/metric-card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { InputWithIcon } from "@/components/ui/input-with-icon"
import { Label } from "@/components/ui/label"
import { Pagination, usePaginatedList } from "@/components/ui/pagination"
import { SkeletonCard } from "@/components/layout/trainee-loading-shell"
import { Skeleton } from "@/components/ui/skeleton"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import * as queries from "@/lib/queries/admin"
import type {
  AdminCoachRequest,
  AdminExerciseItem,
  AdminExerciseMediaFiles,
  AdminExerciseImportRow,
  AdminUserDetail,
  ExerciseSyncPreview,
  ExerciseSyncRow,
} from "@/lib/admin/types"
import { EXERCISE_ACTIVITY_TYPES, MUSCLE_SLUGS, parseActivityType, parseMuscleSlugs } from "@/lib/fitness/muscle-profile"
import type { UserRole } from "@/lib/types"

type ConfirmState =
  | {
      id: string
      kind: "connection" | "exercise" | "exercise-group" | "program" | "request"
      label: string
    }
  | {
      id: string
      kind: "exercise-groups"
      label: string
      muscleGroups: string[]
    }
  | null

type ExerciseFormState = {
  equipment: string
  id?: string
  muscleGroup: string
  name: string
  variationName: string
}
type ExerciseImportIssue = {
  message: string
  rowNumber?: number
}

type ExcelImportMode = "append" | "sync"

const EXERCISE_IMPORT_HEADERS = {
  activityType: ["activity type", "activity_type", "exercise type", "exercise_type", "type", "loai hoat dong"],
  exerciseName: [
    "exercise name",
    "exercise_name",
    "exercise",
    "name",
    "ten bai tap",
    "ten",
  ],
  equipment: ["equipment", "gear", "device", "dung cu", "thiet bi"],
  isDefault: ["is default", "is_default", "default", "mac dinh"],
  muscleGroup: ["muscle group", "musclegroup", "muscle_group", "body part", "bodypart", "nhom co"],
  primaryMuscles: ["primary muscles", "primary_muscles", "primary muscle group", "primary_muscle_group", "primary", "co chinh"],
  secondaryMuscles: ["secondary muscles", "secondary_muscles", "other muscles", "other_muscles", "secondary", "co phu"],
  sortOrder: ["sort order", "sort_order", "order", "thu tu"],
  variationName: ["variation name", "variation_name", "variation", "bien the"],
} as const

const EXERCISE_TEMPLATE_MUSCLE_GROUPS = [
  "Chest",
  "Back",
  "Legs",
  "Shoulders",
  "Arms",
  "Core",
  "Glutes",
  "Calves",
  "Cardio",
  "Other",
] as const

const EXERCISE_TEMPLATE_EQUIPMENT = [
  "Barbell",
  "Dumbbell",
  "Kettlebell",
  "Cable",
  "Machine",
  "Bodyweight",
  "Resistance Band",
  "EZ Bar",
  "Smith Machine",
  "Pull-up Bar",
  "Bench",
  "Medicine Ball",
  "TRX",
  "Other",
] as const

const EXERCISE_TEMPLATE_EXAMPLES = [
  ["Bench Press", "Default", "strength", "Barbell", "chest", "triceps,deltoids"],
  ["Bench Press", "Incline", "strength", "Dumbbell", "chest", "triceps,deltoids"],
  ["Lat Pulldown", "Wide Grip", "strength", "Cable", "upper-back", "biceps,forearm"],
  ["Plank", "Default", "strength", "Bodyweight", "abs", "obliques"],
] as const

const MUSCLE_SLUG_TO_GROUP: Partial<Record<(typeof MUSCLE_SLUGS)[number], string>> = {
  abs: "Core",
  adductors: "Legs",
  biceps: "Arms",
  calves: "Calves",
  chest: "Chest",
  deltoids: "Shoulders",
  forearm: "Arms",
  gluteal: "Glutes",
  hamstring: "Legs",
  "lower-back": "Back",
  obliques: "Core",
  quadriceps: "Legs",
  tibialis: "Legs",
  trapezius: "Back",
  triceps: "Arms",
  "upper-back": "Back",
}

function deriveMuscleGroup(primaryMuscles: string[], fallback?: string) {
  const primaryGroup = MUSCLE_SLUG_TO_GROUP[primaryMuscles[0] as (typeof MUSCLE_SLUGS)[number]]
  return fallback?.trim() || primaryGroup || "Other"
}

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
  const normalizedValue = normalizeImportHeader(value)
  return ["1", "true", "yes", "y", "x"].includes(normalizedValue)
}

function parseImportNumber(value: unknown) {
  const numericValue = Number(value)
  return Number.isFinite(numericValue) ? Math.max(0, Math.round(numericValue)) : undefined
}

/** Two-letter monogram, the fallback every admin avatar falls back to. */
function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
}

function roleBadgeVariant(role: UserRole) {
  switch (role) {
    case "admin":
      return "default"
    case "coach":
      return "secondary"
    default:
      return "outline"
  }
}

function requestBadgeVariant(status: AdminCoachRequest["status"]) {
  switch (status) {
    case "approved":
      return "default"
    case "rejected":
      return "destructive"
    default:
      return "secondary"
  }
}

function matchesSearch(parts: Array<string | undefined | null>, query: string) {
  if (!query.trim()) {
    return true
  }

  const normalizedQuery = query.trim().toLowerCase()
  const digitQuery = query.replace(/\D/g, "")

  return parts.some((part) => {
    if (!part) {
      return false
    }

    const normalizedPart = part.toLowerCase()

    if (normalizedPart.includes(normalizedQuery)) {
      return true
    }

    if (digitQuery && part.replace(/\D/g, "").includes(digitQuery)) {
      return true
    }

    return false
  })
}

function formatDateTime(value: Date | undefined, locale: "en" | "vi") {
  if (!value) {
    return locale === "en" ? "N/A" : "Không có"
  }

  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    year: "numeric",
  }).format(value)
}

function formatNumber(value: number, locale: "en" | "vi") {
  return new Intl.NumberFormat(locale === "vi" ? "vi-VN" : "en-US").format(value)
}

function AdminUserSelectLabel({ meta, name }: { meta?: string; name: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5 py-0.5">
      <span className="truncate text-sm font-medium leading-5 text-foreground">{name}</span>
      {meta ? <span className="truncate text-xs leading-4 text-muted-foreground">{meta}</span> : null}
    </span>
  )
}

// Admin chart buckets arrive as "Dec 28" (day) or "Dec" (month).
function adminChartLabel(label: string, locale: "en" | "vi") {
  if (locale !== "vi") return label
  const [month, day] = label.split(" ")
  const index = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(month)
  if (index < 0) return label
  return day ? `${day}/${index + 1}` : `T${index + 1}`
}

function ChartPanel({
  points,
  subtitle,
  title,
}: {
  points: Array<{ label: string; value: number }>
  subtitle: string
  title: string
}) {
  const { locale } = useLocale()
  const data = points.map((point) => ({ ...point, label: adminChartLabel(point.label, locale) }))

  return (
    <Card className="min-w-0 p-4">
      <h3 className="font-semibold">{title}</h3>
      <p className="mb-3 mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {data.slice(-2).reverse().map((bucket, i) => (
          <span key={bucket.label} className="flex items-center gap-1.5 border-border not-first:border-l not-first:pl-3">
            {bucket.label}
            <strong className={cn("font-mono tabular-nums", i === 0 && "text-xl text-foreground")}>
              {formatNumber(bucket.value, locale)}
            </strong>
          </span>
        ))}
      </div>

      {/* The bars were hand-drawn divs: no axis, no hover value, and nothing
          at all for a screen reader. Recharts is the project's chart stack;
          the table below is the text alternative, since a chart carries no
          accessible content of its own. */}
      {data.some((point) => point.value > 0) ? (
        <div aria-hidden className="h-28 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ bottom: 0, left: -12, right: 4, top: 4 }}>
              <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="var(--border)" />
              <XAxis
                axisLine={false}
                dataKey="label"
                dy={6}
                minTickGap={8}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                axisLine={false}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                tickLine={false}
                width={44}
              />
              <Tooltip
                cursor={{ fill: "var(--muted)" }}
                contentStyle={{
                  background: "var(--card)",
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  color: "var(--foreground)",
                  fontSize: 12,
                }}
              />
              <Bar name={title} dataKey="value" fill="var(--primary)" maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="flex h-28 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 p-3 text-center text-sm text-muted-foreground">
          {locale === "en" ? "No activity in this period." : "Chưa có hoạt động trong kỳ này."}
        </p>
      )}
      <div className="sr-only">
        <table>
          <caption>{`${title} — ${subtitle}`}</caption>
          <tbody>
            {data.map((point) => (
              <tr key={point.label}>
                <th scope="row">{point.label}</th>
                <td>{point.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/**
 * Empty state. The icon is the one place in a list where fitness iconography
 * earns its keep — nothing is repeating, so it reads as subject matter rather
 * than decoration.
 */
function EmptyState({ action, copy, icon: Icon }: { action?: ReactNode; copy: string; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
      {Icon ? <Icon aria-hidden className="size-8 text-muted-foreground/60" /> : null}
      <p className="text-sm text-muted-foreground">{copy}</p>
      {action}
    </div>
  )
}

/**
 * Account facts, label against value.
 *
 * The fixed label column is what makes this safe in both homes: the panel's
 * old `justify-between` let a long email or a date run back into its own
 * label, and there is far less room for that in the dialog.
 */
function UserDetailFacts({ locale, userDetail }: { locale: "en" | "vi"; userDetail: AdminUserDetail }) {
  const rows: Array<{ key: string; mono?: boolean; value: string }> = [
    { key: locale === "en" ? "Username" : "Tên đăng nhập", value: userDetail.user.username ?? "—" },
    { key: locale === "en" ? "Phone" : "Số điện thoại", mono: true, value: userDetail.user.phone ?? "—" },
    { key: locale === "en" ? "Coach" : "Huấn luyện viên", value: userDetail.assignedCoach?.name ?? "—" },
    { key: locale === "en" ? "Joined" : "Ngày tạo", mono: true, value: formatDateTime(userDetail.user.createdAt, locale) },
    { key: locale === "en" ? "Workouts" : "Buổi tập", mono: true, value: String(userDetail.user.stats.workoutLogs) },
    ...(userDetail.user.role === "coach"
      ? [{ key: locale === "en" ? "Clients" : "Học viên", mono: true, value: String(userDetail.user.stats.trainees) }]
      : []),
  ]

  return (
    <div className="divide-y divide-border/50 rounded-lg border border-border">
      {rows.map((row) => (
        <div key={row.key} className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 px-3 py-2.5 text-sm">
          <p className="label-micro text-muted-foreground">{row.key}</p>
          <p className={cn("min-w-0 text-right text-foreground [overflow-wrap:anywhere]", row.mono && "font-mono")}>{row.value}</p>
        </div>
      ))}
    </div>
  )
}

/**
 * Role selector. Three fixed options, so they get equal columns rather than
 * content-width chips — the widths stop shifting as the labels change.
 */
function UserDetailRolePicker({
  locale,
  onSelect,
  selectedRole,
}: {
  locale: "en" | "vi"
  onSelect: (role: UserRole) => void
  selectedRole: UserRole
}) {
  return (
    <div>
      <p className="label-micro mb-2 flex items-center gap-2 text-muted-foreground">
        <ShieldCheck aria-hidden className="size-4" />
        {locale === "en" ? "Role" : "Vai trò"}
      </p>
      <div className="grid grid-cols-3 gap-1.5">
        {(["trainee", "coach", "admin"] as const).map((role) => (
          <button
            key={role}
            type="button"
            // The pressed state is carried by colour alone otherwise, which
            // says nothing to a screen reader.
            aria-pressed={selectedRole === role}
            onClick={() => onSelect(role)}
            className={cn(
              "rounded-md px-1 py-2 text-xs font-medium transition-colors pointer-coarse:min-h-11",
              selectedRole === role
                ? "bg-foreground text-background"
                : "bg-muted text-muted-foreground hover:text-foreground",
            )}
          >
            {filterLabel(role, locale)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Manual password reset. Stacks below `sm` so the field keeps a usable width. */
function UserDetailPasswordReset({
  isPending,
  locale,
  onPasswordChange,
  onReset,
  password,
}: {
  isPending: boolean
  locale: "en" | "vi"
  onPasswordChange: (value: string) => void
  onReset: () => void
  password: string
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-4">
      <p className="label-micro mb-2 text-muted-foreground">
        {locale === "en" ? "Manual password reset" : "Đặt lại mật khẩu"}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          type="password"
          autoComplete="new-password"
          aria-label={locale === "en" ? "New password" : "Mật khẩu mới"}
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          placeholder={locale === "en" ? "New password" : "Mật khẩu mới"}
          className="flex-1"
        />
        <Button variant="outline" onClick={onReset} disabled={!password || isPending}>
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
          {locale === "en" ? "Reset" : "Đặt lại"}
        </Button>
      </div>
    </div>
  )
}

/**
 * Save-role and lock/unlock. A fragment, because the panel lays these out in
 * a plain row while the dialog owes them to `DialogFooter`.
 */
function UserDetailActions({
  isActive,
  isPending,
  locale,
  onSaveRole,
  onToggleActive,
}: {
  isActive: boolean
  isPending: boolean
  locale: "en" | "vi"
  onSaveRole: () => void
  onToggleActive: () => void
}) {
  return (
    <>
      <Button onClick={onSaveRole} disabled={isPending}>
        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        {locale === "en" ? "Save role" : "Lưu vai trò"}
      </Button>
      <Button variant="outline" className={isActive ? "text-destructive-text hover:bg-destructive-soft hover:text-destructive-text" : undefined} onClick={onToggleActive} disabled={isPending}>
        {isActive && <Lock aria-hidden />}
        {isActive
          ? locale === "en"
            ? "Lock account"
            : "Khoá tài khoản"
          : locale === "en"
            ? "Unlock account"
            : "Mở khoá tài khoản"}
      </Button>
    </>
  )
}

/**
 * The read-only half of the user detail: who the coach trains and what the
 * trainee last logged.
 *
 * Shared because the detail renders twice — inline panel from `xl`, dialog
 * below it — and these two blocks had only ever been written into the panel,
 * so the narrow layout silently dropped them.
 */
function UserDetailHistory({ locale, userDetail }: { locale: "en" | "vi"; userDetail: AdminUserDetail }) {
  return (
    <>
      {userDetail.connectedTrainees.length > 0 ? (
        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <h4 className="mb-3 text-sm font-medium">{locale === "en" ? "Connected trainees" : "Học viên đang kết nối"}</h4>
          <div className="space-y-2">
            {userDetail.connectedTrainees.map((trainee) => (
              <div key={trainee.id} className="flex items-center justify-between gap-3 border-t border-border/50 py-2 text-sm first:border-t-0">
                <span className="min-w-0 truncate font-medium text-foreground">{trainee.name}</span>
                <span className="min-w-0 truncate text-muted-foreground">{trainee.email}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {userDetail.recentWorkoutLogs.length > 0 ? (
        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <h4 className="mb-3 text-sm font-medium">{locale === "en" ? "Recent workout logs" : "Buổi tập gần đây"}</h4>
          <div className="space-y-0">
            {userDetail.recentWorkoutLogs.map((log) => (
              <div key={log.id} className="flex items-center justify-between gap-3 border-t border-border/50 py-2 text-sm first:border-t-0">
                <span className="min-w-0 truncate font-medium text-foreground">
                  {log.workout?.name ?? (locale === "en" ? "Workout snapshot" : "Bản ghi buổi tập")}
                </span>
                <span className="shrink-0 font-mono text-micro text-muted-foreground">{formatDateTime(log.startedAt, locale)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  )
}

/**
 * Tailwind's `xl`. Must track the `xl:block` on the inline user-detail panel:
 * the dialog stands in for that panel, so the two switch at the same width.
 */
const WIDE_USER_DETAIL_QUERY = "(min-width: 80rem)"

/**
 * What each section actually reads.
 *
 * The console used to fire all nine list queries on mount and hold the whole
 * screen behind `isLoading` until the slowest one landed, so opening Overview
 * waited on the full exercise library, the audit log and every connection —
 * none of which Overview renders. Sections now fetch only their own data, and
 * a disabled query reports `isLoading: false`, so the gate below narrows to
 * whatever is on screen without any extra bookkeeping.
 */
const SECTION_DATA = {
  audit: ["auditLogs"],
  // The signup review panel loads its own list.
  "coach-signups": [],
  connections: ["connections"],
  dashboard: ["dashboard"],
  exercises: ["exercises"],
  foods: [],
  // The notices panel loads its own audience and history.
  notifications: [],
  // The integrations panel loads its own settings.
  integrations: [],
  feedback: [],
  programs: ["programs"],
  requests: ["coachRequests"],
  users: ["users"],
} as const satisfies Record<string, readonly string[]>

type AdminDataKey = (typeof SECTION_DATA)[keyof typeof SECTION_DATA][number]

/** Rows per page. Bounded so a list can never outgrow the fixed workspace. */
const LIST_PAGE_SIZE = 25

/**
 * Audit rows are scanned, not read line by line, so the leading glyph earns
 * its place only if it separates one kind of entry from another — every row
 * carrying the same icon is noise. The vocabulary is the sidebar's, so a log
 * entry and the section it refers to look alike.
 */
const AUDIT_ENTITY_ICON: Record<string, LucideIcon> = {
  connection: Link2,
  exercise: Dumbbell,
  food: Utensils,
  program: ClipboardList,
  request: UserRoundCheck,
  user: Users,
}

/**
 * Filter chips printed their raw enum value — "all", "coach-signups",
 * lowercase English, the same in both locales.
 */
const FILTER_LABELS: Record<string, { en: string; vi: string }> = {
  admin: { en: "Admin", vi: "Quản trị" },
  all: { en: "All", vi: "Tất cả" },
  approved: { en: "Approved", vi: "Đã duyệt" },
  coach: { en: "Coach", vi: "HLV" },
  connection: { en: "Connection", vi: "Kết nối" },
  exercise: { en: "Exercise", vi: "Bài tập" },
  food: { en: "Food", vi: "Món ăn" },
  monthly: { en: "Monthly", vi: "Theo tháng" },
  pending: { en: "Pending", vi: "Chờ duyệt" },
  program: { en: "Program", vi: "Giáo án" },
  refused: { en: "Refused", vi: "Từ chối" },
  rejected: { en: "Rejected", vi: "Từ chối" },
  request: { en: "Request", vi: "Yêu cầu" },
  trainee: { en: "Trainee", vi: "Học viên" },
  user: { en: "User", vi: "Người dùng" },
  weekly: { en: "Weekly", vi: "Theo tuần" },
}

function filterLabel(value: string, locale: "en" | "vi") {
  return FILTER_LABELS[value]?.[locale] ?? value
}

/** Prev/next labels plus the "12–25 / 214 · page 1/9" status line. */
function paginationLabels(
  locale: "en" | "vi",
  page: { from: number; page: number; pageCount: number; to: number; total: number },
) {
  return {
    next: locale === "en" ? "Next page" : "Trang sau",
    previous: locale === "en" ? "Previous page" : "Trang trước",
    status:
      locale === "en"
        ? `${page.from}–${page.to} of ${page.total} · page ${page.page}/${page.pageCount}`
        : `${page.from}–${page.to} / ${page.total} · trang ${page.page}/${page.pageCount}`,
  }
}

const VALID_SECTIONS = [
  "dashboard",
  "users",
  "coach-signups",
  "requests",
  "connections",
  "programs",
  "exercises",
  "foods",
  "notifications",
  "integrations",
  "audit",
  "feedback",
] as const satisfies readonly AdminSectionId[]

type AdminSectionId =
  | "dashboard"
  | "users"
  | "coach-signups"
  | "requests"
  | "connections"
  | "programs"
  | "exercises"
  | "foods"
  | "notifications"
  | "integrations"
  | "audit"
  | "feedback"

function AdminConsoleLoadingState({ locale, section }: { locale: "en" | "vi"; section: AdminSectionId }) {
  return (
    <div role="status" className="@container space-y-4">
      <span className="sr-only">{locale === "en" ? "Loading…" : "Đang tải…"}</span>
      {section === "dashboard" ? (
        <div className="grid grid-cols-2 gap-2 @lg:grid-cols-3 @5xl:grid-cols-6 @5xl:gap-3">
          {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-24 rounded-2xl" />)}
        </div>
      ) : <Skeleton className="h-11 w-full max-w-md rounded-xl" />}
      <SkeletonCard className="space-y-4 p-4">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="flex items-center gap-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="ml-auto h-6 w-16 rounded-full" />
          </div>
        ))}
      </SkeletonCard>
    </div>
  )
}

export function AdminConsole() {
  const { locale } = useLocale()
  const router = useRouter()
  const searchParams = useSearchParams()
  const sectionFromUrl = (searchParams.get("s") ?? "dashboard") as AdminSectionId
  const [activeSection, setActiveSectionState] = useState<AdminSectionId>(
    VALID_SECTIONS.includes(sectionFromUrl) ? sectionFromUrl : "dashboard",
  )
  // Resolved before the queries below so each one knows whether this section
  // actually reads it.
  const sectionNeeds: readonly AdminDataKey[] = SECTION_DATA[activeSection]
  const needs = (key: AdminDataKey) => sectionNeeds.includes(key)

  const [userDetailDialogOpen, setUserDetailDialogOpen] = useState(false)
  const [isWideUserDetail, setIsWideUserDetail] = useState(false)
  const [requestedUserId, setSelectedUserId] = useState<string | null>(null)
  const dashboardQuery = queries.useAdminDashboard(undefined, needs("dashboard"))
  const usersQuery = queries.useAdminUsers(undefined, undefined, needs("users"))
  const coachRequestsQuery = queries.useAdminCoachRequests(undefined, undefined, needs("coachRequests"))
  const connectionsQuery = queries.useAdminConnections(undefined, undefined, needs("connections"))
  const programsQuery = queries.useAdminPrograms(undefined, undefined, needs("programs"))
  const exercisesQuery = queries.useAdminExercises(undefined, undefined, needs("exercises"))
  const importRequestsQuery = queries.useAdminExerciseImportRequests("pending", undefined, needs("exercises"))
  const auditLogsQuery = queries.useAdminAuditLogs(undefined, undefined, needs("auditLogs"))
  const dashboard = dashboardQuery.data
  const users = usersQuery.data ?? []
  // A recent account can be newer than the cached list. Never substitute another profile.
  const selectedUserId = requestedUserId ?? users[0]?.id ?? null
  const showDetail = needs("users") && (isWideUserDetail || userDetailDialogOpen)
  const userDetailQuery = queries.useAdminUserDetail(showDetail ? selectedUserId ?? "" : "")
  const userDetail = userDetailQuery.data?.user.id === selectedUserId ? userDetailQuery.data : undefined
  const coachRequests = coachRequestsQuery.data ?? []
  const connections = connectionsQuery.data
  const programs = programsQuery.data ?? []
  const exercises = exercisesQuery.data ?? []
  const exerciseImportRequests = importRequestsQuery.data ?? []
  const auditLogs = auditLogsQuery.data ?? []
  // Ignore errors and in-flight requests from sections left in the query cache.
  const sectionQueries: Record<AdminDataKey, { isLoading: boolean; error: Error | null }[]> = {
    dashboard: [dashboardQuery],
    users: [usersQuery],
    coachRequests: [coachRequestsQuery],
    connections: [connectionsQuery],
    programs: [programsQuery],
    exercises: [exercisesQuery, importRequestsQuery],
    auditLogs: [auditLogsQuery],
  }
  const readQueries = sectionNeeds.flatMap(key => sectionQueries[key])
  const isLoading = readQueries.some((query) => query.isLoading)
  const queryError = readQueries.find((query) => query.error)?.error ?? userDetailQuery.error
  const { mutateAsync: assignAdminCoachConnection } = queries.useAssignAdminCoachConnection()
  const { mutateAsync: bulkApproveAdminMuscleProfilesRequest } = queries.useBulkApproveAdminMuscleProfilesRequest()
  const { mutateAsync: bulkDeleteAdminExercisesRequest } = queries.useBulkDeleteAdminExercisesRequest()
  const { mutateAsync: createAdminExerciseRequest } = queries.useCreateAdminExerciseRequest()
  const { mutateAsync: deleteAdminCoachRequestRequest } = queries.useDeleteAdminCoachRequestRequest()
  const { mutateAsync: deleteAdminExerciseGroupRequest } = queries.useDeleteAdminExerciseGroupRequest()
  const { mutateAsync: deleteAdminExerciseRequest } = queries.useDeleteAdminExerciseRequest()
  const { mutateAsync: deleteAdminProgramRequest } = queries.useDeleteAdminProgramRequest()
  const { mutateAsync: setAdminProgramTemplateRequest } = queries.useSetAdminProgramTemplateRequest()
  const { mutateAsync: applyExerciseSyncRequest } = queries.useApplyExerciseSyncRequest()
  const { mutateAsync: importAdminExercisesRequest } = queries.useImportAdminExercisesRequest()
  const { mutateAsync: previewExerciseSyncRequest } = queries.usePreviewExerciseSyncRequest()
  const { mutateAsync: removeAdminCoachConnection } = queries.useRemoveAdminCoachConnection()
  const { mutateAsync: resetAdminUserPasswordRequest } = queries.useResetAdminUserPasswordRequest()
  const { mutateAsync: reviewAdminExerciseImportRequest } = queries.useReviewAdminExerciseImportRequest()
  const { mutateAsync: updateAdminCoachRequestStatus } = queries.useUpdateAdminCoachRequestStatus()
  const { mutateAsync: updateAdminExerciseRequest } = queries.useUpdateAdminExerciseRequest()
  const { mutateAsync: saveAdminExerciseMedia } = queries.useSaveAdminExerciseMedia()
  const { mutateAsync: transferAdminExerciseMetadataRequest } = queries.useTransferAdminExerciseMetadataRequest()
  const { mutateAsync: undoAdminExerciseMetadataTransferRequest } = queries.useUndoAdminExerciseMetadataTransferRequest()
  const { mutateAsync: removeAdminExerciseMediaRequest } = queries.useRemoveAdminExerciseMediaRequest()
  const { mutateAsync: updateAdminUserRequest } = queries.useUpdateAdminUserRequest()
  const [selectedRole, setSelectedRole] = useState<UserRole>("trainee")
  const [resetPassword, setResetPassword] = useState("")
  const [requestedTraineeId, setAssignTraineeId] = useState("")
  const assignTraineeId = connections?.unassignedTrainees.some((user) => user.id === requestedTraineeId) ? requestedTraineeId : connections?.unassignedTrainees[0]?.id ?? ""
  const [requestedCoachId, setAssignCoachId] = useState("")
  const assignCoachId = connections?.coaches.some((user) => user.id === requestedCoachId) ? requestedCoachId : connections?.coaches[0]?.id ?? ""
  const [exerciseForm, setExerciseForm] = useState<ExerciseFormState>({
    equipment: "",
    muscleGroup: "",
    name: "",
    variationName: "",
  })
  const [userSearch, setUserSearch] = useState("")
  const [userRoleFilter, setUserRoleFilter] = useState<UserRole | "all">("all")
  const [userStatusFilter, setUserStatusFilter] = useState("all")
  const [requestSearch, setRequestSearch] = useState("")
  const [requestStatusFilter, setRequestStatusFilter] = useState<AdminCoachRequest["status"] | "all">("all")
  const [connectionSearch, setConnectionSearch] = useState("")
  const [programSearch, setProgramSearch] = useState("")
  const [templatesOnly, setTemplatesOnly] = useState(false)
  const [auditSearch, setAuditSearch] = useState("")
  const [auditEntityType, setAuditEntityType] = useState("all")
  const [chartView, setChartView] = useState<"weekly" | "monthly">("weekly")
  const { toast } = useToast()

  // Sync URL → state when user navigates via sidebar
  useEffect(() => {
    const next = VALID_SECTIONS.includes(sectionFromUrl) ? sectionFromUrl : "dashboard"
    if (next !== activeSection) setActiveSectionState(next)
    if (next !== "users") setUserDetailDialogOpen(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionFromUrl])

  /**
   * The user detail has two homes: the inline panel, which the layout reveals
   * at `xl`, and the dialog that stands in for it below that. Picking between
   * them has to happen in JS — a Radix dialog hidden with a CSS utility still
   * mounts its overlay, traps focus and locks the page scroll.
   *
   * The query has to stay in step with the panel's own `xl:block`; a
   * mismatched value would leave a band of widths showing both or neither.
   */
  useEffect(() => {
    const query = window.matchMedia?.(WIDE_USER_DETAIL_QUERY)
    if (!query) return

    const sync = () => {
      setIsWideUserDetail(query.matches)
      // Growing past the breakpoint with the dialog still open would drop the
      // modal straight onto the panel that now renders the same user.
      if (query.matches) setUserDetailDialogOpen(false)
    }

    sync()
    query.addEventListener("change", sync)
    return () => query.removeEventListener("change", sync)
  }, [])

  // State setter that also pushes URL
  function setActiveSection(section: AdminSectionId) {
    setActiveSectionState(section)
    const url = section === "dashboard" ? "/admin" : `/admin?s=${section}`
    router.replace(url, { scroll: false })
  }
  const [actionError, setError] = useState<string | null>(null)
  const error = actionError ?? queryError?.message ?? null
  const [actionKey, setActionKey] = useState<string | null>(null)
  const [confirmState, setConfirmState] = useState<ConfirmState>(null)
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false)
  const [excelImportMode, setExcelImportMode] = useState<ExcelImportMode>("append")
  const [importFileName, setImportFileName] = useState("")
  const [importRows, setImportRows] = useState<AdminExerciseImportRow[]>([])
  const [importIssues, setImportIssues] = useState<ExerciseImportIssue[]>([])
  const [importInputKey, setImportInputKey] = useState(0)
  const [syncPreview, setSyncPreview] = useState<ExerciseSyncPreview | null>(null)
  const [syncRows, setSyncRows] = useState<ExerciseSyncRow[]>([])
  const [isSyncReviewOpen, setIsSyncReviewOpen] = useState(false)

  function showSuccess(title: string) {
    toast({ title, tone: "success" })
  }

  useEffect(() => {
    if (!userDetail) {
      return
    }

    setSelectedRole(userDetail.user.role)
  }, [userDetail])

  function loadUserDetail(userId: string) {
    setError(null)
    setResetPassword("")
    setSelectedUserId(userId)
    // From `xl` up the inline panel is already on screen showing this user, so
    // only the narrow layout — where that panel is hidden — needs the dialog.
    if (!isWideUserDetail) setUserDetailDialogOpen(true)
  }

  function resetExerciseForm() {
    setExerciseForm({
      equipment: "",
      muscleGroup: "",
      name: "",
      variationName: "",
    })
  }

  function resetImportState() {
    setError(null)
    setImportFileName("")
    setImportRows([])
    setImportIssues([])
    setImportInputKey((current) => current + 1)
  }

  function handleExcelImportModeChange(mode: ExcelImportMode) {
    setExcelImportMode(mode)
    resetImportState()
    setSyncRows([])
    setSyncPreview(null)
  }

  function handleImportDialogChange(open: boolean) {
    setIsImportDialogOpen(open)

    if (!open && actionKey !== "exercise-import" && actionKey !== "exercise-sync-preview") {
      resetImportState()
    }
  }

  async function handleDownloadExerciseTemplate() {
    setActionKey("exercise-template-download")
    setError(null)

    try {
      const ExcelJS = await import("exceljs")
      const workbook = new ExcelJS.Workbook()
      workbook.creator = "YeahBuddy Fitness"

      const templateHeaders = ["Exercise Name", "Variation", "Exercise Type", "Equipment", "Primary Muscle Group", "Other Muscles"]
      const exercisesSheet = workbook.addWorksheet("Exercises")
      exercisesSheet.columns = [
        { header: templateHeaders[0], key: "exerciseName", width: 30 },
        { header: templateHeaders[1], key: "variationName", width: 22 },
        { header: templateHeaders[2], key: "activityType", width: 18 },
        { header: templateHeaders[3], key: "equipment", width: 22 },
        { header: templateHeaders[4], key: "primaryMuscles", width: 24 },
        { header: templateHeaders[5], key: "secondaryMuscles", width: 30 },
      ]

      const headerRow = exercisesSheet.getRow(1)
      headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } }
      headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } }
      headerRow.alignment = { vertical: "middle" }

      EXERCISE_TEMPLATE_EXAMPLES.forEach((row) => exercisesSheet.addRow(row))
      exercisesSheet.views = [{ state: "frozen", ySplit: 1 }]
      exercisesSheet.autoFilter = { from: "A1", to: "F1" }

      const activityFormula = `"${EXERCISE_ACTIVITY_TYPES.join(",")}"`
      const equipmentFormula = `"${EXERCISE_TEMPLATE_EQUIPMENT.join(",")}"`
      const muscleFormula = `"${MUSCLE_SLUGS.join(",")}"`

      for (let row = 2; row <= 1001; row++) {
        exercisesSheet.getCell(`C${row}`).dataValidation = {
          type: "list",
          allowBlank: false,
          formulae: [activityFormula],
          showErrorMessage: true,
          errorTitle: "Invalid exercise type",
          error: "Select one supported exercise type.",
        }
        exercisesSheet.getCell(`D${row}`).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [equipmentFormula],
          showErrorMessage: false,
        }
        exercisesSheet.getCell(`E${row}`).dataValidation = {
          type: "list",
          allowBlank: false,
          formulae: [muscleFormula],
          showErrorMessage: true,
          errorTitle: "Invalid primary muscle",
          error: "Select one supported muscle slug.",
        }
        exercisesSheet.getCell(`F${row}`).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [muscleFormula],
          showErrorMessage: false,
        }
      }

      const instructionsSheet = workbook.addWorksheet("Instructions")
      const instructions = locale === "en"
        ? [
            "Exercise import template",
            "Use the Exercises sheet. Its fields mirror the Add/Edit exercise modal.",
            "Required: Exercise Name, Exercise Type, Primary Muscle Group.",
            "Variation is optional and defaults to Default. Equipment and Other Muscles are optional.",
            "Primary Muscle Group and Other Muscles use muscle slugs, not legacy display groups. Other Muscles can be a comma-separated list.",
            "The app derives the legacy muscle_group automatically from Primary Muscle Group during import.",
            "Media is not imported from this template. Add image/animation from the exercise editor after import.",
          ]
        : [
            "Mẫu import bài tập",
            "Dùng sheet Exercises. Các trường trong file giống modal Add/Edit exercise.",
            "Bắt buộc: Exercise Name, Exercise Type, Primary Muscle Group.",
            "Variation là tuỳ chọn và mặc định là Default. Equipment và Other Muscles là tuỳ chọn.",
            "Primary Muscle Group và Other Muscles dùng muscle slug, không dùng nhóm hiển thị legacy. Other Muscles có thể nhập nhiều slug cách nhau bằng dấu phẩy.",
            "Khi import, app tự suy ra muscle_group legacy từ Primary Muscle Group.",
            "Template này không import media. Image/animation được thêm trong modal chỉnh sửa bài tập sau khi import.",
          ]
      instructions.forEach((line, index) => {
        const row = instructionsSheet.addRow([line])
        if (index === 0) row.font = { bold: true, size: 14 }
      })
      instructionsSheet.getColumn(1).width = 120

      const referenceSheet = workbook.addWorksheet("Reference")
      referenceSheet.columns = [
        { header: "equipment", key: "equipment", width: 24 },
        { header: "exercise_type", key: "exerciseType", width: 18 },
        { header: "muscle_slug", key: "muscleSlug", width: 24 },
        { header: "derived_muscle_group", key: "derivedMuscleGroup", width: 24 },
      ]
      Array.from(
        { length: Math.max(EXERCISE_TEMPLATE_EQUIPMENT.length, EXERCISE_ACTIVITY_TYPES.length, MUSCLE_SLUGS.length) },
        (_, index) => {
          const muscleSlug = MUSCLE_SLUGS[index]
          referenceSheet.addRow({
            equipment: EXERCISE_TEMPLATE_EQUIPMENT[index] ?? "",
            exerciseType: EXERCISE_ACTIVITY_TYPES[index] ?? "",
            muscleSlug: muscleSlug ?? "",
            derivedMuscleGroup: muscleSlug ? deriveMuscleGroup([muscleSlug]) : "",
          })
        },
      )
      referenceSheet.getRow(1).font = { bold: true }

      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = locale === "en" ? "exercise-import-template.xlsx" : "mau-import-bai-tap.xlsx"
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)

      showSuccess(locale === "en" ? "Exercise import template downloaded." : "Đã tải file mẫu import bài tập.")
    } catch (templateError) {
      setError(
        templateError instanceof Error
          ? templateError.message
          : locale === "en"
            ? "Unable to generate the Excel template."
            : "Không thể tạo file mẫu Excel.",
      )
    } finally {
      setActionKey(null)
    }
  }

  async function handleImportFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    setActionKey("exercise-import-parse")
    setError(null)

    try {
      const XLSX = await import("xlsx")
      const buffer = await file.arrayBuffer()
      const workbook = XLSX.read(buffer, {
        type: "array",
      })

      if (!workbook.SheetNames.length) {
        throw new Error(locale === "en" ? "The selected file has no worksheets." : "File được chọn không có worksheet nào.")
      }

      const worksheets = workbook.SheetNames.map((sheetName) => {
        const sheet = workbook.Sheets[sheetName]
        const rows = XLSX.utils.sheet_to_json<Array<string | number | null | undefined>>(sheet, {
          blankrows: false,
          defval: "",
          header: 1,
          raw: false,
        })

        const headerRow = rows[0] ?? []
        const columnMap = headerRow.reduce<Partial<Record<keyof typeof EXERCISE_IMPORT_HEADERS, number>>>((result, cell, index) => {
          const column = resolveImportColumn(cell)

          if (column && typeof result[column] !== "number") {
            result[column] = index
          }

          return result
        }, {})

        return {
          columnMap,
          rows,
          sheetName,
        }
      })

      const worksheet =
        worksheets.find((item) => item.sheetName.trim().toLowerCase() === "exercises") ??
        worksheets.find(
          (item) =>
            typeof item.columnMap.exerciseName === "number" &&
            typeof item.columnMap.activityType === "number" &&
            typeof item.columnMap.primaryMuscles === "number",
        )

      if (!worksheet || !worksheet.rows.length) {
        throw new Error(locale === "en" ? "The selected file is empty." : "File được chọn đang trống.")
      }

      const { columnMap, rows } = worksheet
      const missingColumns = [
        typeof columnMap.exerciseName !== "number" ? (locale === "en" ? "exercise_name" : "exercise_name") : null,
        typeof columnMap.activityType !== "number" ? "exercise_type" : null,
        typeof columnMap.primaryMuscles !== "number" ? "primary_muscle_group" : null,
      ].filter(Boolean) as string[]

      if (missingColumns.length > 0) {
        throw new Error(
          locale === "en"
            ? `Missing required columns: ${missingColumns.join(", ")}.`
            : `Thiếu cột bắt buộc: ${missingColumns.join(", ")}.`,
        )
      }

      const nextRows: AdminExerciseImportRow[] = []
      const nextIssues: ExerciseImportIssue[] = []

      rows.slice(1).forEach((row, index) => {
        const rowNumber = index + 2
        const exerciseName = String(row[columnMap.exerciseName as number] ?? "").trim()
        const rawMuscleGroup = typeof columnMap.muscleGroup === "number" ? String(row[columnMap.muscleGroup] ?? "").trim() : ""
        const variationNameIndex = columnMap.variationName
        const equipmentIndex = columnMap.equipment
        const isDefaultIndex = columnMap.isDefault
        const sortOrderIndex = columnMap.sortOrder
        const activityType = parseActivityType(row[columnMap.activityType as number])
        const primary = parseMuscleSlugs(row[columnMap.primaryMuscles as number])
        const secondary = typeof columnMap.secondaryMuscles === "number" ? parseMuscleSlugs(row[columnMap.secondaryMuscles]) : { invalid: [], muscles: [] }
        const muscleGroup = deriveMuscleGroup(primary.muscles, rawMuscleGroup)
        const rawVariationName = typeof variationNameIndex === "number" ? String(row[variationNameIndex] ?? "").trim() : ""
        const variationName = rawVariationName || "Default"
        const equipment = typeof equipmentIndex === "number" ? String(row[equipmentIndex] ?? "").trim() : ""
        const isDefault = typeof isDefaultIndex === "number" ? parseImportBoolean(row[isDefaultIndex]) : variationName === "Default"
        const sortOrder = typeof sortOrderIndex === "number" ? parseImportNumber(row[sortOrderIndex]) : undefined
        const isBlankRow = !exerciseName && !rawMuscleGroup && !rawVariationName && !equipment && !activityType && !primary.muscles.length && !secondary.muscles.length

        if (isBlankRow) {
          return
        }

        if (!exerciseName) {
          nextIssues.push({
            message:
              locale === "en"
                ? "Missing Exercise Name."
                : "Thiếu Exercise Name.",
            rowNumber,
          })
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
        nextIssues.push({
          message: locale === "en" ? "No exercise rows were detected." : "Không tìm thấy dòng bài tập nào trong file.",
        })
      }

      setImportFileName(file.name)
      setImportRows(nextRows)
      setImportIssues(nextIssues)
    } catch (importError) {
      setImportFileName(file.name)
      setImportRows([])
      setImportIssues([
        {
          message:
            importError instanceof Error
              ? importError.message
              : locale === "en"
                ? "Unable to parse the selected file."
                : "Không thể đọc file đã chọn.",
        },
      ])
    } finally {
      setActionKey(null)
    }
  }

  async function handleUserUpdate(input: { isActive?: boolean; role?: UserRole }) {
    if (!userDetail) {
      return
    }

    setActionKey(`user-${userDetail.user.id}`)
    setError(null)

    try {
      await updateAdminUserRequest([userDetail.user.id, input])

      showSuccess(locale === "en" ? "User updated successfully." : "Đã cập nhật tài khoản người dùng.")
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Không thể cập nhật người dùng.")
    } finally {
      setActionKey(null)
    }
  }

  /** Starter templates are listed to trainees under the program's own difficulty. */
  async function handleProgramTemplateToggle(programId: string, isTemplate: boolean) {
    setActionKey(`program-template-${programId}`)
    setError(null)

    try {
      await setAdminProgramTemplateRequest([programId, isTemplate])
      showSuccess(
        isTemplate
          ? locale === "en" ? "Published as a starter template." : "Đã đăng làm giáo án mẫu."
          : locale === "en" ? "Removed from starter templates." : "Đã gỡ khỏi giáo án mẫu.",
      )
    } catch (templateToggleError) {
      setError(
        templateToggleError instanceof Error
          ? templateToggleError.message
          : locale === "en" ? "Could not update the template." : "Không thể cập nhật giáo án mẫu.",
      )
    } finally {
      setActionKey(null)
    }
  }

  async function handleResetPassword() {
    if (!userDetail) {
      return
    }

    setActionKey(`password-${userDetail.user.id}`)
    setError(null)

    try {
      await resetAdminUserPasswordRequest([userDetail.user.id, resetPassword])
      setResetPassword("")

      showSuccess(locale === "en" ? "Password reset successfully." : "Đã reset mật khẩu thủ công.")
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Không thể reset mật khẩu.")
    } finally {
      setActionKey(null)
    }
  }

  async function handleCoachRequestAction(requestId: string, status: "approved" | "rejected") {


    setActionKey(`request-${requestId}-${status}`)
    setError(null)

    try {
      await updateAdminCoachRequestStatus([requestId, status])

      showSuccess(
        status === "approved"
          ? locale === "en"
            ? "Coach request approved."
            : "Đã duyệt coach request."
          : locale === "en"
            ? "Coach request rejected."
            : "Đã từ chối coach request.",
      )
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không thể xử lý coach request.")
    } finally {
      setActionKey(null)
    }
  }

  async function handleAssignConnection() {
    if (!assignCoachId || !assignTraineeId) {
      return
    }

    setActionKey("connection-assign")
    setError(null)

    try {
      await assignAdminCoachConnection([{
        coachId: assignCoachId,
        traineeId: assignTraineeId,
      }])

      showSuccess(locale === "en" ? "Coach assigned successfully." : "Đã gán coach cho trainee.")
    } catch (assignError) {
      setError(assignError instanceof Error ? assignError.message : "Không thể gán coach.")
    } finally {
      setActionKey(null)
    }
  }

  // Panel-facing handlers (accept data directly, no internal exerciseForm state needed)
  async function handleSaveExerciseData(data: ExerciseSaveData) {

    setActionKey(data.id ? `exercise-update-${data.id}` : "exercise-create")
    setError(null)
    try {
      const { mediaFiles, ...exerciseData } = data
      if (data.id) {
        await updateAdminExerciseRequest([data.id, exerciseData])
        await exercisesQuery.refetch()

        showSuccess(locale === "en" ? "Exercise updated." : "Đã cập nhật bài tập.")
      } else {
        const exercise = await createAdminExerciseRequest([exerciseData])
        if (mediaFiles && (mediaFiles.thumbnail || mediaFiles.animation)) {
          await saveAdminExerciseMedia([exercise.id, mediaFiles])
        }

        showSuccess(
          mediaFiles && (mediaFiles.thumbnail || mediaFiles.animation)
            ? (locale === "en" ? "Exercise and media created." : "Đã tạo bài tập và media.")
            : (locale === "en" ? "Exercise created." : "Đã tạo bài tập mới."),
        )
      }

    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu bài tập.")
      throw err
    } finally {
      setActionKey(null)
    }
  }

  // The media editor shows its own success/error inline, so these only rethrow.
  async function handleSaveExerciseMedia(exerciseId: string, files: AdminExerciseMediaFiles) {
    setError(null)
    await saveAdminExerciseMedia([exerciseId, files])
    // The media editor lives inside the exercise dialog. Refresh the active
    // list explicitly so the newly stored URLs replace the stale row immediately.
    await exercisesQuery.refetch()
  }

  async function handleRemoveExerciseMedia(exerciseId: string) {
    setError(null)
    await removeAdminExerciseMediaRequest([exerciseId])
  }

  async function handleTransferExerciseMetadata(sourceVariationId: string, targetVariationId: string) {
    setActionKey(`exercise-metadata-transfer-${targetVariationId}`)
    setError(null)
    try {
      const { transferId } = await transferAdminExerciseMetadataRequest([{ sourceVariationId, targetVariationId }])
      await exercisesQuery.refetch()
      // Longer than a plain success, so there is time to reach Undo.
      toast({
        action: (
          <Button type="button" size="sm" variant="outline" onClick={() => void handleUndoMetadataTransfer(transferId, targetVariationId).catch(() => undefined)}>
            <Undo2 className="mr-1.5 size-4" aria-hidden="true" />
            {locale === "en" ? "Undo" : "Hoàn tác"}
          </Button>
        ),
        duration: 12000,
        title: locale === "en" ? "Metadata transferred." : "Đã chuyển metadata.",
        tone: "success",
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể chuyển metadata.")
      throw err
    } finally {
      setActionKey(null)
    }
  }

  async function handleUndoMetadataTransfer(transferId: string, variationId: string) {
    setActionKey(`exercise-metadata-transfer-${variationId}`)
    setError(null)
    try {
      await undoAdminExerciseMetadataTransferRequest([transferId])
      await exercisesQuery.refetch()
      showSuccess(locale === "en" ? "Metadata transfer undone." : "Đã hoàn tác chuyển metadata.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể hoàn tác chuyển metadata.")
      throw err
    } finally {
      setActionKey(null)
    }
  }

  async function handleDeleteExerciseDirect(exercise: AdminExerciseItem) {

    setError(null)
    try {
      await deleteAdminExerciseRequest([exercise.id])

      showSuccess(locale === "en" ? "Exercise deleted." : "Đã xóa bài tập.")

    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xóa bài tập.")
      throw err
    }
  }

  async function handleBulkDeleteExercises(ids: string[]) {
    if (!ids.length) return
    setActionKey("exercise-bulk-delete")
    setError(null)
    try {
      const result = await bulkDeleteAdminExercisesRequest([ids])


      const msg =
        locale === "en"
          ? `Deleted ${result.deletedCount} exercise(s)${result.skippedCount ? `, skipped ${result.skippedCount} in use` : ""}.`
          : `Đã xóa ${result.deletedCount} bài tập${result.skippedCount ? `, bỏ qua ${result.skippedCount} đang dùng` : ""}.`
      showSuccess(msg)

    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xóa bài tập.")
    } finally {
      setActionKey(null)
    }
  }

  async function handleBulkApproveProfiles(ids: string[]) {
    if (!ids.length) return
    setActionKey("exercise-bulk-approve")
    setError(null)
    try {
      const result = await bulkApproveAdminMuscleProfilesRequest([ids])
      showSuccess(locale === "en" ? `Approved ${result.approvedCount} profile(s); skipped ${result.skippedCount}.` : `Đã duyệt ${result.approvedCount} profile; bỏ qua ${result.skippedCount}.`)

    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể duyệt muscle profiles.")
      throw err
    } finally {
      setActionKey(null)
    }
  }

  async function handleExportAllExercises() {
    if (exercises.length === 0) return
    setActionKey("exercise-export")
    setError(null)

    try {
      const ExcelJS = await import("exceljs")
      const wb = new ExcelJS.Workbook()
      wb.creator = "YeahBuddy Fitness"

      const muscleGroups = [...EXERCISE_TEMPLATE_MUSCLE_GROUPS]
      const equipmentList = [...EXERCISE_TEMPLATE_EQUIPMENT]

      // --- Exercises sheet ---
      const ws = wb.addWorksheet("Exercises")
      ws.columns = [
        { header: "id", key: "id", width: 8, hidden: true },
        { header: "exercise_name", key: "exercise_name", width: 30 },
        { header: "muscle_group", key: "muscle_group", width: 20 },
        { header: "variation_name", key: "variation_name", width: 22 },
        { header: "equipment", key: "equipment", width: 20 },
        { header: "usage_count", key: "usage_count", width: 14 },
        { header: "activity_type", key: "activity_type", width: 16 },
        { header: "primary_muscles", key: "primary_muscles", width: 30 },
        { header: "secondary_muscles", key: "secondary_muscles", width: 30 },
      ]

      const headerRow = ws.getRow(1)
      headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } }
      headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4472C4" } }
      headerRow.alignment = { vertical: "middle" }

      for (const e of exercises) {
        ws.addRow({
          id: e.id,
          exercise_name: e.name,
          muscle_group: e.muscleGroup,
          variation_name: e.variationName === "Default" ? "" : e.variationName,
          equipment: e.equipment ?? "",
          usage_count: e.usageCount,
          activity_type: e.activityType ?? "",
          primary_muscles: e.primaryMuscles.join(","),
          secondary_muscles: e.secondaryMuscles.join(","),
        })
      }

      const dataRowCount = exercises.length
      const lastDataRow = dataRowCount + 1

      // Protect sheet — id column locked, other columns editable
      ws.protect("", {
        selectLockedCells: true,
        selectUnlockedCells: true,
        formatColumns: true,
        autoFilter: true,
        sort: true,
      })

      // Unlock editable columns (B–I) for all rows
      for (let row = 1; row <= lastDataRow + 100; row++) {
        for (const col of ["B", "C", "D", "E", "F", "G", "H", "I"]) {
          ws.getCell(`${col}${row}`).protection = { locked: false }
        }
      }


      for (let row = 2; row <= lastDataRow + 100; row++) {
        ws.getCell(`G${row}`).dataValidation = {
          type: "list",
          allowBlank: false,
          formulae: [`"${EXERCISE_ACTIVITY_TYPES.join(",")}"`],
          showErrorMessage: true,
          errorTitle: "Invalid",
          error: "Please select a supported activity type.",
        }
      }

      // Data validation: muscle_group (column C) dropdown
      for (let row = 2; row <= lastDataRow + 100; row++) {
        ws.getCell(`C${row}`).dataValidation = {
          type: "list",
          allowBlank: false,
          formulae: [`"${muscleGroups.join(",")}"`],
          showErrorMessage: true,
          errorTitle: "Invalid",
          error: "Please select from the list.",
        }
      }

      // Data validation: equipment (column E) dropdown — suggestion only, custom values allowed
      for (let row = 2; row <= lastDataRow + 100; row++) {
        ws.getCell(`E${row}`).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [`"${equipmentList.join(",")}"`],
          showErrorMessage: false,
        }
      }

      // Style: usage_count column gray
      for (let row = 2; row <= lastDataRow; row++) {
        ws.getCell(`F${row}`).fill = {
          type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" },
        }
        ws.getCell(`F${row}`).font = { color: { argb: "FF999999" } }
      }

      // Auto-filter
      ws.autoFilter = { from: "A1", to: `I${lastDataRow}` }

      // Freeze header row
      ws.views = [{ state: "frozen", ySplit: 1 }]

      // --- Instructions sheet ---
      const instrWs = wb.addWorksheet("Instructions")
      const instrLines = locale === "en"
        ? [
            "Exercise Sync — Instructions",
            "Edit the Exercises sheet, then re-import using 'Sync from Excel' to review changes before applying.",
            "Delete a row to remove that exercise. Add a new row to create a new exercise.",
            "Edit exercise_name, variation_name, muscle_group, or equipment to modify an existing exercise.",
            "Columns 'muscle_group' and 'equipment' have dropdown lists — select from the options.",
            "Column 'usage_count' is informational only and is ignored on re-import.",
          ]
        : [
            "Hướng dẫn Sync bài tập",
            "Chỉnh sửa sheet Exercises, sau đó import lại bằng 'Sync từ Excel' để xem lại thay đổi trước khi áp dụng.",
            "Xoá dòng để xoá bài tập. Thêm dòng mới để tạo bài tập mới.",
            "Sửa exercise_name, variation_name, muscle_group hoặc equipment để thay đổi bài tập.",
            "Cột 'muscle_group' và 'equipment' có dropdown — chọn từ danh sách.",
            "Cột 'usage_count' chỉ để tham khảo, không ảnh hưởng khi import lại.",
          ]

      instrLines.forEach((line, i) => {
        const row = instrWs.addRow([line])
        if (i === 0) row.font = { bold: true, size: 14 }
      })
      instrWs.getColumn(1).width = 110

      // Write file
      const buffer = await wb.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      const now = new Date()
      const day = String(now.getDate()).padStart(2, "0")
      const month = String(now.getMonth() + 1).padStart(2, "0")
      const year = now.getFullYear()
      a.download = `excercises-database-${day}-${month}-${year}.xlsx`
      a.click()
      URL.revokeObjectURL(url)

      showSuccess(locale === "en" ? "Exported all exercises to Excel." : "Đã export tất cả bài tập ra Excel.")
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : locale === "en"
            ? "Unable to export exercises."
            : "Không thể export bài tập.",
      )
    } finally {
      setActionKey(null)
    }
  }

  async function handleExcelFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (excelImportMode === "sync") {
      const file = event.target.files?.[0]
      if (!file) return
      resetImportState()
      setImportFileName(file.name)
      await handleSyncImportFile(file)
      return
    }

    await handleImportFileChange(event)
  }

  async function handleSyncImportFile(file: File) {

    setActionKey("exercise-sync-preview")
    setError(null)

    try {
      const XLSX = await import("xlsx")
      const buffer = await file.arrayBuffer()
      const workbook = XLSX.read(buffer, { type: "array" })
      const sheetName = workbook.SheetNames.find((n) => n.toLowerCase() === "exercises") ?? workbook.SheetNames[0]
      const sheet = workbook.Sheets[sheetName]

      if (!sheet) {
        setError(locale === "en" ? "No data sheet found." : "Không tìm thấy sheet dữ liệu.")
        return
      }

      const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet)

      const headerMap: Record<string, string> = {}
      if (raw.length > 0) {
        for (const key of Object.keys(raw[0] as object)) {
          const lower = key.toLowerCase().replace(/[_\s]+/g, "_").trim()
          if (lower === "id") headerMap[key] = "id"
          else if (["exercise_name", "exercise", "name", "ten_bai_tap", "ten"].includes(lower)) headerMap[key] = "exerciseName"
          else if (["muscle_group", "musclegroup", "body_part", "bodypart", "nhom_co"].includes(lower)) headerMap[key] = "muscleGroup"
          else if (["variation_name", "variation", "bien_the"].includes(lower)) headerMap[key] = "variationName"
          else if (["equipment", "gear", "device", "dung_cu", "thiet_bi"].includes(lower)) headerMap[key] = "equipment"
          else if (["activity_type", "activity", "exercise_type", "type", "loai_hoat_dong"].includes(lower)) headerMap[key] = "activityType"
          else if (["primary_muscles", "primary_muscle_group", "primary", "co_chinh"].includes(lower)) headerMap[key] = "primaryMuscles"
          else if (["secondary_muscles", "other_muscles", "secondary", "co_phu"].includes(lower)) headerMap[key] = "secondaryMuscles"
        }
      }

      const rows: ExerciseSyncRow[] = []
      const issues: ExerciseImportIssue[] = []
      for (const row of raw) {
        const mapped: Record<string, string> = {}
        for (const [originalKey, mappedKey] of Object.entries(headerMap)) {
          const val = row[originalKey]
          if (val !== undefined && val !== null && val !== "") {
            mapped[mappedKey] = String(val).trim()
          }
        }
        if (!mapped.exerciseName || !mapped.muscleGroup) continue
        const activityType = mapped.activityType ? parseActivityType(mapped.activityType) : undefined
        const primary = mapped.primaryMuscles ? parseMuscleSlugs(mapped.primaryMuscles) : { invalid: [], muscles: [] }
        const secondary = mapped.secondaryMuscles ? parseMuscleSlugs(mapped.secondaryMuscles) : { invalid: [], muscles: [] }
        const overlap = primary.muscles.filter((slug) => secondary.muscles.includes(slug))
        const hasProfileInput = Boolean(mapped.activityType || mapped.primaryMuscles || mapped.secondaryMuscles)
        if (hasProfileInput && (!activityType || primary.invalid.length || secondary.invalid.length || overlap.length || (activityType === "strength" && !primary.muscles.length))) {
          issues.push({
            message: `Muscle profile không hợp lệ${primary.invalid.length || secondary.invalid.length ? ` (slug lạ: ${[...primary.invalid, ...secondary.invalid].join(", ")})` : ""}${overlap.length ? ` (trùng primary/secondary: ${overlap.join(", ")})` : ""}. Activity types: ${EXERCISE_ACTIVITY_TYPES.join(", ")}; muscle slugs: ${MUSCLE_SLUGS.join(", ")}.`,
          })
          continue
        }
        const syncRow: ExerciseSyncRow = {
          exerciseName: mapped.exerciseName,
          muscleGroup: mapped.muscleGroup,
          variationName: mapped.variationName || (mapped.id ? "" : "Default"),
        }
        if (mapped.id) syncRow.id = mapped.id
        if (mapped.equipment) syncRow.equipment = mapped.equipment
        if (activityType) syncRow.activityType = activityType
        if (hasProfileInput) {
          syncRow.primaryMuscles = primary.muscles
          syncRow.secondaryMuscles = secondary.muscles
        }
        rows.push(syncRow)
      }

      if (issues.length > 0) {
        setError(issues.slice(0, 3).map((issue) => issue.message).join("\n"))
        return
      }

      if (rows.length === 0) {
        setError(locale === "en" ? "No valid exercise rows found." : "Không tìm thấy dòng bài tập hợp lệ.")
        return
      }

      const preview = await previewExerciseSyncRequest([rows])
      setSyncRows(rows)
      setSyncPreview(preview)
      setIsImportDialogOpen(false)
      setIsSyncReviewOpen(true)
    } catch (syncError) {
      setError(
        syncError instanceof Error
          ? syncError.message
          : locale === "en"
            ? "Unable to process sync file."
            : "Không thể xử lý file sync.",
      )
    } finally {
      setActionKey(null)
    }
  }

  async function handleApplySyncChanges() {
    if (syncRows.length === 0) return
    setActionKey("exercise-sync-apply")
    setError(null)

    try {
      const result = await applyExerciseSyncRequest([syncRows])
      const parts: string[] = []
      if (result.addedCount > 0) parts.push(locale === "en" ? `+${result.addedCount} added` : `+${result.addedCount} thêm`)
      if (result.modifiedCount > 0) parts.push(locale === "en" ? `${result.modifiedCount} modified` : `${result.modifiedCount} sửa`)
      if (result.deletedCount > 0) parts.push(locale === "en" ? `${result.deletedCount} deleted` : `${result.deletedCount} xoá`)
      if (result.skippedModifyCount > 0) parts.push(locale === "en" ? `${result.skippedModifyCount} skipped (conflict)` : `${result.skippedModifyCount} bỏ qua (trùng tên)`)
      if (result.skippedDeleteCount > 0) parts.push(locale === "en" ? `${result.skippedDeleteCount} skipped (in use)` : `${result.skippedDeleteCount} bỏ qua (đang dùng)`)

      showSuccess(
        locale === "en"
          ? `Sync completed: ${parts.join(", ")}.`
          : `Sync hoàn tất: ${parts.join(", ")}.`,
      )
      setIsSyncReviewOpen(false)
      setSyncPreview(null)
      setSyncRows([])

    } catch (applyError) {
      setError(
        applyError instanceof Error
          ? applyError.message
          : locale === "en"
            ? "Unable to apply sync changes."
            : "Không thể áp dụng thay đổi sync.",
      )
    } finally {
      setActionKey(null)
    }
  }

  async function handleImportExercises() {
    if (!importRows.length || importIssues.length > 0) {
      return
    }

    setActionKey("exercise-import")
    setError(null)

    try {
      const result = await importAdminExercisesRequest([importRows])
      showSuccess(
        locale === "en"
          ? `Imported ${result.createdCount} exercise variations and skipped ${result.skippedCount} rows.`
          : `Đã import ${result.createdCount} variation bài tập và bỏ qua ${result.skippedCount} dòng.`,
      )
      setIsImportDialogOpen(false)
      resetImportState()

    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Không thể import danh sách bài tập.")
    } finally {
      setActionKey(null)
    }
  }

  async function handleReviewExerciseImportRequest(requestId: string, status: "approved" | "rejected") {


    setActionKey(`exercise-import-review-${requestId}`)
    setError(null)

    try {
      const response = await reviewAdminExerciseImportRequest([requestId, { status }])
      showSuccess(
        status === "approved"
          ? locale === "en"
            ? `Approved import. Created ${response.result?.createdCount ?? 0} variations and skipped ${response.result?.skippedCount ?? 0}.`
            : `Đã duyệt import. Tạo ${response.result?.createdCount ?? 0} variation và bỏ qua ${response.result?.skippedCount ?? 0}.`
          : locale === "en"
            ? "Import request rejected."
            : "Đã từ chối yêu cầu import.",
      )

    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "Không thể xử lý yêu cầu import.")
    } finally {
      setActionKey(null)
    }
  }

  async function handleConfirmAction() {
    if (!confirmState) {
      return
    }

    setActionKey(`confirm-${confirmState.kind}-${confirmState.id}`)
    setError(null)

    try {
      let nextNotice = locale === "en" ? "Action completed successfully." : "Đã thực hiện thao tác thành công."

      if (confirmState.kind === "request") {
        await deleteAdminCoachRequestRequest([confirmState.id])
      }

      if (confirmState.kind === "program") {
        await deleteAdminProgramRequest([confirmState.id])
      }

      if (confirmState.kind === "exercise") {
        await deleteAdminExerciseRequest([confirmState.id])
        if (exerciseForm.id === confirmState.id) {
          resetExerciseForm()
        }
        nextNotice = locale === "en" ? "Exercise deleted." : "Đã xóa bài tập."
      }

      if (confirmState.kind === "exercise-group") {
        const result = await deleteAdminExerciseGroupRequest([confirmState.id])

        if (exerciseForm.id && result.deletedIds.includes(exerciseForm.id)) {
          resetExerciseForm()
        }

        if (result.deletedCount === 0 && result.skippedCount > 0) {
          nextNotice =
            locale === "en"
              ? `No exercises were deleted from ${result.muscleGroup} because all of them are already used in workouts.`
              : `Không xóa được bài tập nào trong nhóm ${result.muscleGroup} vì tất cả đang được dùng trong workout.`
        } else if (result.skippedCount > 0) {
          nextNotice =
            locale === "en"
              ? `Deleted ${result.deletedCount} exercises from ${result.muscleGroup} and skipped ${result.skippedCount} in-use exercises.`
              : `Đã xóa ${result.deletedCount} bài tập trong nhóm ${result.muscleGroup} và bỏ qua ${result.skippedCount} bài tập đang được dùng.`
        } else {
          nextNotice =
            locale === "en"
              ? `Deleted ${result.deletedCount} exercises from ${result.muscleGroup}.`
              : `Đã xóa ${result.deletedCount} bài tập trong nhóm ${result.muscleGroup}.`
        }
      }

      if (confirmState.kind === "exercise-groups") {
        const results = await Promise.all(
          confirmState.muscleGroups.map((muscleGroup) =>
            deleteAdminExerciseGroupRequest([muscleGroup]),
          ),
        )
        const deletedCount = results.reduce((sum, result) => sum + result.deletedCount, 0)
        const skippedCount = results.reduce((sum, result) => sum + result.skippedCount, 0)

        if (exerciseForm.id && results.some((result) => result.deletedIds.includes(exerciseForm.id as string))) {
          resetExerciseForm()
        }

        if (deletedCount === 0 && skippedCount > 0) {
          nextNotice =
            locale === "en"
              ? `No exercises were deleted from the ${results.length} selected muscle groups because they are already used in workouts.`
              : `Không xóa được bài tập nào trong ${results.length} nhóm cơ đã chọn vì các bài tập này đang được dùng trong workout.`
        } else if (skippedCount > 0) {
          nextNotice =
            locale === "en"
              ? `Deleted ${deletedCount} exercises from ${results.length} selected muscle groups and skipped ${skippedCount} in-use exercises.`
              : `Đã xóa ${deletedCount} bài tập trong ${results.length} nhóm cơ đã chọn và bỏ qua ${skippedCount} bài tập đang được dùng.`
        } else {
          nextNotice =
            locale === "en"
              ? `Deleted ${deletedCount} exercises from ${results.length} selected muscle groups.`
              : `Đã xóa ${deletedCount} bài tập trong ${results.length} nhóm cơ đã chọn.`
        }
      }

      if (confirmState.kind === "connection") {
        await removeAdminCoachConnection([confirmState.id])
      }


      setConfirmState(null)
      showSuccess(nextNotice)
    } catch (confirmError) {
      setError(confirmError instanceof Error ? confirmError.message : "Không thể hoàn tất thao tác.")
    } finally {
      setActionKey(null)
    }
  }

  const filteredUsers = users.filter((user) => {
    const matchesRole = userRoleFilter === "all" ? true : user.role === userRoleFilter
    const matchesStatus = userStatusFilter === "all" || user.isActive === (userStatusFilter === "active")

    return (
      matchesRole &&
      matchesStatus &&
      matchesSearch([user.name, user.email, user.username, user.phone, user.coach?.name, user.coach?.email], userSearch)
    )
  })

  const filteredRequests = coachRequests.filter((request) => {
    const matchesStatus = requestStatusFilter === "all" ? true : request.status === requestStatusFilter

    return matchesStatus && matchesSearch([request.trainee.name, request.trainee.email, request.coach.name, request.coach.email], requestSearch)
  })

  const filteredConnections =
    connections?.connections.filter((connection) =>
      matchesSearch(
        [connection.trainee.name, connection.trainee.email, connection.coach.name, connection.coach.email],
        connectionSearch,
      ),
    ) ?? []

  const filteredPrograms = programs.filter((program) =>
    (!templatesOnly || program.isTemplate) &&
    matchesSearch([program.name, program.description, program.createdBy.name, program.createdBy.email], programSearch),
  )

  const filteredAuditLogs = auditLogs.filter((log) => {
    const matchesEntityType = auditEntityType === "all" ? true : log.entityType === auditEntityType
    return matchesEntityType && matchesSearch([log.action, log.entityType, log.entityLabel, log.admin.name], auditSearch)
  })

  // Every list is paged. The workspace does not grow, so an unbounded list
  // would just push its own pagination out of reach — and rendering a few
  // thousand audit rows to scroll past was never the fastest way to find one.
  const usersPage = usePaginatedList(filteredUsers, LIST_PAGE_SIZE)
  const requestsPage = usePaginatedList(filteredRequests, LIST_PAGE_SIZE)
  const connectionsPage = usePaginatedList(filteredConnections, LIST_PAGE_SIZE)
  const programsPage = usePaginatedList(filteredPrograms, LIST_PAGE_SIZE)
  const auditPage = usePaginatedList(filteredAuditLogs, LIST_PAGE_SIZE)

  const isExerciseGroupDelete =
    confirmState?.kind === "exercise-group" || confirmState?.kind === "exercise-groups"
  const isBulkExerciseGroupDelete = confirmState?.kind === "exercise-groups"
  const confirmDialogTitle = isBulkExerciseGroupDelete
    ? locale === "en"
      ? "Delete selected muscle groups"
      : "Xóa các nhóm cơ đã chọn"
    : isExerciseGroupDelete
      ? locale === "en"
        ? "Delete exercise group"
        : "Xóa nhóm bài tập"
      : locale === "en"
        ? "Confirm action"
        : "Xác nhận thao tác"
  const confirmDialogDescription = isBulkExerciseGroupDelete
    ? locale === "en"
      ? "This will delete all exercises inside the selected muscle groups. Exercises already used in workouts will be skipped."
      : "Thao tác này sẽ xóa toàn bộ bài tập trong các nhóm cơ đã chọn. Các bài tập đang được dùng trong workout sẽ được bỏ qua."
    : isExerciseGroupDelete
      ? locale === "en"
        ? "This will delete all exercises in this muscle group. Exercises already used in workouts will be skipped."
        : "Thao tác này sẽ xóa toàn bộ bài tập trong nhóm cơ này. Các bài tập đang được dùng trong workout sẽ được bỏ qua."
      : locale === "en"
        ? "You are about to remove or delete this item:"
        : "Bạn sắp xoá hoặc gỡ mục sau:"
  const confirmDialogActionLabel = isBulkExerciseGroupDelete
    ? locale === "en"
      ? "Delete selected"
      : "Xóa đã chọn"
    : isExerciseGroupDelete
      ? locale === "en"
        ? "Delete group"
        : "Xóa nhóm"
      : locale === "en"
        ? "Confirm"
        : "Xác nhận"
  const pendingRequestCount = dashboard?.stats.pendingCoachRequests ?? 0
  return (
    <>
      {/* The console scrolls as an ordinary page. The two things that stay
          put — the shell header and the mobile nav bar — are already pinned by
          the shell itself (sticky and fixed respectively), so nothing here
          should pin a second region on top of them.

          A plain div, not <main>: the shell already owns the document's one
          <main>, and nesting a second is invalid. */}
      <div className="mx-auto w-full max-w-7xl space-y-5 px-4 pb-4 pt-page md:px-6 md:pb-6">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <div>
            {isLoading ? (
              <AdminConsoleLoadingState locale={locale} section={activeSection} />
            ) : (
              <Tabs value={activeSection} onValueChange={(value) => setActiveSection(value as AdminSectionId)}>

          <TabsContent value="dashboard" className="@container space-y-4">
            {/* Stat cards */}
            <div className="grid grid-cols-2 gap-2 @lg:grid-cols-3 @5xl:grid-cols-6 @5xl:gap-3">
              {([
                { label: locale === "en" ? "Total users" : "Người dùng", tone: "primary", value: dashboard?.stats.totalUsers },
                { label: locale === "en" ? "Coaches" : "Huấn luyện viên", tone: "neutral", value: dashboard?.stats.totalCoaches },
                { label: locale === "en" ? "Trainees" : "Học viên", tone: "neutral", value: dashboard?.stats.totalTrainees },
                { label: locale === "en" ? "Programs" : "Giáo án", tone: "neutral", value: dashboard?.stats.totalPrograms },
                { label: locale === "en" ? "Active · 7 days" : "Hoạt động · 7 ngày", tone: "success", value: dashboard?.stats.activeUsersLast7Days },
                { label: locale === "en" ? "Active · 30 days" : "Hoạt động · 30 ngày", tone: "success", value: dashboard?.stats.activeUsersLast30Days },
              ] as const).map((card) => (
                <MetricCard
                  key={card.label}
                  className="min-w-0 justify-between p-3 [overflow-wrap:anywhere] @5xl:p-4"
                  title={card.label}
                  tone={card.tone}
                  value={card.value == null ? "—" : formatNumber(card.value, locale)}
                />
              ))}
            </div>

            {/* Chart toggle + label */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold">
                <Flame aria-hidden className="size-4 text-primary" />
                {locale === "en" ? "Activity" : "Hoạt động"}
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {(["weekly", "monthly"] as const).map((view) => (
                  <FilterChip
                    key={view}
                    active={chartView === view}
                    aria-pressed={chartView === view}
                    onClick={() => setChartView(view)}
                  >
                    {view === "weekly" ? (locale === "en" ? "7 days" : "7 ngày") : (locale === "en" ? "6 months" : "6 tháng")}
                  </FilterChip>
                ))}
              </div>
            </div>

            {/* 3 bar charts */}
            <div className="grid gap-3 @2xl:grid-cols-3">
              <ChartPanel title={locale === "en" ? "New users" : "Người dùng mới"} subtitle={locale === "en" ? "Accounts created" : "Số tài khoản đăng ký"} points={dashboard?.charts.userGrowth[chartView] ?? []} />
              <ChartPanel title={locale === "en" ? "Active users" : "Người dùng hoạt động"} subtitle={locale === "en" ? "Logged a workout or meal" : "Có ghi buổi tập hoặc bữa ăn"} points={dashboard?.charts.activeUsers[chartView] ?? []} />
              <ChartPanel title={locale === "en" ? "Workouts" : "Buổi tập"} subtitle={locale === "en" ? "Sessions started" : "Số buổi tập đã bắt đầu"} points={dashboard?.charts.workoutLogs[chartView] ?? []} />
            </div>

            {/* Bottom 2-col: recent users + pending requests */}
            <div className="grid items-start gap-3 @2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
              {/* min-w-0: a grid item refuses to shrink under its content's
                  min-content width, and an email has no spaces to break on, so
                  without this the track grows past the viewport and the
                  truncate below never gets a chance. */}
              <Card className="min-w-0 p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold">{locale === "en" ? "Recent users" : "Tài khoản mới nhất"}</h2>
                  <Button size="sm" variant="ghost" onClick={() => setActiveSection("users")}>
                    <Users aria-hidden />
                    {locale === "en" ? "Manage" : "Quản lý"}
                  </Button>
                </div>
                <div className="flex flex-col">
                  {dashboard?.recentUsers.length ? dashboard.recentUsers.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => {
                        setUserRoleFilter("all")
                        setUserStatusFilter("all")
                        setUserSearch(user.email)
                        usersPage.setPage(1)
                        loadUserDetail(user.id)
                        setActiveSection("users")
                      }}
                      className="flex min-w-0 items-start gap-3 border-t border-border/50 py-2.5 text-left transition-colors first:border-t-0 hover:bg-muted/30 sm:items-center"
                    >
                      <Avatar className="size-8 shrink-0">
                        <AvatarFallback className="font-mono text-xs font-semibold uppercase text-muted-foreground">
                          {initials(user.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-foreground">{user.name}</span>
                          <Badge variant={roleBadgeVariant(user.role)} className="shrink-0 text-micro">{filterLabel(user.role, locale)}</Badge>
                          {!user.isActive ? <Badge variant="destructive" className="shrink-0 text-micro">{locale === "en" ? "Locked" : "Khoá"}</Badge> : null}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                      </div>
                      <span className="hidden shrink-0 whitespace-nowrap font-mono text-micro text-muted-foreground @5xl:inline">{formatDateTime(user.createdAt, locale)}</span>
                    </button>
                  )) : <EmptyState copy={locale === "en" ? "No recent users." : "Chưa có người dùng mới."} />}
                </div>
              </Card>

              <Card className="min-w-0 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-semibold">{locale === "en" ? "Pending requests" : "Yêu cầu chờ duyệt"}</h2>
                  <Badge variant={pendingRequestCount > 0 ? "default" : "outline"} className="font-mono text-micro">
                    {formatNumber(pendingRequestCount, locale)}
                  </Badge>
                </div>
                <div className="flex flex-col">
                  {dashboard?.pendingCoachRequests.length ? dashboard.pendingCoachRequests.map((request) => (
                    <div key={request.id} className="flex min-w-0 flex-col gap-1 border-t border-border/50 py-2.5 first:border-t-0 @5xl:flex-row @5xl:items-center @5xl:justify-between">
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-1.5 text-sm">
                          <span className="truncate font-medium text-foreground">{request.trainee.name}</span>
                          <span className="text-muted-foreground">→</span>
                          <span className="truncate text-muted-foreground">{request.coach.name}</span>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{request.trainee.email}</p>
                      </div>
                      <span className="shrink-0 whitespace-nowrap font-mono text-micro text-muted-foreground sm:ml-3">{formatDateTime(request.createdAt, locale)}</span>
                    </div>
                  )) : <EmptyState copy={locale === "en" ? "No pending coach requests." : "Không có yêu cầu chờ duyệt."} />}
                  {pendingRequestCount > 0 && (
                    <Button
                      variant="soft"
                      className="mt-2"
                      onClick={() => {
                        setRequestSearch("")
                        setRequestStatusFilter("pending")
                        requestsPage.setPage(1)
                        setActiveSection("requests")
                      }}
                    >
                      <UserRoundCheck aria-hidden />
                      {locale === "en" ? "Review requests" : "Xem yêu cầu chờ duyệt"}
                    </Button>
                  )}
                </div>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="users" className="space-y-4">
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
              <div className="col-span-2 min-w-0 lg:col-span-1">
                <InputWithIcon
                  type="search"
                  aria-label={locale === "en" ? "Find users" : "Tìm người dùng"}
                  icon={<Search />}
                  value={userSearch}
                  onChange={(event) => { setUserSearch(event.target.value); usersPage.setPage(1) }}
                  placeholder={locale === "en" ? "Search name, email, phone…" : "Tìm tên, email, số điện thoại…"}
                />
              </div>
              <Select value={userRoleFilter} onValueChange={(role) => { setUserRoleFilter(role as UserRole | "all"); usersPage.setPage(1) }}>
                <SelectTrigger className="w-full min-w-0" aria-label={locale === "en" ? "Role" : "Vai trò"}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{locale === "en" ? "All roles" : "Mọi vai trò"}</SelectItem>
                  {(["trainee", "coach", "admin"] as const).map((role) => (
                    <SelectItem key={role} value={role}>{filterLabel(role, locale)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={userStatusFilter} onValueChange={(status) => { setUserStatusFilter(status); usersPage.setPage(1) }}>
                <SelectTrigger className="w-full min-w-0" aria-label={locale === "en" ? "Account status" : "Trạng thái tài khoản"}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{locale === "en" ? "All statuses" : "Mọi trạng thái"}</SelectItem>
                  <SelectItem value="active">{locale === "en" ? "Active" : "Đang mở"}</SelectItem>
                  <SelectItem value="locked">{locale === "en" ? "Locked" : "Đã khóa"}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Master-detail */}
            <div className="grid items-start gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
              <div className="min-w-0 space-y-3">
                <Card className="overflow-hidden xl:max-h-[max(22rem,calc(100dvh-16rem))] xl:overflow-y-auto">
                  {usersPage.total ? usersPage.pageItems.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      aria-current={showDetail && selectedUserId === user.id}
                      onClick={() => void loadUserDetail(user.id)}
                      className={`flex w-full items-center gap-3 border-b border-border/50 px-3 py-3 text-left transition-colors last:border-b-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                        showDetail && selectedUserId === user.id
                          ? "border-l-[3px] border-l-primary bg-primary-soft"
                          : "border-l-[3px] border-l-transparent hover:bg-muted/30"
                      }`}
                    >
                      <Avatar className="size-9 shrink-0">
                          <AvatarFallback className="font-mono text-xs font-semibold uppercase text-muted-foreground">
                            {initials(user.name)}
                          </AvatarFallback>
                        </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">{user.name}</span>
                          {/* An emoji here took no colour or size token, drew
                              differently on every platform and carried no
                              accessible name. */}
                          {!user.isActive ? (
                            <Lock
                              aria-label={locale === "en" ? "Locked" : "Đã khoá"}
                              className="size-3.5 shrink-0 text-destructive-text"
                            />
                          ) : null}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                      </div>
                      <Badge variant={roleBadgeVariant(user.role)} className="shrink-0 text-micro">{filterLabel(user.role, locale)}</Badge>
                    </button>
                  )) : (
                    <EmptyState
                      copy={locale === "en" ? "No matching users." : "Không tìm thấy người dùng phù hợp."}
                      icon={Users}
                      action={(userSearch || userRoleFilter !== "all" || userStatusFilter !== "all") && (
                        <Button variant="outline" size="sm" onClick={() => {
                          setUserSearch("")
                          setUserRoleFilter("all")
                          setUserStatusFilter("all")
                          usersPage.setPage(1)
                        }}>
                          {locale === "en" ? "Clear filters" : "Xóa bộ lọc"}
                        </Button>
                      )}
                    />
                  )}
                </Card>
                <Pagination
                  labels={paginationLabels(locale, usersPage)}
                  onPageChange={usersPage.setPage}
                  page={usersPage.page}
                  pageCount={usersPage.pageCount}
                />
              </div>

              {/* User detail panel */}
              <Card className="hidden min-w-0 p-5 xl:block">
                {userDetailQuery.isLoading ? (
                  <Skeleton className="h-64 w-full" />
                ) : userDetail && usersPage.pageItems.some((item) => item.id === userDetail.user.id) ? (
                  <div className="space-y-5">
                    {/* Header */}
                    <div className="flex items-center gap-4">
                      <Avatar className="size-12 shrink-0">
                        <AvatarFallback className="font-mono text-sm font-semibold uppercase text-muted-foreground">
                          {initials(userDetail.user.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-xl font-semibold tracking-[-0.01em] text-foreground [overflow-wrap:anywhere]">{userDetail.user.name}</h3>
                          <Badge variant={roleBadgeVariant(userDetail.user.role)}>{filterLabel(userDetail.user.role, locale)}</Badge>
                          {!userDetail.user.isActive ? <Badge variant="destructive">{locale === "en" ? "Locked" : "Đã khoá"}</Badge> : null}
                        </div>
                        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{userDetail.user.email}</p>
                      </div>
                    </div>

                    <UserDetailFacts locale={locale} userDetail={userDetail} />

                    <UserDetailRolePicker locale={locale} onSelect={setSelectedRole} selectedRole={selectedRole} />

                    <div className="flex flex-wrap gap-2">
                      <UserDetailActions
                        isActive={userDetail.user.isActive}
                        isPending={actionKey === `user-${userDetail.user.id}`}
                        locale={locale}
                        onSaveRole={() => void handleUserUpdate({ role: selectedRole })}
                        onToggleActive={() => void handleUserUpdate({ isActive: !userDetail.user.isActive })}
                      />
                    </div>

                    <UserDetailPasswordReset
                      isPending={actionKey === `password-${userDetail.user.id}`}
                      locale={locale}
                      onPasswordChange={setResetPassword}
                      onReset={() => void handleResetPassword()}
                      password={resetPassword}
                    />

                    <UserDetailHistory locale={locale} userDetail={userDetail} />
                  </div>
                ) : (
                  <EmptyState copy={locale === "en" ? "Select a user to view details." : "Chọn người dùng để xem chi tiết."} icon={Users} />
                )}
              </Card>
            </div>
          </TabsContent>


          <TabsContent value="coach-signups" className="space-y-4">
            <CoachSignupsPanel locale={locale} statusLabel={(value) => filterLabel(value, locale)} />
          </TabsContent>

          <TabsContent value="requests" className="space-y-4">
            {/* Search + status filter chips */}
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 basis-[220px]">
                <InputWithIcon icon={<Search />} aria-label={locale === "en" ? "Search requests" : "Tìm yêu cầu"} value={requestSearch} onChange={(event) => setRequestSearch(event.target.value)} placeholder={locale === "en" ? "Search requests…" : "Tìm yêu cầu…"} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(["all", "pending", "approved", "rejected"] as const).map((s) => (
                  <FilterChip
                    key={s}
                    active={requestStatusFilter === s}
                    className="max-sm:px-2"
                    aria-pressed={requestStatusFilter === s}
                    onClick={() => setRequestStatusFilter(s)}
                  >
                    {filterLabel(s, locale)}
                  </FilterChip>
                ))}
              </div>
            </div>

            {/* Request list */}
            <div className="flex flex-col gap-2.5">
              {requestsPage.total ? requestsPage.pageItems.map((request) => (
                <Card key={request.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1 basis-80 [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">{request.trainee.name}</span>
                      <span className="text-muted-foreground">→</span>
                      <span className="font-medium">{request.coach.name}</span>
                      <Badge variant={requestBadgeVariant(request.status)} className="text-micro">{filterLabel(request.status, locale)}</Badge>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>{request.trainee.email}</span>
                      <span>{formatDateTime(request.createdAt, locale)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
                    {request.status === "pending" ? (
                      <>
                        <Button size="sm" onClick={() => void handleCoachRequestAction(request.id, "approved")} disabled={actionKey === `request-${request.id}-approved`}>
                          {actionKey === `request-${request.id}-approved` ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRoundCheck className="h-4 w-4" />}
                          {locale === "en" ? "Approve" : "Duyệt"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void handleCoachRequestAction(request.id, "rejected")} disabled={actionKey === `request-${request.id}-rejected`}>
                          {locale === "en" ? "Reject" : "Từ chối"}
                        </Button>
                      </>
                    ) : null}
                    <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground hover:text-destructive-text" onClick={() => setConfirmState({ id: request.id, kind: "request", label: `${request.trainee.name} → ${request.coach.name}` })}>
                      <Trash2 className="h-4 w-4" />
                      {locale === "en" ? "Delete" : "Xoá"}
                    </Button>
                  </div>
                </Card>
              )) : <EmptyState copy={locale === "en" ? "No requests match the current filters." : "Không có yêu cầu nào khớp bộ lọc."} icon={UserRoundCheck} />}
            </div>
            <Pagination
              labels={paginationLabels(locale, requestsPage)}
              onPageChange={requestsPage.setPage}
              page={requestsPage.page}
              pageCount={requestsPage.pageCount}
            />
          </TabsContent>

          <TabsContent value="connections" className="space-y-4">
            {/* Assign panel */}
            <Card className="p-4 sm:p-5">
              <h2 className="mb-3 text-base font-semibold">{locale === "en" ? "Assign a coach" : "Phân công huấn luyện viên"}</h2>
              <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor="assign-trainee" className="block text-xs font-medium text-muted-foreground">{locale === "en" ? "Trainee" : "Học viên"}</label>
                  <Select value={assignTraineeId} onValueChange={setAssignTraineeId}>
                    <SelectTrigger id="assign-trainee" className="min-h-14 w-full text-left *:data-[slot=select-value]:min-w-0">
                      <SelectValue placeholder={locale === "en" ? "Unassigned trainee" : "Học viên chưa có HLV"} />
                    </SelectTrigger>
                    <SelectContent>
                      {connections?.unassignedTrainees.length
                        ? connections.unassignedTrainees.map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            <AdminUserSelectLabel name={t.name} meta={t.email} />
                          </SelectItem>
                        ))
                        : <SelectItem value="__none__" disabled>{locale === "en" ? "— none —" : "— trống —"}</SelectItem>}
                    </SelectContent>
                  </Select>
                </div>
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor="assign-coach" className="block text-xs font-medium text-muted-foreground">{locale === "en" ? "Coach" : "Huấn luyện viên"}</label>
                  <Select value={assignCoachId} onValueChange={setAssignCoachId}>
                    <SelectTrigger id="assign-coach" className="min-h-14 w-full text-left *:data-[slot=select-value]:min-w-0">
                      <SelectValue placeholder={locale === "en" ? "Choose coach" : "Chọn huấn luyện viên"} />
                    </SelectTrigger>
                    <SelectContent>
                      {connections?.coaches.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          <AdminUserSelectLabel name={c.name} meta={c.phone ? `${c.email} · ${c.phone}` : c.email} />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button className="sm:col-span-2 sm:justify-self-end xl:col-span-1 xl:mb-1.5 xl:h-11" onClick={() => void handleAssignConnection()} disabled={actionKey === "connection-assign" || !assignCoachId || !assignTraineeId}>
                  {actionKey === "connection-assign" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                  {locale === "en" ? "Assign coach" : "Phân công"}
                </Button>
              </div>
            </Card>

            {/* Search + connection table */}
            <div className="flex gap-2">
              <div className="min-w-0 flex-1 sm:max-w-md">
                <InputWithIcon icon={<Search />} aria-label={locale === "en" ? "Search connections" : "Tìm kết nối"} value={connectionSearch} onChange={(event) => setConnectionSearch(event.target.value)} placeholder={locale === "en" ? "Search connections…" : "Tìm kết nối…"} />
              </div>
            </div>

            <Card className="overflow-hidden">
              {connectionsPage.total ? connectionsPage.pageItems.map((connection) => (
                <div key={connection.trainee.id} className="flex items-center gap-3 border-t border-border/50 px-4 py-3 first:border-t-0">
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                      <span className="font-medium text-foreground">{connection.trainee.name}</span>
                      <Link2 className="h-3 w-3 shrink-0 text-muted-foreground" />
                      <span className="text-muted-foreground">{connection.coach.name}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">{connection.trainee.email}</p>
                  </div>
                  <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive-text" onClick={() => setConfirmState({ id: connection.trainee.id, kind: "connection", label: `${connection.trainee.name} – ${connection.coach.name}` })}>
                    <Trash2 className="h-4 w-4" />
                    {locale === "en" ? "Unlink" : "Gỡ"}
                  </Button>
                </div>
              )) : (
                <EmptyState
                    copy={locale === "en" ? "No connections found." : "Không tìm thấy kết nối nào."}
                    icon={Link2}
                  />
              )}
            </Card>
            <Pagination
              labels={paginationLabels(locale, connectionsPage)}
              onPageChange={connectionsPage.setPage}
              page={connectionsPage.page}
              pageCount={connectionsPage.pageCount}
            />
          </TabsContent>

          <TabsContent value="programs" className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-full lg:basis-[240px]">
                <InputWithIcon icon={<Search />} aria-label={locale === "en" ? "Search programs" : "Tìm giáo án"} value={programSearch} onChange={(event) => setProgramSearch(event.target.value)} placeholder={locale === "en" ? "Search programs or coach…" : "Tìm giáo án hoặc huấn luyện viên…"} />
              </div>
              <FilterChip active={!templatesOnly} aria-pressed={!templatesOnly} onClick={() => setTemplatesOnly(false)}>
                {locale === "en" ? "All programs" : "Tất cả giáo án"}
              </FilterChip>
              <FilterChip
                active={templatesOnly}
                aria-pressed={templatesOnly}
                count={programs.filter((program) => program.isTemplate).length}
                onClick={() => setTemplatesOnly(true)}
              >
                {locale === "en" ? "Starter templates" : "Giáo án mẫu"}
              </FilterChip>
              <p className="w-full text-xs leading-5 text-muted-foreground">
                {locale === "en"
                  ? "Trainees can browse templates by difficulty and save a personal copy."
                  : "Học viên có thể chọn giáo án mẫu theo độ khó và lưu bản sao riêng."}
              </p>
            </div>

            {/* Program rows */}
            <Card className="overflow-hidden">
              {programsPage.total ? programsPage.pageItems.map((program) => (
                <div
                  key={program.id}
                  className="grid items-center gap-3 border-t border-border/50 px-4 py-4 first:border-t-0 lg:grid-cols-[minmax(0,1fr)_auto]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{program.name}</span>
                      <Badge variant="outline" className="text-micro">{programTemplatesMessages[locale].programTemplates.levels[program.difficulty]}</Badge>
                      {program.isTemplate ? (
                        <Badge className="shrink-0 text-micro">{locale === "en" ? "Template" : "Mẫu"}</Badge>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="[overflow-wrap:anywhere]">{program.createdBy.name}</span>
                      <span>{programTemplatesMessages[locale].programTemplates.weeks(program.duration)}</span>
                      <span>{program.assignmentCount} {locale === "en" ? "clients" : "học viên"}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mr-auto whitespace-nowrap text-xs text-muted-foreground tnum max-[360px]:basis-full">{formatDateTime(program.createdAt, locale)}</span>
                    <div className="ml-auto flex items-center gap-2">
                      {/* A trainee's clone of a template is theirs, never a template itself. */}
                      {program.isTemplateCopy ? null : (
                        <Button
                          size="sm"
                          variant={program.isTemplate ? "secondary" : "outline"}
                          disabled={actionKey === `program-template-${program.id}` || (!program.isTemplate && Boolean(program.archivedAt))}
                          aria-pressed={Boolean(program.isTemplate)}
                          onClick={() => void handleProgramTemplateToggle(program.id, !program.isTemplate)}
                        >
                          {actionKey === `program-template-${program.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <LayoutTemplate className="h-4 w-4" />}
                          <span>
                            {program.isTemplate
                              ? locale === "en" ? "Unpublish" : "Gỡ mẫu"
                              : locale === "en" ? "Make template" : "Đăng làm mẫu"}
                          </span>
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" className="text-muted-foreground hover:text-destructive-text" aria-label={locale === "en" ? `Delete ${program.name}` : `Xóa ${program.name}`} onClick={() => setConfirmState({ id: program.id, kind: "program", label: program.name })}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              )) : (
                <EmptyState
                    copy={locale === "en" ? "No programs found." : "Chưa có giáo án nào."}
                    icon={ClipboardList}
                  />
              )}
            </Card>
            <Pagination
              labels={paginationLabels(locale, programsPage)}
              onPageChange={programsPage.setPage}
              page={programsPage.page}
              pageCount={programsPage.pageCount}
            />
          </TabsContent>

          <TabsContent value="exercises">
            <ExerciseShareReviewPanel
              libraryExercises={exercises}
              locale={locale}
              onSaveExercise={handleSaveExerciseData}
              onSaveMedia={handleSaveExerciseMedia}
              onRemoveMedia={handleRemoveExerciseMedia}
              savingExerciseId={actionKey?.startsWith("exercise-update-") ? actionKey.slice("exercise-update-".length) : null}
            />
            <AdminExercisesPanel
              compactToolbar
              hideLibraryHeading
              exercises={exercises}
              actionKey={actionKey}
              importRequests={exerciseImportRequests}
              locale={locale}
              onSave={handleSaveExerciseData}
              onSaveMedia={handleSaveExerciseMedia}
              onRemoveMedia={handleRemoveExerciseMedia}
              onDelete={handleDeleteExerciseDirect}
              onBulkDelete={handleBulkDeleteExercises}
              onBulkApprove={handleBulkApproveProfiles}
              onImport={() => setIsImportDialogOpen(true)}
              onDownloadTemplate={() => void handleDownloadExerciseTemplate()}
              onExportAll={() => void handleExportAllExercises()}
              onReviewImportRequest={handleReviewExerciseImportRequest}
              onTransferMetadata={handleTransferExerciseMetadata}
              onUndoMetadataTransfer={handleUndoMetadataTransfer}
            />

            <ExerciseSyncReviewModal
              locale={locale}
              open={isSyncReviewOpen}
              preview={syncPreview}
              applying={actionKey === "exercise-sync-apply"}
              onApply={() => void handleApplySyncChanges()}
              onClose={() => {
                setIsSyncReviewOpen(false)
                setSyncPreview(null)
                setSyncRows([])
              }}
            />
          </TabsContent>

          <TabsContent value="foods">
            <AdminFoodsPanel locale={locale} statusLabel={(value) => filterLabel(value, locale)} />
          </TabsContent>

          <TabsContent value="notifications">
            <AdminBroadcastPanel locale={locale} />
          </TabsContent>

          <TabsContent value="integrations">
            <AdminIntegrationsPanel locale={locale} />
          </TabsContent>

          <TabsContent value="feedback"><FeedbackPanel admin /></TabsContent>
          <TabsContent value="audit" className="space-y-4">
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <InputWithIcon
                icon={<Search />}
                value={auditSearch}
                onChange={(event) => setAuditSearch(event.target.value)}
                aria-label={locale === "en" ? "Search actions" : "Tìm hành động"}
                placeholder={locale === "en" ? "Search actions…" : "Tìm hành động…"}
              />
              <Select value={auditEntityType} onValueChange={setAuditEntityType}>
                <SelectTrigger aria-label={locale === "en" ? "Filter by entity" : "Lọc theo đối tượng"} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["all", "user", "request", "exercise", "program", "connection"] as const).map((type) => (
                    <SelectItem key={type} value={type}>{filterLabel(type, locale)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Audit rows */}
            <Card className="overflow-hidden">
              {auditPage.total ? auditPage.pageItems.map((log) => (
                <div key={log.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-border/50 px-4 py-3 [overflow-wrap:anywhere] first:border-t-0 md:grid-cols-[auto_minmax(0,1fr)_minmax(8rem,30%)] md:items-center">
                  <IconTile size="sm">
                    {(() => {
                      const EntityIcon = AUDIT_ENTITY_ICON[log.entityType] ?? Activity
                      return <EntityIcon />
                    })()}
                  </IconTile>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">{log.action}</span>
                      <Badge variant="outline" className="text-micro">{filterLabel(log.entityType, locale)}</Badge>
                    </div>
                    <p className="text-sm font-medium text-foreground">{log.entityLabel ?? "—"}</p>
                  </div>
                  <div className="col-start-2 flex flex-wrap items-baseline gap-x-2 md:col-start-auto md:block md:text-right">
                    <p className="text-xs text-muted-foreground">{log.admin.name}</p>
                    <p className="font-mono text-micro text-muted-foreground">{formatDateTime(log.createdAt, locale)}</p>
                  </div>
                </div>
              )) : (
                <EmptyState
                    copy={locale === "en" ? "No audit entries match the current filters." : "Không có hoạt động nào khớp bộ lọc."}
                    icon={ScrollText}
                  />
              )}
            </Card>
            {auditPage.total > 0 && <Pagination
              labels={paginationLabels(locale, auditPage)}
              onPageChange={auditPage.setPage}
              page={auditPage.page}
              pageCount={auditPage.pageCount}
            />}
          </TabsContent>
              </Tabs>
            )}
          </div>
      </div>

      <Dialog open={showDetail && userDetailDialogOpen && (userDetailQuery.isLoading || Boolean(userDetail))} onOpenChange={setUserDetailDialogOpen}>
        <DialogContent overlayClassName="backdrop-filter-none" className="max-h-[85dvh] max-w-[min(92vw,520px)] grid-cols-1 overflow-y-auto p-4 sm:p-6">
          {userDetailQuery.isLoading ? (
            <DialogHeader>
              <DialogTitle>{locale === "en" ? "Loading profile…" : "Đang tải hồ sơ…"}</DialogTitle>
              <DialogDescription className="sr-only">{locale === "en" ? "User details" : "Thông tin người dùng"}</DialogDescription>
              <Skeleton className="h-52 w-full" />
            </DialogHeader>
          ) : userDetail ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex min-w-0 items-center gap-3 pr-8 text-left">
                  <Avatar className="size-10 shrink-0">
                    <AvatarFallback className="font-mono text-xs font-semibold uppercase text-muted-foreground">
                      {initials(userDetail.user.name)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0">
                    <span className="block truncate">{userDetail.user.name}</span>
                    <span className="mt-0.5 block text-sm font-normal text-muted-foreground [overflow-wrap:anywhere]">{userDetail.user.email}</span>
                  </span>
                </DialogTitle>
                <DialogDescription>
                  {locale === "en" ? "Account details and permissions" : "Thông tin tài khoản và phân quyền"}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Badge variant={roleBadgeVariant(userDetail.user.role)}>{filterLabel(userDetail.user.role, locale)}</Badge>
                  {!userDetail.user.isActive ? <Badge variant="destructive">{locale === "en" ? "Locked" : "Đã khoá"}</Badge> : null}
                </div>

                <UserDetailFacts locale={locale} userDetail={userDetail} />

                <UserDetailRolePicker locale={locale} onSelect={setSelectedRole} selectedRole={selectedRole} />

                <UserDetailPasswordReset
                  isPending={actionKey === `password-${userDetail.user.id}`}
                  locale={locale}
                  onPasswordChange={setResetPassword}
                  onReset={() => void handleResetPassword()}
                  password={resetPassword}
                />

                <UserDetailHistory locale={locale} userDetail={userDetail} />
              </div>

              <DialogFooter className="flex-col gap-2 sm:flex-row">
                <UserDetailActions
                  isActive={userDetail.user.isActive}
                  isPending={actionKey === `user-${userDetail.user.id}`}
                  locale={locale}
                  onSaveRole={() => void handleUserUpdate({ role: selectedRole })}
                  onToggleActive={() => void handleUserUpdate({ isActive: !userDetail.user.isActive })}
                />
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={isImportDialogOpen} onOpenChange={handleImportDialogChange}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{locale === "en" ? "Import Excel" : "Nhập Excel"}</DialogTitle>
            <DialogDescription>
              {locale === "en"
                ? "Choose how the selected Excel file should update the exercise library."
                : "Chọn cách file Excel cập nhật thư viện bài tập."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-2 rounded-xl border border-border bg-surface-subtle p-1.5 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={excelImportMode === "append"}
                className={cn(
                  "flex min-h-[76px] items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  excelImportMode === "append"
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-transparent bg-background/70 text-foreground hover:border-input hover:bg-surface-hover",
                )}
                onClick={() => handleExcelImportModeChange("append")}
              >
                <Plus className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{locale === "en" ? "Add new" : "Thêm mới"}</span>
                  <span className={cn("mt-1 block text-xs leading-5", excelImportMode === "append" ? "text-primary-foreground/80" : "text-muted-foreground")}>
                    {locale === "en" ? "Import extra exercises only." : "Chỉ import thêm bài mới."}
                  </span>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={excelImportMode === "sync"}
                className={cn(
                  "flex min-h-[76px] items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  excelImportMode === "sync"
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-transparent bg-background/70 text-foreground hover:border-input hover:bg-surface-hover",
                )}
                onClick={() => handleExcelImportModeChange("sync")}
              >
                <RefreshCw className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{locale === "en" ? "Sync library" : "Đồng bộ thư viện"}</span>
                  <span className={cn("mt-1 block text-xs leading-5", excelImportMode === "sync" ? "text-primary-foreground/80" : "text-muted-foreground")}>
                    {locale === "en" ? "Review add, edit, and delete changes." : "Review thêm, sửa và xoá."}
                  </span>
                </span>
              </button>
            </div>
            <p className="text-sm text-muted-foreground">
              {excelImportMode === "append"
                ? locale === "en"
                  ? "Add new exercises only. Existing exercises are not edited or deleted."
                  : "Chỉ thêm bài mới. Bài tập hiện có sẽ không bị sửa hoặc xoá."
                : locale === "en"
                  ? "Compare the file with the full library. Sync can delete exercises that are no longer in the file."
                  : "So sánh file với toàn bộ thư viện. Đồng bộ có thể xoá bài không còn trong file."}
            </p>
            {actionError ? (
              <Alert variant="destructive" className="max-h-40 overflow-auto whitespace-pre-line">
                <AlertCircle />
                <AlertDescription>{actionError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4">
              <Label htmlFor="exercise-import-file">{locale === "en" ? "Select file" : "Chọn file"}</Label>
              <Input
                key={importInputKey}
                id="exercise-import-file"
                type="file"
                accept=".xlsx,.xls,.csv"
                className="mt-2"
                onChange={(event) => void handleExcelFileChange(event)}
              />
              <p className="mt-2 text-xs text-muted-foreground">
                {excelImportMode === "append"
                  ? locale === "en"
                    ? "Accepted aliases include: exercise_name/name, muscle_group/bodyPart, variation_name/variation, equipment, is_default, sort_order."
                    : "Header có thể dùng alias như: exercise_name/name, muscle_group/bodyPart, variation_name/variation, equipment, is_default, sort_order."
                  : locale === "en"
                    ? "Use an exported library file. Rows with id are updated; new rows are added; missing rows are reviewed for deletion."
                    : "Dùng file đã export từ thư viện. Row có id sẽ được sửa; row mới sẽ được thêm; row thiếu sẽ được review để xoá."}
              </p>
              <div className="mt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleDownloadExerciseTemplate()}
                  disabled={actionKey === "exercise-template-download"}
                >
                  {actionKey === "exercise-template-download" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {locale === "en" ? "Download Excel template" : "Tải file mẫu Excel"}
                </Button>
              </div>
            </div>

            {importFileName && excelImportMode === "append" ? (
              <Card className="grid gap-3 p-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{locale === "en" ? "File" : "File"}</p>
                  <p className="mt-1 truncate text-sm font-medium">{importFileName}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{locale === "en" ? "Valid rows" : "Dòng hợp lệ"}</p>
                  <p className="mt-1 text-sm font-medium">{formatNumber(importRows.length, locale)}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{locale === "en" ? "Issues" : "Lỗi"}</p>
                  <p className="mt-1 text-sm font-medium">{formatNumber(importIssues.length, locale)}</p>
                </div>
              </Card>
            ) : null}

            {actionKey === "exercise-import-parse" ? (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{locale === "en" ? "Reading file..." : "Đang đọc file..."}</span>
              </div>
            ) : null}

            {actionKey === "exercise-sync-preview" ? (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{locale === "en" ? "Reading file and comparing changes..." : "Đang đọc file và so sánh thay đổi..."}</span>
              </div>
            ) : null}

            {importIssues.length ? (
              <Alert variant="destructive">
                <h4 className="text-sm font-semibold">{locale === "en" ? "Validation issues" : "Lỗi cần sửa"}</h4>
                <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                  {importIssues.slice(0, 8).map((issue, index) => (
                    <p key={`${issue.rowNumber ?? "general"}-${index}`}>
                      {issue.rowNumber ? `${locale === "en" ? "Row" : "Dòng"} ${issue.rowNumber}: ` : ""}
                      {issue.message}
                    </p>
                  ))}
                  {importIssues.length > 8 ? (
                    <p>{locale === "en" ? `+${importIssues.length - 8} more issues` : `+${importIssues.length - 8} lỗi khác`}</p>
                  ) : null}
                </div>
              </Alert>
            ) : null}

            {importRows.length && excelImportMode === "append" ? (
              <Card>
                <div className="border-b border-border px-4 py-3">
                  <h4 className="text-sm font-semibold">{locale === "en" ? "Preview" : "Xem trước"}</h4>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {locale === "en"
                      ? "The first rows below will be created as shared exercise variations."
                      : "Các dòng đầu tiên dưới đây sẽ được tạo thành variation bài tập dùng chung."}
                  </p>
                </div>
                <div className="max-h-80 overflow-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-muted/30 text-left text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2">{locale === "en" ? "Row" : "Dòng"}</th>
                        <th className="px-4 py-2">{locale === "en" ? "Exercise" : "Bài tập gốc"}</th>
                        <th className="px-4 py-2">{locale === "en" ? "Muscle group" : "Nhóm cơ"}</th>
                        <th className="px-4 py-2">{locale === "en" ? "Variation" : "Variation"}</th>
                        <th className="px-4 py-2">{locale === "en" ? "Equipment" : "Thiết bị"}</th>
                        <th className="px-4 py-2">{locale === "en" ? "Default" : "Mặc định"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importRows.slice(0, 8).map((row) => (
                        <tr key={`${row.rowNumber}-${row.exerciseName}-${row.variationName}`} className="border-t border-border">
                          <td className="px-4 py-2 text-muted-foreground">{row.rowNumber}</td>
                          <td className="px-4 py-2 font-medium">{row.exerciseName}</td>
                          <td className="px-4 py-2">{row.muscleGroup}</td>
                          <td className="px-4 py-2">{row.variationName}</td>
                          <td className="px-4 py-2 text-muted-foreground">{row.equipment ?? (locale === "en" ? "No equipment" : "Không có thiết bị")}</td>
                          <td className="px-4 py-2 text-muted-foreground">{row.isDefault ? "TRUE" : "FALSE"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {importRows.length > 8 ? (
                  <div className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
                    {locale === "en"
                      ? `Showing 8 of ${importRows.length} valid rows.`
                      : `Đang hiển thị 8/${importRows.length} dòng hợp lệ.`}
                  </div>
                ) : null}
              </Card>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => handleImportDialogChange(false)} disabled={actionKey === "exercise-import"}>
              {locale === "en" ? "Cancel" : "Huỷ"}
            </Button>
            {excelImportMode === "append" ? (
              <Button onClick={() => void handleImportExercises()} disabled={actionKey === "exercise-import" || !importRows.length || importIssues.length > 0}>
                {actionKey === "exercise-import" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {locale === "en" ? "Import exercises" : "Thêm bài tập"}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(confirmState)} onOpenChange={(open) => setConfirmState(open ? confirmState : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmDialogTitle}</DialogTitle>
            <DialogDescription>
              {confirmDialogDescription}
              <span className="mt-2 block font-medium text-foreground">{confirmState?.label}</span>
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmState(null)}>
              {locale === "en" ? "Cancel" : "Huỷ"}
            </Button>
            <Button variant="destructive" onClick={() => void handleConfirmAction()} disabled={Boolean(actionKey?.startsWith("confirm-"))}>
              {actionKey?.startsWith("confirm-") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {confirmDialogActionLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
