# Quy chuẩn Biểu đồ Giao tiếp / Cộng tác UML (Communication / Collaboration Diagram · BCE)

Dùng để biểu diễn **cấu trúc liên kết giữa các đối tượng** và **trình tự đánh số thông điệp phân cấp** cho một kịch bản Use Case (đặc biệt hiệu quả khi trình bày luồng tương tác Client ↔ Server trong đồ án CNTT). Tuân thủ chuẩn đơn sắc (`#000000`), phông `Times New Roman` và khổ khung trong [`visual-style-guide.md`](./visual-style-guide.md).

## 1. Ký hiệu đối tượng tham gia (BCE đơn sắc `#000000`)

Ưu tiên mô hình **BCE (Boundary – Control – Entity)** cho đồ án phân tích thiết kế tại Việt Nam:

| Ký hiệu BCE | Ý nghĩa | Style Draw.io gợi ý | Ví dụ |
| --- | --- | --- | --- |
| **Actor** (hình người) | Tác nhân người dùng hoặc hệ thống bên ngoài | `shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.8;fontFamily=Times New Roman;fontColor=#000000;` | `Người dùng`, `Sinh viên`, `Quản trị viên` |
| **Boundary** (tròn + gạch đứng trái) | Màn hình, form, giao diện tương tác | `shape=umlBoundary;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.8;fontFamily=Times New Roman;fontColor=#000000;` | `:LoginForm`, `:RegisterForm`, `:DashboardView` |
| **Control** (tròn + mũi tên vòng đỉnh) | Bộ điều phối, interceptor, service, worker | `shape=umlControl;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.8;fontFamily=Times New Roman;fontColor=#000000;` | `:RateLimitInterceptor`, `:AuthService`, `:OtpService` |
| **Entity** (tròn + gạch ngang đáy) | Bảng CSDL, kho lưu trữ, model dữ liệu | `shape=umlEntity;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.8;fontFamily=Times New Roman;fontColor=#000000;` | `:users (PostgreSQL)`, `:Redis`, `:Order` |

Nếu dùng kiểu hộp UML chuẩn: ghi `<u>tênĐốiTượng : TênLớp</u>` (hoặc `<u>:TênLớp</u>` cho đối tượng vô danh).

> **Quy tắc gạch chân thể hiện đối tượng (Object Instance):** Theo chuẩn UML, **100% tên đối tượng** (`Boundary`, `Control`, `Entity` như `<u>:LoginForm</u>`, `<u>:AuthService</u>`, `<u>:users</u>`) **bắt buộc phải gạch chân** (`<u>...</u>` trong Draw.io HTML; `text-decoration="underline"` trong SVG). Tên `Actor` (`Người dùng`, `Quản lý`) **không** gạch chân.

## 2. Quy tắc kết nối BCE bắt buộc (4 cặp hợp lệ)

Để bảo đảm đúng kiến trúc 3 lớp phân tích, đường liên kết (Link) **chỉ được phép** nối giữa 4 cặp sau:

1. **Actor ↔ Boundary** *(người dùng chỉ thao tác qua giao diện)*
2. **Boundary ↔ Control** *(giao diện chuyển yêu cầu cho bộ điều khiển và nhận kết quả hiển thị)*
3. **Control ↔ Control** *(các bộ điều khiển phối hợp, VD `:RateLimitInterceptor ↔ :AuthService`, `:AuthService ↔ :OtpService`)*
4. **Control ↔ Entity** *(bộ điều khiển đọc/ghi thực thể dữ liệu)*

> **Cấm tuyệt đối:** Không nối trực tiếp **Actor ↔ Entity**, **Boundary ↔ Entity**, hoặc để Server/Control gửi thẳng kết quả về Actor bỏ qua Boundary. Script `validate_drawio.py --bce` sẽ tự động kiểm tra và báo lỗi ngay nếu vi phạm.

## 3. Đường liên kết (Link), Mũi tên thông điệp & Quy tắc đánh số phân cấp

### A. Đường liên kết (Link) & Mũi tên song song
- **Đường liên kết (Link):** Là đường thẳng liền **không có mũi tên** (`endArrow=none;strokeColor=#000000;strokeWidth=1.8;`) nối giữa hai đối tượng có trao đổi. Nếu đối tượng tự gọi chính nó (**self-call**), vẽ một vòng cung bán nguyệt bo tròn **nằm thoáng phía trên biểu tượng BCE mà không chạm vào hình khối** (căn đối xứng theo tâm hình tròn BCE, vẫn **không có mũi tên trên thân vòng cung**).
- **Mũi tên thông điệp song song:** Đặt mũi tên nhỏ (`8–10 px`, `#000000`) **nằm song song, tách khỏi thân Link khoảng `12–16 px`**, tuyệt đối **không vẽ mũi tên trực tiếp lên thân đường Link**.
  - **Mẹo trình bày thoáng mắt:** Thông điệp **gửi đi** (mũi tên `→`) xếp **phía trên** đường nối; thông điệp **báo lỗi / phản hồi ngược về** (mũi tên `←`) xếp **phía dưới** đường nối.
  - Khi cùng một chiều trên một Link có nhiều thông điệp (nhiều nhánh `1.2`, `1.4`, `1.5`), **gom thành một khối danh sách gọn cạnh 1 mũi tên đại diện chiều đó** để tránh rối mũi tên.

