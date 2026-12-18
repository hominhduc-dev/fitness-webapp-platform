import { CoachRequestStatus, ProgramDifficulty } from "@prisma/client"
import { Router } from "express"
import { parseMuscleListValue, parseMuscleProfileInput } from "../domain/muscle-profile"
import { parseMovementPatternInput } from "../domain/movement-pattern"
import { isSetIntensityTag, type SetIntensityAssignment } from "../domain/set-intensity-tag"
import type { SetTargetAssignment } from "../domain/set-target"

import { requireCurrentProfile } from "../services/auth.service"
import {
  adjustCoachProgramForTrainee,
  approveTraineeExerciseSwapForCoach,
  rejectTraineeExerciseSwapForCoach,
  assignCoachProgramToTrainee,
  createCoachExercise,
  importCoachExercises,
  requestCoachExerciseShare,
  createBodyMetricForTrainee,
  createCoachRequestForTrainee,
  createCoachCheckInForTrainee,
  createCoachProgram,
  createWorkoutLogCommentForCoach,
  deleteCoachExercise,
  archiveCoachProgram,
  deleteCoachProgram,
  deleteWorkoutLogCommentForCoach,
  exportCoachWorkoutLogsToGoogleSheetsForTrainee,
  getCoachDashboard,
  getCoachNavCounts,
  getCoachProgramDetail,
  getCoachTraineeDetail,
  inviteTraineeForCoach,
  listBodyMetricsForTrainee,
  listCoachExerciseImportRequests,
  listCoachExercises,
  listAvailableCoachesForTrainee,
  listCoachPrograms,
  listCoachWorkoutLogsForTrainee,
  listCoachTrainees,
  restoreCoachProgram,
  unassignCoachProgramFromTrainee,
  unlinkGoogleSpreadsheetFromCoachProgram,
  updateCoachExercise,
  updateCoachProgram,
  updateWorkoutLogCommentForCoach,
  updateCoachRequestStatus,
  cancelCoachRequest,
  listCoachInvitesForTrainee,
  respondToCoachInvite,
} from "../services/fitness-data.service"
import { generateProgramSpreadsheet } from "../services/google-program-generate.service"
import { getAccessToken, sendError } from "./route.utils"
import { googleRouter } from "./google.route"
import { assertCoach, ensurePrisma } from "../services/fitness-data/shared/guards"
import { BadRequestError, ValidationError } from "../services/errors"
import {
  acceptCoachTraineeAIProgram,
  generateCoachTraineeWorkoutProgram,
} from "../services/ai.service"
import { generateProgramSchema, generationIdSchema } from "./ai.schemas"
import { setTargetAssignments } from "./workout.schemas"
import {
  deleteTraineePlannedItemForCoach,
  getTraineeMealPlanForCoach,
  reviewTraineeMealPlanForCoach,
  updateTraineePlannedItemForCoach,
} from "../services/meal-plan-review.service"
import { validated } from "../middleware/validate"
import {
  mealItemAmountSchema,
  mealPlanDateQuerySchema,
  mealPlanReviewSchema,
  traineeMealItemParamsSchema,
  traineeMealPlanParamsSchema,
} from "./meal.schemas"
import { sendData, sendApiError } from "./route.utils"
import {
  coachExerciseParamsSchema,
  coachNoteBodySchema,
  coachNoteParamsSchema,
  coachNoteTraineeParamsSchema,
  coachProgramReportParamsSchema,
  coachRequestAnswerSchema,
  coachRequestParamsSchema,
  coachTraineeInsightBodySchema,
  programImageImportSchema,
  coachTraineeAlertParamsSchema,
  coachTraineeAlertQuerySchema,
  coachTraineeInsightQuerySchema,
} from "./coach.schemas"
import {
  coachDayTypeBodySchema,
  coachTrackingDayParamsSchema,
  nutritionSettingsBodySchema,
  nutritionTargetBodySchema,
  nutritionTargetParamsSchema,
  nutritionWeekNoteBodySchema,
  nutritionWeekParamsSchema,
  nutritionWeeksQuerySchema,
} from "./nutrition.schemas"
import { createCoachTraineeInsight, getCoachTraineeInsight } from "../services/coach-trainee-insight.service"
import { importCoachProgramFromImages } from "../services/program-image-import.service"
import { getCoachTraineeAlertDetail } from "../services/notifications/coach-alert-detail.service"
import { getCoachTraineeProgressOverview } from "../services/coach-trainee-progress.service"
import { getCoachProgramReport, listCoachProgramReports } from "../services/program-report.service"
import {
  deleteCoachNutritionTarget,
  getCoachNutritionSettings,
  getCoachNutritionTargets,
  saveCoachNutritionSettings,
  saveCoachNutritionTarget,
} from "../services/nutrition-targets.service"
import { getCoachNutritionWeeks, saveWeeklyNutritionNote } from "../services/nutrition-weeks.service"
import { saveCoachDayType } from "../services/daily-tracking.service"
import { createCoachNote, deleteCoachNote, updateCoachNote } from "../services/fitness-data/coach-notes"

