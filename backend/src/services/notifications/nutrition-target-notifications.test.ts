import type { Notification } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ send: vi.fn() }))

vi.mock("../../lib/prisma", () => ({ prisma: null }))
vi.mock("./notification-dispatch.service", () => ({ createAndPushNotification: mocks.send }))

import { localizedNotificationCopy } from "./localized-push"
import { buildNutritionTargetsDraft, notifyTraineeOfNutritionTargets, type NutritionTargetNotice } from "./nutrition-target-notifications"
import { notificationPushTag } from "./push-delivery.service"

const set: NutritionTargetNotice = { change: "set", effectiveDate: "2027-01-11", restKcal: 2041, traineeId: "t1", trainingKcal: 2500 }
const stored = (notice: NutritionTargetNotice) => buildNutritionTargetsDraft(notice) as unknown as Notification

beforeEach(() => {
  mocks.send.mockReset()
})

describe("nutrition target notices", () => {
  it("names the day and both calorie targets in the reader's language", () => {
    expect(localizedNotificationCopy(stored(set), "vi")).toEqual({
      body: "Từ 11/01: ngày tập 2.500 kcal, ngày nghỉ 2.041 kcal.",
      title: "Coach đã đặt mục tiêu dinh dưỡng",
    })
    expect(localizedNotificationCopy(stored(set), "en").body).toBe("From Jan 11: 2,500 kcal on training days, 2,041 kcal on rest days.")
  })

  it("tells an end and a cancelled change apart", () => {
    expect(localizedNotificationCopy(stored({ change: "ended", effectiveDate: "2027-01-11", traineeId: "t1" }), "vi").title).toBe("Coach đã dừng mục tiêu dinh dưỡng")
    expect(localizedNotificationCopy(stored({ change: "cancelled", effectiveDate: "2027-01-11", traineeId: "t1" }), "vi").body).toBe("Thay đổi từ 11/01 không còn áp dụng.")
  })

  it("keeps one notice on the device however often the targets change", () => {
    expect(notificationPushTag(stored(set))).toBe(notificationPushTag(stored({ ...set, trainingKcal: 2600 })))
  })

  it("never fails the save that caused it", async () => {
    mocks.send.mockRejectedValue(new Error("db down"))
    await expect(notifyTraineeOfNutritionTargets(set)).resolves.toBeUndefined()
  })
})
