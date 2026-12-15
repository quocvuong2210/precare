# API CONTRACT & INTERFACE SPECIFICATION
## PRC-84: Clinical PDF Report Export & MinIO/S3 Pre-signed Delivery

- **Mã Task:** PRC-84
- **Module:** M-RECORD & M-REPORT (Kết xuất Báo cáo Lâm sàng PDF)
- **Authentication:** Bearer JWT (`Authorization: Bearer <access_token>`)
- **RBAC.** Bác sĩ chỉ được xuất hoặc tải PDF khi `profile.primary_doctor_id == current_user.id`. Thai phụ chỉ được xuất hoặc tải PDF khi `profile.patient_id == current_user.id`. Yêu cầu ngoài phạm vi trả `403 Forbidden`. Quản trị viên giữ quyền hiện có.

---

## 1. Kết xuất báo cáo PDF & lưu lên MinIO/S3
### `POST /api/v1/records/{record_id}/export-pdf` (Alias: `POST /api/records/{record_id}/export-pdf`)

Sinh báo cáo lâm sàng PDF (A4) gồm thông tin hồ sơ thai kỳ, nhận định cảnh báo tầng L5, bảng theo dõi sinh trắc & Delta quỹ đạo tăng trưởng, lưu lên MinIO/S3 tại `clinical-reports/{patient_id}/{pregnancy_profile_id}/{report_id}.pdf` và trả về Pre-signed URL ngắn hạn.

- **Path Parameter:** `record_id` (`UUID`, required)
- **Request Body (`ReportExportRequest`, optional):**
```json
{
  "standard": "intergrowth_21st",
  "version": "v1.0",
  "expires_in_seconds": 1800,
  "report_type": "doctor"
}
```
- `report_type` (`"doctor" | "patient"`, optional): Mặc định `"patient"` nếu người gọi là `pregnant_woman`, mặc định `"doctor"` nếu người gọi là `doctor`/`admin` (bác sĩ có thể truyền `"patient"` để xuất bản giản lược gửi thai phụ; thai phụ truyền `"doctor"` sẽ bị từ chối `403 Forbidden`).

#### Response `200 OK` (`ReportExportResponse`)
```json
{
  "report_id": "a71b2c40-7d1e-4b3a-9c5a-2b7a9e1f0099",
  "pregnancy_profile_id": "2c92d8d7-8486-45a2-8d5c-5e0f5b5d0f21",
  "patient_id": "8e357022-c66b-4ad7-96d8-3081a9588f50",
  "storage_key": "clinical-reports/8e357022-c66b-4ad7-96d8-3081a9588f50/2c92d8d7-8486-45a2-8d5c-5e0f5b5d0f21/a71b2c40-7d1e-4b3a-9c5a-2b7a9e1f0099.pdf",
  "download_url": "http://localhost:9000/precare-paraclinical-docs/clinical-reports/...?X-Amz-Signature=...",
  "expires_in_seconds": 1800,
  "file_size_bytes": 42815,
  "generated_at": "2026-11-30T05:55:00Z",
  "standard": "intergrowth_21st",
  "lms_version": "v1.0",
  "report_type": "doctor"
}
```
- **Error Responses:**
  - `403 Forbidden` khi bác sĩ hoặc thai phụ truy cập hồ sơ ngoài phạm vi.
  - `404 Not Found`: Không tìm thấy `pregnancy_profile`.
  - `503 Service Unavailable`: Lỗi kết nối hoặc ghi file lên MinIO/S3.

---

## 2. Tải trực tiếp luồng PDF (Streaming Fallback)
### `GET /api/v1/records/{record_id}/export-pdf/download`

- **Query Params:** `standard` (`intergrowth_21st | hadlock`), `version` (default `"v1.0"`), `report_type` (`doctor | patient`, optional — mặc định theo vai trò).
- **Response `200 OK`:** `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="precare-report-{record_id}.pdf"`.