const coachRouter = Router()
coachRouter.use("/google", googleRouter)

function getOptionalString(value: unknown) {
  return typeof value === "string" ? value : undefined
}

function parseExerciseImportRows(body: Record<string, unknown>) {
  return Array.isArray(body.rows)
    ? body.rows.map((row: unknown) => {
        const source = row && typeof row === "object" ? (row as Record<string, unknown>) : {}

        return {
          activityType: getOptionalString(source.activityType),
          exerciseName: getOptionalString(source.exerciseName) ?? getOptionalString(source.name),
          equipment: getOptionalString(source.equipment),
          isDefault: typeof source.isDefault === "boolean" ? source.isDefault : undefined,
          muscleGroup: getOptionalString(source.muscleGroup),
          primaryMuscles: parseMuscleListValue(source.primaryMuscles),
          rowNumber: typeof source.rowNumber === "number" ? source.rowNumber : undefined,
          sortOrder: typeof source.sortOrder === "number" ? source.sortOrder : undefined,
          secondaryMuscles: parseMuscleListValue(source.secondaryMuscles),
          variationName: getOptionalString(source.variationName),
        }
      })
    : []
}

/**
 * Reads the per-set method tags a coach assigned. Anything that is not a known
 * tag or a positive set number is dropped here; the service clamps what remains
 * to the exercise's actual set count.
 */
function parseSetIntensityTags(value: unknown): SetIntensityAssignment[] | undefined {
  if (!Array.isArray(value)) return undefined

  const assignments = value.flatMap((entry: unknown) => {
    const record = entry && typeof entry === "object" ? (entry as { setNumber?: unknown; tag?: unknown }) : {}
    const setNumber = Number(record.setNumber)

    if (!Number.isInteger(setNumber) || setNumber < 1) return []
    if (!isSetIntensityTag(record.tag)) return []

    return [{ setNumber, tag: record.tag }]
  })

  return assignments.length ? assignments : undefined
}

/** Per-set targets are validated, not coerced: a malformed one would ship a set the coach never wrote. */
function parseSetTargets(value: unknown): SetTargetAssignment[] | undefined {
  if (value == null) return undefined
  const parsed = setTargetAssignments.safeParse(value)
  if (!parsed.success) {
    throw new ValidationError("Mục tiêu từng set không hợp lệ.", { details: parsed.error.issues })
  }
  return parsed.data.length ? parsed.data : undefined
}

