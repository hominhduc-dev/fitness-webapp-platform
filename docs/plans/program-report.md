# Plan: Báo cáo workout log theo program

- **Ngày:** 18/12/2026
- **Trạng thái:** đã duyệt; giai đoạn 1 đã có code, còn phải xuất thử vào file Google Sheets thật (xem mục 10)
- **Nguồn:** `HANDOFF_yeahbuddy_tracking.md`, `Integrated_Weight_Tracking_Training_Timeline_v3.xlsx`

## 1. Mục tiêu

Coach chọn một học viên và một program, rồi trả lời được ngay:

1. Học viên tập đủ bao nhiêu buổi và bao nhiêu set so với kế hoạch?
2. Volume, set theo nhóm cơ và cân nặng thay đổi thế nào qua từng tuần?
3. Bài nào đang tiến bộ, bài nào chững lại?

Màn hình, Excel và Google Sheets phải cho cùng một con số.

### Phạm vi

| | Giai đoạn 1 (plan này) | Giai đoạn 2 (mục 8) |
|---|---|---|
| Tập luyện theo program | Có | |
| Cân nặng trung bình theo tuần | Có | |
| Kcal, macro, mức tuân thủ, Coach Review | | Có |
| Migration | Không cần | Cần |

Giai đoạn 1 chỉ làm phía coach. Học viên xem và xuất phần tổng kết này sẽ là việc sau.

### Tên gọi

- **Program:** giáo án coach giao. Đây là thứ bạn gọi là "phase".
- **Phase:** chỉ dùng cho giai đoạn dinh dưỡng (cut/bulk/maintain) ở giai đoạn 2.
- `workoutSnapshot.phase` đã có trong log là giai đoạn bên trong program (ví dụ deload). Không dùng lại trường này cho dinh dưỡng.

## 2. Hiện trạng

| Phần | Đã có | Còn thiếu |
|---|---|---|
| Tab Workout logs | Xem theo tuần (`components/coach/trainee-workout-logs-panel.tsx`) | Chọn program, tổng kết, so sánh tuần |
| API log | Lọc được theo `programId`, `from`, `to` | Endpoint trả số liệu đã tổng hợp |
| Excel theo program | Mỗi tuần một sheet, cân nặng, Sessions, Raw Sets (`components/workout-export-excel.ts`) | Sheet tổng kết |
| Google Sheets | Ghi kết quả vào tab `Week N` của file gắn với program (`backend/src/services/google-program-export.service.ts`) | Tab tổng kết |

### Ba lỗi cần xử lý cùng lúc

Thấy khi đọc code, cần viết test tái hiện trước khi sửa.

1. **Hai cách xác định tuần.** Excel xếp buổi tập theo ngày dự kiến (`plannedDate`). Google Sheets xếp theo `weekIndex` lưu trong log. Nếu coach chỉ soạn tuần 1 rồi để app lặp lại, mọi buổi đều lưu `weekIndex` 0 và bị xếp hết vào tab `Week 1`.
2. **Excel thiếu buổi bỏ lỡ ở tuần lặp.** `buildPlannedSessions` chỉ tạo lịch cho tuần coach đã soạn, trong khi app vẫn lặp tuần cuối cho học viên tập.
3. **Một log cũ làm hỏng cả lần xuất.** Với coach, `groupLogsIntoSessions` báo lỗi nếu có log thiếu tuần/ngày. Luồng của học viên đã biết bỏ qua log này.

## 3. Quy tắc tính

Đây là phần cần duyệt kỹ nhất, vì cả ba nơi hiển thị đều dùng chung.

### Tuần
- **Mốc tuần 1** là thứ Hai của tuần chứa `program.startDate`. Nếu không có thì dùng `assignedAt`; nếu học viên đã bị gỡ khỏi program thì dùng ngày của log đầu tiên.
- **Tuần của một buổi** tính theo `plannedDate`, nếu không có thì theo ngày bắt đầu tập ở múi giờ người dùng. Buổi tập bù vẫn thuộc tuần được giao.
- Buổi trước tuần 1 không tính vào báo cáo. Buổi sau tuần cuối nằm ở dòng riêng "Sau program". Cả hai đều hiện số lượng để không mất dữ liệu âm thầm.
- Workbook bắt đầu từ thứ Bảy. App giữ tuần thứ Hai như lịch tập và các báo cáo hiện có.

