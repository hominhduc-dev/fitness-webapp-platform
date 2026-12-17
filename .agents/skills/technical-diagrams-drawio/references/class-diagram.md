# Quy chuẩn Biểu đồ Lớp (UML Class Diagram · Đơn sắc học thuật `#000000`)

Kế thừa quy chuẩn thị giác từ `visual-style-guide.md` (**font `Times New Roman`**, **đơn sắc đen `#000000`** trên nền trắng `#FFFFFF`, chỉ dùng nền phụ trung tính `#F8FAFC` / `#E2E8F0` ở hộp chú thích hoặc phần đầu nếu cần). Dùng để mô hình hóa **cấu trúc tĩnh hướng đối tượng** gồm các lớp, thuộc tính, phương thức và quan hệ giữa chúng.

---

## 1. Phân biệt Mức Phân tích và Mức Thiết kế

| Tiêu chí | Biểu đồ Lớp Phân tích (Analysis) | Biểu đồ Lớp Thiết kế (Design) |
| --- | --- | --- |
| **Mục tiêu** | Mô hình hóa khái niệm miền nghiệp vụ cho khách hàng/giảng viên dễ đọc | Làm bản thiết kế chi tiết để lập trình, ánh xạ 1-1 vào mã nguồn |
| **Đối tượng chính** | Thực thể nghiệp vụ (`User`, `Incident`, `Room`, `WorkReport`) | Thêm `«controller»`, `«service»`, `«repository»`, `«gateway»`, `«interface»`, `«enumeration»` |
| **Thuộc tính** | Tên và kiểu miền (`String`, `DateTime`, `IncidentStatus`) | Đủ visibility (`-`/`#`), kiểu chi tiết (`List<T>`, `Map<K, V>`), giá trị mặc định |
| **Phương thức** | Hành vi nghiệp vụ chính | Khớp **1-1** với thông điệp trong **Sequence Diagram** và **Collaboration Diagram** |

> Không gộp 25–30 lớp toàn hệ thống vào một hình. Mỗi biểu đồ giới hạn **6–10 lớp/gói** theo một cụm nghiệp vụ (VD: *Lõi Sự cố & Điều phối*, *Cảnh báo & Phản hồi an toàn*, *Cấu trúc Service Backend*).

---

## 2. Cấu trúc hộp lớp (3 ngăn chuẩn UML 2.x)

Mỗi lớp là một hình chữ nhật nét liền (`strokeColor=#000000`, `strokeWidth=1.5`, `fillColor=#FFFFFF`, `fontFamily=Times New Roman`, `fontColor=#000000`), chia làm **3 ngăn** rõ ràng:

1. **Ngăn 1 — Tên lớp & Stereotype:**
   - Căn giữa, **in đậm**.
   - Nếu là lớp thiết kế/kiểu đặc biệt, đặt stereotype phía trên bằng chữ thường trong ngoặc kép nhọn: `«service»`, `«controller»`, `«repository»`, `«gateway»`, `«interface»`, `«enumeration»`.
   - Lớp trừu tượng (Abstract): tên lớp **in nghiêng** hoặc ghi `{abstract}`.
2. **Ngăn 2 — Thuộc tính (Attributes):**
   - Cú pháp: `<visibility> <tênThuộcTính> : <KiểuDữLiệu> [= giáTrịMặcĐịnh]`
   - **Ký hiệu phạm vi (Visibility):** `+` public · `-` private · `#` protected · `~` package.
   - Thuộc tính tĩnh (static / hằng số): **gạch chân** (`<u>...</u>`).
   - Kiểu dữ liệu dùng chuẩn OOAD độc lập CSDL: `String`, `Int`, `Double`, `Boolean`, `DateTime`, `List<T>`, `Map<K, V>`, hoặc kiểu `Enum` / tên lớp khác.
3. **Ngăn 3 — Phương thức (Operations / Methods):**
   - Cú pháp: `<visibility> <tênPhươngThức>(<thamSố> : <Kiểu>) : <KiểuTrảVề>`
   - Dùng động từ camelCase (`assign()`, `transition()`, `scoreCandidates()`, `verifyPresence()`), không viết tên bảng hay câu lệnh SQL.

