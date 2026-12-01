import { Router } from "express"

import { validated } from "../middleware/validate"
import { requireCurrentProfile } from "../services/auth.service"
import {
  getExercisePoolForCurrentTrainee,
  getVariationHistoryForCurrentTrainee,
  getVariationProfileForCurrentTrainee,
} from "../services/exercise-pool.service"
import { historyQuerySchema, variationIdSchema } from "./exercise-pool.schemas"
import { getAccessToken, sendData } from "./route.utils"

/**
 * Read-only: the pool is derived from workout history, so there is nothing here to
 * write. Baselines the trainee declares themselves (EP-019) would be the first
 * write, and they are deliberately not part of this phase.
 */
const exercisePoolRouter = Router()

exercisePoolRouter.get("/", validated({}, async (req, res) => {
  const { profile } = await requireCurrentProfile(getAccessToken(req))
  sendData(res, await getExercisePoolForCurrentTrainee(profile))
}))

exercisePoolRouter.get("/:variationId", validated({ params: variationIdSchema }, async (req, res) => {
  const { profile } = await requireCurrentProfile(getAccessToken(req))
  sendData(res, await getVariationProfileForCurrentTrainee(profile, req.params.variationId))
}))

exercisePoolRouter.get("/:variationId/history", validated(
  { params: variationIdSchema, query: historyQuerySchema },
  async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    const history = await getVariationHistoryForCurrentTrainee(profile, req.params.variationId, req.query)
    sendData(res, history, { meta: { limit: req.query.limit, offset: req.query.offset, total: history.total } })
  },
))

export { exercisePoolRouter }
