import { Router } from "express"

import { validated } from "../middleware/validate"
import { requireCurrentProfile } from "../services/auth.service"
import { saveDayTrackingForUser } from "../services/daily-tracking.service"
import {
  addMealItemForUser,
  consumePlannedMealsForUser,
  deleteMealItemForUser,
  listNutritionDayForUser,
  listNutritionWeekForUser,
  updateMealItemAmountForOwner,
} from "../services/nutrition.service"
import { mealItemAmountSchema, mealItemParamsSchema, mealPlanDateQuerySchema } from "./meal.schemas"
import { dayTrackingBodySchema, trackingDayParamsSchema } from "./nutrition.schemas"
import { getAccessToken, sendApiError, sendData } from "./route.utils"

const mealRouter = Router()

mealRouter.get("/", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const nutrition = await listNutritionDayForUser(profile.profile, req.query.date)

    sendData(res, nutrition)
  } catch (error) {
    sendApiError(res, error)
  }
})

mealRouter.get(
  "/week",
  validated({ query: mealPlanDateQuerySchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await listNutritionWeekForUser(profile, req.query.date))
  }),
)

// Training or rest, steps and cardio of one day. Only the fields sent are changed.
mealRouter.put(
  "/days/:date",
  validated({ body: dayTrackingBodySchema, params: trackingDayParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await saveDayTrackingForUser(profile, req.params.date, req.body))
  }),
)

mealRouter.post("/items", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const meal = await addMealItemForUser(profile.profile, req.body)

    sendData(res, { meal }, { status: 201 })
  } catch (error) {
    sendApiError(res, error)
  }
})

mealRouter.post("/plans/consume", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await consumePlannedMealsForUser(profile.profile, req.body?.date, req.body?.mealType))
  } catch (error) {
    sendApiError(res, error)
  }
})

mealRouter.patch(
  "/items/:itemId",
  validated({ body: mealItemAmountSchema, params: mealItemParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { meal: await updateMealItemAmountForOwner(profile.id, req.params.itemId, req.body.amountValue) })
  }),
)

mealRouter.delete("/items/:itemId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const meal = await deleteMealItemForUser(profile.profile, String(req.params.itemId))

    sendData(res, { meal })
  } catch (error) {
    sendApiError(res, error)
  }
})

export { mealRouter }
