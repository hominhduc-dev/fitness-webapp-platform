# Quy chuẩn Đồ hoạ chung cho Sơ đồ UML / ERD

Mọi sơ đồ (`.drawio`, `.svg`, `.png`) trong bộ kỹ năng đều tuân thủ một bộ quy chuẩn trình bày thống nhất để **khớp với thân bài báo cáo Word (Times New Roman)** và đọc rõ cả trên màn hình màu lẫn bản in đen trắng A4.

## 1. Phông chữ & Cỡ chữ chuẩn

- **Phông chữ duy nhất:** `Times New Roman`
  - Trong `.drawio` XML: `fontFamily=Times New Roman;fontColor=#000000;` trên mọi `mxCell` chứa chữ.
  - Trong `.svg` xuất độc lập: `font-family='"Times New Roman", Georgia, serif'` và **toàn bộ thẻ `<text>` bắt buộc dùng màu đen thuần `fill="#000000"`**.
- **Hệ cỡ chữ đồng nhất:**
  - **Tiêu đề sơ đồ:** `16–18 px`, in đậm (`fontStyle=1` / `font-weight="700"`), màu `#000000`.
  - **Phụ đề / ghi chú đầu hình:** `12–13 px`, màu `#000000`.
  - **Tiêu đề khung hệ thống / Swimlane / Package:** `13–14 px`, in đậm, màu `#000000`.
  - **Tên Actor / Đối tượng / Lớp / Bảng / Trạng thái:** `12–13 px`, in đậm phần tên chính, màu `#000000`.
  - **Nhãn cạnh / thông điệp / `[guard]` / bội số:** `11.5–12 px`, màu `#000000`.
  - **Chú giải (Legend):** `11.5–12 px`, màu `#000000`.

## 2. Bảng màu học thuật (Chuẩn đơn sắc đen-trắng để in báo cáo)

| Thành phần | Mã màu | Vai trò |
| --- | --- | --- |
| **Màu chữ toàn sơ đồ** | `#000000` | **Bắt buộc cho 100% chữ** (tiêu đề, phụ đề, mã `UC-xx`, nhãn cạnh, `[guard]`, thông điệp, chú giải) |
| **Nền Canvas & Hình khối** | `#FFFFFF` | Luôn đặt nền trắng đặc, tránh nền trong suốt khi nhúng Word |
| **Nét vẽ, Viền khối & Mũi tên (liền & đứt)** | `#000000` | **Bắt buộc cho toàn bộ khối, trục kế thừa, đường nối liền, đường nét đứt `«include»`/`«extend»`, và mũi tên thông điệp**; phân biệt ngữ nghĩa bằng ký hiệu UML chuẩn (nét liền vs nét đứt, đầu đặc vs đầu mở vs tam giác rỗng) |
| **Đường phụ trợ (Lifeline, vạch ngăn `alt`)** | `#333333` | Đường nét đứt phụ trợ phía sau (đảm bảo đọc rõ nét khi in đen trắng) |
| **Nền khung / Swimlane** | `#F8FAFC` | Nền System Boundary, Package, Composite State |
| **Thanh tiêu đề khung** | `#E2E8F0` | Header của khung hệ thống / bảng / swimlane |
| **Viền hộp nhãn nhẹ** | `#CBD5E1` | Viền hộp trắng che đường nối dưới nhãn cạnh |

> **Quy tắc chống xuyên chữ bắt buộc:** Mọi nhãn nằm trên hoặc sát đường nối (`«include»`, `«extend»`, `[guard]`, thông điệp BCE/Sequence, nhãn chuyển trạng thái) phải có hộp nền trắng đặc (`fill="#FFFFFF"`, `labelBackgroundColor=#FFFFFF`) để đường nối hoặc viền nét đứt không cắt qua chữ.

## 3. Khổ khung hình chuẩn trang A4

- **A4 Ngang (Landscape):** `1400–1480 × 820–1040 px` (tỉ lệ rộng/cao `≥ 1,35` — khớp cơ chế tự động bật trang ngang của `academic-report-docx`). Dùng cho Use Case tổng quát/chi tiết, Sequence, Collaboration BCE, Component/Deployment, ERD lớn.
- **A4 Dọc (Portrait):** `900–1000 × 1200–1320 px`. Dùng cho Activity Swimlane đứng, State Machine gọn, Class Diagram nhỏ.
- **Khoảng trống tối thiểu:** Giãn ngang `≥ 220–320 px`, giãn dọc `≥ 160–240 px` giữa các nút chính; không nhồi chữ sát viền khối (để lề trong ≥ `12–16 px` mỗi bên).

## 4. Quy ước đặt tên file đồng bộ

Đặt tên thống nhất để phối hợp tự động với `academic-report-docx`:

| Loại sơ đồ | Tiền tố file |
| --- | --- |
| Use Case | `dia-uc-NN-<mo-ta-ngan>` |
| Activity | `dia-act-NN-<mo-ta-ngan>` |
| Sequence | `dia-seq-NN-<mo-ta-ngan>` |
| Collaboration (BCE) | `dia-comm-NN-<mo-ta-ngan>` |
| Class Diagram | `dia-cls-NN-<mo-ta-ngan>` |
| State Machine | `dia-stm-NN-<mo-ta-ngan>` |
| Component / Deployment | `dia-cmp-NN-<mo-ta-ngan>` / `dia-dep-NN-<mo-ta-ngan>` |
| ERD | `dia-erd-NN-<mo-ta-ngan>` |

## 5. Neo đồng bộ chéo (Cross-Diagram Traceability)

Tên **Actor**, **Use Case (`UC-xx`)**, **Lớp/Đối tượng (`:Service`)**, **Thông điệp/API**, **Trạng thái** và **Bảng/Cột CSDL** phải khớp 1-1 giữa toàn bộ bộ sơ đồ và Bảng đặc tả Use Case trong cùng một dự án.
