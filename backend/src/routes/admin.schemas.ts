import { z } from "zod"

import { EXERCISE_MEDIA_FILE_RULES } from "../lib/exercise-media"
import { ADMIN_BROADCAST_TARGETS } from "../services/admin/broadcasts"

/**
 * Request schemas for the admin exercise media endpoints. Content type and size
 * are only shape-checked here; the per-kind rules live in the service, which
 * checks them again against the uploaded object itself.
 */

const largestMediaFileBytes = Math.max(...Object.values(EXERCISE_MEDIA_FILE_RULES).map((rule) => rule.maxBytes))
/**
 * What the browser reports after uploading to storage: only the object it wrote
 * to. The service reads the file's real type and size back from storage.
 */
const uploadedStorageMedia = z.object({
  contentType: z.string().trim().min(1).max(100),
  path: z.string().trim().min(1).max(300),
})

const exerciseIdParams = z.object({
  exerciseId: z.uuid("exerciseId không hợp lệ."),
})

const metadataTransferParams = z.object({
  transferId: z.uuid("transferId không hợp lệ."),
})

const exerciseMediaUploadSchema = z.object({
  contentType: z.string().trim().min(1).max(100),
  kind: z.enum(["thumbnail", "animation"]),
  size: z.number().int().positive().max(largestMediaFileBytes),
})

const saveExerciseMediaSchema = z
  .object({
    animationUpload: uploadedStorageMedia.optional(),
    thumbnailUpload: uploadedStorageMedia.optional(),
  })
  .refine((value) => Boolean(value.animationUpload || value.thumbnailUpload), {
    message: "Chọn ít nhất một file media.",
  })

/** A notice to every active trainee and coach. Lengths fit a lock-screen push. */
const adminBroadcastSchema = z.object({
  message: z.string().trim().min(1, "Nhập nội dung thông báo.").max(180, "Nội dung tối đa 180 ký tự."),
  target: z.enum(ADMIN_BROADCAST_TARGETS, "Trang mở khi chạm không hợp lệ.").nullish(),
  title: z.string().trim().min(1, "Nhập tiêu đề thông báo.").max(60, "Tiêu đề tối đa 60 ký tự."),
})

/** An admin's decision on a coach exercise offered to the shared library. */
const reviewExerciseShareSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), note: z.string().trim().max(300).optional() }),
  z.object({ decision: z.literal("reject"), note: z.string().trim().max(300, "Ghi chú tối đa 300 ký tự.").optional() }),
  z.object({
    decision: z.literal("merge"),
    note: z.string().trim().max(300).optional(),
    targetVariationId: z.uuid("Chọn bài tập trong thư viện để gộp vào."),
  }),
], "Quyết định không hợp lệ.")

const transferExerciseMetadataSchema = z
  .object({
    sourceVariationId: z.uuid("sourceVariationId không hợp lệ."),
    targetVariationId: z.uuid("targetVariationId không hợp lệ."),
  })
  .refine((value) => value.sourceVariationId !== value.targetVariationId, {
    message: "Bài nguồn và bài đích phải khác nhau.",
  })

/** The admin queue behind /coach-signup: listing it, and deciding one signup. */
const coachSignupQuery = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(["pending", "approved", "rejected", "all"]).optional(),
})

const coachSignupParams = z.object({
  userId: z.uuid("userId không hợp lệ."),
})

const reviewCoachSignupSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
})

const customFoodQuery = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(["pending", "approved", "rejected", "all"]).optional(),
})

const customFoodParams = z.object({
  foodId: z.uuid("foodId không hợp lệ."),
})

const reviewCustomFoodSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  reviewNote: z.string().trim().max(500).optional(),
})

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải có dạng YYYY-MM-DD.")

/** A window of shown recommendations; the last 28 days by default. */
const recommendationTelemetryQuery = z
  .object({ from: isoDay.optional(), to: isoDay.optional() })
  .refine((value) => !value.from || !value.to || value.from <= value.to, "`from` phải trước `to`.")

const programIdParams = z.object({
  programId: z.string().uuid("Mã chương trình không hợp lệ."),
})

const programTemplateSchema = z.object({
  isTemplate: z.boolean(),
})

export {
  programIdParams,
  programTemplateSchema,
  coachSignupParams,
  coachSignupQuery,
  customFoodParams,
  customFoodQuery,
  exerciseIdParams,
  exerciseMediaUploadSchema,
  metadataTransferParams,
  reviewCoachSignupSchema,
  reviewCustomFoodSchema,
  saveExerciseMediaSchema,
  transferExerciseMetadataSchema,
  adminBroadcastSchema,
  recommendationTelemetryQuery,
  reviewExerciseShareSchema,
}
