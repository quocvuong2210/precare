# Design Document: Story 9-2 (PRC-97) — Ẩn danh hóa PII, Bảo mật HTTPS/TLS & Chuẩn bị Demo

- **Date:** 2026-12-05
- **Status:** Approved
- **Target Modules:** `backend/app/services/pii_anonymizer.py`, `backend/scripts/anonymize_pii.py`, `backend/app/core/config.py`, `backend/app/main.py`, `web_doctor/nginx.conf`, `deploy/nginx/precare-tls.conf`, `docs/DEMO_RUNBOOK.md`

---

## 1. Ẩn danh hóa PII (`pii_anonymizer.py` & `scripts/anonymize_pii.py`)
- **Phạm vi mặc định (`scope="deleted_or_terminated"`):** Chỉ ẩn danh hóa các `PregnancyProfile` có `is_deleted=True` hoặc `status="terminated"` (và `is_anonymized=False`). Giữ nguyên toàn bộ tài khoản Demo `active` trong `SEED_ACCOUNTS.md` để phục vụ trình diễn. Hỗ trợ tùy chọn `scope="all_patients"` khi cần ẩn danh toàn bộ.
- **Cơ chế ẩn danh:**
  - Sinh mã giả danh ổn định `anon-<8hex>` từ `user.id` (SHA-256).
  - Mask `User.email`, `User.full_name`, xóa `User.phone_number` nếu người dùng không còn hồ sơ active chưa ẩn danh nào.
  - Quét và che SĐT, email, CCCD/CMND (9–12 chữ số) trong `Checkup.notes` và `UploadedFile.ocr_raw_payload` (`raw_text`).
  - Đánh dấu `PregnancyProfile.is_anonymized = True` (mặc định hỗ trợ `dry_run=True` không ghi DB).
  - Xuất tùy chọn file JSON dataset NCKH sạch PII (`--export-json`).

## 2. Rà soát & Gia cố Bảo mật HTTPS/TLS & Security Headers
- **Backend FastAPI (`main.py`, `config.py`):**
  - Thêm middleware gắn `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cache-Control: no-store` cho `/api/*`, và `Strict-Transport-Security` khi `HTTPS_ENABLED=True` hoặc `X-Forwarded-Proto=https`.
  - Cấu hình `CORS_ORIGINS` qua biến môi trường thay vì hardcode `["*"]` ở production.
- **Nginx (`web_doctor/nginx.conf` & `deploy/nginx/precare-tls.conf`):**
  - Tắt `server_tokens off`, gắn security headers trên `web_doctor/nginx.conf`.
  - Tạo mẫu cấu hình reverse proxy TLS 1.2/1.3 (`deploy/nginx/precare-tls.conf`) với HTTP→HTTPS redirect, HSTS và `X-Forwarded-Proto`.

## 3. Chuẩn bị Demo (`docs/DEMO_RUNBOOK.md`)
- Tài liệu hướng dẫn khởi động stack, kiểm tra tài khoản seed, chạy kiểm thử ẩn danh hóa PII (`--dry-run` & `--export-json`), kiểm tra security headers, và kịch bản trình diễn trực tiếp.