function parseProgramInput(body: Record<string, unknown>) {
  return {
    assignToUserIds: Array.isArray(body.assignToUserIds)
      ? body.assignToUserIds.map((value: unknown) => String(value))
      : undefined,
    description: typeof body.description === "string" ? body.description : undefined,
    difficulty: Object.values(ProgramDifficulty).includes(body.difficulty as ProgramDifficulty)
      ? (body.difficulty as ProgramDifficulty)
      : ProgramDifficulty.beginner,
    duration: Number(body.duration ?? 0),
    name: String(body.name ?? ""),
    startDate: typeof body.startDate === "string" ? body.startDate : null,
    googleSpreadsheetId: typeof body.googleSpreadsheetId === "string" ? body.googleSpreadsheetId : undefined,
    googleSheetName: typeof body.googleSheetName === "string" ? body.googleSheetName : undefined,
    goal: typeof body.goal === "string" ? body.goal : undefined,
    workouts: Array.isArray(body.workouts)
      ? body.workouts.map((workout: unknown) => {
          const record = workout && typeof workout === "object" ? workout : {}
          const safeRecord = record as {
            duration?: unknown
            exercises?: unknown
            name?: unknown
            scheduledDay?: unknown
            scheduledDate?: unknown
            weekIndex?: unknown
          }

          return {
            duration: safeRecord.duration == null ? undefined : Number(safeRecord.duration),
            exercises: Array.isArray(safeRecord.exercises)
              ? safeRecord.exercises.map((exercise: unknown) => {
                  const exerciseRecord = exercise && typeof exercise === "object" ? exercise : {}
                  const safeExercise = exerciseRecord as {
                    notes?: unknown
                    repsMin?: unknown
                    rir?: unknown
                    restTime?: unknown
                    setIntensityTags?: unknown
                    setTargets?: unknown
                    variationId?: unknown
                    reps?: unknown
                    sets?: unknown
                    weight?: unknown
                  }

                  return {
                    notes: typeof safeExercise.notes === "string" ? safeExercise.notes : undefined,
                    repsMin: safeExercise.repsMin == null ? undefined : Number(safeExercise.repsMin),
                    rir: safeExercise.rir == null ? undefined : Number(safeExercise.rir),
                    restTime: safeExercise.restTime == null ? undefined : Number(safeExercise.restTime),
                    setIntensityTags: parseSetIntensityTags(safeExercise.setIntensityTags),
                    setTargets: parseSetTargets(safeExercise.setTargets),
                    variationId: String(safeExercise.variationId ?? ""),
                    reps: Number(safeExercise.reps ?? 0),
                    sets: Number(safeExercise.sets ?? 0),
                    weight: safeExercise.weight == null ? undefined : Number(safeExercise.weight),
                  }
                })
              : [],
            name: String(safeRecord.name ?? ""),
            scheduledDate: typeof safeRecord.scheduledDate === "string" ? safeRecord.scheduledDate : undefined,
            scheduledDay: typeof safeRecord.scheduledDay === "number" ? safeRecord.scheduledDay : undefined,
            weekIndex: typeof safeRecord.weekIndex === "number" ? safeRecord.weekIndex : undefined,
          }
        })
      : [],
  }
}

coachRouter.get("/dashboard", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await getCoachDashboard(profile.profile)

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.put("/google/program-import/:programId", async (req, res) => {
  try {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    assertCoach(profile)
    const input = parseProgramInput(req.body)
    const existing = await ensurePrisma().program.findFirst({ where: {
      id: String(req.params.programId), createdById: profile.id,
    }, include: { assignments: true } })
    if (!existing || !input.googleSpreadsheetId || existing.googleSpreadsheetId !== input.googleSpreadsheetId || existing.googleSheetName !== input.googleSheetName) {
      throw new BadRequestError("Nguồn Google Sheets không khớp chương trình.")
    }
    const program = await updateCoachProgram(profile, existing.id, {
      ...input, assignToUserIds: existing.assignments.map((assignment) => assignment.userId),
    })
    sendData(res, { program })
  } catch (error) { sendApiError(res, error) }
})

coachRouter.get("/nav-counts", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const counts = await getCoachNavCounts(profile.profile)

    res.json(counts)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.get("/discover", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const coaches = await listAvailableCoachesForTrainee(profile.profile)

    res.json({
      coaches,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/requests", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await createCoachRequestForTrainee(profile.profile, String(req.body.coachId ?? ""))

    res.status(201).json(result)
  } catch (error) {
    sendError(res, error)
  }
})

// A trainee's side of a coach's invitation: list them, then accept or decline.
coachRouter.get(
  "/invites",
  validated({}, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { invites: await listCoachInvitesForTrainee(profile) })
  }),
)

coachRouter.patch(
  "/invites/:requestId",
  validated({ body: coachRequestAnswerSchema, params: coachRequestParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { invite: await respondToCoachInvite(profile, req.params.requestId, req.body.status) })
  }),
)

// Whoever opened a pending request (trainee request or coach invite) withdraws it.
coachRouter.delete(
  "/requests/:requestId",
  validated({ params: coachRequestParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await cancelCoachRequest(profile, req.params.requestId))
  }),
)

