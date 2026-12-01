import { Router } from "express"

import { aiRouter } from "./ai.route"
import { agentRouter } from "./agent.route"
import { mcpRouter } from "./mcp.route"
import { adminRouter } from "./admin.route"
import { authRouter } from "./auth.route"
import { coachRouter } from "./coach.route"
import { dashboardRouter } from "./dashboard.route"
import { exercisePoolRouter } from "./exercise-pool.route"
import { exerciseRouter } from "./exercise.route"
import { foodRouter } from "./food.route"
import { feedbackRouter } from "./feedback.route"
import { googleConnectionRouter } from "./google.route"
import { healthRouter } from "./health.route"
import { integrationsRouter } from "./integrations.route"
import { mealRouter } from "./meal.route"
import { notificationRouter } from "./notification.route"
import { progressRouter } from "./progress.route"
import { workoutRouter } from "./workout.route"

const apiRouter = Router()

apiRouter.get("/", (_req, res) => {
  res.json({
    message: "Fitness app backend API",
    version: "v1",
  })
})

apiRouter.use("/health", healthRouter)
apiRouter.use("/integrations", integrationsRouter)
apiRouter.use("/auth", authRouter)
apiRouter.use("/ai", aiRouter)
apiRouter.use("/agent", agentRouter)
apiRouter.use("/mcp", mcpRouter)
apiRouter.use("/admin", adminRouter)
apiRouter.use("/coach", coachRouter)
apiRouter.use("/dashboard", dashboardRouter)
apiRouter.use("/exercise-pool", exercisePoolRouter)
apiRouter.use("/exercises", exerciseRouter)
apiRouter.use("/foods", foodRouter)
apiRouter.use("/feedback", feedbackRouter)
apiRouter.use("/google", googleConnectionRouter)
apiRouter.use("/meals", mealRouter)
apiRouter.use("/notifications", notificationRouter)
apiRouter.use("/progress", progressRouter)
apiRouter.use("/workouts", workoutRouter)

export { apiRouter }
