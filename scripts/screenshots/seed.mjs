// Demo data for `npm run screenshots`. Everything is fictional and dated
// relative to "today", so the screens look current whenever they are retaken:
// the program started on the Monday three weeks ago and today is in week 4.
//
// Static rows (users, exercises, program, meals, body weight) go straight
// through Prisma. Workout logs, recovery check-ins and coach comments go
// through the running API, so totals, streaks, PRs and readiness are computed
// by the app itself.

import { DEMO_USERS, signAccessToken } from "./fake-auth.mjs"

const DAY_MS = 24 * 60 * 60 * 1000
export const TIME_ZONE = "Asia/Ho_Chi_Minh"
const TZ_OFFSET_HOURS = 7

const isoDate = (date) => date.toISOString().slice(0, 10)
const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS)
/** Days from Monday for a `scheduledDay` (0 = Sunday … 6 = Saturday). */
const mondayOffset = (scheduledDay) => (scheduledDay + 6) % 7
/** A UTC instant for a local wall-clock hour on a `@db.Date` day. */
const atLocalHour = (day, hour) => new Date(day.getTime() + (hour - TZ_OFFSET_HOURS) * 60 * 60 * 1000)

export function buildCalendar(now = new Date()) {
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now)
  const today = new Date(`${todayIso}T00:00:00.000Z`)
  const monday = addDays(today, -mondayOffset(today.getUTCDay()))
  return { start: addDays(monday, -21), today, todayDay: today.getUTCDay() }
}

// [exercise, muscle group, movement pattern, variation, equipment, primary muscles, secondary muscles, base kg]
const EXERCISES = [
  ["Bench Press", "Chest", "horizontal_push", "Barbell", "Barbell", ["chest"], ["triceps", "deltoids"], 62.5],
  ["Incline Dumbbell Press", "Chest", "horizontal_push", "Dumbbell", "Dumbbell", ["chest"], ["deltoids", "triceps"], 22],
  ["Cable Fly", "Chest", "isolation", "Cable", "Cable", ["chest"], [], 15],
  ["Lat Pulldown", "Back", "vertical_pull", "Wide Grip", "Cable", ["upper-back"], ["biceps"], 55],
  ["Seated Cable Row", "Back", "horizontal_pull", "Close Grip", "Cable", ["upper-back"], ["biceps", "trapezius"], 50],
  ["Barbell Row", "Back", "horizontal_pull", "Barbell", "Barbell", ["upper-back"], ["lower-back", "biceps"], 60],
  ["Overhead Press", "Shoulders", "vertical_push", "Barbell", "Barbell", ["deltoids"], ["triceps"], 42.5],
  ["Lateral Raise", "Shoulders", "isolation", "Dumbbell", "Dumbbell", ["deltoids"], [], 8],
  ["Barbell Curl", "Arms", "isolation", "EZ Bar", "EZ Bar", ["biceps"], ["forearm"], 30],
  ["Triceps Pushdown", "Arms", "isolation", "Rope", "Cable", ["triceps"], [], 25],
  ["Back Squat", "Legs", "squat", "Barbell", "Barbell", ["quadriceps", "gluteal"], ["adductors", "lower-back"], 85],
  ["Romanian Deadlift", "Legs", "hinge", "Barbell", "Barbell", ["hamstring", "gluteal"], ["lower-back"], 77.5],
  ["Leg Press", "Legs", "squat", "Machine", "Machine", ["quadriceps"], ["gluteal"], 135],
  ["Leg Curl", "Legs", "isolation", "Seated", "Machine", ["hamstring"], [], 40],
  ["Walking Lunge", "Legs", "lunge", "Dumbbell", "Dumbbell", ["quadriceps", "gluteal"], ["hamstring"], 16],
  ["Standing Calf Raise", "Calves", "isolation", "Machine", "Machine", ["calves"], [], 60],
  ["Hanging Leg Raise", "Core", "core", "Bodyweight", "Bodyweight", ["abs"], ["obliques"], 0],
]
const BASE_KG = Object.fromEntries(EXERCISES.map((row) => [row[0], row[7]]))