### B. Đánh số phân cấp & ngữ nghĩa OOAD (phần chấm kỹ nhất)
Cú pháp nhãn chuẩn:
```text
số_thứ_tự [điều_kiện_nghiệp_vụ] * : tênPhươngThức(thamSố)
```
1. **Đánh số tuyến tính (`1`, `2`, `3`…):** Dùng cho các bước cùng cấp do **Actor** khởi xướng.
2. **Đánh số phân cấp lồng nhau (`1.1`, `1.1.1`, `1.2`, `1.2.1`…) & nguyên tắc chủ sở hữu lời gọi:**
   - Khi đối tượng A nhận thông điệp `1` và gọi tiếp sang B, thông điệp mới mang số `1.1`; nếu B gọi tiếp sang C, thông điệp mang số `1.1.1`; các lời gọi tiếp theo trong cùng bước `1` tăng tuần tự `1.2`, `1.3`….
   - **Chỉ được phát số con `X.Y` khi đối tượng gửi thực sự nhận/đang xử lý luồng `X`:** Nếu bước `3` chạy giữa `:RealtimeClient ↔ :EventsGateway` mà không gọi ngược lại `:LoginForm`, thì thao tác chuyển trang sau đó của `:LoginForm` về cho `Người dùng` phải là bước cấp trên tiếp theo (`4` nếu đợi `sync` xong, hoặc `1.6` nếu nằm trong nhánh `1.5` của `:LoginForm`), **tuyệt đối không** đánh `3.3`.
3. **Rẽ nhánh điều kiện `[guard]`:** Đặt điều kiện bằng **ngôn ngữ nghiệp vụ tiếng Việt rõ nghĩa** trong ngoặc vuông trước tên hàm (VD: `1.3 [Dữ liệu biểu mẫu hợp lệ]: postAuthLogin(email, password)`), **không** dùng biểu thức code thô (`!user || !ok`).
4. **Vòng lặp (`*`):** Thêm dấu `*` ngay sau số thứ tự (`1.2* [với mỗi ảnh]: uploadImage(file)`).
5. **Trừu tượng hóa OOAD (không viết SQL thô hay động từ SQL):** Thông điệp tới Entity dùng tên phương thức hướng đối tượng thuần (`findByEmail(email)`, `findPublishedAfter(afterId, 500)`, `saveWorkReport(...)`), **không** viết `SELECT * FROM ...` và **tránh** động từ SQL dạng camelCase (`selectPublishedAfter`, `insertWorkReport`, `updateStatus`).
6. **Lược bỏ mũi tên trả về thường nhật (Return):** Trong Communication Diagram, **không vẽ mũi tên Return** cho các lời gọi đồng bộ/truy vấn thông thường (như từ Entity trả dữ liệu về Control) để tránh rối hình — chỉ vẽ mũi tên ngược chiều phía dưới đường nối khi cần thể hiện nhánh **báo lỗi hoặc kết quả trả về người dùng / caller** (VD: `401`, `429`, hiển thị lỗi tại form).

## 4. Đồng bộ 1-1 với Sequence Diagram & Bố cục A4

- **Khớp 1-1 với Biểu đồ Tuần tự (Sequence):** Về bản chất UML 2.x, Communication Diagram và Sequence Diagram biểu diễn **cùng một tương tác** (khác nhau ở góc nhìn: *cấu trúc liên kết* vs *trục thời gian*). Vì vậy danh sách đối tượng BCE, tên phương thức OOAD và luồng rẽ nhánh của cùng một Use Case phải nhất quán tuyệt đối giữa hai sơ đồ.
- **Mật độ & khoảng cách A4:** Tối ưu **4–6 đối tượng BCE** cho **1 Use Case** trên khổ A4 ngang (`~1600–1720 × 760–880 px`), giãn ngang `≥ 280–360 px`, giãn dọc `≥ 180–220 px`, giữ nhãn nằm gọn giữa hai đối tượng (không đè lên tên đối tượng hoặc viền phân vùng), hộp nền nhãn `#FFFFFF` đặc.

## 5. Kiểm tra tự động & Checklist 8 lỗi hay bị trừ điểm

Chạy kiểm tra tự động trước khi xuất ảnh:
```bash
python path/to/skills/technical-diagrams-drawio/scripts/validate_drawio.py <file.drawio> --bce
```

Checklist tự kiểm tra 9 điểm:
1. Quên gạch chân tên thể hiện đối tượng (`<u>:LoginForm</u>`, `<u>:AuthService</u>`, `<u>:users</u>`), hoặc gạch chân nhầm tên Actor.
2. Vẽ mũi tên trực tiếp lên thân Link thay vì mũi tên nhỏ song song bên cạnh Link.
3. Vi phạm 4 cặp kết nối BCE (`Actor ↔ Entity`, `Boundary ↔ Entity`, hoặc Server gửi thẳng về Actor bỏ qua Boundary).
4. Trùng số, nhảy cóc số thứ tự phân cấp (`1 → 1.1 → 1.1.1`), đánh sai chủ sở hữu lời gọi (`3.3` xuất phát từ đối tượng không nhận `3`), hoặc thiếu `[điều kiện]` ở nhánh đúng/sai.
5. Viết SQL thô (`SELECT`/`INSERT`) hoặc động từ SQL dạng camelCase (`selectPublishedAfter`, `insertWorkReport`) lên thông điệp tới Entity, hoặc viết biểu thức code thô trong `[guard]`.
6. Vẽ quá nhiều mũi tên Return thường nhật gây rối sơ đồ (như Sequence).
7. Tên đối tượng, phương thức hoặc logic không khớp với Biểu đồ Tuần tự cùng Use Case.
8. Cụm nhãn thông điệp đè lên tên đối tượng BCE hoặc đường Link cắt chéo nhau.
9. Chữ hoặc đường nối/nét đứt còn màu khác `#000000`, hoặc phông khác `Times New Roman`.