### Kế hoạch và thực tế
- **Kế hoạch của tuần** lấy bằng `selectProgramWeekWorkouts`, nên tuần chưa soạn sẽ lặp tuần gần nhất trước đó. Workout gắn ngày cố định được cộng vào đúng tuần của nó.
- **Buổi đã tập** lấy mục tiêu từ snapshot trong log. **Buổi bỏ lỡ** lấy từ program hiện tại, vì app không lưu bản giáo án cũ.
- **Buổi đến hạn** là buổi có ngày dự kiến trước hôm nay. Buổi hôm nay chỉ tính khi đã tập xong. Buổi tương lai không bị tính là bỏ lỡ.
- Chỉ tính log đã hoàn thành (`completedAt` khác null).

### Chỉ số

| Chỉ số | Cách tính |
|---|---|
| Tỷ lệ hoàn thành buổi | buổi đến hạn đã tập / buổi đến hạn; buổi tập thêm đếm riêng |
| Set thực tập | set `completed`, không tính `warmup` |
| Set kế hoạch | set được giao, không tính `warmup` |
| Volume thực tập | `WorkoutLog.totalVolume`, giống các màn hình khác; số này có tính set `warmup` |
| Volume kế hoạch | cộng từng set: trung bình khoảng rep × tạ, có tính `warmup` để so được với thực tập; thiếu tạ thì bằng 0 |
| % thay đổi volume | so với tuần trước; trống nếu một trong hai tuần không có volume |
| Set theo nhóm cơ | set thực tập và set kế hoạch, theo `muscleGroup` |
| Cân nặng tuần | trung bình các lần cân, mỗi ngày tính một giá trị; không lấy số cuối |
| Cân nặng đầu và cuối | trung bình của tuần đầu tiên và tuần cuối cùng có cân |
| Bài tiến bộ/chững lại | dùng `buildLiftHistories` và `classifyLift` đã có, với mốc thời gian là ngày cuối của program hoặc hôm nay |

Tuần đang diễn ra được gắn nhãn "Đang diễn ra", để volume thấp giữa tuần không bị đọc nhầm là tụt.

## 4. Thiết kế

```
Prisma → program-report.service → GET /coach/.../program-reports/:programId
              │                          ├→ màn hình
              │                          └→ Excel: sheet Program Summary
              └→ google-program-export.service → tab Program Summary
```

Số liệu chỉ được tính ở backend. Excel và màn hình dùng kết quả API, không tự cộng lại.

### API

| Endpoint | Trả về |
|---|---|
| `GET /coach/trainees/:traineeId/program-reports` | Danh sách program của coach mà học viên đang được giao hoặc đã có log, gồm cả program đã lưu trữ |
| `GET /coach/trainees/:traineeId/program-reports/:programId` | Báo cáo đầy đủ |

Cả hai dùng `validated()`, trả `{ data, error, meta }`, và kiểm tra coach sở hữu cả học viên lẫn program.

```ts
type ProgramReport = {
  program: { id: string; name: string; goal: string | null; durationWeeks: number; archived: boolean }
  range: { from: string; to: string }
  totals: {
    sessions: { due: number; completed: number; extra: number }
    sets: { planned: number; completed: number }
    volumeKg: { planned: number; completed: number }
    weightKg: { first: number | null; last: number | null }
  }
  weeks: Array<{
    weekNumber: number
    weekStart: string
    status: "done" | "current" | "upcoming" | "after_program"
    sessions: { due: number; completed: number; extra: number }
    sets: { planned: number; completed: number }
    volumeKg: { planned: number; completed: number; changePct: number | null }
    averageWeightKg: number | null
    muscleGroups: Array<{ name: string; plannedSets: number; completedSets: number }>
  }>
  lifts: Array<{ name: string; status: "progressing" | "stalled" | "insufficient_data" }>
  excluded: { beforeProgram: number; unfinished: number }
}
```

### Giao diện

Trong tab Workout logs, thêm nút chuyển **Theo tuần | Theo program**. Chế độ "Theo tuần" giữ nguyên như hiện tại.

1. Ô chọn program, mặc định là program đang tập.
2. Bốn thẻ: buổi, set, volume, cân nặng.
3. Biểu đồ volume theo tuần, kế hoạch cạnh thực tập.
4. Bảng từng tuần; trên mobile chuyển thành danh sách thẻ. Bấm một tuần sẽ chuyển sang "Theo tuần" đúng tuần đó.
5. Set theo nhóm cơ, và danh sách bài tiến bộ/chững lại.
6. Nút xuất Excel và Google Sheets.

Cần đủ trạng thái đang tải, lỗi, chưa có program và program chưa có log. Chữ hiển thị có cả tiếng Việt và tiếng Anh.

### File xuất

