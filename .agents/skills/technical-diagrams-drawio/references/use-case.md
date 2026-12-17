# Quy chuẩn Biểu đồ Use Case (UML Use Case Diagram)

Dùng để xác định **phạm vi hệ thống**, **các tác nhân (Actor)** và **chức năng nghiệp vụ** nhìn từ bên ngoài hệ thống. Tuân thủ phông chữ, bảng màu và khổ khung trong [`visual-style-guide.md`](./visual-style-guide.md).

## 1. Thành phần & Ký hiệu Draw.io

| Thành phần | Quy tắc ngữ nghĩa | Style Draw.io gợi ý |
| --- | --- | --- |
| **System Boundary** | Hình chữ nhật bọc toàn bộ Use Case; tên hệ thống đặt ở mép trên bên trong | `rounded=0;whiteSpace=wrap;html=1;verticalAlign=top;align=center;fontStyle=1;fontFamily=Times New Roman;fontColor=#000000;fillColor=#F8FAFC;strokeColor=#000000;strokeWidth=1.8;container=1;` |
| **Actor** | Đặt **ngoài** System Boundary. Dùng danh từ chỉ vai trò người dùng hoặc dịch vụ/bộ đếm thời gian bên ngoài | `shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fontFamily=Times New Roman;fontColor=#000000;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.8;` |
| **Use Case** | Hình bầu dục; tên là **cụm động từ đơn mục tiêu** (xem mục 2) | `ellipse;whiteSpace=wrap;html=1;fontFamily=Times New Roman;fontColor=#000000;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;` |
| **Association** | Đường thẳng liền **không mũi tên** nối Actor ↔ Use Case (bám sát cực trái/phải của ellipse) | `endArrow=none;html=1;strokeColor=#000000;strokeWidth=1.8;` |
| **`<<include>>`** | Bắt buộc phải thực hiện kèm. Mũi tên nét đứt từ Use Case chính **trỏ tới** Use Case được bao gồm | `endArrow=open;endFill=0;dashed=1;dashPattern=7 4;html=1;fontFamily=Times New Roman;fontColor=#000000;strokeColor=#000000;strokeWidth=1.8;labelBackgroundColor=#FFFFFF;` + nhãn `«include»` |
| **`<<extend>>`** | Tùy chọn / ngoại lệ theo điều kiện. Mũi tên nét đứt từ Use Case mở rộng **trỏ về** Use Case gốc | `endArrow=open;endFill=0;dashed=1;dashPattern=7 4;html=1;fontFamily=Times New Roman;fontColor=#000000;strokeColor=#000000;strokeWidth=1.8;labelBackgroundColor=#FFFFFF;` + nhãn `«extend»` |
| **Generalization** | Kế thừa giữa 2 Actor hoặc 2 Use Case. Mũi tên tam giác rỗng trỏ về cha | `endArrow=block;endFill=0;endSize=14;html=1;fontFamily=Times New Roman;fontColor=#000000;strokeColor=#000000;strokeWidth=2.0;` |

## 2. Quy chuẩn đặt tên, phân biệt quan hệ & đánh mã (chuẩn bảo vệ đồ án)

- **Bài test nhanh 1 câu để phân biệt `«include»` vs `«extend»`:**
  - Hỏi: *"Thiếu B thì A có hoàn thành được mục tiêu không?"* → **Không** ⇒ `A --«include»--> B` (mũi tên đi **ra** khỏi UC chính).
  - Hỏi: *"B chỉ xảy ra khi có điều kiện `[...]` hoặc do người dùng tự chọn thêm?"* → **Đúng** ⇒ `B --«extend»--> A` (mũi tên trỏ **về** UC gốc, luôn ghi kèm `[điều kiện]`).
- **Mỗi Use Case chỉ đại diện cho MỘT mục tiêu đơn lẻ:**
  - Đặt cụm động từ ngắn gọn, tránh nhồi nhiều động từ bằng dấu phẩy hoặc dấu `&` làm sơ đồ biến thành mô tả quy trình (ví dụ: không viết *"Theo dõi, chat, xác nhận & chấm sao"* → viết **`Theo dõi tiến độ sự cố`** và tách **`Đánh giá kết quả xử lý`** hoặc đưa vào sơ đồ chi tiết).
- **Đồng nhất việc đánh mã `UC-xx`:**
  - Hoặc **đánh mã đầy đủ cho tất cả** Use Case xuất hiện trên hình (kể cả các nhánh `«include»` / `«extend»` như `UC-01a`, `UC-03a`, `UC-04a`), hoặc **lược bỏ toàn bộ mã** trên sơ đồ tổng quát (chỉ giữ mã trong bảng đặc tả). Không để tình trạng bên trái có mã còn bên phải khuyết mã.
- **Không đưa thư viện / thành phần nội bộ làm Actor ngoài:**
  - Thư viện chạy ngầm trong backend (như hàng đợi job nội bộ, bộ nhớ đệm nội bộ, worker relay) là phần bên trong hệ thống, **không phải** tác nhân ngoài.
  - Nếu Use Case tự kích hoạt theo thời gian (như kiểm tra quá hạn hoặc gửi nhắc lịch), dùng Actor là **`Bộ đếm thời gian`** (tự nhiên, dễ hiểu; hoặc *Đồng hồ hệ thống / System Timer*), hoặc nối với vai trò cấu hình/giám sát (`Quản trị viên` / `Quản lý`).
