import type { WorkSheet } from "xlsx"

type PreviewCell = {
  column: number
  text: string
  numeric: boolean
  rowSpan: number
  colSpan: number
}

type PreviewGrid = {
  columns: string[]
  rows: PreviewCell[][]
}

export type WorkbookPreviewData = {
  buffer: ArrayBuffer
  fileName: string
  sheets: { name: string; readGrid: () => PreviewGrid }[]
}

/** Read only generated workbooks. Use displayed values, never cell HTML or links. */
export async function createWorkbookPreview(file: { buffer: ArrayBuffer; fileName: string }): Promise<WorkbookPreviewData> {
  const XLSX = await import("xlsx")
  const workbook = XLSX.read(new Uint8Array(file.buffer), { type: "array", cellHTML: false })
  return {
    ...file,
    sheets: workbook.SheetNames.map(name => ({
      name,
      // Long programs can have dozens of weeks. Build only the selected tab.
      readGrid: () => readSheet(workbook.Sheets[name], XLSX.utils),
    })),
  }
}

function readSheet(sheet: WorkSheet, utils: typeof import("xlsx").utils): PreviewGrid {
  // The report template contains hundreds of empty formatted rows. Preserve
  // internal gaps and merged areas without rendering that trailing rectangle.
  let lastRow = 0
  let lastColumn = 0
  for (const address of Object.keys(sheet)) {
    if (address.startsWith("!") || sheet[address].v == null) continue
    const { r, c } = utils.decode_cell(address)
    lastRow = Math.max(lastRow, r)
    lastColumn = Math.max(lastColumn, c)
  }

  const merges = new Map<string, { rowSpan: number; colSpan: number }>()
  for (const { s, e } of sheet["!merges"] ?? []) {
    lastRow = Math.max(lastRow, e.r)
    lastColumn = Math.max(lastColumn, e.c)
    for (let r = s.r; r <= e.r; r++) {
      merges.set(utils.encode_cell({ r, c: s.c }), {
        rowSpan: r === s.r ? e.r - s.r + 1 : 0,
        colSpan: e.c - s.c + 1,
      })
    }
  }
  const columns = Array.from({ length: lastColumn + 1 }, (_, c) => utils.encode_col(c))
  const rows = Array.from({ length: lastRow + 1 }, (_, r) => {
    const cells: PreviewCell[] = []
    for (let c = 0; c <= lastColumn;) {
      const address = utils.encode_cell({ r, c })
      const { rowSpan = 1, colSpan = 1 } = merges.get(address) ?? {}
      const cell = sheet[address]
      if (rowSpan > 0) {
        cells.push({ column: c, rowSpan, colSpan, text: cell ? utils.format_cell(cell) : "", numeric: cell?.t === "n" })
      }
      c += colSpan
    }
    return cells
  })
  return { columns, rows }
}
