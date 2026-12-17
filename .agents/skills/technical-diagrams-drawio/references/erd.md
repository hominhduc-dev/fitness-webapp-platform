# Quy chuẩn Biểu đồ Thực thể – Liên kết (ERD · Crow's Foot · Đơn sắc `#000000`)

Kế thừa quy chuẩn thị giác từ `visual-style-guide.md` (**font `Times New Roman`**, **đơn sắc đen `#000000`** trên nền trắng `#FFFFFF`, nền phụ `#F8FAFC` chỉ dùng cho tiêu đề bảng, khung phân vùng hạ tầng hoặc hộp chú thích).

> **Lưu ý quan trọng:** ERD là **sơ đồ thiết kế cơ sở dữ liệu quan hệ vật lý**, **không phải** biểu đồ UML. Tuyệt đối không gộp lẫn ERD với Biểu đồ Lớp (Class Diagram). Tiêu đề và phụ đề sơ đồ **chỉ mô tả phạm vi** (VD: *"11 bảng phân hệ đơn hàng · PostgreSQL"*), tuyệt đối **không** ghi kết quả tự đánh giá (như *"0 giao cắt, chuẩn hóa tốt"*).

---

## 1. Hai chế độ vẽ ERD (Bắt buộc phân tách rõ)

| Chế độ | Khi nào dùng | Quy tắc trình bày |
| --- | --- | --- |
| **Hiện trạng (As-Is · Mặc định)** | Khi vẽ tài liệu hệ thống đang chạy hoặc kiểm toán schema | **Khớp 100% mã nguồn ORM / SQL migration thật** (tên bảng, tên cột, kiểu dữ liệu, đích `FK`, `CASCADE`/`RESTRICT`, chỉ mục). Mọi điểm nhận thấy cần cải tiến chỉ ghi trong **UML Note mang nhãn *"Khuyến nghị"***, tuyệt đối không vẽ thành cấu trúc đang có |
| **Đề xuất thiết kế (Proposed)** | Chỉ khi người dùng yêu cầu thiết kế mới / cải tiến schema | **Bắt buộc ghi rõ `(đề xuất)`** ngay trong tiêu đề chính của sơ đồ |

---

## 2. Phân biệt dứt khoát ERD và Class Diagram

| Tiêu chí | Biểu đồ Lớp (Class Diagram) | Biểu đồ Thực thể – Liên kết (ERD) |
| --- | --- | --- |
| **Tên thực thể / lớp** | PascalCase (`Order`, `OrderItem`) | `snake_case` khớp bảng SQL (`orders`, `order_items`) |
| **Thuộc tính / cột** | Kiểu OOAD (`String`, `Int`, `DateTime`), không ghi `PK`/`FK` | Kiểu SQL thật (`text`, `bigserial`, `integer`, `jsonb`, `timestamptz`) kèm `PK`, `FK`, `UK` / `UK1`, `NN` |
| **Phương thức** | Có ngăn phương thức (`+ cancel()`) | **Không có** phương thức nghiệp vụ |
| **Quan hệ** | `Association`, `Composition ◆`, `Generalization ▷` | Chân chim **Crow's Foot** (`||`, `|o`, `|<`, `o<`) + tên cột `FK` + quy tắc `CASCADE`/`RESTRICT` |

---

## 3. Cấu trúc bảng (3 cột) & Bảng tra Crow's Foot

Mỗi bảng (`shape=table`) gồm hàng tiêu đề in đậm (tên bảng `snake_case`, căn giữa) và danh sách cột chia 3 cột:
`[ Khóa: PK / FK / UK / UK1 / PK,FK ]` | `[ tên_cột ]` | `[ kiểu_SQL + NN ]`

- **Quy tắc `UNIQUE` đơn vs `UNIQUE` ghép nhiều cột:**
  - Chỉ ghi **`UK`** khi bản thân cột đó là duy nhất (`email text UNIQUE`).
  - Ràng buộc `UNIQUE` ghép trên nhiều cột phải ghi cùng số thứ tự **`UK1`**, **`UK2`**… lên tất cả cột thuộc cùng ràng buộc (VD: `UK1 tenant_id`, `UK1 code` cho `UNIQUE(tenant_id, code)`). Không cần đưa cột đã là `PK` vào nhóm `UK` ghép.

