# Handoff: Giáo án mẫu cho người mới (Starter program templates)

_Cập nhật: 11/12/2026_

## 1. Tóm tắt

Trainee mới không biết tập gì có thể chọn giáo án soạn sẵn theo trình độ (Người mới / Trung cấp / Nâng cao), bấm **Dùng** để nhận bản sao riêng, hoặc làm quiz 3 câu để được gợi ý.

| Hạng mục | Trạng thái |
|---|---|
| Code | ✅ Đã merge vào `main`: PR [#329](https://github.com/hominhduc-dev/fitness-webapp-platform/pull/329), squash commit `28bc177` |
| CI (lint, typecheck, test, build) | ✅ Xanh |
| Deploy backend lên VPS | ❌ **Lỗi**: GitHub Actions không SSH được vào VPS (`dial tcp ***:22: i/o timeout`). Chưa có bước nào chạy trên VPS: chưa pull code, chưa migrate, chưa seed |
| Dữ liệu giáo án trên DB thật | ⏳ Chưa seed (cần làm sau khi deploy xong) |

## 2. Việc cần làm tiếp (theo thứ tự)

1. **Sửa kết nối SSH tới VPS**, rồi chạy lại workflow *Deploy Backend* (Actions → run `28bc177` → Re-run jobs).
   - Kiểm tra VPS còn chạy, port 22 mở với IP của GitHub Actions (firewall/UFW, nhà cung cấp VPS), fail2ban không chặn, secret `VPS_HOST` đúng IP hiện tại.
   - Lỗi xảy ra ở bước kết nối, không liên quan đến code của PR.
2. **Cấu hình seed** trong `backend/.env` trên VPS (thư mục `/home/<user>/htdocs/backend.hominhduc.me`):
   ```
   PROGRAM_TEMPLATES_AUTHOR_EMAIL=<email tài khoản coach>
   # Tùy chọn:
   # PROGRAM_TEMPLATES_OVERRIDES=<slot>=<variationId>,<slot>=<variationId>
   # PROGRAM_TEMPLATES_ACCEPT_FUZZY=true
   ```
   Chưa có biến này thì bước seed tự bỏ qua, deploy vẫn chạy bình thường.
3. **Dry-run trên VPS** (sau khi image mới đã build) để xem bài tập khớp với thư viện chưa:
   ```bash
   docker compose run --rm backend node dist/scripts/seed-program-templates.js --dry-run
   ```
   - `✗ MISSING` → ghim bằng `PROGRAM_TEMPLATES_OVERRIDES`.
   - `? fuzzy` → kiểm tra bằng mắt; đúng hết thì đặt `PROGRAM_TEMPLATES_ACCEPT_FUZZY=true`, sai thì override.
   - Ổn rồi thì chạy `--apply`, hoặc deploy lại để tự seed.
4. **Dọn bản trùng tên cũ**: nếu DB từng seed 3 giáo án với tên dài (`… · N buổi/tuần`), seed mới sẽ tạo bản tên ngắn. Vào Admin → Programs, tắt cờ template hoặc archive 3 bản cũ.
5. **Kiểm tra trên app**: vào `/workout/templates` bằng tài khoản trainee, thử Chi tiết, Dùng, quiz "Gợi ý cho tôi", và "Đang dùng" sau khi đã nhận giáo án.

## 3. Đã làm gì

### Database
- Migration `backend/prisma/migrations/20261204090000_program_templates/`: thêm `Program.isTemplate` và `Program.templateSourceId` (FK tới Program, `ON DELETE SET NULL`), cùng 2 index.
- Trình độ lấy từ cột `difficulty` có sẵn.

### Backend API
| Endpoint | Vai trò | Ghi chú |
|---|---|---|
| `GET /api/workouts/templates` | trainee | Template đang phát hành, sắp xếp dễ trước, kèm `adoptedProgramId` |
| `POST /api/workouts/templates/:programId/adopt` | trainee | Sao chép sâu thành program riêng; `409` nếu đang có bản sao |
| `PATCH /api/admin/programs/:programId/template` | admin | Bật/tắt cờ template; từ chối program rỗng, đã archive hoặc là bản sao |

Service: `backend/src/services/fitness-data/core.ts` (list/adopt), `backend/src/services/admin/programs.ts` (toggle).

### Nội dung giáo án (seed)
- Catalog có kiểu dữ liệu: `backend/src/scripts/program-templates/catalog.ts`
- Builder (RPE→RIR, set thất bại/drop set, tuần deload): `backend/src/scripts/program-templates/build.ts`
- Script seed: `backend/src/scripts/seed-program-templates.ts` (`npm --prefix backend run seed:program-templates -- --dry-run|--apply`)
- Bước seed lúc deploy: `.github/workflows/deploy-backend.yml`, chạy sau `prisma migrate deploy`; lỗi chỉ cảnh báo, không chặn deploy.

| Trình độ | Giáo án | Buổi/tuần | Tuần |
|---|---|---|---|
| Người mới | Full Body nền tảng | 3 | 8 |
| Người mới | Kiểu Jeff Nippard · Upper/Lower | 4 | 8 (deload tuần 8) |
| Trung cấp | Push / Pull / Legs | 6 | 6 (deload tuần 6) |
| Trung cấp | Kiểu CBum · PPL | 6 | 8 (deload tuần 8) |
| Trung cấp | Kiểu Andrei Deiu · Physique | 6 | 8 (deload tuần 8) |
| Nâng cao | HIT cường độ cao | 4 | 6 (deload tuần 6) |
| Nâng cao | Kiểu Sam Sulek · Bro split | 5 | 6 (deload tuần 6) |

### Frontend
- Trang `/workout/templates`: `app/(shell)/workout/templates/page.tsx` (SSR) và `components/workout/program-templates-browser.tsx`.
  - Thẻ ít chữ: tên, chip (buổi/tuần, tuần, mục tiêu), dải ngày T2→CN, nút **Chi tiết** / **Dùng**.
  - Dialog Chi tiết dùng lại `WorkoutPlanPreview`.
  - Quiz "Gợi ý cho tôi": logic ở `lib/fitness/template-recommendation.ts`, giao diện dùng `SingleChoice` của form AI.
- Data flow: `lib/fitness/api.ts` → `lib/queries/workouts.ts` (`useProgramTemplates`, `useAdoptProgramTemplate`), key `queryKeys.workouts.templates()`.
- Lịch tập trống có lối vào: `components/workout/routines-workout-board.tsx`.
- Admin có nút bật/tắt và bộ lọc template: `components/admin/admin-console.tsx`.
- i18n: `lib/i18n/messages/program-templates.ts`.

## 4. Quyết định và quy ước cần giữ

- **Giáo án influencer** đặt tên dạng "Kiểu <tên>". Mô tả phải có câu *"Phỏng theo các buổi tập công khai, không phải giáo án chính thức."* (có test kiểm tra).
- **Không đưa giáo án trả phí** (ví dụ Jeff Nippard: Fundamentals, Pure Bodybuilding, Min-Max…) vào app, kể cả bản trôi nổi trên mạng. Bản "Kiểu Jeff Nippard" chỉ dựa trên nguyên tắc anh ấy chia sẻ miễn phí; danh sách bài do app tự chọn.
- **Bài tạ đòn nặng** (squat, bench, row, rack pull, incline bench, hack squat, military press) không bao giờ tập tới thất bại (có test kiểm tra).
- **Deload chỉ đặt ở tuần cuối**, vì tuần đã soạn gần nhất sẽ lặp lại cho các tuần sau; đặt deload giữa chừng thì nó lặp mãi.
- **Chỉ soạn tuần 1**, các tuần sau lặp lại tuần 1.
- **Set chỉ tính theo rep** (chưa hỗ trợ set tính thời gian hay cardio), nên cardio chỉ ghi trong mô tả.
- **Seed idempotent theo tên**: đổi tên giáo án trong catalog sẽ tạo bản mới, cần dọn bản cũ.
- **Adopt là bản sao độc lập**: sửa bản sao không ảnh hưởng giáo án gốc. Không dùng `forkedFromProgramId`, vì trường đó dành cho bản cá nhân hóa của coach.

## 5. Thêm một giáo án mẫu mới

1. Khai báo trong `catalog.ts` và thêm vào `PROGRAM_TEMPLATE_CATALOG`. Bài chưa có slot thì thêm slot kèm nhiều tên gọi thay thế.
2. Chạy `npm --prefix backend run test` để test catalog kiểm tra ngày tập, deload, set thất bại và câu ghi chú influencer.
3. Merge vào `main`. Deploy sẽ tự seed; nên chạy `--dry-run` trên VPS để xem các slot mới đã khớp chưa.

## 6. Lưu ý môi trường

- **Session cloud của Claude Code:**
  - Không cài được `xlsx` (cdn.sheetjs.com bị chặn), nên 2 file test (`components/coach/program-template.test.ts`, `trainee-workout-logs-excel.test.ts`) và một số lỗi typecheck chỉ xuất hiện ở đó. Trên CI đều xanh.
  - Không kết nối được DB, nên không chạy seed thật được.
  - Commit có tác giả `Claude` và mô tả PR bị tự chèn "Generated by Claude Code". Khi merge hãy dùng **Squash and merge** và xoá dòng `Co-authored-by` trong hộp xác nhận. Muốn không có dấu vết Claude thì chạy Claude Code trên máy, với `attribution` rỗng trong `~/.claude/settings.json`.
- **`next dev`:**
  - Mở bằng `localhost`, không dùng `127.0.0.1` (bị `allowedDevOrigins` chặn hydrate).
  - `next dev` có thể sửa `next-env.d.ts`; revert trước khi commit.
- **`app/dev/`** chứa các trang design-system, muscle-map, styleguide. Đừng xoá cả thư mục khi dọn trang preview tạm.

## 7. Ý tưởng mở rộng (chưa làm)

- Đổi tên "Push / Pull / Legs" thành "Kiểu Jeff Nippard · PPL" cho đồng bộ. Cần dọn bản tên cũ sau khi seed.
- Chỉnh "Kiểu Jeff Nippard · Upper/Lower" sát các buổi anh ấy công khai miễn phí (ví dụ buổi thân trên được BarBend tổng hợp, giáo án tối giản trên FitnessVolt).
- Giáo án premium: cờ `isPremium`, khóa nút "Dùng", tích hợp thanh toán.
- Hỗ trợ set tính thời gian để đưa cardio vào giáo án.
