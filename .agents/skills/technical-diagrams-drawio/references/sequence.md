# Quy chuẩn Biểu đồ Tuần tự (UML Sequence Diagram)

Dùng để biểu diễn **trình tự tương tác theo trục thời gian** (từ trên xuống dưới) giữa các đối tượng tham gia một kịch bản Use Case. Tuân thủ phông chữ (`Times New Roman`), bảng màu và khổ khung trong [`visual-style-guide.md`](./visual-style-guide.md).

## 1. Nguyên tắc tách Sơ đồ Nguyên tử (đọc rõ trên A4)

- **Giới hạn mật độ mỗi hình:** tối ưu **4–6 lifeline** (tối đa 7 cho trang A4 ngang `~1440–1520 × 920–1120 px`) và **8–14 thông điệp chính** mỗi sơ đồ.
- **Tách kịch bản khi quá dài:** Nếu một phân hệ có nhiều kịch bản độc lập (VD: Đăng nhập riêng, Đăng ký OTP riêng; hoặc luồng trực tuyến riêng, đồng bộ ngoại tuyến riêng), tách thành nhiều sơ đồ nguyên tử hoặc trích nhánh bằng khung **`ref`**.
- **Thứ tự lifeline cố định từ trái sang phải (mô hình 3 lớp BCE):**
  `Actor → Boundary (UI/Form) → Control (Client Queue / Controller / Interceptor / Service / Worker) → Entity (DB / Redis / Storage / API ngoài)`
  Giữ luồng gọi xuôi tự nhiên, tránh mũi tên cắt chéo ngược.

## 2. Ký hiệu chuẩn UML 2.x + Đầu Lifeline BCE

Ưu tiên dùng **đầu lifeline BCE** (khớp 1-1 với Biểu đồ Cộng tác BCE); nếu dự án dùng chuẩn hộp chữ nhật UML thì ghi `<u>:TênLớp</u>`.

- **Gạch chân bắt buộc tên thể hiện đối tượng (Object Instance):** Theo chuẩn UML 2.x, mọi nhãn đối tượng (`Boundary`, `Control`, `Entity` như `<u>:LoginForm</u>`, `<u>:AuthService</u>`, `<u>:users (PostgreSQL)</u>`) **bắt buộc phải gạch chân** (`<u>...</u>` trong Draw.io HTML; `text-decoration="underline"` trong SVG). **Không** gạch chân tên `Actor` (`Người dùng`, `Sinh viên`).
- **Khóa tỉ lệ đầu Lifeline BCE trong Draw.io:**
  - Nhiều bộ sinh đặt chiều rộng ô lifeline mặc định `100 px`, làm Draw.io kéo dẹt ngang biểu tượng `umlActor`/`umlBoundary`/`umlControl`/`umlEntity`.
  - Cần giữ đúng tỉ lệ chuẩn: `umlActor: 22×40`, `umlBoundary: 50×40`, `umlControl: 40×40`, `umlEntity: 40×40`, khoảng cách tâm giữa 2 lifeline liên tiếp `≥ 200–240 px`, đặt nhãn `:TênĐốiTượng` bên dưới biểu tượng (`verticalAlign=top;spacingTop=44;whiteSpace=nowrap;labelBackgroundColor=#FFFFFF;`).
- **Thanh kích hoạt (Activation Bar):** Hình chữ nhật rộng `10 px`, nền `#FFFFFF`, viền `#000000` (`1.2 px`), **chỉ trải đúng khoảng thời gian đối tượng đang xử lý** (self-call lồng thanh con lệch phải `+5 px`), không kéo dài suốt từ đỉnh tới đáy.

