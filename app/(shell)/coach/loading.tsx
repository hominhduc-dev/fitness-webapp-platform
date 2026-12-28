import { Skeleton } from "@/components/ui/skeleton"
import { getServerLocale } from "@/lib/i18n/server"
import { coachDashboardMessages } from "@/lib/i18n/messages/coach-dashboard"

export async function CoachDashboardLoading() {
  const locale = await getServerLocale()
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 pb-6 pt-page md:px-6 md:pb-8" role="status">
      <span className="sr-only">{coachDashboardMessages[locale].loading}</span>
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-11 w-36 rounded-lg" />
          <Skeleton className="h-11 w-60 max-w-full rounded-xl" />
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-24 rounded-2xl md:h-28" />)}
        </div>
      </div>
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
      </section>
    </div>
  )
}

export default function Loading() {
  return <CoachDashboardLoading />
}
