---
name: technical-diagrams-drawio
description: >-
  Author, validate, normalize, and visually QA standard UML & database diagrams
  plus 7-row Vietnamese Use Case specifications (đặc tả Use Case) from draw.io
  XML into crisp SVG and PNG assets: Use Case (tổng quát & chi tiết), Activity,
  Sequence (tuần tự), Collaboration / Communication BCE (cộng tác), Class (lớp),
  State Machine (trạng thái), Component & Deployment (thành phần & triển khai),
  and ERD. Enforces uniform fonts (Times New Roman), removes "Text is not SVG"
  warnings, validates BCE rules, and verifies A4 readability. Use whenever
  creating, reviewing, normalizing, fixing, or specifying any UML, BCE, Use Case,
  ERD, or draw.io diagram artifact.
---

# Vẽ, Chuẩn hoá & Kiểm chứng Sơ đồ UML / ERD (draw.io → SVG / PNG)

Quy trình thống nhất để vừa **vẽ đúng ngữ nghĩa chuẩn UML/ERD** (kèm mẫu Đặc tả Use Case tiếng Việt 7 hạng mục), vừa **chuẩn hoá XML `.drawio`** và **xuất `.svg`/`.png` sắc nét** đạt chuẩn in A4 cho báo cáo kỹ thuật và đồ án CNTT.

## 1. Bộ định tuyến tài liệu chuẩn (chỉ đọc file cần dùng)

| Khi người dùng yêu cầu | Loại sơ đồ / tài liệu | Tài liệu tham chiếu |
| --- | --- | --- |
| Quy chuẩn chung về phông chữ, màu sắc, khổ A4, đặt tên file | Quy chuẩn đồ hoạ chung | [`references/visual-style-guide.md`](./references/visual-style-guide.md) |
| Tác nhân, phạm vi hệ thống, chức năng (`include`/`extend`) | Use Case (tổng quát & chi tiết) | [`references/use-case.md`](./references/use-case.md) |
| Viết bảng đặc tả Use Case (7 hạng mục, luồng phụ `3a`/`4a`, truy vết) | Đặc tả Use Case | [`references/use-case-specification.md`](./references/use-case-specification.md) |
| Luồng xử lý, rẽ nhánh `[guard]`, song song, swimlane | Activity | [`references/activity.md`](./references/activity.md) |
| Trình tự gọi theo thời gian, lifeline, activation, `alt`/`loop` | Sequence (Tuần tự) | [`references/sequence.md`](./references/sequence.md) |
| Tương tác đối tượng BCE, link không mũi tên, thông điệp song song | Collaboration / Communication (Cộng tác) | [`references/collaboration-bce.md`](./references/collaboration-bce.md) |
| Lớp phân tích / thiết kế, thuộc tính, phương thức, kế thừa/hợp thành | Class (Lớp) | [`references/class-diagram.md`](./references/class-diagram.md) |
| Vòng đời thực thể, trạng thái, sự kiện chuyển trạng thái | State Machine (Trạng thái) | [`references/state-machine.md`](./references/state-machine.md) |
| Mô-đun phần mềm, giao diện cung cấp/yêu cầu, node triển khai VPS/Cloud | Component & Deployment | [`references/component-deployment.md`](./references/component-deployment.md) |
| Bảng CSDL, khóa chính/ngoại, Crow's Foot (không phải UML) | ERD | [`references/erd.md`](./references/erd.md) |
| Xuất ảnh SVG/PNG, xóa cảnh báo `"Text is not SVG"`, QA trực quan | Kiểm tra & Xuất file | [`references/visual-qa-and-export.md`](./references/visual-qa-and-export.md) |

## 2. Nguyên tắc dựng sơ đồ cho báo cáo A4

- **Tách sơ đồ tuần tự nguyên tử (atomic sequence diagrams):** Không nhồi quá nhiều tác nhân vào một khung ngang làm vỡ cỡ chữ khi đưa vào trang A4.
- **Đồng bộ phông chữ:** Thống nhất một phông chữ xuyên suốt các nhãn trong `.drawio` (khuyên dùng `Times New Roman` để khớp thân bài báo cáo Word).
- **Nhất quán giữa các sơ đồ:** Tên Actor, Use Case, lớp/đối tượng (`:AuthService`, `:OrderService`, `:NotificationRelay`), thông điệp và trạng thái phải khớp 1-1 giữa **Use Case ↔ Sequence ↔ Collaboration (BCE) ↔ Class ↔ State ↔ ERD**.
- **Dựa trên bằng chứng thật:** Đọc controller, service, schema CSDL, route giao diện hoặc đặc tả đã duyệt trước khi đặt tên đối tượng/hàm/endpoint; không tự bịa API hay bảng dữ liệu (nếu là bản đề xuất thì ghi chú rõ giả định).

