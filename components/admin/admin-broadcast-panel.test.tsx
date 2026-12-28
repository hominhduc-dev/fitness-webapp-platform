import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { AdminBroadcastPanel } from "./admin-broadcast-panel"

const send = vi.hoisted(() => vi.fn())
vi.mock("@/components/providers/toast-provider", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/lib/queries/admin", () => ({
  useAdminBroadcastAudience: () => ({ data: { accounts: 12, usersWithPush: 8, devices: 10 } }),
  useAdminBroadcasts: () => ({ data: [] }),
  useSendAdminBroadcast: () => ({ mutateAsync: send }),
}))

afterEach(cleanup)

it("shows the draft as it is typed and keeps sending behind confirmation", async () => {
  render(<AdminBroadcastPanel locale="vi" />)
  const review = screen.getByRole("button", { name: "Kiểm tra trước khi gửi" })
  expect(review).toBeDisabled()
  fireEvent.change(screen.getByLabelText("Tiêu đề"), { target: { value: "Chào bạn" } })
  fireEvent.change(screen.getByLabelText("Nội dung"), { target: { value: "Đã có bài tập mới." } })
  expect(screen.getByText("Chào bạn")).toBeVisible()
  expect(screen.getByText("Đã có bài tập mới.", { selector: "p" })).toBeVisible()
  fireEvent.click(review)
  const dialog = await screen.findByRole("dialog")
  expect(within(dialog).getByText("Gửi tới 12 người?")).toBeVisible()
  fireEvent.click(within(dialog).getByRole("button", { name: "Sửa lại" }))
  expect(send).not.toHaveBeenCalled()
  expect(screen.getByLabelText("Tiêu đề")).toHaveValue("Chào bạn")
})
