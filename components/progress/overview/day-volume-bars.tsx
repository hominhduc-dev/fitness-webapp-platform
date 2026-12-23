import { cn } from "@/lib/utils"

export type DayVolumeBar = {
  /** Fill for a day with volume, e.g. `bg-primary`. */
  className: string
  /** Fill for a day without volume; a plain stub by default. */
  emptyClassName?: string
  key: string
  label: string
  /** Read out and shown on hover, e.g. "8,100 kg". */
  valueLabel: string
  volume: number
}

/** Seven day columns scaled to the week's heaviest day. */
export function DayVolumeBars({ chartClassName = "h-16", days }: { chartClassName?: string; days: DayVolumeBar[] }) {
  const peak = Math.max(...days.map((day) => day.volume), 1)

  return (
    <ul className="grid grid-cols-7 gap-2">
      {days.map((day) => (
        <li key={day.key} className="text-center" title={day.valueLabel}>
          <span className={cn("flex items-end", chartClassName)} aria-hidden="true">
            <span
              className={cn("w-full rounded-[8px]", day.volume === 0 ? day.emptyClassName ?? "bg-muted" : day.className)}
              style={{ height: day.volume === 0 ? 6 : `${Math.max(8, (day.volume / peak) * 100)}%` }}
            />
          </span>
          <span className="mt-1.5 block text-xs text-muted-foreground">{day.label}</span>
          <span className="sr-only">{day.valueLabel}</span>
        </li>
      ))}
    </ul>
  )
}
