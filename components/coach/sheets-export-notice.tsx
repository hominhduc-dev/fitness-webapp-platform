"use client"

import { ExternalLink } from "lucide-react"

import { useLocale } from "@/components/providers/locale-provider"
import type { SheetsExportResult } from "@/lib/fitness/api"

/** What a Google Sheets export wrote, with a link to each file. */
export function SheetsExportNotice({ result }: { result: SheetsExportResult }) {
  const { messages } = useLocale()
  const copy = messages.coach.workoutLogs
  const links = result.files?.length
    ? result.files.map((file) => ({
        label: `${copy.openFile(file.name)}${file.weeks?.length ? ` · ${file.weeks.map((week) => `W${week}`).join(", ")}` : ""}`,
        url: file.url,
      }))
    : result.spreadsheetUrl ? [{ label: copy.openGoogleSheet, url: result.spreadsheetUrl }] : []
  const notice = [
    copy.exportedSheetsNotice(result.logCount, result.rowCount),
    result.skippedLogCount ? messages.workoutPage.exportSheetsSkipped(result.skippedLogCount) : "",
    result.skippedExerciseCount ? messages.workoutPage.exportSheetsSkippedExercises(result.skippedExerciseCount) : "",
    result.summaryFailed ? messages.workoutPage.exportSheetsSummaryFailed : "",
  ].filter(Boolean).join(" ")

  return (
    <div role="status" className="rounded-xl border border-primary/20 bg-primary-soft px-4 py-3 text-sm text-primary">
      <p>{notice}</p>
      {links.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {links.map((link) => (
            <li key={`${link.label}-${link.url}`}>
              <a
                href={link.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2"
              >
                {link.label}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