### Quy tắc Cấm ô nhiễm SQL / ERD (Bắt buộc)

- **Tuyệt đối không** ghi nhãn `PK`, `FK`, `UNIQUE`, `NOT NULL` hay kiểu SQL (`varchar`, `text`, `uuid`, `bigserial`, `jsonb`, `timestamptz`) trong Biểu đồ Lớp. Những thứ đó thuộc về **ERD**.
- **Không lặp lại thuộc tính khóa ngoại** khi đã vẽ đường quan hệ: nếu giữa `Incident` và `Room` đã có đường Association (`1` — `0..*`), thì trong `Incident` **không** ghi thêm `- roomCode : String` (hoặc `- reporterId`, `- assigneeId`) như cột bảng CSDL. Vai trò tham chiếu được biểu diễn ngay bằng **tên vai trò** ở đầu đường nối (`+reporter`, `+assignee`).

### Biểu diễn `«enumeration»` (2 ngăn)

- Ngăn 1: `«enumeration»` + tên kiểu liệt kê (VD: `Role`, `IncidentStatus`).
- Ngăn 2: Danh sách giá trị hằng số viết IN HOA (`NEW`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `ON_HOLD`, `AWAITING_CONFIRMATION`, `RESOLVED`, `OVERDUE`), **không cần ngăn phương thức**.

---

## 3. Bảng 6 quan hệ UML & Style Draw.io đơn sắc `#000000`

| Quan hệ / Ký hiệu | Ngữ nghĩa UML | Quy tắc đầu nối & Bội số | Style Draw.io (Đơn sắc `#000000`) |
| --- | --- | --- | --- |
| **Association** (Liên kết) | Hai lớp có tham chiếu/tương tác nghiệp vụ với nhau | Đường liền; ghi bội số ở **cả 2 đầu** (`1`, `0..1`, `0..*`, `1..*`), tên vai trò (`+reporter`, `+assignee`) và động từ kèm hướng đọc (`báo cáo ▸`) | `edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=none;html=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` (dùng `endArrow=open;endFill=0;` nếu cần nhấn mạnh điều hướng 1 chiều) |
| **Aggregation** (Tập hợp lỏng) | Quan hệ *has-a* lỏng: **thành phần có thể tồn tại độc lập** khi toàn thể bị hủy (VD: `Room` ◇── `Equipment`) | **Hình thoi rỗng (`startFill=0`) đặt ở phía Toàn thể** | `edgeStyle=orthogonalEdgeStyle;rounded=0;startArrow=diamondThin;startFill=0;startSize=12;endArrow=none;html=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Composition** (Hợp thành chặt) | Quan hệ sở hữu vòng đời: **Toàn thể xóa thì Thành phần mất theo** (VD: `Incident` ◆── `WorkReport`, `Incident` ◆── `IncidentStatusEvent`) | **Hình thoi đặc (`startFill=1`) đặt ở phía Toàn thể** (bội số phía Toàn thể thường là `1`) | `edgeStyle=orthogonalEdgeStyle;rounded=0;startArrow=diamondThin;startFill=1;startSize=12;endArrow=none;html=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Generalization** (Kế thừa) | Quan hệ *is-a* (`Technician` là chuyên biệt hóa của `User`) | Đường liền, **tam giác rỗng trỏ về lớp cha**; không ghi bội số | `edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=block;endFill=0;endSize=11;html=1;strokeColor=#000000;strokeWidth=1.5;` |
| **Realization** (Cài đặt) | Lớp cài đặt giao diện (`«interface»`) | Đường **nét đứt**, **tam giác rỗng trỏ về Interface** | `edgeStyle=orthogonalEdgeStyle;rounded=0;dashed=1;endArrow=block;endFill=0;endSize=11;html=1;strokeColor=#000000;strokeWidth=1.5;` |
| **Dependency** (Phụ thuộc) | Lớp A sử dụng tạm thời/gọi dịch vụ của Lớp B (VD: `«service» IncidentsService` ⇢ `Incident`, ⇢ `«service» DispatchEngine`) | Đường **nét đứt, đầu mũi tên mở** trỏ từ lớp phụ thuộc sang lớp được sử dụng; gắn nhãn `«use»`, `«manage»`, `«create»` nếu giúp làm rõ | `edgeStyle=orthogonalEdgeStyle;rounded=0;dashed=1;endArrow=open;endFill=0;endSize=9;html=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;labelBackgroundColor=#FFFFFF;` |
| **Khối lớp (3 ngăn)** | Hộp chuẩn UML trong Draw.io (`swimlane` + `stackLayout`) | Không cắt chữ, độ rộng đủ chứa chữ ký phương thức dài nhất | `swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=32;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;fillColor=#FFFFFF;strokeColor=#000000;strokeWidth=1.5;fontFamily=Times New Roman;fontColor=#000000;` |

