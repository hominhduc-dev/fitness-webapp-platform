import { ArrowLeft } from "lucide-react"
import Link from "next/link"

import { CoachTraineeDetailClient } from "@/components/coach/trainee-detail-client"
import { requireAppSession } from "@/lib/auth/server"
import { fetchCoachPrograms, fetchCoachTraineeDetail } from "@/lib/fitness/api"
import { getServerLocale, getServerMessages } from "@/lib/i18n/server"

/** Whole years since a `YYYY-MM-DD` birth date. */
function ageFrom(birthDate: string | null) {
  if (!birthDate) return null
  const [year, month, day] = birthDate.split("-").map(Number)
  const today = new Date()
  const hadBirthday = today.getUTCMonth() + 1 > month || (today.getUTCMonth() + 1 === month && today.getUTCDate() >= day)
  const age = today.getUTCFullYear() - year - (hadBirthday ? 0 : 1)
  return age > 0 && age < 120 ? age : null
}

export default async function TraineeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [{ accessToken }, locale, messages] = await Promise.all([
    requireAppSession({ role: "coach" }),
    getServerLocale(),
    getServerMessages(),
  ])
  const [detail, coachPrograms] = await Promise.all([
    fetchCoachTraineeDetail(accessToken, id),
    fetchCoachPrograms(accessToken),
  ])

  const copy = messages.traineeHub
  const { trainee } = detail
  const age = ageFrom(detail.about.birthDate)
  const memberSince = trainee.createdAt.toLocaleDateString(locale === "vi" ? "vi-VN" : "en-US", { month: "short", year: "numeric" })
  const headerFacts = [age ? copy.yearsOld(age) : null, copy.memberSince(memberSince)].filter(
    (fact): fact is string => Boolean(fact),
  )

  return (
    <div className="space-y-4" data-tour="coach-client-overview">
      {/* Phones show one screen at a time, so the way back to the roster is here. */}
      <Link href="/coach/trainees" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground lg:hidden">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {copy.backToList}
      </Link>

      <CoachTraineeDetailClient
        coachPrograms={coachPrograms}
        headerFacts={headerFacts}
        initialDetail={detail}
      />
    </div>
  )
}
