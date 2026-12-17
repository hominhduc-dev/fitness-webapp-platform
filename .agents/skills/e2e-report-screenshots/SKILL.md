---
name: e2e-report-screenshots
description: >-
  Run Playwright responsive audits and automated E2E workflows to capture
  authentic Desktop and Mobile screenshots of real running web apps for technical
  reports and documentation. Use when collecting UI evidence or verifying layout
  integrity across viewports before embedding screenshots in reports or videos.
---

# Tự động kiểm tra tràn ngang & chụp ảnh màn hình thật cho báo cáo

## 1. Quy trình rà soát giao diện đa kích thước
1. Khởi chạy server ứng dụng (API + Web) với dữ liệu seed chuẩn demo.
2. Dùng Playwright quét toàn bộ danh sách route ở các kích thước màn hình (`360`, `768`, `1024`, `1440 px`):
   - Đo `documentElement.scrollWidth > clientWidth` và các phần tử ngoài vùng cuộn ngang bị tràn khung.
   - Tham khảo [check-responsive.mjs](./scripts/check-responsive.mjs).
3. Sửa dứt điểm các route lỗi 404 hoặc tràn ngang trước khi chụp ảnh cho báo cáo hoặc quay video demo.

## 2. Chụp ảnh màn hình phục vụ báo cáo
- Chụp theo từng vai trò/nghiệp vụ trên **Desktop (`1280–1440 px`)** và **Mobile (`390–430 px`)**, đợi `networkidle` và trạng thái dữ liệu thật render hoàn tất (không chụp lúc skeleton đang tải hoặc còn trạng thái lỗi giả).
- Đặt tên file nhất quán theo nhóm (ví dụ `docs/screenshots/admin-*.png`, `docs/screenshots/mobile-*.png`) để script xuất báo cáo Word tự động ghép cặp hoặc tạo dải ảnh Mobile 2–3 màn hình cạnh nhau.
- Luôn mở xem lại các ảnh đã chụp bằng mắt trước khi chèn vào báo cáo.