---

## 4. Quy tắc bố cục, chống rối dây & đa vai trò

- **Đi đường vuông góc (`orthogonalEdgeStyle`):** Hạn chế cắt chéo qua hộp lớp. Nếu hai đường thẳng bất khả kháng phải cắt nhau trong sơ đồ lớn, ưu tiên đổi tọa độ cổng neo (`exitX`/`entryX`) trên cạnh hộp lớp trước khi chấp nhận giao cắt.
- **Tách riêng đường nối khi có nhiều vai trò giữa 2 lớp:** Ví dụ giữa người (`User` / `Technician`) và `Incident` có hai vai trò khác hẳn nhau là người báo cáo (`+reporter`, `1` — `0..*`) và kỹ thuật viên phụ trách (`+assignee`, `0..1` — `0..*`); **tuyệt đối vẽ thành 2 đường riêng biệt** có nhãn vai trò rõ ràng, không gộp chung một dây.
- **Nhãn bội số và động từ luôn có nền `#FFFFFF`:** Tránh đường nối chạy đè ngang chữ `0..*` hay `+assignee`.
- **Chừa đệm độ rộng hộp lớp:** Đảm bảo dòng phương thức dài nhất (VD: `+ scoreCandidates(category : CategoryCode, floor : Int) : List<Score>`) có khoảng thở lề trái/phải tối thiểu `10–14 px` ở font `11–11,5 px` `Times New Roman`.
- **Có hộp chú thích (Legend) ở chân sơ đồ:** Tóm tắt 6 loại mũi tên/đầu nối (Liên kết, Tập hợp ◇, Hợp thành ◆, Kế thừa ▷, Phụ thuộc ⇢) và ký hiệu phạm vi `+ / - / #`.

---

## 5. Checklist tự kiểm tra 10/10 trước khi xuất hình

1. Toàn bộ sơ đồ đã dùng font `Times New Roman`, nét và chữ đơn sắc `#000000` (không màu xanh/đỏ/vàng trang trí)?
2. Đã sạch hoàn toàn ký hiệu CSDL (`PK`, `FK`, `varchar`, `jsonb`, thuộc tính `*_id` trùng lặp với đường quan hệ)?
3. Đầu **hình thoi rỗng (Aggregation ◇)** và **hình thoi đặc (Composition ◆)** đã gắn đúng về phía **lớp Toàn thể** chưa?
4. Đầu **tam giác rỗng kế thừa (▷)** đã trỏ đúng chiều từ lớp Con → lớp Cha chưa?
5. Hai đầu mọi đường Association / Aggregation / Composition đều đã có **bội số (`1`, `0..1`, `0..*`, `1..*`)** hợp lý với nghiệp vụ thực tế?
6. Tên lớp dịch vụ (`«service»`) và danh sách phương thức (`+ assign()`, `+ verifyPresence()`, `+ scoreCandidates()`) đã khớp 1-1 với **Sequence Diagram** và **Collaboration Diagram** chưa?
