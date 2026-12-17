# Quy chuẩn Biểu đồ Trạng thái (UML State Machine Diagram · Đơn sắc `#000000`)

Kế thừa quy chuẩn thị giác từ `visual-style-guide.md` (**font `Times New Roman`**, **đơn sắc đen `#000000`** trên nền trắng `#FFFFFF`, nền phụ trung tính `#F8FAFC` chỉ dùng cho phần đầu trạng thái phức hoặc hộp chú thích). Dùng để mô tả **vòng đời các trạng thái hợp lệ và điều kiện chuyển trạng thái của một thực thể/đối tượng cụ thể** (VD: `Incident`, `OutboxEvent`, phiên kết nối WebSocket).

---

## 1. Phân biệt với Biểu đồ Hoạt động (Activity Diagram)

| Tiêu chí | Biểu đồ Trạng thái (State Machine) | Biểu đồ Hoạt động (Activity) |
| --- | --- | --- |
| **Chủ thể** | Vòng đời của **1 đối tượng / thực thể** duy nhất | Luồng công việc qua **nhiều vai trò / Swimlane** |
| **Nhãn nút** | **Danh từ / tính từ / phân từ trạng thái** (`NEW`, `ASSIGNED`, `IN_PROGRESS`) — *cấm ghi động từ như `Đang đi sửa chữa`* | **Cụm động từ hành động** (`Quét mã QR`, `Lưu CSDL`) |
| **Nhân tố chuyển tiếp** | Chờ **sự kiện / phương thức (`create()`, `assign()`)** hoặc **bộ đếm thời gian (`after(...)`)** | Tự động chảy ngay khi hành động trước hoàn tất |

---

## 2. Thành phần & Ký hiệu Draw.io đơn sắc `#000000`

| Thành phần | Quy tắc ngữ nghĩa | Style Draw.io (Đơn sắc `#000000`) |
| --- | --- | --- |
| **Initial State** | Chấm tròn đen đặc (`22×22`). Đánh dấu thời điểm đối tượng vừa được khởi tạo | `ellipse;html=1;fillColor=#000000;strokeColor=#000000;` |
| **Final State** | Mắt bò tròn đồng tâm (`28×28`), **kết thúc hoàn toàn vòng đời** (không có mũi tên đi ra) | `ellipse;shape=doubleEllipse;html=1;fillColor=#000000;strokeColor=#000000;` |
| **Simple State** | Chữ nhật bo góc (`rounded=1;arcSize=16`). Tên trạng thái IN HOA đậm; ngăn dưới (nếu có) ghi hành vi nội bộ `entry / ...`, `do / ...`, `exit / ...` | `rounded=1;arcSize=16;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;` |
| **Choice Pseudostate (`◇`)** | Hình thoi (`36×36`) dùng khi **1 sự kiện rẽ sang 2+ trạng thái đích khác nhau** tùy theo `[guard]` (VD: nghiệm thu `reviewResult()` → `[Đạt]` sang `RESOLVED` hoặc `[Chưa đạt]` quay về `IN_PROGRESS`) | `rhombus;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;` |
| **Composite State** | Khung lớn bao nhóm các trạng thái con cùng chia sẻ một chuyển tiếp chung (VD: `Đang chạy SLA`) để tránh lặp dây | `swimlane;rounded=1;arcSize=8;startSize=30;html=1;fillColor=#F8FAFC;strokeColor=#000000;strokeWidth=1.6;fontFamily=Times New Roman;fontColor=#000000;` |
| **Shallow History `(H)`** | Vòng tròn nhỏ ghi chữ **`H`** nằm trong Composite State: khi khôi phục lại trạng thái cha, quay đúng về **trạng thái con gần nhất trước khi thoát** | `ellipse;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontStyle=1;fontColor=#000000;` |
| **Transition** | Mũi tên liền nét vuông góc, đầu mở (`endArrow=open`) nối nguồn → đích | `edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=open;endFill=0;html=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Time Event** | Dùng từ khóa `after(...)` ngay trong nhãn chuyển tiếp khi bộ đếm/SLA kích hoạt theo thời gian (VD: `after(slaDeadline) / escalateAlert()`) | Giống `Transition` |
| **UML Note** | Hộp gấp góc nối nét đứt không mũi tên để tóm tắt các chuyển tiếp phụ hiếm gặp (tránh chằng chịt dây chéo) | `shape=note;whiteSpace=wrap;html=1;size=14;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.4;fontFamily=Times New Roman;fontColor=#000000;` |

---

## 3. Cú pháp nhãn chuyển tiếp chuẩn UML 2.x

```text
sựKiệnKíchHoạt [điềuKiệnBảoVệ] / hànhĐộngThựcThi
```

