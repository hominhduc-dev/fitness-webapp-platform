import { DashboardGreeting } from "@/components/dashboard/dashboard-greeting"
import { DashboardOverviewClient } from "@/components/dashboard/dashboard-overview-client"
import { DashboardOverviewSkeleton } from "@/components/dashboard/dashboard-skeleton"
import { Suspense } from "react"

import { requireAppSession } from "@/lib/auth/server"
import { fetchDashboard, fetchProgressAnalytics, fetchVolumeRecovery } from "@/lib/fitness/api"

type DashboardOverviewProps = {
  accessToken: string
  analytics?: Awaited<ReturnType<typeof fetchProgressAnalytics>>
  initialData: Awaited<ReturnType<typeof fetchDashboard>>
  preferredWeightUnit?: "kg" | "lbs"
}

export const revalidate = 30

async function DashboardOverview({ accessToken, analytics, initialData, preferredWeightUnit }: DashboardOverviewProps) {
  // Rendered with the page so the daily task and readiness do not each start a
  // request after hydration. A failed seed is dropped and the client fetches it.
  const volumeRecovery = await fetchVolumeRecovery(accessToken).catch(() => undefined)

  return (
    <DashboardOverviewClient
      analyticsSeed={analytics}
      initialData={initialData}
      preferredWeightUnit={preferredWeightUnit}
      volumeRecoverySeed={volumeRecovery}
    />
  )
}

export default async function DashboardPage() {
  const { accessToken, profile } = await requireAppSession({ role: "trainee" })
  const [dashboard, analytics] = await Promise.all([
    fetchDashboard(accessToken),
    fetchProgressAnalytics(accessToken).catch(() => undefined),
  ])

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-4 pt-page md:px-6 md:pb-6">
      <div className="space-y-4">
        <DashboardGreeting
          avatar={profile.avatar}
          fullName={profile.name}
          scheduleEntries={dashboard.scheduleEntries}
          streakWeeks={analytics?.summary.currentStreakWeeks ?? 0}
        />

        <Suspense fallback={<DashboardOverviewSkeleton />}>
          <DashboardOverview
            accessToken={accessToken}
            analytics={analytics}
            initialData={dashboard}
            preferredWeightUnit={profile.preferredWeightUnit}
          />
        </Suspense>
      </div>
    </div>
  )
}
