import { Router } from "express"

import { heavyLimiter } from "../middleware/rate-limit"
import { asyncHandler, validated } from "../middleware/validate"
import { requireCurrentProfile } from "../services/auth.service"
import {
  addWorkoutToTraineeProgram,
  adoptProgramTemplateForTrainee,
  archiveTraineeProgram,
  copyTraineeProgramWeek,
  createPersonalWorkoutForTrainee,
  createWorkoutLogForTrainee,
  deletePersonalWorkoutForTrainee,
  deleteTraineeProgram,
  deleteWorkoutSessionDraftForTrainee,
  deleteWorkoutLogForTrainee,
  duplicateAssignedWorkoutAsPersonalRoutine,
  exportWorkoutLogsToGoogleSheetsForTrainee,
  getTraineeProgramDetail,
  getWorkoutDetailForTrainee,
  getWorkoutSessionDraftForTrainee,
  listWorkoutLogsForExportTrainee,
  listWorkoutSessionDraftsForTrainee,
  listProgramTemplatesForTrainee,
  listWorkoutsForTrainee,
  restoreTraineeProgram,
  swapExerciseForTraineeFromWorkout,
  updatePersonalWorkoutForTrainee,
  updateTraineeProgramDetails,
  upsertWorkoutSessionDraftForTrainee,
} from "../services/fitness-data.service"
import {
  trackSessionDiscarded,
  trackSessionLogged,
  trackSessionStarted,
} from "../services/recommendation-telemetry/recommendation-telemetry.service"
import { getAccessToken, sendData } from "./route.utils"
import {
  copyProgramWeekSchema,
  createWorkoutLogSchema,
  exportLogsSchema,
  logParams,
  logRangeQuery,
  personalWorkoutSchema,
  programIdParams,
  programWorkoutSchema,
  swapExerciseSchema,
  swapParams,
  updateTraineeProgramSchema,
  workoutSessionDraftSchema,
  workoutIdParams,
} from "./workout.schemas"

const workoutRouter = Router()

type WorkoutLogInput = Parameters<typeof createWorkoutLogForTrainee>[2]
type WorkoutSessionDraftInput = Parameters<typeof upsertWorkoutSessionDraftForTrainee>[2]

workoutRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json(await listWorkoutsForTrainee(profile))
  }),
)

// Registered before "/:workoutId" so "templates" is never read as a workout id.
workoutRouter.get(
  "/templates",
  asyncHandler(async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await listProgramTemplatesForTrainee(profile))
  }),
)

workoutRouter.post(
  "/templates/:programId/adopt",
  validated({ params: programIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await adoptProgramTemplateForTrainee(profile, req.params.programId), { status: 201 })
  }),
)

workoutRouter.get(
  "/programs/:programId",
  validated({ params: programIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ program: await getTraineeProgramDetail(profile, req.params.programId) })
  }),
)

workoutRouter.patch(
  "/programs/:programId",
  validated({ body: updateTraineeProgramSchema, params: programIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ program: await updateTraineeProgramDetails(profile, req.params.programId, req.body) })
  }),
)

workoutRouter.post(
  "/programs/:programId/archive",
  validated({ params: programIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ program: await archiveTraineeProgram(profile, req.params.programId) })
  }),
)

workoutRouter.post(
  "/programs/:programId/restore",
  validated({ params: programIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ program: await restoreTraineeProgram(profile, req.params.programId) })
  }),
)

workoutRouter.delete(
  "/programs/:programId",
  validated({ params: programIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json(await deleteTraineeProgram(profile, req.params.programId))
  }),
)

workoutRouter.post(
  "/programs/:programId/workouts",
  validated({ body: programWorkoutSchema, params: programIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.status(201).json({ workout: await addWorkoutToTraineeProgram(profile, req.params.programId, req.body) })
  }),
)

