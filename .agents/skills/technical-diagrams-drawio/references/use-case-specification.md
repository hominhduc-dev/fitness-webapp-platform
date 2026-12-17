# Quy chuẩn Đặc tả Use Case (Khung bảng 7 hạng mục)

Tài liệu này quy chuẩn hóa cách viết **Bảng đặc tả Use Case** cho báo cáo đồ án CNTT bằng tiếng Việt, bảo đảm gọn trong một khung bảng Word, thống nhất với sơ đồ Use Case tổng quát/chi tiết và đối chiếu được với mã nguồn/SRS của từng dự án.

## 1. Cấu trúc chuẩn 7 hạng mục

Mỗi Use Case được trình bày bằng **1 bảng 2 cột (`Hạng mục` | `Nội dung đặc tả`)** gồm đúng **7 hàng**:

| Hạng mục | Quy tắc viết |
| --- | --- |
| **Ca sử dụng** | `UC-xx — Tên ca sử dụng` (cụm động từ đơn mục tiêu; có thể ghi mở ngoặc tóm tắt đặc trưng chính) |
| **Tác nhân** | Tác nhân chính khởi phát (và vai trò khác cũng thực hiện được nếu có); tác nhân phụ trợ nếu liên quan |
| **Điều kiện trước** | Mã `TĐK-...` (VD: `TĐK-0`: đã đăng nhập) + điều kiện tiên quyết về dữ liệu |
| **Điều kiện sau** | Trạng thái bản ghi/thực thể, sự kiện hoặc kết quả quan sát được sau khi hoàn tất |
| **Luồng sự kiện chính** | Các bước đánh số `1.`, `2.`, `3.`… mô tả tương tác tuần tự giữa người dùng và hệ thống tới khi đạt mục tiêu |
| **Luồng sự kiện phụ** | Nhánh thay thế & ngoại lệ **đánh số gắn trực tiếp vào bước rẽ nhánh** (`3a.`, `3b.`, `4a.`, `4b.`, `5a.`…), nêu rõ điều kiện → phản hồi/mã trạng thái → kết thúc hoặc quay lại |
| **Truy vết** | **Yêu cầu:** `FR-...`, `NFR-...` · **Quy tắc:** `BR-...` · **API:** `METHOD /path` · **Sơ đồ:** `Hình ... / mã sơ đồ` |

## 2. Quy tắc đồng bộ & trình bày trên Word A4

- **Khớp 1-1 với sơ đồ Use Case chi tiết:**
  - Mọi nhánh `«extend» [điều kiện]` xuất hiện trên sơ đồ Use Case chi tiết **bắt buộc** phải có một mục tương ứng trong **Luồng sự kiện phụ** (`3a`, `4a`…).
  - Mọi Use Case được gọi qua `«include»` **bắt buộc** phải được thể hiện rõ trong **Luồng sự kiện chính**.
- **Quy tắc vừa gọn 1 trang A4 Word:**
  - **Luồng sự kiện chính** nên gói gọn **5–8 bước** rõ ràng (mỗi bước 1–2 câu), tránh viết dài thành đoạn văn để toàn bộ bảng 7 hàng nằm gọn trong 1 trang A4 khi xuất Word mà không bị xé đôi xấu.
- **Hai mức độ văn phong theo mục đích tài liệu:**
  - **Mức bám sát hiện thực kỹ thuật (chương Thiết kế / chứng minh kiến trúc):** Có thể nhắc tên endpoint thật, bảng/trường CSDL, mã lỗi HTTP (`400`, `409`, `422`, `429`), tên sự kiện bất đồng bộ và cơ chế đảm bảo độ tin cậy có trong mã nguồn. Luôn đối chiếu lại với SRS và code mới nhất của dự án đang làm.
  - **Mức hộp đen thuần nghiệp vụ (chương Phân tích nếu cần tách biệt hiện thực):** Chỉ mô tả hành vi quan sát được giữa Tác nhân và Hệ thống, lược bỏ tên hàm/SQL/module code ở các bước `1..n` và giữ chi tiết API ở dòng **Truy vết**.

## 3. Ví dụ mẫu chuẩn (minh họa chung)

| Hạng mục | Nội dung đặc tả |
| --- | --- |
| **Ca sử dụng** | `UC-03` — Gửi yêu cầu hỗ trợ (tải tệp đính kèm, chống gửi lặp & lưu ngoại tuyến) |
| **Tác nhân** | Khách hàng / Người dùng; phụ trợ: Dịch vụ lưu trữ tệp, Dịch vụ phân loại tự động |
| **Điều kiện trước** | `TĐK-0` (đã đăng nhập, tài khoản đang hoạt động); danh mục và đối tượng liên quan tồn tại hợp lệ |
| **Điều kiện sau** | Tạo mới bản ghi yêu cầu trạng thái `NEW` và phát sự kiện tới bộ phận tiếp nhận, hoặc trả về bản ghi đã lưu nếu gửi lặp |
| **Luồng sự kiện chính** | 1. Người dùng mở màn hình tạo yêu cầu hỗ trợ.<br>2. Người dùng nhập tiêu đề, nội dung, chọn tệp đính kèm (tùy chọn) và bấm **Gửi**.<br>3. Client sinh khóa chống gửi lặp (`Idempotency-Key`); nếu có tệp đính kèm thì tải lên qua API lưu trữ lấy URL, sau đó gửi yêu cầu tạo mới.<br>4. Server kiểm tra khóa chống gửi lặp trong giao dịch CSDL; nếu khóa mới thì lưu yêu cầu, ghi lịch sử trạng thái và nhật ký kiểm toán rồi xác nhận giao dịch.<br>5. Client nhận `201 Created`, hiển thị mã yêu cầu mới; hệ thống kích hoạt phân loại tự động và đẩy thông báo tới người xử lý. |
| **Luồng sự kiện phụ** | 3a. Tệp đính kèm sai định dạng hoặc vượt dung lượng cho phép → API trả `400`, hiển thị lỗi tại biểu mẫu.<br>3b. Mất mạng khi gửi → client lưu yêu cầu vào hàng đợi ngoại tuyến trên trình duyệt kèm cùng `Idempotency-Key`; khi có mạng lại tự động gửi tiếp.<br>4a. Gửi lại cùng `Idempotency-Key` → trả `200 OK` kèm bản ghi đã lưu trước đó, không tạo trùng.<br>4b. Dữ liệu tham chiếu không hợp lệ → trả `422`, yêu cầu kiểm tra lại.<br>4c. Vượt giới hạn tần suất gửi → trả `429`, giữ trong hàng đợi để thử lại sau.<br>5a. Dịch vụ phân loại tự động lỗi hoặc quá thời gian → áp dụng phân loại mặc định theo luật và ghi nhật ký. |
| **Truy vết** | **Yêu cầu:** `FR-01..05`, `NFR-01..03` · **Quy tắc:** `BR-01`, `BR-02` · **API:** `POST /uploads`, `POST /tickets` · **Sơ đồ:** `Hình ...` |
