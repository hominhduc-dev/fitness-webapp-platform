import { NotificationType } from "@prisma/client"

import { logger } from "../../lib/logger"
import { NUTRITION_TARGETS_CHANGED_KIND, nutritionTargetsCopy } from "./nutrition-target-copy"
import { createAndPushNotification, type NotificationDraft } from "./notification-dispatch.service"

/**
 * Tells a trainee their coach changed the targets their days are held to.
 * Stored in English with a `kind` in metadata; the push (localized-push.ts) and
 * the in-app list (lib/notifications/present.ts) translate from it.
 */

export type NutritionTargetNotice = {
  /** `YYYY-MM-DD`: the day the change applies from, or would have for a cancelled one. */
  effectiveDate: string
  traineeId: string
} & ({ change: "cancelled" | "ended" } | { change: "set"; restKcal: number; trainingKcal: number })

export function buildNutritionTargetsDraft({ traineeId, ...notice }: NutritionTargetNotice): NotificationDraft {
  const copy = nutritionTargetsCopy(notice, "en")!
  return {
    message: copy.body,
    metadata: { ...notice, kind: NUTRITION_TARGETS_CHANGED_KIND },
    relatedEntityType: "nutrition_target",
    title: copy.title,
    type: NotificationType.general,
    url: "/meals",
    userId: traineeId,
  }
}

/** Never throws: the targets are already saved when this runs. */
export async function notifyTraineeOfNutritionTargets(notice: NutritionTargetNotice) {
  try {
    await createAndPushNotification(buildNutritionTargetsDraft(notice))
  } catch (error) {
    logger.warn("unable to notify a trainee of new nutrition targets", { error, traineeId: notice.traineeId })
  }
}