// [name, kind, scheduledDay, [exercise, sets, reps min, reps max]]
const SESSIONS = [
  ["Upper A – Ngực & Lưng", "push", 1, [["Bench Press", 3, 6, 8], ["Lat Pulldown", 3, 8, 10], ["Incline Dumbbell Press", 3, 8, 10], ["Seated Cable Row", 3, 10, 12], ["Lateral Raise", 3, 12, 15], ["Triceps Pushdown", 2, 10, 12]]],
  ["Lower A – Squat", "legs", 2, [["Back Squat", 4, 5, 6], ["Romanian Deadlift", 3, 8, 10], ["Leg Press", 3, 10, 12], ["Leg Curl", 3, 10, 12], ["Standing Calf Raise", 3, 12, 15]]],
  ["Upper B – Vai & Tay", "pull", 4, [["Overhead Press", 3, 6, 8], ["Barbell Row", 3, 8, 10], ["Cable Fly", 3, 12, 15], ["Lateral Raise", 3, 12, 15], ["Barbell Curl", 3, 10, 12], ["Triceps Pushdown", 3, 10, 12]]],
  ["Lower B – Hinge", "legs", 6, [["Romanian Deadlift", 3, 6, 8], ["Walking Lunge", 3, 10, 12], ["Leg Press", 3, 12, 15], ["Leg Curl", 3, 12, 15], ["Hanging Leg Raise", 3, 10, 15]]],
]
const PROGRAM_WEEKS = 6
const CURRENT_WEEK = 3

/**
 * Session days from the current week on. The dashboard reads best with a
 * workout due today, so when today is a rest day the next session of the week
 * (or, on Sunday, the last one) moves to today.
 */
function currentWeekDays(todayDay) {
  const days = SESSIONS.map((session) => session[2])
  if (days.includes(todayDay)) return days
  const todayOffset = mondayOffset(todayDay)
  const next = days.findIndex((day) => mondayOffset(day) > todayOffset)
  const moved = next === -1 ? days.length - 1 : next
  return days.map((day, index) => (index === moved ? todayDay : day))
}

