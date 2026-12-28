"use client"

import { memo, useMemo } from "react"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import type { WorkbookPreviewData } from "./workbook-preview-data"

const SheetGrid = memo(function SheetGrid({ sheet }: { sheet: WorkbookPreviewData["sheets"][number] }) {
  const { columns, rows } = useMemo(() => sheet.readGrid(), [sheet])
  const heading = "border-b border-r border-export-border bg-export-heading px-2 py-1 text-center text-xs font-medium text-export-muted"

  return (
    <table aria-label={sheet.name} className="w-max min-w-full border-separate border-spacing-0 text-xs tnum">
      <thead>
        <tr>
          <td className={cn(heading, "sticky left-0 top-0 z-20")} />
          {columns.map(column => <th key={column} scope="col" className={cn(heading, "sticky top-0 z-10")}>{column}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, index) => (
          <tr key={index} className="hover:bg-export-heading/50">
            <th scope="row" className={cn(heading, "sticky left-0")}>{index + 1}</th>
            {cells.map(cell => (
              <td
                key={cell.column}
                colSpan={cell.colSpan}
                rowSpan={cell.rowSpan}
                className={cn(
                  "min-w-14 max-w-60 whitespace-pre-wrap border-b border-r border-export-border px-2.5 py-2 align-top [overflow-wrap:anywhere]",
                  cell.numeric && "text-right",
                  (cell.rowSpan > 1 || cell.colSpan > 1) && "bg-export-heading/60 font-semibold",
                )}
              >
                {cell.text}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
})

export function WorkbookPreview({ preview, className }: { preview: WorkbookPreviewData; className?: string }) {
  // Reloading the same file can remove the active week when its last log is deleted.
  const tabKey = JSON.stringify([preview.fileName, ...preview.sheets.map(sheet => sheet.name)])
  return (
    <Tabs key={tabKey} defaultValue={preview.sheets[0]?.name} className={cn("min-h-0 w-full min-w-0 flex-1", className)}>
      <TabsList aria-label={preview.fileName} className="semantic-scrollbar h-auto w-full shrink-0 justify-start gap-1 overflow-x-auto pointer-coarse:h-auto">
        {preview.sheets.map(({ name }) => (
          <TabsTrigger key={name} value={name} className="min-h-10 flex-none px-3 pointer-coarse:min-h-11">{name}</TabsTrigger>
        ))}
      </TabsList>
      {preview.sheets.map(sheet => (
        <TabsContent
          key={sheet.name}
          value={sheet.name}
          className="semantic-scrollbar min-h-0 min-w-0 overflow-auto overscroll-contain rounded-xl border border-export-border bg-export-background text-export-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SheetGrid sheet={sheet} />
        </TabsContent>
      ))}
    </Tabs>
  )
}