| Thành phần | Quy ước ngữ nghĩa | Style Draw.io gợi ý |
| --- | --- | --- |
| **Lifeline BCE** | Trục thẳng nét đứt `#333333` từ đầu lifeline xuống đáy | `shape=umlLifeline;perimeter=lifelinePerimeter;participant=umlActor\|umlBoundary\|umlControl\|umlEntity;fontFamily=Times New Roman;fontColor=#000000;` (hoặc đầu BCE riêng + cạnh nét đứt `endArrow=none;dashed=1;strokeColor=#333333;`) |
| **Activation Bar** | Thanh kích hoạt trên thân lifeline (`width=10`) | `rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.2;` |
| **Synchronous Call** | Lời gọi đồng bộ — nét liền + đầu tam giác **đặc** | `html=1;verticalAlign=bottom;endArrow=block;endFill=1;rounded=0;strokeColor=#000000;strokeWidth=1.6;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Asynchronous Call** | Gửi sự kiện / job hàng đợi / realtime — nét liền + đầu **mở** | `html=1;verticalAlign=bottom;endArrow=open;endFill=0;rounded=0;strokeColor=#000000;strokeWidth=1.6;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Return Message** | Trả kết quả — nét **đứt** + đầu **mở** | `html=1;verticalAlign=bottom;endArrow=open;endFill=0;dashed=1;dashPattern=6 4;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Self-Call** | Đối tượng tự xử lý (validate, hash, sign JWT) — rẽ phải `+36 px` rồi quay về `y + 24 px` | `edgeStyle=orthogonalEdgeStyle;endArrow=block;endFill=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Create / Destroy** | Khởi tạo đối tượng mới (`«create»`) / Hủy (`×` ở đáy lifeline) | Nét đứt đầu mở `«create»` trỏ vào đầu đối tượng; dấu `×` (`strokeColor=#000000;strokeWidth=2`) ở đáy lifeline |

## 3. Quy chuẩn Khung kết hợp (`alt`, `opt`, `loop`, `par`, `ref`)

- Dùng `umlFrame` với thẻ vát góc trên trái ghi từ khóa chữ thường:
  - **`alt`**: rẽ nhánh loại trừ, bắt buộc có **đường kẻ nét đứt ngang** phân tách từng ngăn và nhãn `[điều kiện]` rõ ràng ở mỗi nhánh.
  - **`opt`**: nhánh tùy chọn đơn (`[Có ảnh đính kèm]`, `[Dữ liệu biểu mẫu hợp lệ]`).
  - **`loop`**: vòng lặp (`[Với mỗi ảnh]`, `[Còn phần tử hàng đợi]`).
  - **`par`**: xử lý đồng thời (đẩy realtime song song kích hoạt AI).
  - **`ref`**: tham chiếu sang sơ đồ tuần tự nguyên tử khác.
- **Điều kiện `[guard]` bằng ngôn ngữ nghiệp vụ (không dùng biểu thức code thô):** Mọi `[guard]` trong `alt`/`opt`/`loop` phải viết bằng tiếng Việt nghiệp vụ rõ nghĩa (VD: `[Tài khoản không tồn tại, sai mật khẩu hoặc bị khóa]`, `[Hợp lệ và tài khoản đang hoạt động]`), **tuyệt đối không** viết biểu thức code như `[!user || !ok || !active]` hay `[res.status === 200]`.
- **Tách nhánh kiểm tra dữ liệu phía Client (`validateForm`):** Khi Boundary tự kiểm tra biểu mẫu trước khi gọi Server, phải thể hiện rõ nhánh rẽ (dùng `alt [Dữ liệu biểu mẫu không hợp lệ]` báo lỗi ngay tại form vs `[Dữ liệu biểu mẫu hợp lệ]` gọi API, hoặc bọc phần gọi Server trong `opt [Dữ liệu biểu mẫu hợp lệ]`) để dữ liệu sai không bao giờ đi thẳng lên Server.
- **Khoảng đệm khung:** bọc rộng ra ngoài lifeline đầu/cuối ít nhất `24 px`; chừa khoảng trống dọc `≥ 32–40 px` dưới thẻ vát góc để nhãn `[guard]` không chạm vào mũi tên đầu tiên hoặc nhãn tiêu đề khung.

## 4. Quy ước đánh số, nhãn thông điệp (OOAD) & Quy trình sinh

