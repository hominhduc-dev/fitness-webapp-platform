# Plan: Mục tiêu dinh dưỡng và Coach Review (giai đoạn 2)

- **Ngày:** 18/12/2026
- **Trạng thái:** đã duyệt 18/12/2026; đã viết bước 1 (công thức), bước 2 (dữ liệu, API mục tiêu), bước 3 (dùng chung mục tiêu), bước 4 (nhập liệu hằng ngày) và bước 5 (màn hình coach); bước 6 và 7 chưa làm
- **Nguồn:** `HANDOFF_yeahbuddy_tracking.md`, `Integrated_Weight_Tracking_Training_Timeline_v3.xlsx`
- **Làm sau:** giai đoạn 1 ([program-report.md](program-report.md), PR #333) đã merge

## 1. Mục tiêu

1. Coach đặt phase cutting, bulking hoặc maintenance cho học viên, và đổi kcal giữa chừng mà **không làm thay đổi số liệu của các ngày đã qua**.
2. Học viên thấy đúng mục tiêu của từng ngày, khác nhau giữa ngày tập và ngày nghỉ.
3. Coach điền được mục tiêu dinh dưỡng ngay trong template import program.
4. Mỗi tuần coach thấy cân nặng, kcal, mức tuân thủ và một trạng thái gợi ý: thiếu dữ liệu, đúng hướng hay cần xem lại.

### Không làm trong giai đoạn này

- App không tự đổi kcal. Coach luôn là người quyết định.
- Không giới hạn 68 tuần. Bảng tuần tải theo khoảng thời gian.
- Không nhập dữ liệu cũ từ workbook v3 (cân nặng, món ăn từng ngày). Nếu cần chuyển dữ liệu cũ thì làm riêng.
- Không thêm nhắc cân buổi sáng, vì app đã có `weight_reminder`.

## 2. Hiện trạng

| Dữ liệu | Đã có | Còn thiếu |
|---|---|---|
| Cân nặng | `BodyMetricEntry`, nhập tay và từ đồng hồ | |
| Kcal, macro đã ăn | `Meal` có trạng thái `consumed`, cộng theo ngày bằng `getIntakeSummary` | |
| Mục tiêu | `User.dailyCalorieGoal` và ba mục tiêu macro | Ngày hiệu lực, phase, kcal ngày tập/ngày nghỉ |
| Số bước | `HealthDailySummary`, chỉ từ đồng hồ Huawei | Nhập tay |
| Cardio | `HealthWorkout`, chỉ từ đồng hồ | Nhập tay theo ngày |
| Ngày tập/nghỉ | Tính được từ lịch program | Đổi tay và lưu lại |
| Nhận xét của coach | `CoachNote` (riêng tư), `CoachCheckIn` (gửi học viên) | Ghi chú gắn với từng tuần |

### Ba vấn đề thấy khi đọc code

1. **Lịch sử bị viết lại.** Mục tiêu chỉ có một giá trị hiện tại trên `User`. Đổi hôm nay thì các ngày cũ cũng bị so với số mới. Đây đúng là lỗi của workbook mà handoff yêu cầu tránh.
2. **Không sửa được mục tiêu macro.** App luôn dùng mặc định 140 g protein, 280 g carb và 70 g fat, vì không có chỗ nào ghi ba trường này.
3. **Mục tiêu được đọc trực tiếp ở nhiều nơi:** màn Meals, Dashboard, trang học viên của coach, vi chất, AI chat, AI lên thực đơn và AI insight. Nếu chỉ sửa một màn thì các nơi còn lại sẽ lệch.

## 3. Quy tắc

### Mục tiêu theo ngày
- Mục tiêu của một ngày là dòng mới nhất có ngày hiệu lực **bằng hoặc trước** ngày đó. Phase lấy từ dòng bắt đầu phase mới nhất.
- Không sửa hay xoá dòng đã có hiệu lực từ hôm qua trở về trước. Dòng của hôm nay và tương lai thì được thay hoặc xoá.
- Không thêm dòng lùi ngày. Ngoại lệ là dòng đầu tiên của học viên, vì lúc đó chưa có lịch sử.
- **Phase mới bắt đầu vào thứ Hai.** Tuần của app tính từ thứ Hai. Nếu phase bắt đầu Chủ nhật 03/01/2027 như ví dụ trong workbook, riêng ngày đó đã tính là tuần 1 và phase 4 tuần bị hụt gần một tuần. Đổi kcal giữa phase thì chọn ngày nào cũng được.
- Carb được tính ra: `(kcal − 4 × protein − 9 × fat) / 4`, riêng cho ngày tập và ngày nghỉ. Kết quả âm thì không cho lưu.
- Kcal ngày tập và ngày nghỉ đều phải từ 1.200 trở lên, theo `MIN_SAFE_DAILY_CALORIES` đã có.
- Tốc độ thay đổi cân nặng tối đa 2% mỗi tuần, để chặn lỗi gõ 0,5 thành 50%.

### Quan hệ với mục tiêu trong hồ sơ
- Có mục tiêu của coach thì dùng mục tiêu đó. Không có thì dùng `User.dailyCalorieGoal` như hiện nay.
- Không chép số qua lại giữa hai nơi. Khi mục tiêu của coach đang có hiệu lực, ô kcal trong Profile chuyển sang chỉ đọc và ghi rõ "Do coach đặt".
- Ngày dùng mục tiêu hồ sơ **không** được tính vào mức tuân thủ, vì không biết lúc đó mục tiêu là bao nhiêu.
- Coach dừng theo dõi, hoặc học viên không còn coach, thì app thêm dòng `end`. Từ ngày đó học viên quay về mục tiêu hồ sơ, còn lịch sử giữ nguyên.
- Khi học viên mất coach, mục tiêu đã lên lịch từ hôm nay trở đi bị xoá và app thêm dòng `end` của hôm nay. Mọi đường đều dùng chung hàm `endNutritionTargets`: admin gỡ coach, coach bị đổi vai trò, hoặc chính học viên đổi vai trò.
- App không có chức năng xoá tài khoản, nên coach chỉ có thể bị xoá thẳng trong DB và app không biết lúc nào. Vì vậy hàm trên cũng chạy khi học viên chưa có coach kết nối với coach mới, để mục tiêu của coach cũ không chuyển sang coach mới. Ở bước 3, học viên không có coach luôn dùng mục tiêu hồ sơ, kể cả khi chưa có dòng `end`.
- Học viên chuyển thẳng từ coach này sang coach khác thì mục tiêu vẫn chạy tiếp, coach mới tự đổi.
- Không xoá hay kết thúc một phase khi phía sau còn dòng đổi kcal dựa vào nó; phải xoá dòng đó trước.

### Ngày tập và ngày nghỉ
- Mặc định là ngày tập nếu lịch có buổi vào ngày đó, dùng cùng cách tính lịch với Dashboard.
- Học viên hoặc coach có thể đổi tay. Giá trị đổi tay luôn được ưu tiên.
- Khi ngày đó có món ăn đầu tiên được ghi, app lưu lại loại ngày. Nhờ vậy coach sửa program về sau không làm đổi kcal mục tiêu của ngày cũ.
- Chỉ lưu với học viên có coach. Học viên không có coach dùng một mục tiêu cho mọi ngày nên không cần.
- Nút chọn loại ngày chỉ hiện khi ngày đó đang theo mục tiêu của coach. Ô số bước và cardio hiện với mọi học viên có coach, trừ ngày chưa tới.

### Mức tuân thủ
- Đạt khi `|kcal đã ăn − kcal mục tiêu| ≤ kcal mục tiêu × 10%`.
- Chỉ tính ngày có ghi món ăn và có mục tiêu của coach. Hôm nay chưa tính, vì ngày chưa kết thúc.

### Theo tuần

| Chỉ số | Cách tính |
|---|---|
| Cân nặng | Trung bình các ngày có cân, mỗi ngày một giá trị, giống giai đoạn 1 |
| % thay đổi | So với trung bình tuần trước; trống nếu một tuần không có số |
| Xu hướng 2 tuần | Trung bình % thay đổi của tuần này và tuần trước, chỉ khi có đủ cả hai |
| Phase của tuần | Xác định theo Chủ nhật cuối tuần |
| Mục tiêu thay đổi | 0 cho maintenance, âm cho cutting, dương cho bulking |
| Kcal, protein, số bước | Trung bình các ngày có dữ liệu |
| Cardio | Tổng số phút |

### Coach Review

Xét từ trên xuống, dừng ở điều kiện đúng đầu tiên:

| # | Điều kiện | Trạng thái |
|---|---|---|
| 1 | Chưa có phase | Không hiện |
| 2 | Đã quá số tuần của phase | `PHASE_ENDED` |
| 3 | Số lần cân dưới 4 | `NEED_MORE_WEIGH_INS` |
| 4 | Số ngày ghi món ăn dưới 5 | `NEED_MORE_NUTRITION_LOGS` |
| 5 | Không có cân nặng trung bình | `WAIT_FOR_WEIGHT_TREND` |
| 6 | Từ tuần 2 của phase, có xu hướng 2 tuần, lệch mục tiêu không quá `0,15 kg / cân nặng` | `TREND_NEAR_TARGET` |
| 7 | Như trên nhưng lệch nhiều hơn | `REVIEW_TREND_VS_TARGET` |
| 8 | Còn lại | `WAIT_FOR_2_WEEK_TREND` |

- Tuần đang diễn ra chỉ ghi "Đang diễn ra". Nếu không, đầu tuần nào cũng báo thiếu số lần cân.
- Chỉ gợi ý tăng hoặc giảm 200 kcal khi hai tuần liền là `REVIEW_TREND_VS_TARGET` **và** mức tuân thủ tốt. Nếu tuân thủ thấp, app nhắc xử lý việc tuân thủ trước.
- Các ngưỡng 4, 5, 10%, 0,15 kg và 200 kcal là mặc định, coach chỉnh được cho từng học viên. Đổi ngưỡng sẽ tính lại trạng thái của các tuần cũ, nhưng không đổi mục tiêu cũ.

## 4. Thiết kế

### Bảng mới

Cần một migration, chỉ thêm bảng và enum. Mỗi bảng bật RLS và thu hồi quyền `anon`, `authenticated` như migration `20261113090000_integration_settings`.

```prisma
enum NutritionPhase { cutting bulking maintenance }
enum NutritionTargetKind { phase_start adjustment end }
enum DayType { training rest }
enum DayTypeSource { schedule manual }
enum CardioIntensity { low moderate high }

/// Mục tiêu có ngày hiệu lực. Dòng đã qua không bao giờ bị sửa.
model NutritionTarget {
  id                    String              @id @default(uuid()) @db.Uuid
  traineeId             String              @db.Uuid
  effectiveDate         DateTime            @db.Date
  kind                  NutritionTargetKind
  trainingKcal          Int?                // trống khi kind = end
  restKcal              Int?
  proteinG              Int?
  fatG                  Int?
  phase                 NutritionPhase?     // ba trường này chỉ có ở phase_start
  targetWeeklyChangePct Float?              // 0.005 = 0,5%, luôn không âm
  phaseLengthWeeks      Int?
  reason                String?
  createdById           String?             @db.Uuid
  createdAt             DateTime            @default(now())
  @@unique([traineeId, effectiveDate])
}

/// Chỉ lưu thứ chưa có ở bảng khác. Cân nặng và kcal không chép sang đây.
model DailyTrackingEntry {
  id              String           @id @default(uuid()) @db.Uuid
  traineeId       String           @db.Uuid
  date            DateTime         @db.Date
  dayType         DayType?
  dayTypeSource   DayTypeSource?
  steps           Int?
  cardioMinutes   Int?
  cardioIntensity CardioIntensity?
  @@unique([traineeId, date])
}

/// Không có dòng nào thì dùng giá trị mặc định trong code.
model NutritionSettings {
  traineeId              String @id @db.Uuid
  maintenanceKcal        Int?
  minWeighInsPerWeek     Int    @default(4)
  minNutritionLogsPerWeek Int   @default(5)
  calorieTolerancePct    Float  @default(0.1)
  weightTrendToleranceKg Float  @default(0.15)
  calorieStepKcal        Int    @default(200)
  targetSteps            Int    @default(10000)
  targetCardioSessions   Int    @default(2)
  targetCardioMinutes    Int    @default(60)
}

model WeeklyNutritionNote {
  traineeId String   @db.Uuid
  weekStart DateTime @db.Date
  coachId   String?  @db.Uuid
  body      String
  updatedAt DateTime @updatedAt
  @@id([traineeId, weekStart])
}
```

Quan hệ tới `User`: xoá học viên thì xoá theo, xoá coach thì để trống người tạo.

### Khác với handoff

| Handoff | Plan này | Lý do |
|---|---|---|
| Bảng `DailyLog` chứa cả cân nặng và macro | Không chép | Cân nặng và món ăn đã có bảng riêng, chép sang sẽ lệch nhau |
| `weekNumber` tính từ `programStartDate` | Khoá theo ngày thứ Hai | Phase và program là hai thứ độc lập; học viên có thể đổi program giữa phase |
| `isNewPhase` true/false | `kind` có ba giá trị | Cần thêm trường hợp kết thúc |
| Phase bắt đầu ngày bất kỳ | Thứ Hai | Khớp tuần của app |

### Một chỗ xác định mục tiêu

Service `nutrition-targets.service.ts` trả mục tiêu của một ngày hoặc một khoảng ngày, kèm nguồn là `coach` hay `profile`. Mọi nơi đang đọc `daily…Goal` để so sánh hoặc lên thực đơn đều chuyển sang dùng service này. Công thức nằm riêng trong `backend/src/domain/nutrition-tracking.ts`, không gọi DB, và nhận ngày đầu tuần từ ngoài.

### API

| Endpoint | Ai dùng | Việc |
|---|---|---|
| `GET, POST /coach/trainees/:traineeId/nutrition/targets` | Coach | Xem lịch sử, thêm phase hoặc đổi kcal |
| `DELETE /coach/trainees/:traineeId/nutrition/targets/:targetId` | Coach | Xoá dòng của hôm nay hoặc tương lai |
| API tạo và ghi đè program (mở rộng) | Coach | Nhận thêm danh sách mục tiêu dinh dưỡng từ file import |
| `GET, PUT /coach/trainees/:traineeId/nutrition/settings` | Coach | Ngưỡng và kcal duy trì |
| `GET /coach/trainees/:traineeId/nutrition/weeks?from&to` | Coach | Bảng tuần và Coach Review |
| `PUT /coach/trainees/:traineeId/nutrition/weeks/:weekStart/note` | Coach | Ghi chú tuần |
| `PUT /coach/trainees/:traineeId/nutrition/days/:date` | Coach | Đổi ngày tập/nghỉ |
| `PUT /meals/days/:date` | Học viên | Đổi ngày tập/nghỉ, nhập số bước và cardio |
| `GET /meals`, `GET /meals/week` (mở rộng) | Học viên | Thêm loại ngày, nguồn mục tiêu, mục tiêu từng ngày |

Giữ trường `targetCalories` hiện có trong `GET /meals/week`, để bản PWA cũ trên máy học viên không lỗi sau khi backend lên trước.

### Sheet `Nutrition` trong template import

Thêm một sheet vào cả hai template: file từ nút "Tải template mẫu" và file tạo ở mục "Template mới" của Google Sheets. Sheet nằm ngay sau `Week 1`. Các sheet khác giữ nguyên.

| Start Week | Phase | Length (weeks) | Weekly Change (%) | Training kcal | Rest kcal | Protein (g) | Fat (g) | Training Carbs (g) | Rest Carbs (g) | Note |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | maintenance | 4 | 0 | 2500 | 2041 | 190 | 60 | *tự tính* | *tự tính* | |
| 3 | | | | 2600 | 2150 | 190 | 60 | *tự tính* | *tự tính* | Tăng kcal |
| 5 | cutting | 4 | 0.5 | 2300 | 1900 | 200 | 55 | *tự tính* | *tự tính* | |

- Mỗi dòng là một lần đổi mục tiêu. Có **Phase** là bắt đầu phase mới; để trống Phase là chỉ đổi kcal, macro trong phase đang chạy. Dòng đầu tiên phải có Phase.
- **Start Week** là tuần của program, không phải ngày. Nhờ vậy dùng lại template cho học viên khác được, và phase luôn bắt đầu vào thứ Hai.
- **Weekly Change** ghi 0.5 nghĩa là 0,5% mỗi tuần, không ghi dấu âm. Chiều tăng hay giảm do Phase quyết định. Nếu ô định dạng phần trăm thì app vẫn phải đọc ra cùng một số.
- Phase chọn từ danh sách. Hai cột carb là công thức, app không đọc mà tự tính lại.
- Sheet này **không bắt buộc**. Để trống, hoặc dùng template cũ chưa có sheet này, thì import như hiện nay.
- Template thật để trống bảng. Ví dụ trên nằm trong sheet `Instructions`, để không ai vô tình import số mẫu.

**Khi import:**
1. App đọc sheet cùng lúc với `Week 1` và báo lỗi theo từng dòng. Riêng Google Sheets, hiện app chỉ đọc tab được chọn nên phải đọc thêm tab `Nutrition` nếu có.
2. Bước xem lại hiện bảng mục tiêu kèm ngày cụ thể, và ô **"Áp dụng mục tiêu dinh dưỡng"**.
3. Mục tiêu thuộc về học viên, nên phải chọn học viên thì mới áp dụng được. Nếu chưa chọn, app yêu cầu chọn học viên hoặc tắt ô này, không tự bỏ qua.
4. Học viên đã có mục tiêu từ ngày đó trở đi thì bước xem lại ghi rõ dòng nào sẽ bị thay. Ngày đã qua không đổi.
5. Nếu thứ Hai của tuần 1 đã qua và học viên đã có lịch sử, dòng đó chuyển sang thứ Hai kế tiếp và bước xem lại ghi rõ. Học viên chưa có mục tiêu nào thì giữ nguyên ngày.
6. Program và mục tiêu được lưu trong cùng một transaction: lỗi thì không lưu phần nào.

Khi import đè lên một program đã có, ô áp dụng mặc định **tắt**, để việc sửa giáo án không vô tình đổi kcal của học viên. Import từ ảnh không có phần này.

Sau khi import, coach đổi kcal bằng form trong app, không cần import lại file. App không ghi ngược thay đổi đó vào sheet `Nutrition`; mục tiêu trong app mới là bản đúng.

### Giao diện

**Coach, tab Nutrition của học viên:**
1. Thẻ phase hiện tại: loại phase, tuần thứ mấy, kcal ngày tập/nghỉ, macro.
2. Form đặt phase, dùng khi không import từ file hoặc khi cần đổi giữa chừng: nhập kcal duy trì, cân nặng và tốc độ mong muốn, app gợi ý kcal bằng `duy trì ± cân nặng × % × 7.700 / 7`. Coach sửa được trước khi lưu.
3. Bảng tuần kèm trạng thái Coach Review và ghi chú; trên mobile là danh sách thẻ.
4. Lịch sử mục tiêu.

**Học viên, màn Meals:** nút "Ngày tập | Ngày nghỉ", vòng kcal theo mục tiêu đúng ngày, và ô nhập số bước, cardio. Số nhập tay được ưu tiên hơn số từ đồng hồ. Khi coach đổi mục tiêu, học viên nhận một thông báo.

**Báo cáo program của giai đoạn 1:** bảng tuần thêm kcal trung bình, mức tuân thủ và Coach Review. Excel và Google Sheets `Program Summary` có thêm các cột này.

## 5. Các bước làm

Mỗi bước là một PR, merge theo thứ tự.

| Bước | Nội dung | Xong khi |
|---|---|---|
| 1. Công thức | `domain/nutrition-tracking.ts` và test | Mọi ca ở mục 6 pass |
| 2. Dữ liệu và API mục tiêu | Migration, service, route của coach, học viên mất coach thì thêm dòng `end` | Test phân quyền pass; không sửa được dòng đã qua |
| 3. Dùng chung mục tiêu | Chuyển Meals, Dashboard, trang coach, vi chất và AI sang service mới | Học viên không có mục tiêu của coach thấy mọi thứ y như cũ |
| 4. Nhập liệu hằng ngày | Ngày tập/nghỉ, số bước, cardio trên màn Meals | Sửa program không đổi loại ngày đã lưu |
| 5. Màn hình coach | Form phase, bảng tuần, Coach Review, ghi chú, nút đổi ngày tập/nghỉ; thông báo cho học viên khi coach đổi mục tiêu; ô kcal ở Profile chỉ đọc khi đang theo coach | Đã xem thật ở 375px, desktop, sáng và tối |
| 6. Template import | Sheet `Nutrition` trong Excel và Google Sheets, đọc sheet, bước xem lại | Hai nguồn cho cùng kết quả; template cũ vẫn import được |
| 7. Báo cáo program | Thêm cột vào màn hình, Excel và Google Sheets | Ba nơi cho cùng một số |

Form đặt phase mở ở bước 5 và import ở bước 6, đều sau khi bước 3 đã xong. Như vậy không có lúc nào coach đặt mục tiêu mà học viên vẫn thấy số cũ. Bước 3 dễ gây lỗi nhất vì chạm vào nhiều màn đang chạy, nên tách PR riêng và không đổi giao diện trong PR đó.

## 6. Ca kiểm thử

### Số liệu từ handoff

Tuần bắt đầu thứ Bảy 12/12/2026 để so được với workbook. Phase 1: 03/01/2027, maintenance, 4 tuần, 2.500/2.041 kcal, P190 F60. Ngày 20/01 đổi thành 2.600/2.150. Phase 2: 07/02, cutting 0,5%, 8 tuần, 2.300/1.900, P200 F55.

| Ca | Kết quả |
|---|---|
| Ngày nghỉ 03/01, ăn 2.100 | Mục tiêu 2.041, lệch +59, đạt, carb 185,25 g |
| Ngày tập 16/01, ăn 2.450 | Mục tiêu 2.500, lệch −50, đạt, carb 300 g |
| Ngày nghỉ 07/02, ăn 2.100 | Mục tiêu 1.900, lệch +200, không đạt |
| Tuần 4 (02/01 đến 08/01) | Maintenance, tuần 1 của phase, `WAIT_FOR_2_WEEK_TREND` khi đủ dữ liệu; 02/01 không tính tuân thủ |
| Tuần 6 | Mục tiêu cuối tuần là 2.600/2.150 |
| Tuần 8 | Tuần 5 của phase 4 tuần: `PHASE_ENDED` |
| Tuần 9, cân nặng 83,76 kg | Cutting, tuần 1, −0,5%, khoảng −461 kcal/ngày |
| Tuần 10 không có dữ liệu | `NEED_MORE_WEIGH_INS` |

### Ca riêng của app

| Ca | Kết quả |
|---|---|
| Thêm phase mới | Số liệu các ngày và tuần trước không đổi |
| Sửa, xoá hoặc thêm dòng lùi ngày | Bị từ chối, trừ dòng đầu tiên của học viên |
| Phase mới không phải thứ Hai | Bị từ chối |
| Protein và fat vượt quá tổng kcal | Bị từ chối |
| Học viên chưa có mục tiêu của coach | Dùng mục tiêu hồ sơ, không có mức tuân thủ |
| Coach sửa lịch sau khi học viên đã ghi món | Loại ngày đã lưu không đổi |
| Đã đổi tay sang ngày nghỉ | Giữ nguyên dù lịch có buổi tập |
| Template không có sheet `Nutrition`, hoặc sheet để trống | Import program như hiện nay |
| File mẫu ba dòng ở mục 4, tuần 1 là 04/01/2027 | Mục tiêu bắt đầu 04/01, 18/01 và 01/02 |
| Dòng đầu không có Phase, sai tên Phase, trùng Start Week hoặc Start Week vượt số tuần program | Báo đúng số dòng, không lưu gì |
| Cùng nội dung, nhập từ Excel và Google Sheets | Kết quả giống nhau |
| Bật áp dụng nhưng chưa chọn học viên | Không cho lưu, yêu cầu chọn học viên hoặc tắt |
| Import đè program mà không bật áp dụng | Mục tiêu hiện tại của học viên không đổi |
| Lưu mục tiêu bị lỗi | Program cũng không được tạo |
| Món do AI lên thực đơn nhưng chưa ăn | Không tính vào kcal |
| Cân hai lần trong ngày | Tính một giá trị |
| Coach khác mở dữ liệu | Không tìm thấy học viên |
| Học viên mất coach, thử cả ba đường | Quay về mục tiêu hồ sơ, lịch sử còn nguyên |

Trước mỗi PR chạy lint, typecheck và toàn bộ test của cả frontend lẫn backend.

## 7. Rủi ro

| Rủi ro | Cách xử lý |
|---|---|
| Học viên chỉ ghi một bữa, cả ngày bị tính là không đạt | Hiện số bữa đã ghi bên cạnh kết quả; xem câu hỏi 3 ở mục 8 |
| Migration chạy vào DB thật | `npm run prisma:migrate` là `migrate dev` và DB dev đi qua SSH tunnel, nên chỉ chạy trên DB local; DB thật dùng `migrate deploy` khi deploy |
| Sót một nơi vẫn đọc mục tiêu cũ | Ở bước 3, rà mọi chỗ dùng `daily…Goal`, chỉ còn Profile, Admin và service mới |
| Loại hoạt động từ Huawei là chữ tự do, khó biết đâu là cardio | Bản đầu chỉ dùng cardio nhập tay; xem dữ liệu thật rồi mới lấy từ đồng hồ |
| Dùng lại file cho học viên khác, quên đổi kcal | Bước xem lại hiện tên học viên cạnh bảng mục tiêu; coach phải xác nhận trước khi lưu |
| File kết quả gửi vào Drive của học viên dùng chung code tạo template | Không thêm sheet `Nutrition` vào file đó; chỉ thêm vào template của coach |
| Trạng thái bị hiểu là lời khuyên y tế | Chỉ ghi "cần xem lại", không tự đổi số, giữ mức tối thiểu 1.200 kcal |

## 8. Các lựa chọn đã chốt

**Đã chốt:** template import có thêm sheet `Nutrition` (18/12/2026).

Plan được duyệt với các giá trị ở cột "Mặc định".

| # | Câu hỏi | Mặc định | Cần trước |
|---|---|---|---|
| 1 | Ai được tạo mục tiêu? | Chỉ coach; học viên không có coach vẫn dùng mục tiêu hồ sơ | Bước 2 |
| 2 | Phase có bắt buộc bắt đầu thứ Hai không? | Có | Bước 1 |
| 3 | Ngày chỉ ghi một bữa có tính là đã ghi đủ không? | Có, đúng như handoff | Bước 1 |
| 4 | Mức tuân thủ từ bao nhiêu là tốt? Handoff không ghi số. | 80% số ngày | Bước 1 |
| 5 | Học viên có thấy Coach Review và ghi chú tuần không? | Không, chỉ coach; muốn gửi thì dùng check-in | Bước 5 |
