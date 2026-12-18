# Bàn giao: báo cáo theo program và mục tiêu dinh dưỡng

- **Ngày:** 18/12/2026
- **Nguồn yêu cầu:** `HANDOFF_yeahbuddy_tracking.md` và `Integrated_Weight_Tracking_Training_Timeline_v3.xlsx` (file riêng của chủ dự án, không nằm trong repo)
- **Plan:** [program-report.md](../../docs/plans/program-report.md) (giai đoạn 1), [nutrition-tracking.md](../../docs/plans/nutrition-tracking.md) (giai đoạn 2)

Từ ngữ: **program** là giáo án coach giao. **Phase** là giai đoạn dinh dưỡng (bulking, cutting, maintenance). Hai thứ này không phụ thuộc nhau.

## Đã xong đến đâu

| Phần | Trạng thái |
|---|---|
| Giai đoạn 1: báo cáo workout log theo program | Xong, PR #333 |
| Giai đoạn 2, bước 1: công thức | Xong |
| Giai đoạn 2, bước 2: bảng dữ liệu và API mục tiêu | Xong |
| Giai đoạn 2, bước 3: mọi màn dùng chung một mục tiêu | Xong |
| Giai đoạn 2, bước 4: nhập liệu hằng ngày trên Meals | Xong |
| Giai đoạn 2, bước 5: màn hình coach | Xong |
| Giai đoạn 2, bước 6: sheet `Nutrition` trong template import | **Chưa làm, là việc kế tiếp** |
| Giai đoạn 2, bước 7: thêm cột dinh dưỡng vào báo cáo program | Chưa làm |

Bước 1 đến 4 nằm trong PR #334. Bước 5 nằm ở nhánh `feat/nutrition-coach-screens`.

Coach đặt mục tiêu ở tab Nutrition của học viên. Học viên chưa được đặt mục tiêu vẫn theo mức kcal trong Profile.

## Giai đoạn 1: báo cáo theo program

- Tab Workout logs của học viên có nút "Theo tuần | Theo program". Excel và Google Sheets có thêm `Program Summary`.
- Số liệu chỉ tính ở `backend/src/domain/program-report.ts`. Màn hình và hai bản xuất chỉ hiển thị, không tự cộng lại.
- Việc xếp buổi tập vào tuần dùng chung `backend/src/services/fitness-data/shared/program-weeks.ts`.
- App chỉ ghi đè tab Google Sheets có ô A1 là `YeahBuddy Program Summary`.

## Giai đoạn 2: dinh dưỡng

### Nơi chứa code

| Việc | File |
|---|---|
| Công thức: mục tiêu theo ngày, tuân thủ, Coach Review | `backend/src/domain/nutrition-tracking.ts` |
| Mục tiêu và cài đặt của coach; mục tiêu đúng ngày cho mọi màn | `backend/src/services/nutrition-targets.service.ts` |
| Loại ngày, số bước, cardio; chốt loại ngày | `backend/src/services/daily-tracking.service.ts` |
| Ngày nào có buổi tập | `backend/src/services/fitness-data/training-days.ts`, `shared/week-schedule.ts` |
| Kiểm tra dữ liệu gửi lên | `backend/src/routes/nutrition.schemas.ts` |
| Bảng tuần và ghi chú của coach | `backend/src/services/nutrition-weeks.service.ts` |
| Thông báo cho học viên khi mục tiêu đổi | `backend/src/services/notifications/nutrition-target-notifications.ts`, `nutrition-target-copy.ts` |
| Màn hình coach | `components/coach/nutrition/`, `lib/queries/coach-nutrition.ts` |
| Gợi ý kcal khi coach đang gõ (bản sao công thức backend) | `lib/fitness/nutrition-plan.ts` |
| Ô kcal ở Profile | `components/settings/daily-calorie-goal-field.tsx` |
| Thẻ nhập liệu trên Meals | `components/meals/day-tracking-card.tsx` |
| Bảng dữ liệu | migration `20261218090000_nutrition_targets` |

### API đã có

- `GET, POST /coach/trainees/:traineeId/nutrition/targets`, `DELETE …/targets/:targetId`
- `GET, PUT /coach/trainees/:traineeId/nutrition/settings`
- `PUT /coach/trainees/:traineeId/nutrition/days/:date`: coach đổi ngày tập/nghỉ
- `GET /coach/trainees/:traineeId/nutrition/weeks?from=&to=`: hai ngày thứ Hai, tối đa 52 tuần
- `PUT …/nutrition/weeks/:weekStart/note`: ghi chú trống là xoá
- `PUT /meals/days/:date`: học viên đổi ngày tập/nghỉ, số bước, cardio. Trường không gửi thì giữ nguyên, `null` là xoá.
- `GET /meals` trả thêm `dayType`, `targetSource`, `tracking`. `GET /meals/week` trả mục tiêu từng ngày.

### Quy tắc phải giữ

1. **Không đọc thẳng `daily…Goal` để so với lượng đã ăn.** Luôn gọi `getNutritionTargetsForDay` hoặc `getNutritionTargetsForRange`.
2. Không sửa dòng mục tiêu đã có hiệu lực từ hôm qua trở về trước. Muốn đổi thì thêm dòng mới.
3. Loại ngày: giá trị đã lưu thắng lịch tập, và giá trị đổi tay không bao giờ bị app ghi đè.
4. Món đã ăn đầu tiên trong ngày sẽ chốt loại ngày (`keepDayType`). Code mới nào ghi món đã ăn cũng phải gọi hàm này. Thực đơn mới lên kế hoạch thì không gọi.
5. Học viên không có coach luôn dùng mục tiêu ở Profile. Học viên mất coach thì gọi `endNutritionTargets`.
6. Nhận xét tuần và ghi chú tuần chỉ coach thấy. Coach mới không thấy ghi chú của coach cũ.
7. Lưu hoặc xoá mục tiêu thì học viên nhận thông báo, trừ khi chỉ lý do thay đổi. Gửi thông báo lỗi không làm hỏng việc lưu.
8. Giữ `targetCalories` ở cấp ngoài của `GET /meals/week` cho bản PWA cũ.

## Việc kế tiếp: bước 6, sheet `Nutrition` trong template import

Chi tiết ở plan. Chỉ làm khi chủ dự án yêu cầu.

## Chưa kiểm tra

- [ ] Xuất cùng một program hai lần vào **bản sao** của một Google Sheet thật, xem số liệu đúng và không sinh tab trùng.
- [ ] Mở báo cáo program bằng dữ liệu học viên thật.
- [ ] Mở Meals bằng tài khoản học viên thật có coach, thử nhập số bước và cardio. Đến nay mới xem giao diện với dữ liệu giả.
- [ ] Mở tab Nutrition bằng tài khoản coach thật: đặt giai đoạn, đổi kcal, xem học viên nhận thông báo. Đến nay mới xem giao diện với dữ liệu giả.

Phần dinh dưỡng đã chạy thử cả luồng trên một Postgres tạm, không đụng tới database thật.

## Lưu ý khi chạy ở máy

- `npm run dev:backend` nối tới database qua SSH tunnel. Không chạy `npm run prisma:migrate` hay ghi dữ liệu thử vào đó. Migration chạy tự động khi deploy từ `main`.
- `npm run typecheck` và `npm run lint` ở gốc có thể báo lỗi từ `outputs/` và `.pr-worktrees/` trên máy chủ dự án. Hai thư mục này không thuộc code; kiểm tra code bằng `npx eslint app components lib backend/src`.
- `backend/src/services/fitness-data/core.ts` bị `grep` coi là file nhị phân, dùng `grep -a`.