### Bảng tra ánh xạ Ràng buộc FK → Đầu Crow's Foot

> Quy tắc đọc ký hiệu: **vạch sát mép bảng là bội số tối đa, vạch phía ngoài là bội số tối thiểu.**

| Ràng buộc dữ liệu trong Schema / SQL | Đầu phía Bảng Cha (1) | Đầu phía Bảng Con (N) | Ý nghĩa |
| --- | --- | --- | --- |
| FK `NOT NULL` | **`ERmandOne` (`\|\|`)** | **`ERzeroToMany` (`o<`)** | Mỗi dòng con bắt buộc thuộc đúng 1 cha; 1 cha có 0..N con |
| FK cho phép `NULL` | **`ERzeroToOne` (`\|o`)** | **`ERzeroToMany` (`o<`)** | Dòng con có thể không gắn cha (`0..1`); 1 cha có 0..N con |
| FK `NOT NULL UNIQUE` hoặc `PK,FK` (1 – 0..1 / Subtype) | **`ERmandOne` (`\|\|`)** | **`ERzeroToOne` (`\|o`)** | Quan hệ 1 – 0..1 (*Table-per-Type*, VD: `users` → `user_profiles`) |
| Nghiệp vụ bảo đảm luôn có ≥ 1 dòng con | **`ERmandOne` (`\|\|`)** | **`ERoneToMany` (`\|<`)** | Bắt buộc ghi chú *"quy tắc nghiệp vụ, CSDL không ép"* nếu schema không có trigger |

### Style Draw.io (Đơn sắc `#000000`)