workoutRouter.post(
  "/programs/:programId/copy-week",
  validated({ body: copyProgramWeekSchema, params: programIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ result: await copyTraineeProgramWeek(profile, req.params.programId, req.body.fromWeekIndex) })
  }),
)

workoutRouter.get(
  "/logs",
  validated({ query: logRangeQuery }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ data: await listWorkoutLogsForExportTrainee(profile, req.query) })
  }),
)

workoutRouter.get(
  "/session-drafts/active",
  asyncHandler(async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ data: await listWorkoutSessionDraftsForTrainee(profile), error: null, meta: null })
  }),
)

workoutRouter.post(
  "/logs/export/google-sheets",
  heavyLimiter,
  validated({ body: exportLogsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    const result = await exportWorkoutLogsToGoogleSheetsForTrainee(profile, req.body)

    res.json({ data: result, error: null, meta: null })
  }),
)

workoutRouter.get(
  "/:workoutId/session-draft",
  validated({ params: workoutIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ data: await getWorkoutSessionDraftForTrainee(profile, req.params.workoutId), error: null, meta: null })
  }),
)

workoutRouter.put(
  "/:workoutId/session-draft",
  validated({ body: workoutSessionDraftSchema, params: workoutIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    const draft = await upsertWorkoutSessionDraftForTrainee(
      profile,
      req.params.workoutId,
      req.body as WorkoutSessionDraftInput,
    )
    // A client's first save of a session: freeze what the engine suggests for it.
    if (!req.body.baseUpdatedAt) trackSessionStarted(profile, req.params.workoutId, new Date(draft.startedAt))

    res.json({ data: draft, error: null, meta: null })
  }),
)

workoutRouter.delete(
  "/:workoutId/session-draft",
  validated({ params: workoutIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    const result = await deleteWorkoutSessionDraftForTrainee(profile, req.params.workoutId)
    trackSessionDiscarded(profile.id, req.params.workoutId)
    res.json({ data: result, error: null, meta: null })
  }),
)

workoutRouter.get(
  "/:workoutId",
  validated({ params: workoutIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ workout: await getWorkoutDetailForTrainee(profile, req.params.workoutId) })
  }),
)

workoutRouter.post(
  "/",
  validated({ body: personalWorkoutSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.status(201).json({ workout: await createPersonalWorkoutForTrainee(profile, req.body) })
  }),
)

workoutRouter.patch(
  "/:workoutId",
  validated({ body: personalWorkoutSchema, params: workoutIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json({ workout: await updatePersonalWorkoutForTrainee(profile, req.params.workoutId, req.body) })
  }),
)

workoutRouter.post(
  "/:workoutId/duplicate-to-routine",
  validated({ params: workoutIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.status(201).json({
      workout: await duplicateAssignedWorkoutAsPersonalRoutine(profile, req.params.workoutId),
    })
  }),
)

workoutRouter.post(
  "/:workoutId/logs",
  validated({ body: createWorkoutLogSchema, params: workoutIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    const log = await createWorkoutLogForTrainee(profile, req.params.workoutId, req.body as WorkoutLogInput)
    trackSessionLogged(profile.id, req.params.workoutId, log)

    res.status(201).json({ log })
  }),
)

workoutRouter.post(
  "/:workoutId/exercises/:workoutExerciseId/swap",
  validated({ body: swapExerciseSchema, params: swapParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    const result = await swapExerciseForTraineeFromWorkout(profile, {
      newVariationId: req.body.variationId,
      workoutExerciseId: req.params.workoutExerciseId,
      workoutId: req.params.workoutId,
    })

    res.json(result)
  }),
)

workoutRouter.delete(
  "/:workoutId/logs/:logId",
  validated({ params: logParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json(await deleteWorkoutLogForTrainee(profile, req.params.workoutId, req.params.logId))
  }),
)

workoutRouter.delete(
  "/:workoutId",
  validated({ params: workoutIdParams }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    res.json(await deletePersonalWorkoutForTrainee(profile, req.params.workoutId))
  }),
)

export { workoutRouter }
