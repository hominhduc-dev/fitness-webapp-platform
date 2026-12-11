/**
 * The starter templates seeded by `seed-program-templates.ts`, one per level.
 *
 * Written against what the app stores, not against how the plans are usually
 * published:
 * - Effort is RIR, not RPE. `rpe` here is the top of the published range and
 *   becomes `rir = round(10 - rpe)`, so RPE 7–8 trains at RIR 2.
 * - A set is reps only, so time-based work (planks) is swapped for a rep-based
 *   alternative, and "as many reps as possible" becomes a fixed range.
 * - Only week 1 is authored. A program's latest authored week repeats until
 *   the next one, so a single week covers the whole block, and a deload week
 *   written further on takes over just for that week.
 *
 * Exercises are named by aliases, never by id: the library is seeded per
 * environment, so ids differ between dev and production. The seed script
 * resolves each slot against the shared library and reports what it chose.
 */
import type { ProgramDifficulty, TrainingGoal, WorkoutKind } from "@prisma/client"

type ExerciseSlot = {
  /** Stable handle for `--override <key>=<variationId>`. */
  key: string
  /** Most specific first. Compared case- and spacing-insensitively. */
  aliases: string[]
  /** Breaks ties between variations of the matched exercise. */
  equipment?: string
}

type PlannedExercise = {
  slot: ExerciseSlot
  sets: number
  /** Lower bound of the rep range; omit for a fixed target. */
  repsMin?: number
  reps: number
  /** Top of the published RPE range. */
  rpe: number
  restSeconds: number
  /** Last working set taken to failure (RIR 0, tagged), the HIT way. */
  failureLastSet?: boolean
  /** Last working set extended with a drop set (RIR 0, tagged). */
  dropSetLast?: boolean
  notes?: string
}

type TemplateWorkout = {
  name: string
  kind: WorkoutKind
  /** JavaScript weekday: 0 is Sunday, 1 Monday. */
  scheduledDay: number
  durationMinutes: number
  exercises: PlannedExercise[]
}

type ProgramTemplateDefinition = {
  /** Stable handle, used to recognise an already seeded template. */
  key: string
  name: string
  description: string
  difficulty: ProgramDifficulty
  goal: TrainingGoal
  durationWeeks: number
  /** Zero-based week rewritten at reduced volume, if any. */
  deloadWeekIndex?: number
  workouts: TemplateWorkout[]
}

const slot = (key: string, aliases: string[], equipment?: string): ExerciseSlot => ({ aliases, equipment, key })