- **Đánh số thông điệp đồng bộ:** dùng `1`, `2`, `3`… và nhánh con `2.1`, `3.1`, `7.1`, `7.2`… khớp 1-1 với **Bảng đặc tả Use Case** và **Biểu đồ Cộng tác BCE**.
- **Trừu tượng hóa OOAD — không viết SQL thô hay động từ mang tính SQL lên thông điệp:** Thông điệp gửi tới Entity/Repository phải dùng tên phương thức hướng đối tượng thuần (`findByEmail(email)`, `findPublishedAfter(afterId, 500)`, `existsByEmail(email)`, `saveAccountInTransaction(...)`), **không** viết câu lệnh SQL thô (`SELECT * FROM ...`, `INSERT INTO ...`) hoặc động từ SQL dạng camelCase (`selectPublishedAfter`, `insertWorkReport`, `updateStatus`).
- **Cú pháp nhãn:**
  - Lời gọi: `số: tênHàmHoặcAPI(thamSố)` (VD: `3: POST /auth/login(email, password)`, `5: findByEmail(email)`).
  - Trả về: `số: mãTrạngThái / đốiTượng` (VD: `9: 200 OK { accessToken, user }`, `3.1: 429 RATE_LIMITED`, `6: đối tượng user (hoặc null)`).
- **Chống cắt chữ bắt buộc:** dùng `Times New Roman` (`11.5–12 px`), **toàn bộ chữ màu đen `#000000`**, đặt hộp nền trắng đặc (`fill="#FFFFFF"`, viền nhẹ `#CBD5E1`) dưới mọi nhãn thông điệp và nhãn `[guard]` để đường lifeline nét đứt phía sau không cắt ngang chữ.
- **Quy trình sinh lặp lại được:** viết script Python sinh đồng thời `.drawio` + `.svg` → kiểm tra bằng `validate_drawio.py` → kết xuất PNG bằng `render_svg_to_png.mjs` → mở kiểm tra trực quan từng PNG trước khi bàn giao.

## 5. Checklist 10 lỗi cấm kỵ (Anti-patterns)

1. Nhồi `> 7` lifeline hoặc gộp nhiều Use Case vào cùng 1 hình khiến chữ vỡ khi in A4.
2. Quên gạch chân tên thể hiện đối tượng (`<u>:LoginForm</u>`, `<u>:AuthService</u>`, `<u>:users</u>`), hoặc lại gạch chân nhầm tên Actor.
3. Viết câu lệnh SQL thô (`SELECT`, `INSERT`, `UPDATE`) hoặc động từ SQL dạng camelCase (`selectPublishedAfter`, `insertWorkReport`) lên thông điệp tới Entity thay vì động từ OOAD (`findPublishedAfter`, `saveWorkReport`).
4. Viết biểu thức code thô (`!user || !ok`) trong `[guard]` thay vì ngôn ngữ nghiệp vụ rõ nghĩa.
5. Tự gọi `validateForm` ở Client rồi đi thẳng sang gọi API Server mà không tách nhánh `alt`/`opt` khi dữ liệu không hợp lệ.
6. Nhầm loại mũi tên (vẽ Return bằng nét liền, vẽ Sync bằng đầu mở hoặc Async bằng đầu đặc).
7. Thiếu Activation Bar hoặc vẽ Activation Bar kéo dài suốt từ đỉnh đến đáy lifeline.
8. Phá vỡ kiến trúc 3 lớp (Actor gọi thẳng Entity/Database bỏ qua Boundary/Control) hoặc đầu lifeline BCE bị kéo bẹt ngang.
9. Khung `alt` thiếu đường nét đứt phân nhánh, thiếu `[guard]` ở nhánh phụ hoặc `[guard]` đè vào tab/thanh kích hoạt.
10. Đường lifeline nét đứt cắt xuyên qua chữ thông điệp (thiếu hộp nền trắng) hoặc chữ/nét không dùng chuẩn đơn sắc `#000000` / `Times New Roman`.