export async function seedDatabase(prisma, calendar) {
  const { start, today } = calendar
  const joined = addDays(today, -100)
  const coach = DEMO_USERS.coach
  const trainee = DEMO_USERS.trainee
  const others = [DEMO_USERS.ha, DEMO_USERS.bao, DEMO_USERS.chau, DEMO_USERS.long]

  // Users
  const account = (user) => ({ id: user.id, supabaseAuthUserId: user.id, name: user.name, email: user.email, createdAt: joined, isActive: true })
  await prisma.user.create({ data: { ...account(coach), username: "coach.khoa", role: "coach", coachApprovalStatus: "approved", coachApprovalDecidedAt: joined, sex: "male", heightCm: 178 } })
  await prisma.user.create({ data: { ...account(DEMO_USERS.admin), username: "admin", role: "admin" } })
  await prisma.user.create({
    data: {
      ...account(trainee), username: "an.nguyen", role: "trainee", coachId: coach.id,
      sex: "male", heightCm: 172, birthDate: new Date("2002-04-18T00:00:00Z"), activityLevel: "moderate",
      targetWeightKg: 68, goalStartWeightKg: 74.2, fitnessGoals: ["hypertrophy", "fat_loss"],
      dailyCalorieGoal: 2200, dailyProteinGoal: 150, dailyCarbsGoal: 230, dailyFatGoal: 65,
    },
  })
  for (const [index, user] of others.entries()) {
    await prisma.user.create({
      data: {
        ...account(user), role: "trainee", coachId: user === DEMO_USERS.long ? null : coach.id,
        sex: index % 2 ? "male" : "female", heightCm: 158 + index * 6, birthDate: new Date(`${1998 + index}-06-0${index + 1}T00:00:00Z`),
      },
    })
  }
  // A trainee without a coach asks to join: shows up as a pending request.
  await prisma.coachRequest.create({ data: { traineeId: DEMO_USERS.long.id, coachId: coach.id, status: "pending", initiatedBy: "trainee" } })

  // Exercise library
  const variationIds = {}
  for (const [name, muscleGroup, movementPattern, variationName, equipment, primary, secondary] of EXERCISES) {
    const exercise = await prisma.exercise.create({
      data: {
        name, muscleGroup, movementPattern, shareStatus: "shared",
        variations: {
          create: {
            name: variationName, equipment, isDefault: true, activityType: "strength",
            muscleProfileStatus: "approved", muscleProfileSource: "manual", loadIncrementKg: equipment === "Barbell" ? 2.5 : 2,
          },
        },
      },
      include: { variations: true },
    })
    const variationId = exercise.variations[0].id
    variationIds[name] = variationId
    const targets = [
      ...primary.map((muscleSlug, position) => ({ muscleSlug, position, role: "primary" })),
      ...secondary.map((muscleSlug, position) => ({ muscleSlug, position, role: "secondary" })),
    ]
    for (const target of targets) await prisma.variationMuscleTarget.create({ data: { variationId, ...target } })
  }

  // Program: 6 weeks × 4 sessions, assigned to three trainees
  const program = await prisma.program.create({
    data: {
      name: "Tăng cơ Upper/Lower – Giai đoạn 1", description: "4 buổi/tuần, tăng dần khối lượng, tuần 6 giảm tải.",
      duration: PROGRAM_WEEKS, startDate: start, difficulty: "intermediate", workoutsPerWeek: SESSIONS.length,
      goal: "hypertrophy", createdById: coach.id, createdAt: addDays(start, -4),
    },
  })
  const laterDays = currentWeekDays(calendar.todayDay)
  for (let weekIndex = 0; weekIndex < PROGRAM_WEEKS; weekIndex++) {
    for (const [sessionIndex, [name, kind, defaultDay, exercises]] of SESSIONS.entries()) {
      const scheduledDay = weekIndex >= CURRENT_WEEK ? laterDays[sessionIndex] : defaultDay
      const workout = await prisma.workout.create({ data: { programId: program.id, name, kind, weekIndex, scheduledDay, duration: 70 } })
      for (const [order, [exercise, sets, repsMin, reps]] of exercises.entries()) {
        await prisma.workoutExercise.create({
          data: {
            workoutId: workout.id, variationId: variationIds[exercise], order, restTime: sets >= 4 ? 180 : 120,
            sets: { create: Array.from({ length: sets }, (_, set) => ({ setNumber: set + 1, targetRepsMin: repsMin, targetReps: reps, rir: weekIndex === PROGRAM_WEEKS - 1 ? 3 : 2 })) },
          },
        })
      }
    }
  }
  for (const user of [trainee, DEMO_USERS.ha, DEMO_USERS.bao]) {
    await prisma.programAssignment.create({ data: { programId: program.id, userId: user.id, assignedAt: addDays(start, -3) } })
  }
  await prisma.program.create({ data: { name: "Full Body 3 buổi – Người mới", description: "Làm quen kỹ thuật, 3 buổi toàn thân mỗi tuần.", duration: 4, difficulty: "beginner", workoutsPerWeek: 3, goal: "general_fitness", createdById: coach.id } })
  await prisma.program.create({ data: { name: "Giảm mỡ – Duy trì sức mạnh", description: "Thâm hụt calo nhẹ, giữ cường độ tạ nặng.", duration: 8, difficulty: "intermediate", workoutsPerWeek: 4, goal: "fat_loss", createdById: coach.id } })

  // Body weight: a slow, slightly noisy cut over 40 days
  for (let index = 0; index <= 40; index++) {
    if (index % 2 && index < 36) continue
    const weight = 74.2 - index * 0.065 + Math.sin(index * 1.7) * 0.25
    await prisma.bodyMetricEntry.create({
      data: {
        traineeId: trainee.id, recordedAt: atLocalHour(addDays(today, index - 40), 6.5), weightKg: Math.round(weight * 10) / 10,
        ...(index % 14 === 0 ? { waistCm: Math.round((84 - index * 0.06) * 10) / 10, bodyFatPct: Math.round((19 - index * 0.04) * 10) / 10 } : {}),
      },
    })
  }

  // Meals: two weeks from the Vietnamese food catalogue (`npm run seed:foods`)
  const foods = await prisma.food.findMany()
  if (foods.length === 0) throw new Error("The food catalogue is empty: run `npm --prefix backend run seed:foods` first.")
  const food = (pattern) => foods.find((item) => pattern.test(item.name)) ?? foods[0]
  const MENU = {
    breakfast: [7, [[/phở bò/i, 1], [/bánh mì/i, 1], [/xôi/i, 1]]],
    lunch: [12, [[/cơm tấm|cơm sườn/i, 1], [/ức gà/i, 1.5], [/bún chả/i, 1]]],
    snack: [16, [[/sữa chua/i, 1], [/chuối/i, 2], [/whey|sữa/i, 1]]],
    dinner: [19, [[/cá hồi|cá/i, 1], [/thịt bò|bò xào/i, 1], [/đậu phụ|đậu hũ/i, 1]]],
  }
  for (let daysAgo = 13; daysAgo >= 0; daysAgo--) {
    const loggedDate = addDays(today, -daysAgo)
    for (const [type, [hour, options]] of Object.entries(MENU)) {
      if (daysAgo === 0 && type === "dinner") continue // today's dinner is still ahead
      const [pattern, quantity] = options[(daysAgo + type.length) % options.length]
      const item = food(pattern)
      const scale = (value) => (value == null ? null : Math.round(value * quantity * 10) / 10)
      const macros = { calories: scale(item.calories), protein: scale(item.protein), carbs: scale(item.carbs), fat: scale(item.fat) }
      await prisma.meal.create({
        data: {
          userId: trainee.id, type, status: "consumed", name: item.name, loggedDate, recordedAt: atLocalHour(loggedDate, hour), ...macros,
          items: { create: { foodId: item.id, quantity, amountValue: quantity, amountUnit: "serving", amountLabel: item.servingLabel, foodNameSnapshot: item.name, ...macros } },
        },
      })
    }
  }

  // Coach check-ins
  await prisma.coachCheckIn.create({ data: { traineeId: trainee.id, coachId: coach.id, checkInDate: addDays(today, -4), adherenceScore: 9, energyScore: 7, recoveryScore: 8, moodScore: 8, summary: "Tuần 3 hoàn thành đủ 4/4 buổi, squat tăng 2,5 kg.", feedback: "Giữ nhịp này. Tuần tới thêm 1 set Lateral Raise, ngủ đủ 7 giờ.", nextFocus: "Kỹ thuật Romanian Deadlift" } })
  await prisma.coachCheckIn.create({ data: { traineeId: trainee.id, coachId: coach.id, checkInDate: addDays(today, -11), adherenceScore: 8, energyScore: 7, recoveryScore: 7, moodScore: 7, summary: "Bỏ 1 buổi Lower B do bận.", feedback: "Ổn. Ưu tiên giữ đủ protein 150 g/ngày.", nextFocus: "Đủ 4 buổi" } })

  return { programId: program.id }
}