/** Shared between templates, so one override fixes every plan that uses it. */
const SLOTS = {
  backSquat: slot("back-squat", ["barbell full squat", "barbell back squat", "barbell squat", "back squat", "squat"], "barbell"),
  benchPress: slot("bench-press", ["barbell bench press", "bench press"], "barbell"),
  latPulldown: slot("lat-pulldown", ["cable lat pulldown", "lat pulldown", "cable pulldown", "cable lat pulldown full range of motion"], "cable"),
  seatedOverheadPress: slot("seated-overhead-press", ["barbell seated overhead press", "seated overhead press", "dumbbell seated shoulder press", "seated shoulder press"]),
  barbellCurl: slot("barbell-curl", ["barbell curl", "barbell biceps curl"], "barbell"),
  sitUp: slot("sit-up", ["bent knee sit-up", "sit-up", "sit up", "crunch floor", "crunch"]),
  dumbbellShoulderPress: slot("dumbbell-shoulder-press", ["dumbbell seated shoulder press", "seated dumbbell shoulder press", "dumbbell shoulder press"], "dumbbell"),
  inclineDumbbellPress: slot("incline-dumbbell-press", ["dumbbell incline bench press", "incline dumbbell press", "dumbbell incline press"], "dumbbell"),
  lateralRaise: slot("lateral-raise", ["dumbbell lateral raise", "lateral raise"], "dumbbell"),
  ropePushdown: slot("rope-pushdown", ["cable pushdown (with rope attachment)", "cable rope pushdown", "triceps rope pushdown", "rope pushdown", "cable pushdown"], "cable"),
  chestSupportedRow: slot("chest-supported-row", ["chest supported row", "lever chest supported row", "dumbbell incline row", "lever t bar row", "barbell bent over row"]),
  seatedCableRow: slot("seated-cable-row", ["cable seated row", "seated cable row"], "cable"),
  facePull: slot("face-pull", ["cable face pull", "face pull", "cable rear delt row (with rope)", "lever seated reverse fly", "reverse pec deck"]),
  inclineDumbbellCurl: slot("incline-dumbbell-curl", ["dumbbell incline curl", "incline dumbbell curl"], "dumbbell"),
  romanianDeadlift: slot("romanian-deadlift", ["barbell romanian deadlift", "romanian deadlift"], "barbell"),
  legPress: slot("leg-press", ["sled 45° leg press", "leg press", "lever seated leg press"]),
  seatedLegCurl: slot("seated-leg-curl", ["lever seated leg curl", "seated leg curl", "lever lying leg curl", "lying leg curl", "leg curl"]),
  lyingLegCurl: slot("lying-leg-curl", ["lever lying leg curl", "lying leg curl", "leg curl"]),
  standingCalfRaise: slot("standing-calf-raise", ["lever standing calf raise", "barbell standing calf raise", "standing calf raise", "calf raise"]),
  inclineBarbellPress: slot("incline-barbell-press", ["barbell incline bench press", "incline barbell press", "incline bench press"], "barbell"),
  dumbbellBenchPress: slot("dumbbell-bench-press", ["dumbbell bench press", "flat dumbbell press"], "dumbbell"),
  fly: slot("fly", ["dumbbell fly", "cable standing fly", "cable fly"]),
  concentrationCurl: slot("concentration-curl", ["dumbbell concentration curl", "concentration curl"], "dumbbell"),
  ezBarCurl: slot("ez-bar-curl", ["ez barbell curl", "ez-bar curl", "ez bar curl"]),
  dumbbellPullover: slot("dumbbell-pullover", ["dumbbell pullover", "pullover"], "dumbbell"),
  closeGripPulldown: slot("close-grip-pulldown", ["close grip lat pulldown", "close-grip lat pulldown", "cable close grip front lat pulldown", "cable pulldown", "lat pulldown"], "cable"),
  barbellRow: slot("barbell-row", ["barbell bent over row", "barbell row", "bent over row"], "barbell"),
  rackPull: slot("rack-pull", ["barbell rack pull", "rack pull", "barbell deadlift", "deadlift"], "barbell"),
  rearDeltRaise: slot("rear-delt-raise", ["dumbbell rear lateral raise", "dumbbell rear fly", "rear delt raise", "lever seated reverse fly"]),
  cablePushdown: slot("cable-pushdown", ["cable pushdown", "cable triceps pushdown", "triceps pushdown"], "cable"),
  lyingTricepsExtension: slot("lying-triceps-extension", ["ez barbell lying triceps extension", "barbell lying triceps extension", "lying triceps extension", "skull crusher"]),
  legExtension: slot("leg-extension", ["lever leg extension", "leg extension"]),
  hackSquat: slot("hack-squat", ["sled hack squat", "hack squat", "barbell hack squat"]),
  pecDeck: slot("pec-deck", ["lever pec deck fly", "pec deck fly", "pec deck", "lever seated fly", "cable standing fly", "dumbbell fly"]),
  straightArmPulldown: slot("straight-arm-pulldown", ["cable straight arm pulldown", "straight arm pulldown", "cable straight arm pulldown (with rope)"], "cable"),
  singleArmRow: slot("single-arm-row", ["dumbbell one arm bent over row", "one arm dumbbell row", "single arm dumbbell row", "dumbbell row"], "dumbbell"),
  shrug: slot("shrug", ["dumbbell shrug", "barbell shrug", "shrug"]),
  pullUp: slot("pull-up", ["pull-up", "pull up", "assisted pull-up", "lever assisted pull-up", "chin-up"]),
  militaryPress: slot("military-press", ["barbell standing military press", "barbell military press", "military press", "barbell standing overhead press", "barbell seated overhead press"], "barbell"),
  frontRaise: slot("front-raise", ["dumbbell front raise", "front raise", "cable front raise", "barbell front raise"]),
  hangingLegRaise: slot("hanging-leg-raise", ["hanging leg raise", "hanging knee raise", "lying leg raise", "leg raise"]),
  lunge: slot("lunge", ["dumbbell lunge", "dumbbell walking lunge", "walking lunge", "barbell lunge", "lunge"], "dumbbell"),
  seatedCalfRaise: slot("seated-calf-raise", ["lever seated calf raise", "seated calf raise", "dumbbell seated calf raise"]),
  hammerCurl: slot("hammer-curl", ["dumbbell hammer curl", "hammer curl", "cable hammer curl (with rope)"], "dumbbell"),
} satisfies Record<string, ExerciseSlot>

const HEAVY_COMPOUND_NOTE = "Giữ 1–2 rep dự trữ, không tập tới thất bại ở bài này."

// ── Beginner ────────────────────────────────────────────────────────────────

