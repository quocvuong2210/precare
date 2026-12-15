# API Contract: Doctor Dashboard Summary

## Endpoint
`GET /api/v1/dashboard/summary`

- **Auth / RBAC:** Bearer JWT (`RoleChecker(["doctor", "admin"])`)
- **Purpose:** Trả về toàn bộ dữ liệu tổng quan của **Doctor Dashboard** trong một request duy nhất (tránh N+1 API calls từ Frontend).

## Query Parameters

Với tài khoản bác sĩ, KPI, cảnh báo và hàng đợi OCR chỉ dùng dữ liệu của hồ sơ có `primary_doctor_id` trùng với tài khoản đăng nhập. Tài khoản quản trị giữ phạm vi tổng quan hiện có.
| Name | Type | Default | Constraints | Description |
| :--- | :--- | :--- | :--- | :--- |
| `alerts_limit` | `integer` | `8` | `1 <= alerts_limit <= 50` | Số lượng tối đa bản ghi trong hàng đợi cảnh báo bất thường gần đây |
| `queue_limit` | `integer` | `8` | `1 <= queue_limit <= 50` | Số lượng tối đa phiếu khám trong hàng đợi chờ xác nhận OCR |

## Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "kpis": {
      "active_pregnancies_count": 24,
      "total_pregnancies_count": 30,
      "red_alerts_count": 2,
      "yellow_alerts_count": 3,
      "total_alerts_count": 5,
      "pending_ocr_count": 4,
      "verified_ocr_count": 19
    },
    "abnormal_alerts": [
      {
        "pregnancy_profile_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
        "patient_name": "Nguyễn Thảo Chi",
        "ga_days": 228,
        "gestational_age_formatted": "32w4d",
        "severity": "red",
        "source": "trajectory",
        "detail": "Tụt >20 bách phân vị EFW",
        "detail_en": "EFW trajectory drop >20 %ile",
        "alert_date": "2026-12-01"
      }
    ],
    "pending_ocr_queue": [
      {
        "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
        "pregnancy_profile_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
        "checkup_id": null,
        "patient_name": "Nguyễn Thảo Chi",
        "gestational_age_formatted": "32w4d",
        "document_type": "ultrasound_report",
        "file_name": "Phieu_sieu_am_4D_32W.pdf",
        "file_type": "application/pdf",
        "file_size_bytes": 2457600,
        "status": "extracted",
        "extraction_method": "pdf_text_layer_fast_path",
        "ocr_confidence": 98.5,
        "uploaded_by_name": "BS. CKI. Trần Ngọc Thảo Vy",
        "created_at": "2026-12-04T06:30:00Z"
      }
    ]
  }
}
```