| | Excel | Google Sheets |
|---|---|---|
| Program Summary | Sheet đầu tiên | Tab mới trong file đã gắn với program |
| Số sheet, program 8 tuần | 12 (số tuần + 4) | Tối đa 13 với file mẫu của app (số tuần + 5) |
| Ghi lại lần sau | File mới | Ghi đè tab Program Summary |

- Nếu file Sheets đã có tab "Program Summary" do coach tự tạo, app không được ghi đè. Tab của app có dấu nhận biết; trùng tên thì tạo tab tên khác.
- Tab tổng kết được ghi sau các tab tuần. Nếu bước này lỗi, kết quả từng tuần vẫn còn và app báo rõ phần chưa ghi được.
- Program chưa gắn Google Sheets vẫn đi qua luồng n8n hiện có, không có tab tổng kết.

## 5. Các bước làm

Mỗi bước là một PR nhỏ, merge theo thứ tự.

### Bước 1: Phần tính toán
- Thêm `backend/src/domain/program-report.ts`: hàm thuần, không gọi DB, nhận `now` từ ngoài.
- Thêm `backend/src/domain/program-report.test.ts`.
- **Xong khi:** các ca ở mục 6 đều pass.

### Bước 2: API
- Thêm `backend/src/services/program-report.service.ts`, chỉ select các trường cần dùng.
- Thêm hai route trong `backend/src/routes/coach.route.ts` và schema trong `coach.schemas.ts`.
- Thêm type, hàm trong `lib/fitness/api.ts`, key trong `lib/queries/keys.ts` và hook trong `lib/queries/coach.ts`.
- **Xong khi:** có test cho coach khác, học viên của coach khác và program không tồn tại.

### Bước 3: Màn hình
- Đọc `.agents/skills/frontend-system/references/frontend.md` trước khi sửa.
- Thêm `components/coach/program-report-panel.tsx`; nối vào `trainee-workout-logs-panel.tsx`.
- Thêm chữ trong `lib/i18n/messages/coach.ts`.
- **Xong khi:** đã xem thật trên mobile 375px, desktop, sáng và tối; "Theo tuần" không đổi.

### Bước 4: Excel
- Thêm sheet Program Summary trong `components/workout-export-excel.ts`, lấy dữ liệu từ API.
- Sửa `buildPlannedSessions` để lặp tuần như app (lỗi 2).
- Cho xuất từ màn hình báo cáo, kể cả khi học viên đã bị gỡ khỏi program.
- **Xong khi:** tổng trong Excel khớp màn hình; program chỉ soạn tuần 1 vẫn hiện buổi bỏ lỡ ở tuần sau.

### Bước 5: Google Sheets
- Thêm tab Program Summary trong `google-program-export.service.ts`.
- Dùng chung quy tắc tuần ở mục 3 (lỗi 1), bỏ qua và đếm log không xếp được (lỗi 3).
- **Xong khi:** test pass và đã xuất thử vào một file Sheets thử nghiệm, hai lần liên tiếp không tạo tab trùng.

Bước 5 rủi ro nhất vì ghi vào file thật của coach, và `groupLogsIntoSessions` được dùng chung với luồng xuất của học viên. Vì vậy nó nằm cuối và tách PR riêng. Bước 1 đến 4 vẫn dùng được nếu bước này chậm lại.

## 6. Ca kiểm thử

| Ca | Kết quả mong đợi |
|---|---|
| Ngày 1: 3 set, 8-12 rep, 30 kg. Ngày 3: 2 set, 12 rep, 20 kg | Kế hoạch tuần: 2 buổi, 5 set, 1.380 kg (khớp handoff) |
| Program 4 tuần, chỉ soạn tuần 1 | Cả 4 tuần có cùng kế hoạch |
| Buổi thứ Sáu tuần 1, tập bù thứ Hai tuần 2 | Tính cho tuần 1 |
| Hôm nay là thứ Tư tuần 2 | Buổi thứ Sáu tuần 2 không bị tính là bỏ lỡ |
| Học viên đổi bài giữa buổi | Set thực tập tính theo nhóm cơ của bài đã đổi |
| Coach sửa program sau tuần 2 | Mục tiêu của buổi đã tập ở tuần 1 và 2 không đổi |
| Có set `warmup` | Không tính vào số set, nhưng có trong volume, ở cả kế hoạch lẫn thực tập |
| Tuần không cân lần nào | Cân nặng để trống, không phải 0 |
| Tuần trước có volume 0 | % thay đổi để trống, không lỗi chia cho 0 |
| Program đã lưu trữ hoặc học viên đã bị gỡ | Vẫn xem được báo cáo |
| Buổi tối Chủ nhật giờ Việt Nam | Không bị nhảy sang tuần khác do lệch UTC |

