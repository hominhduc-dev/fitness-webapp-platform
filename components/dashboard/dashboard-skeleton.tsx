import { Skeleton } from "@/components/ui/skeleton"

/** Mirrors the mobile and desktop hero order of the dashboard to avoid layout shift. */
export function DashboardOverviewSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="hidden grid-cols-7 gap-3 md:grid">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} className="mx-auto aspect-square w-full max-w-[4.5rem] rounded-full" />
        ))}
      </div>
      <Skeleton className="h-[3.75rem] rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <Skeleton className="order-1 col-span-2 h-64 rounded-2xl lg:order-none lg:col-span-1 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:h-auto" />
        <div className="order-2 col-span-2 lg:order-none lg:col-span-3 lg:row-start-4">
          <div className="grid grid-cols-5 gap-1.5 md:flex md:gap-2">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-[4.5rem] rounded-2xl md:h-10 md:w-28 md:rounded-xl" />
            ))}
          </div>
        </div>
        <Skeleton className="order-3 col-span-1 h-48 rounded-2xl sm:col-span-2 lg:order-none lg:col-span-1 lg:col-start-2 lg:row-start-1" />
        <Skeleton className="order-4 col-span-1 h-48 rounded-2xl sm:col-span-2 lg:order-none lg:col-span-1 lg:col-start-3 lg:row-start-1" />
        <Skeleton className="order-5 col-span-2 h-48 rounded-2xl lg:order-none lg:col-span-1 lg:col-start-2 lg:row-start-2" />
        <Skeleton className="order-6 col-span-2 h-52 rounded-2xl lg:order-none lg:col-span-2 lg:col-start-1 lg:row-start-3" />
        <Skeleton className="order-7 col-span-2 h-52 rounded-2xl lg:order-none lg:col-span-1 lg:col-start-3 lg:row-span-2 lg:row-start-2 lg:h-auto" />
      </div>
    </div>
  )
}
