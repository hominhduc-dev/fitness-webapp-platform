/**
 * Wording of the nutrition-target notice, kept free of imports so the push
 * delivery code can read it without pulling in the dispatch module (which imports it).
 */

export const NUTRITION_TARGETS_CHANGED_KIND = "nutrition_targets_changed"
/** Only the latest change matters on the device, so it replaces the last one. */
export const NUTRITION_TARGETS_PUSH_TAG = "nutrition-targets"

/** "11/01" in Vietnamese, "Jan 11" in English. */
function formatNoticeDay(day: string, locale: "en" | "vi") {
  if (locale === "vi") return `${day.slice(8, 10)}/${day.slice(5, 7)}`
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00.000Z`))
}

export function nutritionTargetsCopy(
  notice: { change: string; effectiveDate: string; restKcal?: number; trainingKcal?: number },
  locale: "en" | "vi",
) {
  const isVi = locale === "vi"
  const day = formatNoticeDay(notice.effectiveDate, locale)
  if (notice.change === "set" && notice.trainingKcal != null && notice.restKcal != null) {
    const [training, rest] = [notice.trainingKcal, notice.restKcal].map((kcal) => kcal.toLocaleString(isVi ? "vi-VN" : "en-US"))
    return {
      body: isVi
        ? `Từ ${day}: ngày tập ${training} kcal, ngày nghỉ ${rest} kcal.`
        : `From ${day}: ${training} kcal on training days, ${rest} kcal on rest days.`,
      title: isVi ? "Coach đã đặt mục tiêu dinh dưỡng" : "Your coach set new nutrition targets",
    }
  }
  if (notice.change === "ended") {
    return {
      body: isVi ? `Từ ${day}, bạn dùng lại mục tiêu trong hồ sơ của mình.` : `From ${day}, the goals in your own profile apply again.`,
      title: isVi ? "Coach đã dừng mục tiêu dinh dưỡng" : "Your coach ended your nutrition targets",
    }
  }
  if (notice.change === "cancelled") {
    return {
      body: isVi ? `Thay đổi từ ${day} không còn áp dụng.` : `The change from ${day} no longer applies.`,
      title: isVi ? "Coach đã huỷ một thay đổi dinh dưỡng" : "Your coach cancelled a nutrition change",
    }
  }
  return null
}