| Thành phần | Style Draw.io gợi ý |
| --- | --- |
| **Table** | `shape=table;startSize=30;container=1;collapsible=0;childLayout=tableLayout;fixedRows=1;rowLines=0;fontStyle=1;fillColor=#F8FAFC;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;` |
| **Row** | `shape=tableRow;horizontal=0;startSize=0;swimlaneHead=0;swimlaneBody=0;fillColor=#FFFFFF;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;fontFamily=Times New Roman;fontSize=11;fontColor=#000000;` |
| **Đường nối FK** | `edgeStyle=orthogonalEdgeStyle;rounded=0;startArrow=ERmandOne;endArrow=ERzeroToMany;startSize=10;endSize=10;html=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |

---

## 4. Quy tắc Bố cục, Khoảng thở & Không che chân chim

1. **Bám sát 1-1 Schema / Migration (ở chế độ Hiện trạng):** Mọi tên bảng, cột, bảng đích của `references()`, hành vi `ON DELETE` và chỉ mục phải khớp 100% code thật; mỗi cột chiếm đúng 1 dòng riêng. Cột enum ghi đúng tên kiểu trong `pgEnum(...)`/DDL (VD: `order_status`, `payment_method`), **không** tự thêm hậu tố `_enum` và không viết tắt kiểu chuẩn (VD: giữ nguyên `double precision`).
2. **Tách quan hệ N – N:** Dùng bảng trung gian (VD: `order_items`, `course_enrollments`) với **khóa chính kép (`PK,FK`)**.
3. **Đánh dấu rõ khi rút gọn bảng hoặc cột:** Nếu sơ đồ chỉ hiển thị một phần bảng hoặc lược bớt cột để giữ cỡ chữ A4 rõ nét, bắt buộc ghi rõ số lượng **`n/N`** ở phụ đề (VD: `11/17 bảng phân hệ đơn hàng`) và thêm một dòng **`…`** ở cuối mỗi bảng bị lược cột để người đọc không hiểu nhầm đó là schema đầy đủ.
4. **Đoạn nối có nhãn dài ≥ 140 px & cách đầu ≥ 40 px:** Hộp nhãn tên cột `FK` đặt ở giữa đoạn nối và phải cách mỗi đầu nối **≥ 40 px** để không bao giờ che vòng tròn (`o`) hay gạch (`|`) của ký hiệu Crow's Foot. Nếu hai bảng đứng quá gần, kéo giãn khoảng cách bảng hoặc đặt nhãn lệch sang bên cạnh đường nối.
5. **Sắp xếp chống giao cắt (0 crossing):** Đặt bảng con ngay dưới bảng cha có liên kết trực tiếp để dây FK đi thẳng, tránh chồng chéo.
6. **Khung phân vùng Hạ tầng Độ tin cậy & Audit:** Chỉ đặt vào khung nét đứt các bảng hạ tầng có khóa đa hình (`outbox`, `idempotency`, `audit`), nối bằng mũi tên nét đứt và ghi chú rõ ở Legend: *`Nét đứt (- - ->) = Ghi đồng bộ cùng transaction (không phải FK)`*. Bảng nghiệp vụ có cột tác nhân không đặt FK thì giữ nguyên vị trí và giải thích trong Note.
7. **Tách phân hệ khi > 12–15 bảng:** Tách **ERD Phân hệ Lõi** và **ERD Phân hệ Mở rộng** để giữ chữ `10,5–11,5 px` rõ nét trên khổ A4.

---

## 5. Khuyến nghị thiết kế (dùng cho chế độ Đề xuất hoặc ghi vào UML Note)

Khi người dùng yêu cầu chế độ **(đề xuất)** — hoặc khi rà soát phát hiện rủi ro ở chế độ Hiện trạng để ghi vào hộp Note **"Khuyến nghị"** — kiểm tra các điểm sau (và rà logic chặt chẽ; **không** đề xuất ràng buộc `UNIQUE` ghép có chứa cột vốn đã là `PK`):
- **Mốc thời gian vòng đời:** Bổ sung `created_at`, `updated_at`, `resolved_at` (hoặc `completed_at`) lên bảng nghiệp vụ chính để tính SLA/MTTR trực tiếp.
- **Bảo toàn dữ liệu kiểm toán:** Dùng `ON DELETE RESTRICT` kết hợp trạng thái hủy / xóa mềm cho bảng nhật ký trạng thái và nghiệm thu; chỉ dùng `CASCADE` cho bảng phụ không mang giá trị audit.
- **Nhất quán FK Subtype:** Các cột `FK` chỉ dành riêng cho vai trò mở rộng nên trỏ thẳng về bảng con (VD: bảng nhân sự chuyên trách thay vì bảng tài khoản chung).
- **Lưu URL media thật & chống trùng request chặt hơn:** Lưu mảng URL/bảng `attachments` thay vì chỉ lưu số đếm; cân nhắc bổ sung `request_hash`, `response_status`, `expires_at`, đổi khóa chính sang khóa kép `(user_id, key)` để mỗi người dùng có không gian khóa riêng cho bảng idempotency và thêm partial index cho outbox.

---

## 6. Checklist tự kiểm tra (Bắt buộc)

1. Tiêu đề/phụ đề chỉ nêu phạm vi (có chữ `(đề xuất)` nếu ở chế độ Đề xuất, ghi rõ `n/N` nếu rút gọn bảng) và **không chứa lời tự đánh giá**?
2. Toàn bộ bảng, chân chim, chữ dùng đơn sắc `#000000` + font `Times New Roman`; ở chế độ Hiện trạng mọi bảng/cột/tên kiểu `pgEnum` thật/`ON DELETE` khớp 100% schema thật và có dòng `…` ở bảng bị lược cột?
3. Ràng buộc `UNIQUE` ghép đã đánh dấu `UK1`, `UK2`… thay vì ghi `UK` tách dòng gây hiểu nhầm?
4. Mọi đường nối FK đều có nhãn tên cột khóa ngoại và đã kiểm tra **từng đầu** đường nối trên ảnh PNG thực tế: hai vạch (`||`) và vòng tròn (`|o`, `o<`) hiển thị đủ, **không bị hộp nhãn hay viền bảng che mất** (nhãn cách đầu ≥ 40 px)?
5. Chú giải Legend đã giải thích đủ ký hiệu Crow's Foot, `PK`/`FK`/`UK`/`NN`, `CASCADE`/`RESTRICT` và đường nét đứt giao dịch (nếu có)?
6. Mọi nhận xét cải tiến chưa có trong schema thật (nếu ở chế độ Hiện trạng) đã tách gọn vào **UML Note "Khuyến nghị"** chưa?
