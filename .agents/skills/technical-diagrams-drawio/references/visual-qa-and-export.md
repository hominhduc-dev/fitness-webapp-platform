# Quy chuẩn Xuất ảnh & Kiểm tra Trực quan (Visual QA)

Mỗi sơ đồ chỉ được coi là hoàn thành sau khi qua đủ **3 tầng kiểm tra**: cấu trúc XML/ngữ nghĩa → xuất ảnh SVG/PNG sạch → mở xem trực quan bằng mắt (`read_file`).

## 1. Kiểm tra cấu trúc tự động

```bash
# Kiểm tra cú pháp XML, tham chiếu source/target, kích thước hộp
python path/to/skills/technical-diagrams-drawio/scripts/validate_drawio.py docs/diagrams/<ten_file>.drawio

# Thêm cờ --bce cho Biểu đồ cộng tác BCE, --erd cho ERD, --mono cho chuẩn phông Times New Roman & đơn sắc #000000
python path/to/skills/technical-diagrams-drawio/scripts/validate_drawio.py docs/diagrams/*.drawio --mono
python path/to/skills/technical-diagrams-drawio/scripts/validate_drawio.py docs/diagrams/<file_comm>.drawio --bce --mono
python path/to/skills/technical-diagrams-drawio/scripts/validate_drawio.py docs/diagrams/<file_erd>.drawio --erd --mono
```

## 2. Xuất ảnh SVG sạch & PNG sắc nét

- **Ưu tiên Playwright Chromium/Edge** (`render_svg_to_png.mjs`) khi xuất `.svg` sang `.png` QA:
  ```bash
  node path/to/skills/technical-diagrams-drawio/scripts/render_svg_to_png.mjs docs/diagrams/svg/<file>.svg docs/diagrams/qa
  ```
  - Lý do: trên Windows, Inkscape CLI đôi khi gặp lỗi răng cưa/nhòe chữ khi `<rect>` dùng `stroke-dasharray` chồng dưới nhãn chữ có `fill-opacity < 1`. Chromium/Edge render SVG chuẩn xác 100%.
- **Mẹo tạo SVG sạch ngay từ gốc:**
  - Luôn đặt `<rect x="0" y="0" width="100%" height="100%" fill="#FFFFFF"/>` ở dòng đầu để nền ảnh không bị trong suốt.
  - Hộp nền phía sau nhãn thông điệp nên dùng `fill="#FFFFFF"` đặc (`fill-opacity="1"`), tránh để đường nối hoặc viền vùng nét đứt xuyên qua chữ.
  - Loại bỏ khối cảnh báo `"Text is not SVG - cannot display"` (chữ Arial) khỏi file `.svg` nếu xuất từ draw.io khi bật `foreignObject`.
- **Nếu cần xuất trực tiếp từ `.drawio` bằng draw.io Desktop CLI** (khi máy có cài draw.io):
  ```bash
  draw.io -x -f svg -o <out.svg> <in.drawio>
  ```

## 3. Checklist QA trực quan bắt buộc khi mở file PNG

Dùng `read_file` mở từng `.png` vừa xuất và kiểm tra đủ 7 tiêu chí:

1. **Không cắt chữ / mất dấu tiếng Việt:** Tiêu đề, nhãn đối tượng, tham số hàm và `[guard]` hiển thị đầy đủ dấu, không bị tràn khỏi khung.
2. **Không đè chữ lên nhau hoặc đè lên hình:** Các hộp nhãn thông điệp không chạm vào nhau, không đè lên biểu tượng BCE hoặc nhãn tên đối tượng ở dưới biểu tượng.
3. **Đường liên kết sạch sẽ:** Hạn chế tối đa đường cắt chéo; đường nối không đi xuyên qua thân hình/hộp của đối tượng không liên quan.
4. **Đúng ký hiệu từng loại sơ đồ:**
   - Collaboration BCE: đường nối **không có mũi tên**, mũi tên thông điệp nhỏ nằm **song song bên cạnh**, không nối `Actor ↔ Entity` hay `Boundary ↔ Entity`.
   - Sequence: đầu lifeline BCE không bị kéo bẹt ngang, return message nét đứt.
   - Use Case: mũi tên `<<extend>>` trỏ từ mở rộng **về** gốc.
5. **Đánh số & thứ tự đọc hợp lý:** Số thứ tự thông điệp (`1`, `1.1`, `1.2`…) không trùng, không nhảy cóc, chiều mũi tên khớp bên gửi → bên nhận.
6. **Khớp 100% với code/docs thật:** Tên route API, tên hàm, tên bảng, tên sự kiện trùng khớp mã nguồn.
7. **Tỉ lệ khung hình vừa trang:** Chữ đủ lớn để đọc rõ khi thu nhỏ bằng khổ trang A4 dọc hoặc A4 ngang trong báo cáo Word/PDF.
