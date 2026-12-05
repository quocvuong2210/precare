# PreCare — Demo Readiness & Security Runbook (Story 9-2 / PRC-97)

Tài liệu hướng dẫn kiểm tra toàn diện hệ thống, chạy ẩn danh hóa PII trước khi trình diễn, rà soát bảo mật HTTPS/TLS và kịch bản Demo trực tiếp.

---

## 1. Khởi động & Kiểm tra Sức khỏe Hệ thống

```bash
docker compose up -d
```

Kiểm tra các dịch vụ đang hoạt động:
- **Backend API Gateway:** `http://localhost:8000/docs`
- **Analysis & ML Service (RACA-Net):** `http://localhost:8001/api/v1/health`
- **Web Doctor Portal:** `http://localhost:3000`
- **MinIO Console:** `http://localhost:9001`

---

## 2. Tài khoản Demo (Giữ nguyên Active)

Danh sách tài khoản đăng nhập xem tại [SEED_ACCOUNTS.md](file:///d:/IT/NCKH/precare/docs/SEED_ACCOUNTS.md) (mật khẩu mặc định: `password123`):
- **Bác sĩ chính:** `bacsi.leminh@phusantw.org`
- **Thai phụ chuẩn (Green):** `haiyen.le@gmail.com`
- **Thai phụ FGR (Red):** `thaochi.nguyen@gmail.com`
- **Thai phụ chờ duyệt OCR:** `minhthu.pham@gmail.com`
- **Admin:** `admin@precare.vn`

---

## 3. Chạy Script Ẩn danh hóa PII & Xuất Dữ liệu NCKH

Script mặc định chỉ ẩn danh hóa các hồ sơ đã xóa/kết thúc (`is_deleted=True` hoặc `status='terminated'`), **giữ nguyên các tài khoản Demo `active`** để trình diễn:

```bash
cd backend

# 1. Kiểm tra trước ở chế độ an toàn (không ghi DB)
python -m scripts.anonymize_pii --dry-run

# 2. Thực thi ẩn danh hóa & xuất file dataset sạch PII (zero-PII)
python -m scripts.anonymize_pii --apply --export-json ./exports/research_dataset.json
```

*(Chỉ dùng `--scope all_patients` sau khi kết thúc buổi Demo hoặc khi đóng băng dữ liệu NCKH.)*

---

## 4. Rà soát Bảo mật HTTPS/TLS & Security Headers

- **Backend FastAPI (`backend/app/main.py`):**
  - Đã bật middleware gắn `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cache-Control: no-store` cho `/api/*`, và `Strict-Transport-Security` khi `HTTPS_ENABLED=true` hoặc qua `X-Forwarded-Proto: https`.
  - Khi triển khai production, đặt `HTTPS_ENABLED=true`, `CORS_ORIGINS=https://<domain-web>`, và thay `JWT_SECRET_KEY` trong `.env`.
- **Nginx Web Doctor (`web_doctor/nginx.conf`) & Reverse Proxy TLS (`deploy/nginx/precare-tls.conf`):**
  - Đã tắt `server_tokens off`, gắn `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Content-Security-Policy: frame-ancestors 'none';`.
  - Cấu hình mẫu TLS 1.2/1.3 kèm redirect HTTP → HTTPS tại `deploy/nginx/precare-tls.conf`.

---

## 5. Kịch bản Demo Trực tiếp (5–7 phút)

1. **Đăng nhập Web Doctor** (`bacsi.leminh@phusantw.org`) → Xem **Dashboard** với KPI & hàng đợi cảnh báo Đỏ/Vàng.
2. **Mở hồ sơ Thai phụ FGR** (`thaochi.nguyen@gmail.com`) → Xem biểu đồ quỹ đạo tăng trưởng (5 dải bách phân vị 3rd–97th), cờ đỏ tụt > 20%ile, và **Disclaimer y tế cố định**.
3. **Xem trước & Xuất Báo cáo PDF (`PRC-83` & `PRC-87`):**
   - Xuất bản PDF chuyên môn cho Bác sĩ (5 biểu đồ vector + bảng chỉ số + sinh hiệu mẹ).
   - Chọn mẫu giản lược cho Thai phụ (`report_type="patient"`) với lời dặn thăm khám dễ hiểu.
4. **Duyệt phiếu OCR** (`minhthu.pham@gmail.com`) → Kiểm tra kết quả bóc tách và L5 Safety Fusion (`max(rule, model)`).