coachRouter.post("/trainee-invites", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await inviteTraineeForCoach(profile.profile, String(req.body.identifier ?? ""))

    res.status(201).json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.get("/programs", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const includeArchived = req.query.includeArchived === "1" || req.query.includeArchived === "true"
    const includePersonalized = req.query.includePersonalized === "1" || req.query.includePersonalized === "true"
    const programs = await listCoachPrograms(profile.profile, { includeArchived, includePersonalized })

    res.json({
      programs,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/programs", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const program = await createCoachProgram(profile.profile, {
      ...parseProgramInput(req.body),
      aiGenerationId: typeof req.body.aiGenerationId === "string" ? req.body.aiGenerationId : undefined,
    })

    res.status(201).json({
      program,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.get("/programs/:programId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const program = await getCoachProgramDetail(profile.profile, String(req.params.programId))

    res.json({
      program,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.patch("/programs/:programId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const program = await updateCoachProgram(profile.profile, String(req.params.programId), parseProgramInput(req.body))

    res.json({
      program,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/programs/:programId/adjustments", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const program = await adjustCoachProgramForTrainee(
      profile.profile,
      String(req.params.programId),
      String(req.body.traineeId ?? ""),
      parseProgramInput(req.body),
    )

    res.status(201).json({
      program,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/notifications/:notificationId/approve-exercise-swap", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await approveTraineeExerciseSwapForCoach(profile.profile, String(req.params.notificationId))

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/notifications/:notificationId/reject-exercise-swap", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await rejectTraineeExerciseSwapForCoach(profile.profile, String(req.params.notificationId))

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post(
  "/trainees/:traineeId/ai-program",
  validated({ body: generateProgramSchema }, async (req, res) => {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await generateCoachTraineeWorkoutProgram(profile.profile, String(req.params.traineeId), req.body)

    sendData(res, result, { status: 201 })
  }),
)

coachRouter.post(
  "/trainees/:traineeId/ai-program/accept",
  validated({ body: generationIdSchema }, async (req, res) => {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await acceptCoachTraineeAIProgram(profile.profile, String(req.params.traineeId), req.body.generationId)

    sendData(res, { program: result })
  }),
)

// One trainee's progress for their coach: trends, open alerts, lift status and engine compliance.
coachRouter.get(
  "/trainees/:traineeId/progress-overview",
  validated({ params: coachNoteTraineeParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await getCoachTraineeProgressOverview(profile, req.params.traineeId))
  }),
)

// The programs a trainee has a report for, then one program's report week by week.
coachRouter.get(
  "/trainees/:traineeId/program-reports",
  validated({ params: coachNoteTraineeParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { programs: await listCoachProgramReports(profile, req.params.traineeId) })
  }),
)

coachRouter.get(
  "/trainees/:traineeId/program-reports/:programId",
  validated({ params: coachProgramReportParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { report: await getCoachProgramReport(profile, req.params.traineeId, req.params.programId) })
  }),
)

// Nutrition targets with effective dates. Each change answers with the whole history.
coachRouter.get(
  "/trainees/:traineeId/nutrition/targets",
  validated({ params: coachNoteTraineeParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await getCoachNutritionTargets(profile, req.params.traineeId))
  }),
)

coachRouter.post(
  "/trainees/:traineeId/nutrition/targets",
  validated({ body: nutritionTargetBodySchema, params: coachNoteTraineeParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await saveCoachNutritionTarget(profile, req.params.traineeId, req.body), { status: 201 })
  }),
)

coachRouter.delete(
  "/trainees/:traineeId/nutrition/targets/:targetId",
  validated({ params: nutritionTargetParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await deleteCoachNutritionTarget(profile, req.params.traineeId, req.params.targetId))
  }),
)

coachRouter.get(
  "/trainees/:traineeId/nutrition/settings",
  validated({ params: coachNoteTraineeParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { settings: await getCoachNutritionSettings(profile, req.params.traineeId) })
  }),
)

coachRouter.put(
  "/trainees/:traineeId/nutrition/settings",
  validated({ body: nutritionSettingsBodySchema, params: coachNoteTraineeParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { settings: await saveCoachNutritionSettings(profile, req.params.traineeId, req.body) })
  }),
)

coachRouter.get(
  "/trainees/:traineeId/nutrition/weeks",
  validated({ params: coachNoteTraineeParamsSchema, query: nutritionWeeksQuerySchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { weeks: await getCoachNutritionWeeks(profile, req.params.traineeId, req.query) })
  }),
)

coachRouter.put(
  "/trainees/:traineeId/nutrition/weeks/:weekStart/note",
  validated({ body: nutritionWeekNoteBodySchema, params: nutritionWeekParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await saveWeeklyNutritionNote(profile, req.params.traineeId, req.params.weekStart, req.body.body))
  }),
)

coachRouter.put(
  "/trainees/:traineeId/nutrition/days/:date",
  validated({ body: coachDayTypeBodySchema, params: coachTrackingDayParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await saveCoachDayType(profile, req.params.traineeId, req.params.date, req.body.dayType))
  }),
)

