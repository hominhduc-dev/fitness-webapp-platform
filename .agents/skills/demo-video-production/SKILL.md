---
name: demo-video-production
description: >-
  End-to-end workflow for producing polished dual-screen (Desktop Web + Mobile PWA)
  product demo videos with Playwright recording, Vertical Timeline & role-transition
  slides, Vietnamese VieNeu-TTS narration locked to screen beats, FFmpeg assembly,
  and visual verification. Use when the user asks to record, narrate, dub, or
  rebuild a full demo video from start to finish.
---

# Quy trình làm video demo sản phẩm từ đầu đến cuối

## Bước 1: Kiểm tra môi trường & chất lượng màn hình
1. Đảm bảo server Web/API hoạt động ổn định, dữ liệu seed sạch và không còn route 404 (đặc biệt trên Mobile viewport).
2. Kiểm tra các màn hình trọng tâm (báo cáo, dẫn đường sơ đồ, cảnh báo khẩn cấp realtime…) hiển thị dữ liệu thật trước khi quay.
3. Chuẩn bị công cụ trong thư mục scratch: `playwright`, `ffmpeg`/`ffprobe`, Python `3.10+`, và VieNeu-TTS (`vieneu` offline v3 Turbo hoặc Cloud API v4 qua biến môi trường `VIENEU_API_KEY` — tuyệt đối không lưu API key vào Git).

## Bước 2: Quay bản thô Desktop + Mobile & ghi mốc thời gian
1. Mở 2 browser context song song trong một script Playwright:
   - Desktop: `1364x926`, Mobile: `426x940` (đặt `recordVideo`).
   - Quay riêng các kịch bản tương tác chéo (ví dụ Quản lý phát cảnh báo khẩn → Mobile tự bật thẻ đỏ qua Socket.IO không cần reload).
2. Gọi hàm `mark(stepIdx)` ngay trước mỗi thao tác chuyển trang/chức năng để xuất `timeline.json`.
3. Tuyệt đối không vẽ watermark hay checklist lên màn hình lúc quay thô để tái sử dụng bản `.webm`.

## Bước 3: Viết kịch bản TTS theo nhịp & sinh âm thanh (VieNeu-TTS)
1. Soạn lời thoại tách rời theo từng nhịp (tối ưu cách phát âm số/viết tắt tiếng Việt như `P.302` → `phòng ba linh hai`, `30s` → `ba mươi giây`):
   - **Mở đầu (3 slide):** Giới thiệu đề tài/sản phẩm, bài toán thực tế, giải pháp kiến trúc.
   - **Trước mỗi vai trò:** Một câu chuyển tiếp nêu rõ số lượng chức năng (*"Tiếp theo, em xin chuyển qua chức năng của vai trò..., ở màn hình vai trò ... có tất cả N chức năng chính..."*).
   - **Từng bước trong vai trò & kịch bản realtime:** Mỗi lần chuyển màn hình = 1 beat thoại ngắn (`3–6s`).
   - **Kết thúc:** Tóm lược giá trị cốt lõi & lời cảm ơn.
2. Sinh từng file `.wav` bằng [prepare-timeline-beats.py](./scripts/prepare-timeline-beats.py) (ưu tiên **VieNeu v4** qua `VIENEU_API_KEY` như `nhat-phong`, hoặc `Vieneu()` offline với `Quang Sơn`/`Hải Đăng`), cache sẵn trên đĩa theo tên beat để lần dựng lại không phải tổng hợp lại.
3. Dùng `ffprobe` đo thời lượng từng `.wav`, tính thời lượng mỗi phân đoạn video (`seg_dur = max(raw_dur, tts_dur / tempo + 0.45)`) và xuất `timeline-synced.json` chứa đồng hồ toàn cục (`mm:ss`) cho từng bước.

## Bước 4: Render khung nền, Slide chuyển vai trò & Vertical Timeline
1. Dùng Playwright và [render-timelines.mjs](./scripts/render-timelines.mjs) dựng ảnh tĩnh `1920x1080` (nền `bg-dual.png`, bo góc `mobile-mask.png`, slide mở đầu/kết thúc) và các **Role Transition Slides** liệt kê trước toàn bộ chức năng với chấm chờ rỗng.
2. Dựng bộ ảnh **Vertical Timeline** (`580x390` nền đặc `#0e1726` để không xuyên chữ bên dưới) theo đúng cấu trúc `<ol>`:
   - `<TimelineOppositeContent>`: `<time datetime>` căn phải theo đồng hồ video thật (`mm:ss`).
   - `<TimelineDot>`: chấm đặc màu vai trò cho bước đã qua, chấm rỗng có quầng sáng (`loading: true`) cho bước đang chạy, chấm mảnh cho bước sắp tới.
   - `<TimelineConnector>`: nối giữa các chấm và **dừng tại chấm cuối cùng**.

## Bước 5: Ghép video FFmpeg & đồng bộ âm thanh
1. Chạy [compose-timeline-video.py](./scripts/compose-timeline-video.py) để cắt từng lát video Desktop và Mobile theo `raw_t0 → raw_t1` và co giãn mượt `setpts=(seg_dur/raw_dur)*PTS`, nối `concat` lại cho từng vai trò.
2. Ghép lên nền `bg-dual.png` (`36:98` cho Desktop, `1444:70` + `alphamerge` `mobile-mask.png` cho Mobile) và phủ Timeline PNG theo đúng `enable='between(t, ts, te)'`.
3. Nối các slide mở đầu, slide chuyển vai trò, clip vai trò và slide kết bằng `xfade=transition=fade:duration=0.45`.
4. Tạo nhạc nền ambient nhẹ (`48000 Hz` stereo, `volume=0.38`) và trộn toàn bộ beat thoại bằng `aresample=48000,atempo=...,adelay=ms|ms,volume=1.50` rồi `amix` + `afade` cuối video. Chỉ xuất **1 file `.mp4` chính duy nhất** (`h264` + `aac` 48kHz + `-movflags +faststart`).

## Bước 6: Kiểm chứng hậu kỳ trước khi bàn giao
1. Chạy `ffprobe` xác nhận video có đủ cả luồng `h264` (`1920x1080`) và `aac` (`48000 Hz`).
2. Trích xuất ít nhất 3–4 khung hình kiểm tra (`ffmpeg -ss <t> -frames:v 1`) ở slide chuyển tiếp, cảnh có Timeline và cảnh kết thúc để nhìn trực tiếp đảm bảo không lệch khung, không xuyên chữ và khớp hành động.
