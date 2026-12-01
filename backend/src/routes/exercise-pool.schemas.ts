import { z } from "zod"

const HISTORY_PAGE_DEFAULT = 20
const HISTORY_PAGE_MAX = 100

const exercisePoolQuerySchema = z.object({
  traineeId: z.string().uuid().optional(),
})

/**
 * The pool is addressed strictly by variation id. An exercise id would merge a
 * barbell bench with a dumbbell bench, and a name would break the moment a coach
 * renames the exercise.
 */
const variationIdSchema = z.object({
  variationId: z.string().uuid(),
})

/**
 * A long-running trainee can have hundreds of sessions on one lift, so the history
 * is paged. `coerce` because query strings arrive as text.
 */
const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(HISTORY_PAGE_MAX).default(HISTORY_PAGE_DEFAULT),
  offset: z.coerce.number().int().min(0).default(0),
})

type HistoryQuery = z.infer<typeof historyQuerySchema>

export { exercisePoolQuerySchema, historyQuerySchema, HISTORY_PAGE_DEFAULT, HISTORY_PAGE_MAX, variationIdSchema }
export type { HistoryQuery }