Trước mỗi PR chạy `npm run lint`, `npm run typecheck`, `npm test`, `npm --prefix backend run typecheck` và `npm --prefix backend run test`.

## 7. Rủi ro

| Rủi ro | Cách xử lý |
|---|---|
| File Sheets cũ đã dồn buổi vào `Week 1` | Chỉ áp dụng quy tắc mới cho lần xuất sau; kiểm tra dữ liệu cũ trước khi quyết định có dọn hay không |
| Kế hoạch của buổi bỏ lỡ đổi khi coach sửa program | Ghi chú ngay trên báo cáo; lưu phiên bản giáo án là việc riêng |
| Log cũ không có `programId` | Giữ quy tắc của luồng xuất hiện tại: tính vào nếu nằm trong thời gian program |
| Program dài, nhiều log | Select gọn, không tải ảnh, bình luận hay cây program đầy đủ |

## 8. Giai đoạn 2: dinh dưỡng

Làm sau khi giai đoạn 1 chạy ổn, và cần plan riêng.

- **Thêm bảng:** `NutritionTarget` (theo ngày hiệu lực, chỉ thêm, không sửa dòng cũ), `TrackingSettings`, `WeeklyReview`, và chỗ lưu việc đổi ngày tập/nghỉ thủ công.
- **Không thêm bảng `DailyLog`.** Cân nặng lấy từ `BodyMetricEntry`, kcal/macro từ `Meal` đã ăn, số bước từ `HealthDailySummary`. Cần bổ sung cách nhập tay số bước và cardio cho người không có đồng hồ.
- **Một nguồn mục tiêu.** `User.dailyCalorieGoal` và các mục tiêu macro đang được app dùng, nên phải quyết định chúng đồng bộ với `NutritionTarget` thế nào.
- **Công thức** nhận ngày bắt đầu tuần từ ngoài, để vẫn chạy đúng các ca ở mục 7 của handoff dù workbook bắt đầu từ thứ Bảy.
- **Màn hình:** thêm cột kcal, mức tuân thủ và Coach Review vào bảng tuần của báo cáo này.

## 9. Cần bạn chốt

Nếu không có ý kiến khác, tôi làm theo cột "Mặc định".

| Câu hỏi | Mặc định | Cần chốt trước |
|---|---|---|
| Tuần tính từ thứ Hai hay theo ngày bắt đầu program? | Thứ Hai | Bước 1 |
| Có giữ sheet `Sessions` trong Excel không? | Giữ | Bước 4 |
| Học viên có được xem báo cáo này không? | Chưa, coach trước | Sau bước 5 |
| Ai được tạo mục tiêu dinh dưỡng? | Chỉ coach | Giai đoạn 2 |
| Có giới hạn 68 tuần không? | Không | Giai đoạn 2 |

## 10. Khác biệt so với plan khi làm

- **API có thêm trường:** `program.assigned`, `sessions.planned` (tổng buổi của tuần/program, kể cả chưa đến hạn) và `totals.muscleGroups`. Set và volume kế hoạch chỉ tính các buổi đã đến hạn.
- **Log mới lưu thêm `targetWeight`** cho từng set được giao trong `exerciseSnapshot`, để volume kế hoạch không đổi khi coach sửa tạ. Không cần migration. Log cũ không có trường này thì lấy tạ trong program hiện tại.
- **Các buổi sau program** gộp thành một dòng trong báo cáo. Trên Google Sheets chúng vẫn vào tab của tuần tương ứng.
- **Mốc tuần dùng chung** nằm ở `backend/src/services/fitness-data/shared/program-weeks.ts`, cho báo cáo và cả hai luồng xuất Google Sheets.
- **Tab Google Sheets của app** được nhận biết bằng chữ `YeahBuddy Program Summary` ở ô A1. Tab cùng tên không có chữ này được giữ nguyên, báo cáo ghi sang `Program Summary (YeahBuddy)`.
- **Chữ giao diện** nằm ở `lib/i18n/messages/program-report.ts`, không phải `coach.ts`.

Giới hạn đã biết:

- Set được giao mà học viên xoá khỏi buổi tập không còn trong snapshot, nên số set kế hoạch của buổi đó có thể thấp hơn thực tế.
- Buổi đã bị dồn vào `Week 1` trong file Google Sheets xuất trước đây không được tự dọn.
- Sheet tuần trong Excel chỉ gồm các tuần của program; buổi tập sau program chỉ có trong Program Summary.
