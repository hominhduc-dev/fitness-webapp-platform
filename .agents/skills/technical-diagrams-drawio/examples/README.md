# Bộ mẫu tham chiếu Draw.io chuẩn đơn sắc (`Times New Roman` · `#000000`)

Thư mục này lưu **11 file nguồn `.drawio` mẫu** bao phủ trọn bộ **8 chặng** chuẩn hóa UML / ERD, dùng làm mẫu đối chiếu cấu trúc XML, bố cục A4 và bộ test hồi quy cho `scripts/validate_drawio.py`.

## Danh sách 11 file mẫu

| Chặng | Loại sơ đồ | File `.drawio` | Nội dung minh họa |
| --- | --- | --- | --- |
| 1 | Use Case tổng quát | [`demo-uc-overview.drawio`](./demo-uc-overview.drawio) | Use Case tổng quát đa tác nhân, kế thừa Actor, `«include»`/`«extend»`, Bộ đếm thời gian |
| 1 | Use Case chi tiết | [`demo-uc-03-detail.drawio`](./demo-uc-03-detail.drawio) | Phân rã chi tiết cụm Báo sự cố (`UC-03`), rẽ nhánh và tác nhân phụ |
| 2 | Sequence (BCE) | [`demo-seq-01-login.drawio`](./demo-seq-01-login.drawio) | Đăng nhập BCE (`Actor → Boundary → Control → Entity`), `alt` rate limit & xác thực |
| 2 | Sequence (BCE) | [`demo-seq-02-register.drawio`](./demo-seq-02-register.drawio) | Đăng ký tài khoản BCE, kiểm tra trùng email, tự kiểm tra dữ liệu phía Client |
| 3 | Collaboration / Communication (BCE) | [`demo-comm-01-login.drawio`](./demo-comm-01-login.drawio) | Đăng nhập & đồng bộ phiên Realtime BCE: link không mũi tên, thông điệp song song, đánh số phân cấp |
| 4 | Activity | [`demo-act-01-report-incident.drawio`](./demo-act-01-report-incident.drawio) | Quy trình báo sự cố Swimlane: Flow Final `⊗` cho offline queue, Fork/Join, Object Node, UML Note |
| 5 | Class Diagram | [`demo-class-01-incident-core.drawio`](./demo-class-01-incident-core.drawio) | Lớp lõi phân hệ sự cố, `«enumeration»`, bội số và role liên kết |
| 6 | State Machine | [`demo-state-01-incident-lifecycle.drawio`](./demo-state-01-incident-lifecycle.drawio) | Vòng đời sự cố 8 trạng thái, Choice `◇`, Composite State & History `(H)` |
| 7 | ERD (Crow's Foot) | [`demo-erd-01-incident-core.drawio`](./demo-erd-01-incident-core.drawio) | 11/17 bảng lõi PostgreSQL, Crow's Foot 100% khớp `NN`/nullable, khung nét đứt hạ tầng |
| 8 | Component | [`demo-comp-01-architecture.drawio`](./demo-comp-01-architecture.drawio) | Kiến trúc 8/19 module, 1 component = 1 module, chiều Dependency theo `import`, Ball-and-Socket |
| 8 | Deployment | [`demo-deploy-01-production.drawio`](./demo-deploy-01-production.drawio) | Hạ tầng triển khai Docker Compose / Cloud, phân tách `«artifact»` / `«deployment spec»` / node ngoài |

## Lệnh kiểm tra hồi quy (`validate_drawio.py`)

Chạy từ thư mục gốc `skills/technical-diagrams-drawio/` (hoặc trỏ đường dẫn tới `validate_drawio.py`):

```bash
# Kiểm tra cú pháp XML + chuẩn đơn sắc Times New Roman / #000000 cho cả 11 file
python scripts/validate_drawio.py examples/*.drawio --mono

# Kiểm tra thêm quy tắc Crow's Foot cho ERD
python scripts/validate_drawio.py examples/demo-erd-01-incident-core.drawio --erd --mono

# Kiểm tra thêm quy tắc liên kết BCE cho Collaboration
python scripts/validate_drawio.py examples/demo-comm-01-login.drawio --bce --mono
```
