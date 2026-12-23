import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { getMessages } from "@/lib/i18n/messages"
import type { WorkoutLog } from "@/lib/types"

import { CoachFeedback } from "./coach-feedback"

vi.mock("@/components/providers/locale-provider", () => ({
  useLocale: () => ({ locale: "vi", messages: getMessages("vi") }),
}))
vi.mock("@/components/workout/workout-log-review", () => ({
  WorkoutLogReview: ({ log }: { log: WorkoutLog }) => <p data-testid="log-review">{log.workout.name} review</p>,
}))

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000)
const log = (id: string, commentAge: number | null) => ({
  comments: commentAge == null ? [] : [{ authorName: "Coach Khoa", content: `Note ${id}`, createdAt: daysAgo(commentAge), id: `c-${id}` }],
  exercises: [],
  id,
  startedAt: daysAgo(10),
  workout: { id: `w-${id}`, name: `Workout ${id}` },
}) as unknown as WorkoutLog

afterEach(cleanup)

describe("CoachFeedback", () => {
  it("shows the newest comment and opens its session", () => {
    render(<CoachFeedback logs={[log("A", 3), log("B", 1), log("C", null)]} />)

    expect(screen.queryByText("Note A")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /Note B/ }))

    const dialog = within(screen.getByRole("dialog", { name: "Workout B" }))
    expect(dialog.getByText("Note B")).toBeInTheDocument()
    expect(dialog.getByTestId("log-review")).toHaveTextContent("Workout B review")
  })

  it("takes no space without a comment from the last week", () => {
    const { container } = render(<CoachFeedback logs={[log("A", 8), log("B", null)]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
