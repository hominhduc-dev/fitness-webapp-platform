"use client"

import { Info } from "lucide-react"
import { useState } from "react"

import { useLocale } from "@/components/providers/locale-provider"
import { BottomSheet, BottomSheetBody, BottomSheetHeader } from "@/components/ui/bottom-sheet"

/** Info button that explains working sets, MEV, MAV, MRV and e1RM in a sheet. */
export function TrainingMetricsInfo() {
  const { locale, messages } = useLocale()
  const copy = messages.volumeRecovery
  const [metricsOpen, setMetricsOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        aria-label={locale === "vi" ? "Giải thích chỉ số tập luyện" : "Explain training metrics"}
        title={locale === "vi" ? "Giải thích chỉ số tập luyện" : "Explain training metrics"}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setMetricsOpen(true)}
      >
        <Info className="size-3.5" aria-hidden="true" />
      </button>

      {metricsOpen ? (
        <BottomSheet
          ariaLabel={locale === "vi" ? "Chỉ số tập luyện" : "Training metrics"}
          onClose={() => setMetricsOpen(false)}
          variant="flush"
        >
          <BottomSheetHeader>
            <div>
              <h2 className="text-base font-semibold text-foreground">{copy.trainingMetrics.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{copy.trainingMetrics.description}</p>
            </div>
          </BottomSheetHeader>
          <BottomSheetBody>
            <div className="space-y-4">
              {[
                [locale === "vi" ? "Set chính" : "Working set", locale === "vi" ? "Hiệp tập chính" : "Main working set", copy.trainingMetrics.hardSet],
                ["MEV", "Minimum Effective Volume", copy.trainingMetrics.mev],
                ["MAV", "Maximum Adaptive Volume", copy.trainingMetrics.mav],
                ["MRV", "Maximum Recoverable Volume", copy.trainingMetrics.mrv],
                ["e1RM", "Estimated 1 Rep Max", copy.trainingMetrics.e1rm],
              ].map(([term, title, description], index) => (
                <div key={term} className="flex gap-3">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-micro font-semibold text-muted-foreground" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{term} · {title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
                  </div>
                </div>
              ))}
            </div>
          </BottomSheetBody>
        </BottomSheet>
      ) : null}
    </>
  )
}
