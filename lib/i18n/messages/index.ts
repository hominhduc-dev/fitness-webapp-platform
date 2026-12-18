import { exercisePoolMessages } from "@/lib/i18n/messages/exercise-pool"
import type { AppLocale } from "@/lib/i18n/config"
import { feedbackMessages } from "@/lib/i18n/messages/feedback"
import { adminMessages } from "@/lib/i18n/messages/admin"
import { authMessages } from "@/lib/i18n/messages/auth"
import { coachMessages } from "@/lib/i18n/messages/coach"
import { coachAlertsMessages } from "@/lib/i18n/messages/coach-alerts"
import { coachNutritionMessages } from "@/lib/i18n/messages/coach-nutrition"
import { coachProgressMessages } from "@/lib/i18n/messages/coach-progress"
import { programReportMessages } from "@/lib/i18n/messages/program-report"
import { commonMessages } from "@/lib/i18n/messages/common"
import { dashboardMessages } from "@/lib/i18n/messages/dashboard"
import { landingMessages } from "@/lib/i18n/messages/landing"
import { mealsMessages } from "@/lib/i18n/messages/meals"
import { notificationsMessages } from "@/lib/i18n/messages/notifications"
import { offlineMessages } from "@/lib/i18n/messages/offline"
import { onboardingMessages } from "@/lib/i18n/messages/onboarding"
import { profileMessages } from "@/lib/i18n/messages/profile"
import { progressMessages } from "@/lib/i18n/messages/progress"
import { scheduleMessages } from "@/lib/i18n/messages/schedule"
import { workoutMessages } from "@/lib/i18n/messages/workout"
import { programTemplatesMessages } from "@/lib/i18n/messages/program-templates"
import { traineeHubMessages } from "@/lib/i18n/messages/trainee-hub"
import { trainingRecommendationMessages } from "@/lib/i18n/messages/training-recommendation"
import { volumeRecoveryMessages } from "@/lib/i18n/messages/volume-recovery"

type WidenLiteral<T> =
  T extends string ? string
    : T extends number ? number
      : T extends boolean ? boolean
        : T extends (...args: infer A) => infer R ? (...args: A) => R
          : T extends object ? { [K in keyof T]: WidenLiteral<T[K]> }
            : T

const enMessages = {
  ...feedbackMessages.en,
  ...commonMessages.en,
  ...landingMessages.en,
  ...authMessages.en,
  ...dashboardMessages.en,
  ...scheduleMessages.en,
  ...workoutMessages.en,
  ...programTemplatesMessages.en,
  ...volumeRecoveryMessages.en,
  ...trainingRecommendationMessages.en,
  ...progressMessages.en,
  ...exercisePoolMessages.en,
  ...mealsMessages.en,
  ...profileMessages.en,
  ...coachMessages.en,
  ...coachAlertsMessages.en,
  ...coachNutritionMessages.en,
  ...coachProgressMessages.en,
  ...programReportMessages.en,
  ...traineeHubMessages.en,
  ...adminMessages.en,
  ...notificationsMessages.en,
  ...offlineMessages.en,
  ...onboardingMessages.en,
}

export type AppMessages = WidenLiteral<typeof enMessages>

const viMessages: AppMessages = {
  ...feedbackMessages.vi,
  ...commonMessages.vi,
  ...landingMessages.vi,
  ...authMessages.vi,
  ...dashboardMessages.vi,
  ...scheduleMessages.vi,
  ...workoutMessages.vi,
  ...programTemplatesMessages.vi,
  ...volumeRecoveryMessages.vi,
  ...trainingRecommendationMessages.vi,
  ...progressMessages.vi,
  ...exercisePoolMessages.vi,
  ...mealsMessages.vi,
  ...profileMessages.vi,
  ...coachMessages.vi,
  ...coachAlertsMessages.vi,
  ...coachNutritionMessages.vi,
  ...coachProgressMessages.vi,
  ...programReportMessages.vi,
  ...traineeHubMessages.vi,
  ...adminMessages.vi,
  ...notificationsMessages.vi,
  ...offlineMessages.vi,
  ...onboardingMessages.vi,
}

export const messages = {
  en: enMessages,
  vi: viMessages,
}

export function getMessages(locale: AppLocale) {
  return messages[locale]
}