// One coach alert about a trainee, with the evidence it was raised on.
coachRouter.get(
  "/trainees/:traineeId/alerts/:kind",
  validated({ params: coachTraineeAlertParamsSchema, query: coachTraineeAlertQuerySchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await getCoachTraineeAlertDetail(profile, {
      kind: req.params.kind,
      traineeId: req.params.traineeId,
      weekStart: req.query.week,
    }))
  }),
)

// AI report on one trainee for their coach: the last saved one, and a new one.
coachRouter.get(
  "/trainees/:traineeId/ai-insight",
  validated({ params: coachNoteTraineeParamsSchema, query: coachTraineeInsightQuerySchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { insight: await getCoachTraineeInsight(profile, req.params.traineeId, req.query.days, req.query.locale) })
  }),
)

coachRouter.post(
  "/trainees/:traineeId/ai-insight",
  validated({ body: coachTraineeInsightBodySchema, params: coachNoteTraineeParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { insight: await createCoachTraineeInsight(profile, req.params.traineeId, req.body) }, { status: 201 })
  }),
)

// Reads photos of a program into an import draft; nothing is saved until the coach creates it.
coachRouter.post(
  "/programs/import-image",
  validated({ body: programImageImportSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { draft: await importCoachProgramFromImages(profile, req.body) })
  }),
)

coachRouter.delete("/programs/:programId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await deleteCoachProgram(profile.profile, String(req.params.programId))

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/programs/:programId/archive", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const program = await archiveCoachProgram(profile.profile, String(req.params.programId))

    res.json({ program })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/programs/:programId/restore", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const program = await restoreCoachProgram(profile.profile, String(req.params.programId))

    res.json({ program })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/programs/:programId/unlink-google-sheet", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const program = await unlinkGoogleSpreadsheetFromCoachProgram(profile.profile, String(req.params.programId))

    res.json({ program })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/programs/:programId/google-sheet", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await generateProgramSpreadsheet(profile.profile, String(req.params.programId))

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.get("/exercises", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const search = typeof req.query.search === "string" ? req.query.search : undefined
    const exercises = await listCoachExercises(profile.profile, {
      search,
    })

    res.json({
      exercises,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/exercises", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const exercise = await createCoachExercise(profile.profile, {
      equipment: typeof req.body.equipment === "string" ? req.body.equipment : undefined,
      muscleGroup: String(req.body.muscleGroup ?? ""),
      movementPattern: parseMovementPatternInput(req.body.movementPattern),
      muscleProfile: parseMuscleProfileInput(req.body),
      name: String(req.body.name ?? ""),
      shareRequested: req.body.shareRequested === true,
    })

    res.status(201).json({
      exercise,
    })
  } catch (error) {
    sendError(res, error)
  }
})

// An Excel import lands in the coach's own library and waits for an admin to share it.
coachRouter.post(
  "/exercises/import",
  validated({}, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await importCoachExercises(profile, parseExerciseImportRows(req.body as Record<string, unknown>)), { status: 201 })
  }),
)

// The coach offers one of their own exercises to the shared library.
coachRouter.post(
  "/exercises/:exerciseId/share",
  validated({ params: coachExerciseParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { exercise: await requestCoachExerciseShare(profile, req.params.exerciseId) })
  }),
)

