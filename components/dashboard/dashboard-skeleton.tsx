import { Skeleton } from "@/components/ui/skeleton"

/** Mirrors the dashboard's order on phones and desktop to avoid layout shift. */
export function DashboardOverviewSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="hidden grid-cols-7 gap-3 md:grid">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} className="mx-auto aspect-square w-full max-w-[4.5rem] rounded-full" />
        ))}
      </div>
      <Skeleton className="h-16 rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 rounded-3xl md:h-96 lg:col-span-2" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1 lg:gap-4">
          <Skeleton className="h-52 rounded-2xl lg:h-auto lg:rounded-3xl" />
          <Skeleton className="h-52 rounded-2xl lg:h-auto lg:rounded-3xl" />
        </div>
      </div>
      <Skeleton className="h-80 rounded-3xl md:h-64" />
    </div>
  )
}
