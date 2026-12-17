---
name: academic-report-docx
description: >-
  Build publication-grade academic/technical Word (.docx) and PDF reports from
  Markdown following standard Vietnamese thesis typography (A4, Times New Roman,
  1.5 line spacing, justified body, odd-page chapter breaks, landscape section
  switching for wide diagrams, keep-with-next captions/tables, and automated Word
  COM TOC/PDF export). Use when generating or formatting a report/thesis document.
---

# Xuất báo cáo học thuật Word (.docx) & PDF từ Markdown

## 1. Chuẩn định dạng bắt buộc
- **Khổ giấy & Lề A4 (`21.0 × 29.7 cm`):** Trên `2,5 cm`, Dưới `2,5 cm`, Trái (gáy) `3,0 cm`, Phải `2,0 cm`.
- **Phông chữ đồng bộ:** Toàn bộ văn bản, tiêu đề, bảng, chú thích và ký tự kỹ thuật đều dùng `Times New Roman`.
- **Thân bài (`Normal`):** Cỡ `13 pt`, giãn dòng `1,5`, căn đều hai bên (`JUSTIFY`), thụt đầu dòng `1,0 cm`.
- **Phân trang & Ngắt section:**
  - Mỗi **Chương** (hỗ trợ cả `CHƯƠNG I:` lẫn `CHƯƠNG 1:`), **Tài liệu tham khảo**, **Phụ lục** bắt đầu ở **trang lẻ** (odd-page section break).
  - Các sơ đồ rộng trong `docs/diagrams/` (tự phát hiện sơ đồ `.svg` ánh xạ sang `qa/*.png` hoặc ảnh ngang có tỉ lệ `w/h >= 1.35`) tự động chuyển sang **trang ngang** (`Landscape`, bề rộng hữu dụng `24,7 cm`, chiều cao hình tối đa `11,3 cm` để vừa đoạn dẫn và chú thích trên cùng trang).
  - Chú thích hỗ trợ cả `*Hình X.Y: ...*`, `*Ảnh X.Y: ...*` và `*Bảng X.Y: ...*`; tiêu đề, đoạn dẫn trước bảng/hình, nhãn in đậm và hàng tiêu đề bảng bật `keep_with_next` để không bị rớt trang đơn độc.
  - Dòng địa điểm & tháng/năm ở đáy trang bìa được ghim tự động (hoặc chỉ định tiền tố qua biến môi trường `REPORT_COVER_DATE_PREFIX` / khóa `date_prefix` trong `docs/report-cover.local.json`).

## 2. Cấu trúc đầu vào đề xuất trong mỗi dự án
```text
<project-root>/
└── docs/
    ├── report.md          # Nội dung báo cáo Markdown
    ├── diagrams/          # Sơ đồ (svg/png)
    └── screenshots/       # Ảnh màn hình thật (Desktop + Mobile)
```

## 3. Quy trình thực hiện
1. **Kiểm tra phụ thuộc Python:** Cần `python-docx` và `Pillow` (`pip install python-docx pillow`).
2. **Dựng file `.docx`:** Chạy [build_docx.py](./scripts/build_docx.py) từ thư mục gốc dự án (hoặc truyền biến môi trường):
   ```powershell
   $env:REPORT_ROOT = (Get-Location).Path
   $env:REPORT_MD = "$env:REPORT_ROOT\docs\report.md"
   $env:REPORT_DOCX_OUT = "$env:REPORT_ROOT\docs\bao-cao.docx"
   python path/to/skills/academic-report-docx/scripts/build_docx.py
   ```
3. **Cập nhật Mục lục, Danh mục hình/bảng & Xuất PDF (Windows Microsoft Word COM):**
   Đóng file `.docx` trong Word (nếu đang mở), sau đó chạy [word_post.ps1](./scripts/word_post.ps1):
   ```powershell
   powershell -ExecutionPolicy Bypass -File path/to/skills/academic-report-docx/scripts/word_post.ps1 `
     -Docx "$PWD\docs\bao-cao.docx" -Pdf "$PWD\docs\bao-cao.pdf"
   ```
4. **Kiểm tra hậu kỳ:** Xác nhận output in ra tổng số trang, số bảng (`tables`), số mục lục (`tocs`), số ảnh (`images`), và mở kiểm tra 1 trang dọc + 1 trang ngang + trang Mục lục trong PDF vừa xuất.
