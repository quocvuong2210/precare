# Design Document: Bộ lọc An toàn Chặn Sinh Tên Thuốc / Chẩn đoán & Disclaimer Y tế Cố định (Backend)

- **Date:** 2026-12-04
- **Status:** Approved
- **Target Modules:** `backend/app/services/safety_text_filter.py` (new), `safety_fusion_service.py`, `clinical_rule_engine.py`, `analysis_client.py`, `pdf_report_service.py`, `backend/app/schemas/analysis.py`

---

## 1. Mục tiêu
Đảm bảo mọi văn bản diễn giải lâm sàng (`explanation_doctor`, `explanation_patient`) và mọi phản hồi phân tích / báo cáo PDF do Backend lưu trữ hoặc trả về:
1. **Không bao giờ chứa tên thuốc, hoạt chất, liều kê đơn hoặc hướng dẫn dùng thuốc.**
2. **Không bao giờ đưa ra câu khẳng định chẩn đoán bệnh lý thay bác sĩ.**
3. **Luôn gắn cố định `MANDATORY_DISCLAIMER`** (không cho phép rỗng hoặc bị ghi đè mất).

## 2. Kiến trúc & Luồng xử lý
- **Module lõi (`backend/app/services/safety_text_filter.py`):**
  - `MANDATORY_DISCLAIMER`: Hằng số chuẩn dùng chung toàn Backend.
  - `sanitize_clinical_text(text: Optional[str], *, audience: Literal["doctor", "patient"], fallback_text: str) -> FilterResult`:
    - Tách văn bản thành các câu (theo `.`, `!`, `?`, `;`, `\n`).
    - Kiểm tra từng câu qua 3 nhóm luật regex/từ điển (không phân biệt hoa thường, hỗ trợ Việt & Anh):
      1. **Drug / Medication Lexicon:** Các thuốc/hoạt chất sản khoa & phổ biến (`aspirin`, `lovenox`, `enoxaparin`, `progesterone`, `duphaston`, `utrogestan`, `oxytocin`, `nifedipine`, `methyldopa`, `labetalol`, `magnesium sulfate`, `betamethasone`, `dexamethasone`, `paracetamol`, `acetaminophen`, `ibuprofen`, `insulin`, `metformin`, `amoxicillin`, `ampicillin`, `ceftriaxone`, `thuốc giảm co`, `thuốc nội tiết`, `kháng sinh`, ...).
      2. **Dosage / Prescription Patterns:** Cú pháp liều lượng & đường dùng (`\d+\s*(mg|mcg|g|ml|ui|iu)\b`, `viên/ngày`, `viên/lần`, `uống\s+\d+`, `tiêm\s+(bắp|tĩnh mạch)`, `kê đơn`, `chỉ định dùng thuốc`, `prescribe`, `dosage`).
      3. **Definitive Diagnosis Patterns:** Cụm từ khẳng định chẩn đoán thay bác sĩ (`chẩn đoán xác định`, `kết luận\s+(bị|mắc)`, `thai phụ\s+(bị|mắc)\s+bệnh`, `khẳng định\s+(bị|mắc)`, `diagnosed with`, `confirmed diagnosis`).
    - Loại bỏ câu vi phạm, giữ lại câu an toàn. Nếu toàn bộ câu đều vi phạm hoặc kết quả rỗng, trả về `fallback_text` (hoặc thông điệp an toàn mặc định).
    - Nếu có ít nhất 1 câu bị lọc, nối thêm câu nhắc an toàn trung tính (nếu chưa có) và ghi `logger.warning` (chỉ ghi metadata `audience` & `reasons`, **zero PII**).
  - `enforce_mandatory_disclaimer(disclaimer: Optional[str]) -> str`: Luôn trả về `MANDATORY_DISCLAIMER`.
- **Điểm tích hợp bắt buộc:**
  1. `safety_fusion_service.py`: Lọc `doctor_exp` và `patient_exp` trước khi lưu `AnalysisResult`, ép `disclaimer_text=MANDATORY_DISCLAIMER`.
  2. `clinical_rule_engine.py`: Dùng `MANDATORY_DISCLAIMER` từ `safety_text_filter.py` và lọc `summary.explanation_*` trước khi lưu/trả về.
  3. `analysis_client.py`: Lọc `details["explanation_doctor"]` / `details["explanation_patient"]` trong `_parse_analysis_service_response` và gắn `disclaimer_text=MANDATORY_DISCLAIMER` vào `InternalAnalysisResponse`.
  4. `pdf_report_service.py`: Dùng `enforce_mandatory_disclaimer(...)` cho cả mẫu Bác sĩ và mẫu Thai phụ.
