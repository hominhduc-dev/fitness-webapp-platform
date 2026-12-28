import { Skeleton } from "@/components/ui/skeleton"

export default function Loading() {
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-4 px-4 pb-6 pt-page md:px-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-28 rounded-2xl last:col-span-2 sm:last:col-span-1" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(14rem,1fr)_2fr]">
        <Skeleton className="h-32 rounded-2xl lg:h-72" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
  )
}
