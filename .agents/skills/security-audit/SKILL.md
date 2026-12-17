---
name: security-audit
description: >-
  Audit source repositories, reports, and demo assets before reporting or
  deployment — scan for leaked API keys/secrets, verify .gitignore/.env hygiene,
  inspect OWASP Top 10 risks, check Auth/RBAC/IDOR and CORS/security headers,
  and run dependency vulnerability audits. Use before committing, publishing
  reports, generating demo assets, or deploying.
---

# Kiểm tra Bảo mật & Rà soát trước khi Báo cáo / Deploy

Kỹ năng này cung cấp quy trình kiểm toán bảo mật có hệ thống cho cả mã nguồn ứng dụng lẫn tài liệu đầu ra (`.md`, `.docx`, `.png`, video demo), giúp phát hiện sớm rủi ro trước khi đẩy lên GitHub, xuất báo cáo hoặc triển khai production.

## 1. Quét lộ Secret, API Key & vệ sinh Git
1. **Chạy công cụ quét tự động (chỉ dùng Python chuẩn, không lộ giá trị thật ra log):**
   ```powershell
   python path/to/skills/security-audit/scripts/scan_secrets.py --root .
   ```
2. **Kiểm tra cấu hình Git & môi trường:**
   - Đảm bảo `.gitignore` chặn `.env`, `.env.*`, `*.pem`, `*.key`, file chứng chỉ và log chứa token.
   - Đảm bảo mọi key nhạy cảm (API key, JWT secret, DB password, webhook secret) được nạp từ biến môi trường (`os.environ` / `process.env`), không hardcode trong mã nguồn, script demo hay file cấu hình commit lên Git.
   - Kiểm tra lịch sử commit gần nhất nếu từng lỡ lưu secret để xoay vòng (rotate) key ngay lập tức.

## 2. Kiểm tra Xác thực (Auth), Phân quyền (RBAC/IDOR) & CORS
1. **Xác thực & Phiên làm việc:**
   - Secret ký JWT/session đủ mạnh, không dùng fallback yếu (`|| "secret"` / `"dev-key"`) trong production.
   - Cookie phiên/refresh token bật `HttpOnly`, `Secure` (production) và `SameSite` phù hợp.
   - Password được băm bằng thuật toán chuyên dụng (`bcrypt`, `argon2`, `scrypt`), không lưu plain-text hay MD5/SHA1.
2. **Phân quyền & IDOR (Broken Object Level Authorization):**
   - Mọi endpoint quan trọng đều qua middleware xác thực **và** kiểm tra vai trò (`RBAC`).
   - Mọi thao tác đọc/sửa/xóa theo `id` phải kiểm tra quyền sở hữu tài nguyên (hoặc phạm vi tenant/khoa/phòng), không tin `userId`/`role` gửi từ client body.
3. **CORS & Security Headers:**
   - Không cấu hình `Access-Control-Allow-Origin: *` kết hợp `credentials: true`. Whitelist rõ domain frontend được phép.
   - Kiểm tra các header bảo vệ cơ bản (`X-Content-Type-Options: nosniff`, `X-Frame-Options` hoặc `frame-ancestors`, `CSP`, `HSTS` khi chạy HTTPS) và rate limit cho login/OTP/endpoint tốn tài nguyên.

## 3. Rà soát OWASP Top 10 & Xử lý Đầu vào
- **Injection (SQL / NoSQL / Command):** Luôn dùng parameterized query / ORM binding; tránh nối chuỗi vào query hoặc truyền input người dùng vào shell (`shell=True`, `exec`).
- **XSS & Path Traversal:** Không render HTML thô từ dữ liệu người dùng chưa sanitize (`dangerouslySetInnerHTML`, `v-html`); kiểm tra đường dẫn upload/download file bằng `basename` + kiểm tra thư mục gốc (`resolve().relative_to(base_dir)`).
- **Upload File & SSRF:** Giới hạn dung lượng, kiểm tra phần mở rộng/MIME thực tế; chặn URL nội bộ (`127.0.0.1`, `169.254.169.254`, dải private IP) nếu server fetch URL từ người dùng.
- **Error Handling:** Không trả stack trace, câu SQL hoặc biến môi trường trong response lỗi ở môi trường production.

## 4. Audit Dependency & Supply Chain
Chạy kiểm tra lỗ hổng thư viện theo hệ sinh thái dự án:
```powershell
# Node.js / npm
npm audit --omit=dev

# Python (nếu đã cài pip-audit)
pip-audit
```
Ưu tiên xử lý các CVE mức `Critical` và `High`, kiểm tra sự tồn tại của lockfile (`package-lock.json`, `pnpm-lock.yaml`, `poetry.lock`).

## 5. Kiểm tra an toàn riêng cho Báo cáo & Video Demo
- Rà soát ảnh chụp màn hình (`docs/screenshots/*.png`), file báo cáo (`docs/report.md`, `.docx`, `.pdf`) và kịch bản TTS/video:
  - Không để lộ API key thật, JWT token thật, mật khẩu thật, hoặc dữ liệu cá nhân nhạy cảm (CCCD, SĐT/email người dùng thật) trên màn hình chụp/quay.
  - Nếu dùng tài khoản demo để chụp/quay, chỉ dùng dữ liệu seed giả lập và ghi rõ phạm vi dữ liệu thử nghiệm.

## 6. Định dạng báo cáo kết quả Security Audit
Mỗi phát hiện cần ghi rõ 4 thông tin theo mức độ (`CRITICAL` → `HIGH` → `MEDIUM` → `LOW`):
1. **Vị trí:** `<file>:<line>` hoặc tên endpoint / cấu hình.
2. **Mô tả rủi ro:** Vấn đề cụ thể và kịch bản tấn công có thể xảy ra.
3. **Bằng chứng đã che nhạy cảm:** Đoạn cấu hình hoặc preview đã mask (tuyệt đối không in nguyên secret).
4. **Hướng khắc phục cụ thể:** Thay đổi mã nguồn/cấu hình cần làm ngay và cách kiểm chứng lại.