- **Tối giản tên tác nhân phụ (Secondary Actor):**
  - Không ghi `«hệ thống»` rườm rà hay chi tiết kỹ thuật trong ngoặc như `(VAPID)`, `(OTP)`, `(JWT)`, `(PWA)` trên sơ đồ Use Case tổng quát; dùng tên nghiệp vụ gọn: `Dịch vụ Email`, `API AI bên ngoài`, `Dịch vụ thông báo đẩy`, `Bộ đếm thời gian`.

## 3. Quy tắc bố trí & tránh lỗi bị trừ điểm

- **Dùng Actor cha kế thừa cho chức năng chung:** Nếu nhiều vai trò cùng thực hiện các Use Case nền (như `Đăng nhập hệ thống`, `Tiếp nhận thông báo`), tạo Actor cha **`Người dùng`** ở trên cùng bên trái và cho các vai trò kế thừa qua một trục chung có tam giác rỗng `──▷`. Cách này loại bỏ hoàn toàn đường nối chéo qua khung hệ thống.
- **Phân tách Actor chính (trái) / Actor phụ (phải):** Mọi vai trò người dùng đặt cột trái; dịch vụ bên ngoài và `Bộ đếm thời gian` đặt cột phải.
- **Đường nối rõ ràng, bám đúng cực ellipse:** Thu gọn vùng bám quanh hình người (`rx≈18`), neo đường nối vào đúng cực trái/phải của ellipse để đường không trượt lên mép cong hay cắt nhau.
- **Không đánh số bước tuần tự trong Use Case Diagram** và **không vẽ ngược chiều `«extend»`**:
  - Đúng: `Báo cáo sự cố` `--«include»-->` `Phân loại sự cố tự động` (luôn gọi kèm).
  - Đúng: `Lưu báo cáo ngoại tuyến` `--«extend»-->` `Báo cáo sự cố` (tùy chọn khi mất mạng, mũi tên trỏ về UC gốc).
- **Tránh quá tải một hình:** Nếu hệ thống có > 12–15 Use Case, vẽ **1 sơ đồ tổng quan** + **các sơ đồ phân rã chi tiết theo phân hệ**.

## 4. Quy chuẩn Sơ đồ Use Case chi tiết (phân rã Use Case cốt lõi)

- **Tiêu chí chọn Use Case để vẽ sơ đồ chi tiết:** Chỉ phân rã các Use Case cốt lõi có `≥ 2` nhánh `«include»`/`«extend»` hoặc nhiều luồng thay thế/ngoại lệ quan trọng; không vẽ sơ đồ chi tiết cho các chức năng CRUD hay đăng nhập đơn giản.
- **Bố cục 2 cột bên trong System Boundary:**
  - **Cột trái:** Use Case gốc (VD: `UC-03 Gửi yêu cầu hỗ trợ`) và các Use Case độc lập do cùng tác nhân kích hoạt trực tiếp (VD: `UC-03.1 Quản lý hàng đợi ngoại tuyến`).
  - **Cột phải:** Toàn bộ các Use Case phân rã qua `«include»` và `«extend»`, đánh mã đồng nhất (`UC-01`, `UC-03.2`…`UC-03.6`). Tác nhân phụ ngoài nối thẳng vào mép phải của cột 2.
- **Bắt buộc ghi điều kiện trên mũi tên `«extend»`:** Đặt điều kiện trong ngoặc vuông `[...]` ngay dưới chữ `«extend»` (VD: `[Có ảnh]`, `[Trùng trong 2 giờ]`, `[Mất mạng]`).
- **Chống đè nhãn trên chùm tia tỏa:** Khi ≥ 3 đường `«include»` / `«extend»` tỏa ra từ 1 Use Case gốc sang cột phải, đẩy hộp nhãn về phía cột 2 (`label_t ≈ 0.33` với mũi tên hướng về gốc; `label_t ≈ 0.68` với mũi tên hướng ra ngoài) để các nhãn xếp thẳng hàng ở khoảng trống đã giãn rộng, không đè nhau gần Use Case gốc.
- **Thông số trục kế thừa & đường nối chuẩn:**
  - Trục kế thừa dọc bên trái nối các vai trò về `Người dùng`: nét liền `2.0 px`, chấm tròn (`r ≈ 3.6`) tại các điểm rẽ nhánh, nhãn `kế thừa`, tam giác rỗng `14 px`.
  - Mọi đường Association và `«include»` / `«extend»` dùng nét `1.8 px`; thu vùng bám quanh Actor người dùng (`rx ≈ 18`) và neo các đường ngang vào đúng cực trái/phải của ellipse (`entryX=0/1;entryY=0.5`).

## 5. Checklist tự kiểm tra Use Case (trước khi xuất ảnh cuối)

1. Không có Actor nào nằm bên trong System Boundary; mọi Actor phụ nằm ở cột phải.
2. Không nối trực tiếp Actor ↔ Actor ngoài quan hệ kế thừa tam giác rỗng.
3. Không có Use Case mồ côi (mọi UC đều nối với ít nhất 1 Actor hoặc liên kết `«include»`/`«extend»`).
4. Không đánh số thứ tự bước (`1.`, `2.`...) trên Use Case Diagram.
5. Mã `UC-xx` nhất quán 100% trên toàn hình; mỗi UC giữ đúng một mục tiêu đơn lẻ.
6. Toàn bộ chữ dùng phông `Times New Roman` màu đen `#000000`, đường nối bám gọn vào cực ellipse và không cắt chữ.
