import { describe, expect, it } from "vitest"

import { formatDateToISO, getProgramExportRange, getProgramStartDate } from "./date-range"

describe("getProgramStartDate", () => {
  it("opens week 1 on the program's start date rather than the assignment week", () => {
    // Assigned Thursday 17 Sep, program starts Monday 21 Sep: a session trained
    // on the 17th was never part of week 1.
    const start = getProgramStartDate(new Date("2026-09-17T08:36:31Z"), 4, "2026-09-21")

    expect(formatDateToISO(start)).toBe("2026-09-21")
  })

  it("snaps a mid-week start date back to that week's Monday", () => {
    expect(formatDateToISO(getProgramStartDate(new Date("2026-09-01"), 4, "2026-09-24"))).toBe("2026-09-21")
  })

  it("falls back to the assignment week when no start date is set", () => {
    expect(formatDateToISO(getProgramStartDate(new Date("2026-09-17T08:36:31Z"), 4))).toBe("2026-09-14")
    expect(formatDateToISO(getProgramStartDate(new Date("2026-09-17T08:36:31Z"), 4, null))).toBe("2026-09-14")
  })
})

describe("getProgramExportRange", () => {
  const start = getProgramStartDate(null, 4, "2026-12-07")

  it("includes today's local calendar day even just after midnight", () => {
    expect(getProgramExportRange(start, 4, new Date(2026, 11, 28, 0, 30))).toEqual({ from: "2026-12-07", to: "2026-12-29" })
  })

  it("stops at the program's end", () => {
    expect(getProgramExportRange(start, 4, new Date(2027, 1, 1))).toEqual({ from: "2026-12-07", to: "2027-01-04" })
  })

  it("covers the first day but returns nothing before it", () => {
    expect(getProgramExportRange(start, 4, new Date(2026, 11, 7, 6))).toEqual({ from: "2026-12-07", to: "2026-12-08" })
    expect(getProgramExportRange(start, 4, new Date(2026, 11, 6, 23))).toBeNull()
  })
})