/** Calls the running API as a demo user. */
export function apiClient(baseUrl) {
  return async function api(user, method, path, body) {
    const response = await fetch(`${baseUrl}/api${path}`, {
      body: body && JSON.stringify(body),
      headers: { authorization: `Bearer ${signAccessToken(user)}`, "content-type": "application/json", "x-time-zone": TIME_ZONE },
      method,
    })
    const json = await response.json().catch(() => null)
    if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${JSON.stringify(json)}`)
    return json
  }
}

// Which past sessions each trainee skipped, and how strong they are relative to the plan.
const TRAINEE_LOGS = [
  { user: DEMO_USERS.trainee, strength: 1, skip: (week, name) => week === 1 && name.startsWith("Lower B") },
  { user: DEMO_USERS.ha, strength: 0.55, skip: (week, name) => week === 3 || (week === 2 && /^(Upper B|Lower B)/.test(name)) },
  { user: DEMO_USERS.bao, strength: 0.85, skip: (week, name) => (week === 0 && name.startsWith("Lower B")) || (week === 3 && name.startsWith("Upper B")) },
]

export async function seedThroughApi({ api, prisma, calendar }) {
  const { start, today } = calendar
  const workouts = await prisma.workout.findMany({ orderBy: [{ weekIndex: "asc" }, { scheduledDay: "asc" }], where: { programId: { not: null } } })

  for (const { user, strength, skip } of TRAINEE_LOGS) {
    for (const workout of workouts) {
      const date = addDays(start, workout.weekIndex * 7 + mondayOffset(workout.scheduledDay))
      if (date >= today || skip(workout.weekIndex, workout.name)) continue

      const { workout: plan } = await api(user, "GET", `/workouts/${workout.id}`)
      const exercises = plan.exercises.map((exercise) => {
        const step = /Barbell|Machine/.test(exercise.variation.equipment ?? "") ? 2.5 : 1
        const kg = Math.round((BASE_KG[exercise.exercise.name] * strength * (1 + 0.03 * workout.weekIndex)) / step) * step
        return {
          ...exercise,
          sets: exercise.sets.map((set, index) => ({
            ...set,
            actualReps: Math.max(set.targetRepsMin ?? set.targetReps, set.targetReps - (index === exercise.sets.length - 1 ? 1 : 0) - (workout.weekIndex === 0 ? 1 : 0)),
            completed: true,
            weight: kg || null,
          })),
        }
      })
      const startedAt = atLocalHour(date, 18 + (workout.scheduledDay % 3))
      const completedAt = new Date(startedAt.getTime() + (62 + ((workout.weekIndex * 7 + workout.scheduledDay) % 15)) * 60 * 1000)
      await api(user, "POST", `/workouts/${workout.id}/logs`, {
        clientLogId: crypto.randomUUID(), completedAt: completedAt.toISOString(), exercises,
        plannedDate: isoDate(date), startedAt: startedAt.toISOString(),
      })
    }
  }

  // A week of morning check-ins feeds readiness on the dashboard.
  for (let daysAgo = 6; daysAgo >= 0; daysAgo--) {
    await api(DEMO_USERS.trainee, "PUT", "/progress/recovery-check-in", {
      checkInDate: isoDate(addDays(today, -daysAgo)), fatigue: (daysAgo % 3) + 2, sleepMinutes: 400 + daysAgo * 12, sleepQuality: 4, stress: 15 + daysAgo * 3,
      muscles: [{ muscleSlug: "chest", soreness: 2 }, { muscleSlug: "quadriceps", soreness: 1 }],
    })
  }

  // The coach leaves feedback on the latest session.
  const latest = await prisma.workoutLog.findFirst({ orderBy: { startedAt: "desc" }, where: { userId: DEMO_USERS.trainee.id } })
  await api(DEMO_USERS.coach, "POST", `/coach/workout-logs/${latest.id}/comments`, {
    content: "Overhead Press lên đều, tuần sau thử 47,5 kg. Lateral Raise giữ nhịp chậm 2 giây khi hạ.",
  })

  // Today's workout, opened as a live session in the screenshots.
  const todays = workouts.find((workout) => workout.weekIndex === CURRENT_WEEK && workout.scheduledDay === calendar.todayDay)
  return { todayWorkoutId: todays?.id ?? null }
}