- **`sựKiệnKíchHoạt` (Trigger):** Bắt buộc có ở mỗi mũi tên chuyển. Ưu tiên dùng **tên phương thức OOAD đồng bộ với Biểu đồ Lớp & Tuần tự** (`create()`, `assign()`, `acceptTask()`, `checkInQR()`, `requestHold()`, `resumeWork()`, `submitWorkReport()`, `confirmResolved()`) hoặc sự kiện thời gian (`after(slaDeadline)`). Tự chuyển tiếp tại chỗ (Self-transition) cũng phải tuân thủ cú pháp này.
- **`[điềuKiệnBảoVệ]` (Guard):** Đặt trong ngoặc vuông bằng ngôn ngữ rõ nghĩa hoặc biểu thức thuộc tính hướng đối tượng sạch (VD: `[staff.canAcceptTask()]`, `[hạn mới > hiện tại]`, `[Đạt]`), **không** viết SQL hay chi tiết hạ tầng thô.
- **`/ hànhĐộngThựcThi` (Effect):** Phương thức hoặc tác động kèm theo (`/ pauseSLA()`, `/ sendNotification()`, `/ escalateAlert()`).
- Mọi nhãn chuyển tiếp đều đặt trong **hộp nền trắng `#FFFFFF`** để đường nối không cắt ngang chữ.

---

## 4. Quy trình 4 bước vẽ chuẩn từ Biểu đồ Lớp

1. **Bước 1 — Lấy đủ danh sách trạng thái từ Biểu đồ Lớp:** Trích xuất toàn bộ giá trị của `«enumeration»` tương ứng (VD: 8 giá trị của `IncidentStatus`: `NEW`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `ON_HOLD`, `AWAITING_CONFIRMATION`, `RESOLVED`, `OVERDUE`).
2. **Bước 2 — Vẽ luồng chính (Happy Path):** Nối liền mạch từ `●` → chuỗi trạng thái chính → `◉` bằng tên sự kiện/phương thức chuẩn (`● → NEW → ASSIGNED → ACCEPTED → IN_PROGRESS → AWAITING_CONFIRMATION → RESOLVED → ◉`).
3. **Bước 3 — Bổ sung nhánh rẽ, ngoại lệ & gom nhóm:**
   - Thêm các nhánh tạm hoãn (`IN_PROGRESS ↔ ON_HOLD`), từ chối nghiệm thu qua **Choice `(◇)`** (`AWAITING_CONFIRMATION → ◇ → RESOLVED | IN_PROGRESS`), và quá hạn (`after(slaDeadline) → OVERDUE`).
   - Gom nhóm các trạng thái dùng chung timeout vào **Composite State**, dùng **History `(H)`** cho luồng khôi phục và **UML Note** cho các chuyển tiếp phụ hiếm gặp.
4. **Bước 4 — Kiểm tra nguyên tắc cấm kỵ:** Tên trong mỗi ô trạng thái **phải là trạng thái (danh từ / tính từ / phân từ)**, tuyệt đối không ghi cụm động từ hoạt động.

---

## 5. Checklist tự kiểm tra 10/10 (Bắt buộc)

1. **Đơn sắc & phông chữ:** 100% chữ, viền, mũi tên `#000000`, nền hộp `#FFFFFF` (hoặc `#F8FAFC`), font `Times New Roman`?
2. **Không có trạng thái mồ côi (Unreachable):** Mọi trạng thái đều đi tới được từ `Initial (●)`?
3. **Không có bẫy kẹt (Deadlock):** Mọi trạng thái chưa phải `Final (◉)` đều có ít nhất 1 đường chuyển ra hợp lệ?
4. **Hành vi nội bộ rõ ràng:** Có phân biệt `entry /`, `do /`, `exit /` (đặc biệt với trạng thái tạm dừng / khôi phục SLA)?
5. **Đủ cú pháp & rẽ nhánh chuẩn:** Mọi mũi tên dùng `sựKiện [guard] / hànhĐộng`; rẽ nhánh 1-ra-2 sau một sự kiện phải đi qua **Choice `(◇)`** có `[guard]` loại trừ nhau?
6. **Khoảng thở nhãn chống đè chữ:** Các trạng thái nối trực tiếp nên cách nhau **≥ 180–240 px** (hoặc xếp Composite State nhiều trạng thái thành **lưới 2 hàng**) để hộp nhãn chuyển tiếp nằm trọn trong khoảng trống, không đè lên viền trạng thái?
7. **Đồng bộ chéo 1-1 với code & sơ đồ khác:** Khớp tuyệt đối 8 trạng thái trong `IncidentStatus` (Biểu đồ Lớp), bảng `TRANSITIONS` (mã nguồn), và `Object Node` (Biểu đồ Hoạt động)?