coachRouter.get("/exercise-import-requests", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const requests = await listCoachExerciseImportRequests(profile.profile)

    res.json({
      requests,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.patch("/exercises/:exerciseId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const exercise = await updateCoachExercise(profile.profile, String(req.params.exerciseId), {
      equipment: typeof req.body.equipment === "string" ? req.body.equipment : undefined,
      muscleGroup: String(req.body.muscleGroup ?? ""),
      movementPattern: parseMovementPatternInput(req.body.movementPattern),
      muscleProfile: parseMuscleProfileInput(req.body),
      name: String(req.body.name ?? ""),
    })

    res.json({
      exercise,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.delete("/exercises/:exerciseId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await deleteCoachExercise(profile.profile, String(req.params.exerciseId))

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/programs/:programId/assignments", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await assignCoachProgramToTrainee(
      profile.profile,
      String(req.params.programId),
      String(req.body.traineeId ?? ""),
    )

    res.status(201).json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.delete("/programs/:programId/assignments/:traineeId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await unassignCoachProgramFromTrainee(
      profile.profile,
      String(req.params.programId),
      String(req.params.traineeId),
    )

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.get("/trainees/:traineeId/workout-logs", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : undefined
    const weekStart = typeof req.query.weekStart === "string" ? req.query.weekStart : undefined
    const from = typeof req.query.from === "string" ? req.query.from : undefined
    const programId = typeof req.query.programId === "string" ? req.query.programId : undefined
    const to = typeof req.query.to === "string" ? req.query.to : undefined
    const result = await listCoachWorkoutLogsForTrainee(profile.profile, String(req.params.traineeId), {
      cursor,
      from,
      limit: Number.isFinite(limit) ? limit : undefined,
      programId,
      to,
      weekStart,
    })

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/trainees/:traineeId/workout-logs/export/google-sheets", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await exportCoachWorkoutLogsToGoogleSheetsForTrainee(
      profile.profile,
      String(req.params.traineeId),
      {
        from: typeof req.body.from === "string" ? req.body.from : undefined,
        label: typeof req.body.label === "string" ? req.body.label : undefined,
        programId: typeof req.body.programId === "string" ? req.body.programId : undefined,
        to: typeof req.body.to === "string" ? req.body.to : undefined,
        weekStart: typeof req.body.weekStart === "string" ? req.body.weekStart : undefined,
      },
    )

    res.json({
      data: result,
      error: null,
      meta: null,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.get("/trainees", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const phoneQuery = typeof req.query.phone === "string" ? req.query.phone : undefined
    const trainees = await listCoachTrainees(profile.profile, {
      phone: phoneQuery,
    })

    res.json({
      trainees,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/workout-logs/:workoutLogId/comments", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const comment = await createWorkoutLogCommentForCoach(profile.profile, String(req.params.workoutLogId), {
      content: String(req.body.content ?? ""),
    })

    res.status(201).json({
      comment,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.patch("/workout-log-comments/:commentId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const comment = await updateWorkoutLogCommentForCoach(profile.profile, String(req.params.commentId), {
      content: String(req.body.content ?? ""),
    })

    res.json({
      comment,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.delete("/workout-log-comments/:commentId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await deleteWorkoutLogCommentForCoach(profile.profile, String(req.params.commentId))

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.get("/trainees/:traineeId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await getCoachTraineeDetail(profile.profile, String(req.params.traineeId))

    res.json(result)
  } catch (error) {
    sendError(res, error)
  }
})

// A coach's private notes about a trainee; the trainee detail lists them.
coachRouter.post(
  "/trainees/:traineeId/notes",
  validated({ body: coachNoteBodySchema, params: coachNoteTraineeParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { note: await createCoachNote(profile, req.params.traineeId, req.body.body) }, { status: 201 })
  }),
)

coachRouter.patch(
  "/trainees/:traineeId/notes/:noteId",
  validated({ body: coachNoteBodySchema, params: coachNoteParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, { note: await updateCoachNote(profile, req.params.traineeId, req.params.noteId, req.body.body) })
  }),
)

coachRouter.delete(
  "/trainees/:traineeId/notes/:noteId",
  validated({ params: coachNoteParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await deleteCoachNote(profile, req.params.traineeId, req.params.noteId))
  }),
)

coachRouter.get("/trainees/:traineeId/body-metrics", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const days = typeof req.query.days === "string" ? Number(req.query.days) : undefined
    const from = typeof req.query.from === "string" ? req.query.from : undefined
    const to = typeof req.query.to === "string" ? req.query.to : undefined
    const bodyMetrics = await listBodyMetricsForTrainee(profile.profile, String(req.params.traineeId), {
      days: Number.isFinite(days) ? days : undefined,
      from,
      to,
    })

    res.json({
      bodyMetrics,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/trainees/:traineeId/body-metrics", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await createBodyMetricForTrainee(profile.profile, String(req.params.traineeId), {
      armCm: req.body.armCm == null ? undefined : Number(req.body.armCm),
      bodyFatPct: req.body.bodyFatPct == null ? undefined : Number(req.body.bodyFatPct),
      chestCm: req.body.chestCm == null ? undefined : Number(req.body.chestCm),
      hipsCm: req.body.hipsCm == null ? undefined : Number(req.body.hipsCm),
      note: typeof req.body.note === "string" ? req.body.note : undefined,
      recordedAt: typeof req.body.recordedAt === "string" ? req.body.recordedAt : undefined,
      thighCm: req.body.thighCm == null ? undefined : Number(req.body.thighCm),
      waistCm: req.body.waistCm == null ? undefined : Number(req.body.waistCm),
      weightKg: req.body.weightKg == null ? undefined : Number(req.body.weightKg),
    })

    res.status(201).json({
      bodyMetric: result,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.post("/trainees/:traineeId/check-ins", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const result = await createCoachCheckInForTrainee(profile.profile, String(req.params.traineeId), {
      adherenceScore: req.body.adherenceScore == null ? undefined : Number(req.body.adherenceScore),
      checkInDate: typeof req.body.checkInDate === "string" ? req.body.checkInDate : undefined,
      energyScore: req.body.energyScore == null ? undefined : Number(req.body.energyScore),
      feedback: String(req.body.feedback ?? ""),
      moodScore: req.body.moodScore == null ? undefined : Number(req.body.moodScore),
      nextFocus: typeof req.body.nextFocus === "string" ? req.body.nextFocus : undefined,
      recoveryScore: req.body.recoveryScore == null ? undefined : Number(req.body.recoveryScore),
      summary: typeof req.body.summary === "string" ? req.body.summary : undefined,
    })

    res.status(201).json({
      checkIn: result,
    })
  } catch (error) {
    sendError(res, error)
  }
})

coachRouter.patch("/requests/:requestId", async (req, res) => {
  try {
    const profile = await requireCurrentProfile(getAccessToken(req))
    const status =
      req.body.status === CoachRequestStatus.approved ? CoachRequestStatus.approved : CoachRequestStatus.rejected
    const request = await updateCoachRequestStatus(profile.profile, String(req.params.requestId), status)

    res.json({
      request,
    })
  } catch (error) {
    sendError(res, error)
  }
})

// Planned meals (AI meal plans) a coach can review before the trainee eats them.
coachRouter.get(
  "/trainees/:traineeId/meal-plans",
  validated({ params: traineeMealPlanParamsSchema, query: mealPlanDateQuerySchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await getTraineeMealPlanForCoach(profile, req.params.traineeId, req.query.date))
  }),
)

coachRouter.patch(
  "/trainees/:traineeId/meal-plans/items/:itemId",
  validated({ body: mealItemAmountSchema, params: traineeMealItemParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    const meal = await updateTraineePlannedItemForCoach(profile, req.params.traineeId, req.params.itemId, req.body.amountValue)
    sendData(res, { meal })
  }),
)

coachRouter.delete(
  "/trainees/:traineeId/meal-plans/items/:itemId",
  validated({ params: traineeMealItemParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    const meal = await deleteTraineePlannedItemForCoach(profile, req.params.traineeId, req.params.itemId)
    sendData(res, { meal })
  }),
)

coachRouter.post(
  "/trainees/:traineeId/meal-plans/review",
  validated({ body: mealPlanReviewSchema, params: traineeMealPlanParamsSchema }, async (req, res) => {
    const { profile } = await requireCurrentProfile(getAccessToken(req))
    sendData(res, await reviewTraineeMealPlanForCoach(profile, req.params.traineeId, req.body.date, req.body.note))
  }),
)

export { coachRouter }