const fullBodyExercises: PlannedExercise[] = [
  { slot: SLOTS.backSquat, sets: 4, reps: 10, rpe: 8, restSeconds: 120 },
  { slot: SLOTS.benchPress, sets: 3, reps: 10, rpe: 8, restSeconds: 120 },
  { slot: SLOTS.latPulldown, sets: 3, repsMin: 10, reps: 12, rpe: 8, restSeconds: 90, notes: "Làm được 8+ pull-up thì đổi sang pull-up." },
  { slot: SLOTS.seatedOverheadPress, sets: 4, reps: 10, rpe: 8, restSeconds: 90 },
  { slot: SLOTS.barbellCurl, sets: 3, reps: 10, rpe: 8, restSeconds: 90 },
  { slot: SLOTS.sitUp, sets: 3, repsMin: 15, reps: 20, rpe: 8, restSeconds: 60 },
]

const BEGINNER_FULL_BODY: ProgramTemplateDefinition = {
  key: "beginner-full-body-3x",
  name: "Full Body nền tảng",
  description:
    "6 bài compound cơ bản, lặp lại ở cả 3 buổi (T2 – T4 – T6) để học động tác và xây nền sức mạnh. " +
    "Nghỉ 90–120 giây giữa các set. Khi làm đủ số rep ở mọi set, tăng tạ ở buổi sau.",
  difficulty: "beginner",
  durationWeeks: 8,
  goal: "general_fitness",
  workouts: [1, 3, 5].map((scheduledDay, index) => ({
    durationMinutes: 60,
    exercises: fullBodyExercises,
    kind: "full_body",
    name: `Full Body ${index + 1}`,
    scheduledDay,
  })),
}

// ── Intermediate ────────────────────────────────────────────────────────────