## 3. Quy trình thực hiện 6 bước

1. **Thu thập bằng chứng & đọc đúng tài liệu chuẩn:** Mở đúng file trong `./references/` cho loại sơ đồ đang vẽ.
2. **Dựng hoặc chuẩn hóa nguồn `.drawio` XML lặp lại được:**
   - Viết script Python thao tác `xml.etree.ElementTree` lên `<mxGraphModel><root><mxCell>` (hoặc sinh đồng thời `.drawio` + `.svg` từ cùng đặc tả dữ liệu) thay vì kéo tay không tái lập được.
   - Đặt nền trắng `#FFFFFF`, giãn khoảng cách ngang `≥ 220–320 px`, dọc `≥ 160–240 px`; tránh cắt chéo và không để chữ đè lên đường nối.
3. **Chuẩn hoá hậu kỳ Sequence `.drawio` (nếu cần):**
   - Tham khảo [`scripts/normalize_diagrams.py`](./scripts/normalize_diagrams.py) (thêm thanh kích hoạt) và [`scripts/normalize_sequence_shapes.py`](./scripts/normalize_sequence_shapes.py) (chuẩn hoá hình khối BCE cho participant):
     ```bash
     python path/to/skills/technical-diagrams-drawio/scripts/normalize_diagrams.py --dir docs/diagrams
     python path/to/skills/technical-diagrams-drawio/scripts/normalize_sequence_shapes.py --dir docs/diagrams
     ```
4. **Kiểm tra cấu trúc & quy tắc tự động:**
   - Chạy kiểm tra XML (thêm `--bce` nếu là Biểu đồ cộng tác BCE):
     ```bash
     python path/to/skills/technical-diagrams-drawio/scripts/validate_drawio.py docs/diagrams/<ten_file>.drawio [--bce]
     ```
5. **Xuất SVG sạch & PNG kiểm tra QA:**
   - Xuất đồng thời `.svg` (nhúng chất lượng vector hoặc làm nguồn dựng ảnh) và `.png` (kiểm tra trực quan / nhúng Word).
   - Loại bỏ khối cảnh báo `"Text is not SVG - cannot display"` khỏi `.svg` nếu phát sinh từ draw.io `foreignObject`.
   - Render `.svg` sang `.png` sắc nét bằng Chromium/Edge (chuẩn nét đứt và dấu tiếng Việt trên Windows):
     ```bash
     node path/to/skills/technical-diagrams-drawio/scripts/render_svg_to_png.mjs docs/diagrams/svg docs/diagrams/qa
     ```
6. **Kiểm chứng trực quan từng ảnh PNG (bắt buộc):**
   - Mở trực tiếp **từng ảnh `.png`** bằng công cụ đọc file theo checklist 7 điểm trong [`references/visual-qa-and-export.md`](./references/visual-qa-and-export.md).
   - Nếu thấy chữ bị cắt, đè viền/đường nối, sai hướng mũi tên hay thiếu nét BCE → sửa nguồn, xuất lại và kiểm tra lại cho đến khi sạch lỗi mới được báo xong.

## 4. Các lỗi cấm kỵ (Anti-patterns)

- **Không nhầm lẫn Class Diagram với ERD:** Class có phương thức và quan hệ OOP (`kế thừa`, `hợp thành`, `phụ thuộc`); ERD dùng bảng/cột/`PK`/`FK` và chân chim Crow's Foot.
- **Không vẽ mũi tên ngay trên đường liên kết (Link) của Collaboration Diagram:** Đường nối là nét thẳng `endArrow=none`; mũi tên thông điệp phải đặt nhỏ, **song song bên cạnh** đường nối.
- **Không phá vỡ 3 cặp kết nối BCE:** Cấm nối trực tiếp `Actor ↔ Entity` hoặc `Boundary ↔ Entity`.
- **Không vẽ sai chiều `<<extend>>` trong Use Case:** `<<extend>>` đi từ Use Case mở rộng **trỏ về** Use Case gốc (ngược chiều với `<<include>>`).
- **Không báo "đã kiểm tra" nếu chưa mở xem ảnh `.png` thật** sau lần chỉnh sửa cuối cùng.
