import { CoachRequestStatus } from "@prisma/client"
import { z } from "zod"

/** A coach request or invitation named in the URL. */
export const coachRequestParamsSchema = z.object({
  requestId: z.uuid("requestId không hợp lệ."),
})

/** Accepting or declining: a pending request cannot be answered with "pending". */
export const coachRequestAnswerSchema = z.object({
  status: z.enum([CoachRequestStatus.approved, CoachRequestStatus.rejected], "Trạng thái trả lời không hợp lệ."),
})

/** A trainee's notes, and one note among them, named in the URL. */
export const coachNoteTraineeParamsSchema = z.object({
  traineeId: z.uuid("traineeId không hợp lệ."),
})
export const coachNoteParamsSchema = coachNoteTraineeParamsSchema.extend({
  noteId: z.uuid("noteId không hợp lệ."),
})

export const coachNoteBodySchema = z.object({
  body: z.string().trim().min(1, "Ghi chú không được để trống.").max(2000, "Ghi chú tối đa 2000 ký tự."),
})

/** One program's report for one trainee, both named in the URL. */
export const coachProgramReportParamsSchema = coachNoteTraineeParamsSchema.extend({
  programId: z.uuid("programId không hợp lệ."),
})

/** A coach's own exercise named in the URL. */
export const coachExerciseParamsSchema = z.object({
  exerciseId: z.uuid("exerciseId không hợp lệ."),
})

/** The AI trainee report covers the last 7, 14 or 28 days. */
const insightDays = z.coerce
  .number()
  .refine((value) => value === 7 || value === 14 || value === 28, "Khoảng phân tích chỉ có thể là 7, 14 hoặc 28 ngày.")
  .transform((value) => value as 7 | 14 | 28)

export const coachTraineeInsightQuerySchema = z.object({
  days: insightDays.default(14),
  locale: z.enum(["vi", "en"]).optional(),
})

export const coachTraineeInsightBodySchema = z.object({
  days: insightDays.default(14),
  locale: z.enum(["vi", "en"]).optional(),
})

/** A coach alert, named by what its dedupe key holds: the trainee, the kind and the week it was raised for. */
export const coachTraineeAlertParamsSchema = coachNoteTraineeParamsSchema.extend({
  kind: z.enum(["low_readiness", "missed_workouts", "plateau"], "Loại cảnh báo không hợp lệ."),
})
export const coachTraineeAlertQuerySchema = z.object({
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tuần phải có dạng YYYY-MM-DD."),
})

/** ~1.1 MB of image per photo once decoded, so three fit under the 5 MB body limit; the client downsizes before sending. */
const MAX_IMAGE_BASE64_LENGTH = 1_500_000

/** Photos or screenshots of a program for the AI to read into an import draft. */
export const programImageImportSchema = z.object({
  images: z
    .array(
      z.object({
        data: z
          .string()
          .min(100, "Ảnh không hợp lệ.")
          .max(MAX_IMAGE_BASE64_LENGTH, "Ảnh quá lớn, hãy chọn ảnh nhỏ hơn.")
          .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Ảnh không hợp lệ."),
        mediaType: z.enum(["image/jpeg", "image/png", "image/webp"], "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP."),
      }),
    )
    .min(1, "Hãy chọn ít nhất một ảnh.")
    .max(3, "Tối đa 3 ảnh mỗi lần."),
  locale: z.enum(["vi", "en"]).optional(),
})
