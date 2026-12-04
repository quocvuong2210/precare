# Design Document: PRC-87 — Template PDF Giản lược Thân thiện cho Thai phụ & Lời dặn Thăm khám

- **Story / Task:** Story 7-2 (`PRC-87`: `[BE] Dựng template PDF giản lược thân thiện cho Thai phụ & lời dặn thăm khám`)
- **Date:** 2026-12-04
- **Status:** Approved
- **Target Modules:** `backend/app/schemas/report.py`, `backend/app/services/pdf_report_service.py`, `backend/app/api/records.py`, `docs/API_Contract_Interface/API_Contract_PRC84_PDF_Export.md`

---

## 1. Mục tiêu
Cung cấp mẫu báo cáo PDF giản lược, ngôn ngữ ấm áp, dễ hiểu dành riêng cho **Thai phụ** (tái sử dụng ReportLab + `pdf_chart_builder.py`), kèm **lời dặn thăm khám của bác sĩ**, gợi ý lịch tái khám theo tam cá nguyệt, và các dấu hiệu cảnh báo sản khoa cần đi khám ngay.

## 2. Phân luồng API (`report_type`)
- Giữ nguyên 2 endpoint `POST /api/v1/records/{record_id}/export-pdf` và `GET /api/v1/records/{record_id}/export-pdf/download`.
- Bổ sung tham số tùy chọn `report_type: Optional[Literal["doctor", "patient"]]`:
  - `pregnant_woman`: mặc định `"patient"`; nếu cố truyền `"doctor"` trả `403 Forbidden`.
  - `doctor` / `admin`: mặc định `"doctor"`; có thể truyền `"patient"` để in bản gửi thai phụ.
- `ReportExportResponse` bổ sung trường `report_type: Literal["doctor", "patient"]`.

## 3. Cấu trúc Template Thai phụ (1–2 trang A4)
1. **Header & Thông tin mẹ & bé:** Tiêu đề `"SỔ THEO DÕI TĂNG TRƯỞNG THAI NHI — PRECARE"`, Tên mẹ, Tuổi thai hiện tại, Ngày dự sinh (EDD), Bác sĩ đồng hành.
2. **Tình trạng phát triển của bé:** Badge màu dịu (`Xanh` / `Vàng` / `Đỏ` với ngôn ngữ nhẹ nhàng) + diễn giải thân thiện từ `AnalysisResult.explanation_patient`. Tuyệt đối **không** hiển thị `explanation_doctor`, `Z-score`, `% xác suất bất thường`, hay chuỗi phiên bản `Rules`/`Model`.
3. **Biểu đồ cân nặng ước tính của bé (EFW):** 1 biểu đồ vector (`build_growth_chart_drawing`) với vùng xanh P10–P90 và nhãn `P3–P97`.
4. **Bảng tóm tắt các lần khám:** `Lần | Ngày khám | Tuổi thai | Cân nặng ước tính (g) | Nhận xét ngắn` (không hiển thị 4 chỉ số mm hay Z-score).
5. **Khung Lời dặn thăm khám & Dấu hiệu cần lưu ý:**
   - Lời dặn gần nhất từ `checkup.notes` (escape XML an toàn qua `_safe_para_text`).
   - Gợi ý lịch khám định kỳ theo tam cá nguyệt hiện tại (T1 / T2 / T3).
   - Danh sách dấu hiệu sản khoa cần đi khám ngay.
6. **Lưu ý y khoa (Disclaimer):** Từ `latest_analysis.disclaimer_text` hoặc disclaimer mặc định.
