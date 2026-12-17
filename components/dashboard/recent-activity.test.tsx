import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { getMessages } from "@/lib/i18n/messages"
import type { WorkoutLog } from "@/lib/types"

import { RecentActivity } from "./recent-activity"

vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ locale: "vi", messages: getMessages("vi") }),
}))
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ profile: { preferredWeightUnit: "kg", role: "trainee" } }),
}))
vi.mock("@/components/workout/workout-log-review", () => ({
  WorkoutLogReview: ({ log }: { log: WorkoutLog }) => <div data-testid="log-review">{log.workout.name} review</div>,
}))

const sampleLog = {
  comments: [
    {
      authorId: "c-1",
      authorName: "Coach Nam",
      content: "Good bar speed",
      createdAt: new Date("2026-12-16T10:00:00Z"),
      id: "comment-1",
    },
  ],
  completedAt: new Date("2026-12-16T09:45:00Z"),
  exercises: [
    {
      exercise: { id: "ex-1", muscleGroup: "chest", name: "Bench Press" },
      id: "we-1",
      sets: [{ actualReps: 8, completed: true, id: "s-1", setNumber: 1, targetReps: 8, weight: 80 }],
      variation: { displayName: "Bench Press", id: "v-1", isDefault: true, name: "Default" },
    },
  ],
  id: "log-1",
  startedAt: new Date("2026-12-16T09:00:00Z"),
  totalVolume: 3200,
  workout: { id: "w-1", kind: "upper", name: "Upper A" },
} as unknown as WorkoutLog

afterEach(cleanup)

describe("RecentActivity", () => {
  it("uses localized coach note labels and opens the WorkoutLogReview dialog on click", () => {
    const messages = getMessages("vi")
    render(<RecentActivity logs={[sampleLog]} />)

    expect(screen.getByText(messages.dashboard.coachNotes(1))).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /Upper A/ }))

    const dialog = screen.getByRole("dialog", { name: "Upper A" })
    expect(within(dialog).getByTestId("log-review")).toHaveTextContent("Upper A review")
  })
})