const pushExercises: PlannedExercise[] = [
  { slot: SLOTS.benchPress, sets: 3, repsMin: 6, reps: 8, rpe: 8, restSeconds: 180 },
  { slot: SLOTS.dumbbellShoulderPress, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 120 },
  { slot: SLOTS.inclineDumbbellPress, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.lateralRaise, sets: 4, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.ropePushdown, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
]

const pullExercises: PlannedExercise[] = [
  { slot: SLOTS.latPulldown, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 120 },
  { slot: SLOTS.chestSupportedRow, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 120 },
  { slot: SLOTS.seatedCableRow, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.facePull, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.inclineDumbbellCurl, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
]

const legExercises: PlannedExercise[] = [
  { slot: SLOTS.backSquat, sets: 3, repsMin: 6, reps: 8, rpe: 8, restSeconds: 180 },
  { slot: SLOTS.romanianDeadlift, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 150 },
  { slot: SLOTS.legPress, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 120 },
  { slot: SLOTS.seatedLegCurl, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.standingCalfRaise, sets: 4, repsMin: 10, reps: 15, rpe: 9, restSeconds: 60 },
]

const INTERMEDIATE_PPL: ProgramTemplateDefinition = {
  key: "intermediate-push-pull-legs-6x",
  name: "Push / Pull / Legs",
  description:
    "Cân bằng sức mạnh và tăng cơ cho người đã tập đều từ 6 tháng. Push – Pull – Legs lặp 2 lần mỗi tuần (T2 → T7, nghỉ CN). " +
    "Nghỉ 2–3 phút ở bài nặng đầu buổi, 60–90 giây ở bài cô lập. Tuần 6 là tuần deload: bớt set, nhẹ hơn, để cơ thể hồi phục.",
  difficulty: "intermediate",
  deloadWeekIndex: 5,
  durationWeeks: 6,
  goal: "hypertrophy",
  workouts: [
    { durationMinutes: 70, exercises: pushExercises, kind: "push", name: "Push 1", scheduledDay: 1 },
    { durationMinutes: 70, exercises: pullExercises, kind: "pull", name: "Pull 1", scheduledDay: 2 },
    { durationMinutes: 70, exercises: legExercises, kind: "legs", name: "Legs 1", scheduledDay: 3 },
    { durationMinutes: 70, exercises: pushExercises, kind: "push", name: "Push 2", scheduledDay: 4 },
    { durationMinutes: 70, exercises: pullExercises, kind: "pull", name: "Pull 2", scheduledDay: 5 },
    { durationMinutes: 70, exercises: legExercises, kind: "legs", name: "Legs 2", scheduledDay: 6 },
  ],
}

// ── Advanced ────────────────────────────────────────────────────────────────

const chestBicepsExercises: PlannedExercise[] = [
  { slot: SLOTS.inclineBarbellPress, sets: 2, repsMin: 6, reps: 8, rpe: 9, restSeconds: 180, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.dumbbellBenchPress, sets: 2, repsMin: 6, reps: 8, rpe: 9, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.fly, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.concentrationCurl, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.ezBarCurl, sets: 2, repsMin: 6, reps: 8, rpe: 10, restSeconds: 90, failureLastSet: true },
]

const backExercises: PlannedExercise[] = [
  { slot: SLOTS.dumbbellPullover, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.closeGripPulldown, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 120, failureLastSet: true },
  { slot: SLOTS.barbellRow, sets: 2, repsMin: 6, reps: 8, rpe: 9, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.seatedCableRow, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 120, failureLastSet: true },
  { slot: SLOTS.rackPull, sets: 2, repsMin: 6, reps: 8, rpe: 9, restSeconds: 180, notes: HEAVY_COMPOUND_NOTE },
]

const shoulderTricepsExercises: PlannedExercise[] = [
  { slot: SLOTS.dumbbellShoulderPress, sets: 2, repsMin: 6, reps: 8, rpe: 9, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.lateralRaise, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.rearDeltRaise, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.cablePushdown, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.lyingTricepsExtension, sets: 2, repsMin: 6, reps: 8, rpe: 10, restSeconds: 90, failureLastSet: true },
]

const hitLegExercises: PlannedExercise[] = [
  { slot: SLOTS.legExtension, sets: 2, repsMin: 10, reps: 12, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.legPress, sets: 2, repsMin: 10, reps: 12, rpe: 10, restSeconds: 150, failureLastSet: true },
  { slot: SLOTS.hackSquat, sets: 2, repsMin: 8, reps: 10, rpe: 9, restSeconds: 180, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.lyingLegCurl, sets: 2, repsMin: 8, reps: 10, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.standingCalfRaise, sets: 2, repsMin: 10, reps: 12, rpe: 10, restSeconds: 60, failureLastSet: true },
]

const ADVANCED_HIT: ProgramTemplateDefinition = {
  key: "advanced-hit-4x",
  name: "HIT cường độ cao",
  description:
    "Dành cho người đã tập nghiêm túc từ 2 năm. Mỗi bài chỉ 2 set làm việc, set cuối của bài máy/cô lập tập tới thất bại. " +
    "Trước set làm việc, khởi động 2–3 set tăng dần tạ (không ghi vào giáo án). " +
    "Lịch: T2 Ngực & Tay trước – T3 Lưng – T5 Vai & Tay sau – T6 Chân. Tuần 6 là tuần deload. " +
    "Cường độ rất cao: khởi động kỹ 5–10 phút và dừng ngay nếu đau nhói khớp, tê bì hoặc chóng mặt.",
  difficulty: "advanced",
  deloadWeekIndex: 5,
  durationWeeks: 6,
  goal: "hypertrophy",
  workouts: [
    { durationMinutes: 60, exercises: chestBicepsExercises, kind: "push", name: "Ngực & Tay trước", scheduledDay: 1 },
    { durationMinutes: 60, exercises: backExercises, kind: "pull", name: "Lưng", scheduledDay: 2 },
    { durationMinutes: 60, exercises: shoulderTricepsExercises, kind: "push", name: "Vai & Tay sau", scheduledDay: 4 },
    { durationMinutes: 60, exercises: hitLegExercises, kind: "legs", name: "Chân", scheduledDay: 5 },
  ],
}

// ── Influencer styles ───────────────────────────────────────────────────────
// Built from what each athlete has shown publicly (videos, interviews) and how
// the press summarises it. Neither publishes one fixed plan, so these are
// "in the style of", said so in the description, never an official program.

const INFLUENCER_NOTE = "Phỏng theo các buổi tập công khai, không phải giáo án chính thức."

const cbumPushA: PlannedExercise[] = [
  { slot: SLOTS.inclineDumbbellPress, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 150 },
  { slot: SLOTS.benchPress, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.pecDeck, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.dumbbellShoulderPress, sets: 3, repsMin: 8, reps: 10, rpe: 9, restSeconds: 120 },
  { slot: SLOTS.lateralRaise, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.ropePushdown, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
]

const cbumPullA: PlannedExercise[] = [
  { slot: SLOTS.latPulldown, sets: 3, repsMin: 8, reps: 10, rpe: 9, restSeconds: 120 },
  { slot: SLOTS.chestSupportedRow, sets: 3, repsMin: 8, reps: 10, rpe: 9, restSeconds: 120 },
  { slot: SLOTS.seatedCableRow, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.straightArmPulldown, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.facePull, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.barbellCurl, sets: 3, repsMin: 8, reps: 10, rpe: 9, restSeconds: 60 },
]

const cbumLegsA: PlannedExercise[] = [
  { slot: SLOTS.legExtension, sets: 2, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60, notes: "Làm nóng gối trước squat." },
  { slot: SLOTS.hackSquat, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 180, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.legPress, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 150 },
  { slot: SLOTS.seatedLegCurl, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.standingCalfRaise, sets: 4, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
]

const cbumPushB: PlannedExercise[] = [
  { slot: SLOTS.dumbbellShoulderPress, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 150 },
  { slot: SLOTS.inclineBarbellPress, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.lateralRaise, sets: 4, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.fly, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.lyingTricepsExtension, sets: 3, repsMin: 8, reps: 10, rpe: 9, restSeconds: 90 },
]

const cbumPullB: PlannedExercise[] = [
  { slot: SLOTS.barbellRow, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.closeGripPulldown, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 120 },
  { slot: SLOTS.singleArmRow, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.rearDeltRaise, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.inclineDumbbellCurl, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
]

const cbumLegsB: PlannedExercise[] = [
  { slot: SLOTS.lyingLegCurl, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.romanianDeadlift, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.backSquat, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 180, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.legPress, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 120 },
  { slot: SLOTS.standingCalfRaise, sets: 4, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
]

const CBUM_STYLE_PPL: ProgramTemplateDefinition = {
  key: "style-cbum-ppl-6x",
  name: "Kiểu CBum · PPL",
  description:
    `${INFLUENCER_NOTE} Push – Pull – Legs 2 lần/tuần, buổi A và B khác bài để mỗi nhóm cơ được tập 2 lần từ 2 góc. ` +
    "Tăng tạ kiểu double progression: đạt đỉnh khoảng rep ở mọi set thì tăng tạ. Tuần 8 deload.",
  difficulty: "intermediate",
  deloadWeekIndex: 7,
  durationWeeks: 8,
  goal: "hypertrophy",
  workouts: [
    { durationMinutes: 75, exercises: cbumPushA, kind: "push", name: "Push A", scheduledDay: 1 },
    { durationMinutes: 75, exercises: cbumPullA, kind: "pull", name: "Pull A", scheduledDay: 2 },
    { durationMinutes: 75, exercises: cbumLegsA, kind: "legs", name: "Legs A", scheduledDay: 3 },
    { durationMinutes: 75, exercises: cbumPushB, kind: "push", name: "Push B", scheduledDay: 4 },
    { durationMinutes: 75, exercises: cbumPullB, kind: "pull", name: "Pull B", scheduledDay: 5 },
    { durationMinutes: 75, exercises: cbumLegsB, kind: "legs", name: "Legs B", scheduledDay: 6 },
  ],
}

const sulekChestTriceps: PlannedExercise[] = [
  { slot: SLOTS.inclineBarbellPress, sets: 4, repsMin: 8, reps: 12, rpe: 9, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.dumbbellBenchPress, sets: 3, repsMin: 8, reps: 12, rpe: 9, restSeconds: 120 },
  { slot: SLOTS.pecDeck, sets: 3, repsMin: 12, reps: 15, rpe: 10, restSeconds: 90, dropSetLast: true },
  { slot: SLOTS.ropePushdown, sets: 4, repsMin: 10, reps: 12, rpe: 10, restSeconds: 60, failureLastSet: true },
  { slot: SLOTS.lyingTricepsExtension, sets: 3, repsMin: 8, reps: 12, rpe: 10, restSeconds: 90, failureLastSet: true },
]

const sulekBackBiceps: PlannedExercise[] = [
  { slot: SLOTS.latPulldown, sets: 4, repsMin: 8, reps: 12, rpe: 10, restSeconds: 120, failureLastSet: true },
  { slot: SLOTS.barbellRow, sets: 4, repsMin: 8, reps: 12, rpe: 9, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.seatedCableRow, sets: 3, repsMin: 10, reps: 12, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.singleArmRow, sets: 3, repsMin: 10, reps: 12, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.barbellCurl, sets: 4, repsMin: 8, reps: 12, rpe: 10, restSeconds: 60, failureLastSet: true },
  { slot: SLOTS.inclineDumbbellCurl, sets: 3, repsMin: 10, reps: 12, rpe: 10, restSeconds: 60, dropSetLast: true },
]

const sulekLegs: PlannedExercise[] = [
  { slot: SLOTS.legExtension, sets: 4, repsMin: 12, reps: 15, rpe: 10, restSeconds: 60, dropSetLast: true },
  { slot: SLOTS.backSquat, sets: 4, repsMin: 8, reps: 12, rpe: 9, restSeconds: 180, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.legPress, sets: 4, repsMin: 10, reps: 15, rpe: 10, restSeconds: 150, failureLastSet: true },
  { slot: SLOTS.lyingLegCurl, sets: 4, repsMin: 10, reps: 12, rpe: 10, restSeconds: 90, failureLastSet: true },
  { slot: SLOTS.romanianDeadlift, sets: 3, repsMin: 8, reps: 12, rpe: 9, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.standingCalfRaise, sets: 4, repsMin: 12, reps: 15, rpe: 10, restSeconds: 60, failureLastSet: true },
]

const sulekShoulders: PlannedExercise[] = [
  { slot: SLOTS.dumbbellShoulderPress, sets: 4, repsMin: 8, reps: 12, rpe: 9, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.lateralRaise, sets: 5, repsMin: 12, reps: 15, rpe: 10, restSeconds: 60, dropSetLast: true },
  { slot: SLOTS.rearDeltRaise, sets: 4, repsMin: 12, reps: 15, rpe: 10, restSeconds: 60, failureLastSet: true },
  { slot: SLOTS.facePull, sets: 3, repsMin: 12, reps: 15, rpe: 10, restSeconds: 60, failureLastSet: true },
  { slot: SLOTS.shrug, sets: 4, repsMin: 10, reps: 12, rpe: 10, restSeconds: 60, failureLastSet: true },
]

const sulekArms: PlannedExercise[] = [
  { slot: SLOTS.barbellCurl, sets: 4, repsMin: 8, reps: 12, rpe: 10, restSeconds: 60, failureLastSet: true },
  { slot: SLOTS.cablePushdown, sets: 4, repsMin: 10, reps: 12, rpe: 10, restSeconds: 60, failureLastSet: true },
  { slot: SLOTS.concentrationCurl, sets: 3, repsMin: 10, reps: 12, rpe: 10, restSeconds: 60, failureLastSet: true },
  { slot: SLOTS.lyingTricepsExtension, sets: 3, repsMin: 8, reps: 12, rpe: 10, restSeconds: 60, failureLastSet: true },
  { slot: SLOTS.inclineDumbbellCurl, sets: 3, repsMin: 10, reps: 12, rpe: 10, restSeconds: 60, dropSetLast: true },
  { slot: SLOTS.sitUp, sets: 3, repsMin: 15, reps: 20, rpe: 9, restSeconds: 45 },
]

const SULEK_STYLE_BRO_SPLIT: ProgramTemplateDefinition = {
  key: "style-sam-sulek-bro-split-5x",
  name: "Kiểu Sam Sulek · Bro split",
  description:
    `${INFLUENCER_NOTE} Mỗi buổi một nhóm cơ, khối lượng rất cao, set cuối bài máy/cô lập tới thất bại hoặc drop set. ` +
    "Bài tạ đòn nặng vẫn giữ 1 rep dự trữ. Chỉ dành cho người đã quen tập tới thất bại. Tuần 6 deload.",
  difficulty: "advanced",
  deloadWeekIndex: 5,
  durationWeeks: 6,
  goal: "hypertrophy",
  workouts: [
    { durationMinutes: 80, exercises: sulekChestTriceps, kind: "push", name: "Ngực & Tay sau", scheduledDay: 1 },
    { durationMinutes: 80, exercises: sulekBackBiceps, kind: "pull", name: "Lưng & Tay trước", scheduledDay: 2 },
    { durationMinutes: 80, exercises: sulekLegs, kind: "legs", name: "Chân", scheduledDay: 3 },
    { durationMinutes: 70, exercises: sulekShoulders, kind: "push", name: "Vai", scheduledDay: 5 },
    { durationMinutes: 70, exercises: sulekArms, kind: "other", name: "Tay", scheduledDay: 6 },
  ],
}

const deiuChestShoulders: PlannedExercise[] = [
  { slot: SLOTS.inclineBarbellPress, sets: 4, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 120, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.dumbbellBenchPress, sets: 4, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 90 },
  { slot: SLOTS.fly, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.pecDeck, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.lateralRaise, sets: 4, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
]

const deiuBackAbs: PlannedExercise[] = [
  { slot: SLOTS.pullUp, sets: 4, repsMin: 8, reps: 12, rpe: 8.5, restSeconds: 120 },
  { slot: SLOTS.latPulldown, sets: 4, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.barbellRow, sets: 4, repsMin: 8, reps: 10, rpe: 8, restSeconds: 120, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.seatedCableRow, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.hangingLegRaise, sets: 3, repsMin: 12, reps: 15, rpe: 8.5, restSeconds: 60 },
]

const deiuShoulders: PlannedExercise[] = [
  { slot: SLOTS.militaryPress, sets: 4, repsMin: 8, reps: 10, rpe: 8, restSeconds: 120, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.lateralRaise, sets: 4, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.frontRaise, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.rearDeltRaise, sets: 4, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.shrug, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
]

const deiuQuadsCalves: PlannedExercise[] = [
  { slot: SLOTS.legExtension, sets: 3, repsMin: 12, reps: 15, rpe: 8.5, restSeconds: 60, notes: "Làm nóng gối trước squat." },
  { slot: SLOTS.backSquat, sets: 4, repsMin: 10, reps: 12, rpe: 8, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.legPress, sets: 4, repsMin: 12, reps: 15, rpe: 9, restSeconds: 120 },
  { slot: SLOTS.lunge, sets: 3, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 90, notes: "Số rep tính cho mỗi chân." },
  { slot: SLOTS.standingCalfRaise, sets: 4, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
]

const deiuArmsAbs: PlannedExercise[] = [
  { slot: SLOTS.barbellCurl, sets: 4, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.ropePushdown, sets: 4, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.hammerCurl, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.lyingTricepsExtension, sets: 3, repsMin: 10, reps: 12, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.sitUp, sets: 3, repsMin: 15, reps: 20, rpe: 8.5, restSeconds: 45 },
]

const deiuHamstringsCalves: PlannedExercise[] = [
  { slot: SLOTS.lyingLegCurl, sets: 4, repsMin: 10, reps: 12, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.romanianDeadlift, sets: 4, repsMin: 8, reps: 10, rpe: 8, restSeconds: 150, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.seatedLegCurl, sets: 3, repsMin: 12, reps: 15, rpe: 9, restSeconds: 90 },
  { slot: SLOTS.seatedCalfRaise, sets: 4, repsMin: 12, reps: 15, rpe: 9, restSeconds: 60 },
  { slot: SLOTS.hangingLegRaise, sets: 3, repsMin: 12, reps: 15, rpe: 8.5, restSeconds: 60 },
]

const DEIU_STYLE_SPLIT: ProgramTemplateDefinition = {
  key: "style-andrei-deiu-split-6x",
  name: "Kiểu Andrei Deiu · Physique",
  description:
    `${INFLUENCER_NOTE} Chia theo nhóm cơ, vai và chân tập 2 lần/tuần để có dáng vai rộng, eo nhỏ. ` +
    "Khoảng rep 10–15, dừng trước thất bại 1–2 rep. Thứ 5 nghỉ hoặc cardio nhẹ. Tuần 8 deload.",
  difficulty: "intermediate",
  deloadWeekIndex: 7,
  durationWeeks: 8,
  goal: "hypertrophy",
  workouts: [
    { durationMinutes: 70, exercises: deiuChestShoulders, kind: "push", name: "Ngực & Vai", scheduledDay: 1 },
    { durationMinutes: 70, exercises: deiuBackAbs, kind: "pull", name: "Lưng & Bụng", scheduledDay: 2 },
    { durationMinutes: 60, exercises: deiuShoulders, kind: "push", name: "Vai", scheduledDay: 3 },
    { durationMinutes: 70, exercises: deiuQuadsCalves, kind: "legs", name: "Đùi trước & Bắp chân", scheduledDay: 5 },
    { durationMinutes: 60, exercises: deiuArmsAbs, kind: "other", name: "Tay & Bụng", scheduledDay: 6 },
    { durationMinutes: 60, exercises: deiuHamstringsCalves, kind: "legs", name: "Đùi sau & Bắp chân", scheduledDay: 0 },
  ],
}

// Jeff Nippard sells his programs; this one only follows what he teaches for
// free (upper/lower split, effort by RIR, exercises loaded in the stretch).
// The exercise list is our own, not copied from any of his paid plans.
const STRETCH_NOTE = "Hạ chậm, dừng một nhịp ở đoạn cơ giãn dài nhất."

const nippardUpperA: PlannedExercise[] = [
  { slot: SLOTS.benchPress, sets: 3, repsMin: 6, reps: 8, rpe: 7.5, restSeconds: 180, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.latPulldown, sets: 3, repsMin: 8, reps: 10, rpe: 8, restSeconds: 120 },
  { slot: SLOTS.dumbbellShoulderPress, sets: 2, repsMin: 8, reps: 10, rpe: 8, restSeconds: 120 },
  { slot: SLOTS.seatedCableRow, sets: 3, repsMin: 10, reps: 12, rpe: 8, restSeconds: 90 },
  { slot: SLOTS.inclineDumbbellCurl, sets: 2, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 60, notes: STRETCH_NOTE },
  { slot: SLOTS.lyingTricepsExtension, sets: 2, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 60, notes: STRETCH_NOTE },
]

const nippardLowerA: PlannedExercise[] = [
  { slot: SLOTS.backSquat, sets: 3, repsMin: 6, reps: 8, rpe: 7.5, restSeconds: 180, notes: HEAVY_COMPOUND_NOTE },
  { slot: SLOTS.romanianDeadlift, sets: 3, repsMin: 8, reps: 10, rpe: 7.5, restSeconds: 150, notes: `${HEAVY_COMPOUND_NOTE} ${STRETCH_NOTE}` },
  { slot: SLOTS.legExtension, sets: 2, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 60 },
  { slot: SLOTS.seatedLegCurl, sets: 2, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 60 },
  { slot: SLOTS.standingCalfRaise, sets: 3, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 60, notes: STRETCH_NOTE },
]

const nippardUpperB: PlannedExercise[] = [
  { slot: SLOTS.inclineDumbbellPress, sets: 3, repsMin: 8, reps: 10, rpe: 8, restSeconds: 150 },
  { slot: SLOTS.chestSupportedRow, sets: 3, repsMin: 8, reps: 10, rpe: 8, restSeconds: 120 },
  { slot: SLOTS.fly, sets: 2, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 60, notes: STRETCH_NOTE },
  { slot: SLOTS.closeGripPulldown, sets: 2, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 90 },
  { slot: SLOTS.lateralRaise, sets: 3, repsMin: 12, reps: 15, rpe: 8.5, restSeconds: 60 },
  { slot: SLOTS.ropePushdown, sets: 2, repsMin: 10, reps: 12, rpe: 8.5, restSeconds: 60 },
]

const nippardLowerB: PlannedExercise[] = [
  { slot: SLOTS.legPress, sets: 3, repsMin: 10, reps: 12, rpe: 8, restSeconds: 150 },
  { slot: SLOTS.lyingLegCurl, sets: 3, repsMin: 8, reps: 10, rpe: 8.5, restSeconds: 90 },
  { slot: SLOTS.lunge, sets: 2, repsMin: 8, reps: 10, rpe: 8, restSeconds: 90, notes: "Số rep tính cho mỗi chân. Bước dài để giãn cơ mông." },
  { slot: SLOTS.seatedCalfRaise, sets: 3, repsMin: 12, reps: 15, rpe: 8.5, restSeconds: 60 },
  { slot: SLOTS.hangingLegRaise, sets: 2, repsMin: 10, reps: 15, rpe: 8, restSeconds: 60 },
]

const NIPPARD_STYLE_UPPER_LOWER: ProgramTemplateDefinition = {
  key: "style-jeff-nippard-upper-lower-4x",
  name: "Kiểu Jeff Nippard · Upper/Lower",
  description:
    `${INFLUENCER_NOTE} Theo các nguyên tắc anh chia sẻ miễn phí, danh sách bài do app tự chọn. ` +
    "Thân trên/thân dưới 4 buổi, mỗi nhóm cơ 2 lần/tuần, ưu tiên bài giãn cơ sâu. " +
    "Bài nặng chừa 2–3 rep, bài cô lập chừa 1–2 rep. Tuần 8 deload.",
  difficulty: "beginner",
  deloadWeekIndex: 7,
  durationWeeks: 8,
  goal: "hypertrophy",
  workouts: [
    { durationMinutes: 60, exercises: nippardUpperA, kind: "other", name: "Thân trên A", scheduledDay: 1 },
    { durationMinutes: 60, exercises: nippardLowerA, kind: "legs", name: "Thân dưới A", scheduledDay: 2 },
    { durationMinutes: 60, exercises: nippardUpperB, kind: "other", name: "Thân trên B", scheduledDay: 4 },
    { durationMinutes: 60, exercises: nippardLowerB, kind: "legs", name: "Thân dưới B", scheduledDay: 5 },
  ],
}

const PROGRAM_TEMPLATE_CATALOG: ProgramTemplateDefinition[] = [
  BEGINNER_FULL_BODY,
  NIPPARD_STYLE_UPPER_LOWER,
  INTERMEDIATE_PPL,
  CBUM_STYLE_PPL,
  DEIU_STYLE_SPLIT,
  ADVANCED_HIT,
  SULEK_STYLE_BRO_SPLIT,
]

/** Every distinct slot the catalog needs, each once. */
function listCatalogSlots(catalog = PROGRAM_TEMPLATE_CATALOG) {
  const slots = new Map<string, ExerciseSlot>()
  catalog.forEach((template) =>
    template.workouts.forEach((workout) => workout.exercises.forEach((exercise) => slots.set(exercise.slot.key, exercise.slot))),
  )
  return Array.from(slots.values())
}

export { PROGRAM_TEMPLATE_CATALOG, SLOTS, listCatalogSlots }
export type { ExerciseSlot, PlannedExercise, ProgramTemplateDefinition, TemplateWorkout }
