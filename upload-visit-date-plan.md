# Plan: Hiển thị và Cho phép Chỉnh sửa Ngày khám khi Upload Phiếu khám

## Goal
Hiển thị rõ ràng và cho phép bác sĩ chọn/chỉnh sửa **Ngày khám thực hiện (`visitDate`)** xuyên suốt cả 3 bước của quy trình upload & đối chiếu (`Step1Upload` → `Step2Review` → `Step3Approval`), đồng thời chuẩn hóa mọi định dạng ngày OCR trả về.

## Current State (Kết quả khảo sát)
- **Đã có một phần ở Bước 2 ([Step2Review.tsx](file:///d:/IT/NCKH/precare/web_doctor/src/components/ocr-workflow/Step2Review.tsx#L535-L548)):** Có `<input type="date" value={extractionData.visitDate} />`, nhưng nằm ẩn bên trong accordion **Section I (Sinh hiệu)** nên dễ bị bỏ sót; nếu OCR không đọc được ngày thì hiện `"Chưa xác định ngày khám"`.
- **Chưa có ở Bước 1 ([Step1Upload.tsx](file:///d:/IT/NCKH/precare/web_doctor/src/components/ocr-workflow/Step1Upload.tsx)):** Chưa có ô chọn ngày khám mặc định khi tải tệp lên.
- **Chưa có ở Bước 3 ([Step3Approval.tsx](file:///d:/IT/NCKH/precare/web_doctor/src/components/ocr-workflow/Step3Approval.tsx)):** Chưa hiển thị `visitDate` trong banner tóm tắt trước khi lưu EMR.
- **Chuẩn hóa ngày OCR ([ingest.service.ts](file:///d:/IT/NCKH/precare/web_doctor/src/services/ingest.service.ts#L402-L411)):** Mới hỗ trợ `DD/MM/YYYY` và `YYYY-MM-DD`, chưa xử lý các biến thể như `DD-MM-YYYY`, `YYYY/MM/DD`, hoặc `D/M/YYYY`.

## Tasks
- [ ] **Task 1: Thêm chọn Ngày khám ở Bước 1 (`Step1Upload.tsx` & `UploadVerificationWizard.tsx`)**
  - Thêm state `visitDate` (mặc định ngày hôm nay `YYYY-MM-DD`) và `<input type="date" max={todayIso} />` bên cạnh dropdown chọn thai phụ trong `Step1Upload.tsx`.
  - Truyền `visitDate` vào `UploadVerificationWizard.tsx` để làm giá trị fallback khi `mapFileDetailToExtractionData` không trích xuất được ngày từ OCR.
  - → **Verify:** Mở `+ Tải phiếu mới`, thấy ô `Ngày khám` mặc định hôm nay và đổi được ngày trước khi bấm Bắt đầu trích xuất.

- [ ] **Task 2: Mở rộng chuẩn hóa ngày OCR (`ingest.service.ts`)**
  - Hỗ trợ thêm `D/M/YYYY`, `DD-MM-YYYY`, `YYYY/MM/DD` trong `mapFileDetailToExtractionData` để chuyển chính xác về `YYYY-MM-DD`.
  - → **Verify:** Kiểm tra hàm parse ngày với các chuỗi `'4/12/2026'`, `'04-12-2026'`, `'2026/12/04'` đều ra `'2026-12-04'`.

- [ ] **Task 3: Đưa ô chỉnh sửa Ngày khám ra vị trí dễ thấy ở Bước 2 (`Step2Review.tsx`)**
  - Đặt `<input type="date" max={todayIso} />` ngay trong thẻ **Quy tắc ghép phiên khám (Visit Grouping)** ở đầu Bước 2 (thay cho badge tĩnh), đồng bộ hai chiều với `extractionData.visitDate` (không cần mở Section I mới thấy).
  - → **Verify:** Vào Bước 2 (cả từ Upload mới lẫn từ `Duyệt & Đối chiếu` trên hàng đợi), thấy ngay ô chọn ngày khám ở đầu trang và chỉnh sửa được trực tiếp.

- [ ] **Task 4: Hiển thị Ngày khám ở Bước 3 (`Step3Approval.tsx`)**
  - Hiển thị `Ngày khám: DD/MM/YYYY` trong File Metadata Banner của `Step3Approval.tsx` (kèm nút quay lại Bước 2 nếu cần sửa).
  - → **Verify:** Chuyển sang Bước 3, thấy ngày khám đã chọn/chỉnh sửa ở Bước 2 hiển thị đúng trên banner tóm tắt.

- [ ] **Task 5: Kiểm chứng Build & Luồng lưu (`web_doctor/`)**
  - Chạy `npm run build` (`tsc && vite build`) trong `web_doctor/` và kiểm tra payload `checkup_date` / `visit_date` gửi về Backend trong `UploadVerificationWizard.tsx`.
  - → **Verify:** `npm run build` thoát mã `0`, không có lỗi TypeScript.

## Done When
- [ ] Bác sĩ thấy và chỉnh sửa được ngày khám ở cả Bước 1, đầu Bước 2, và xem lại được ở Bước 3 trước khi lưu.
- [ ] `npm run build` trong `web_doctor/` pass không lỗi.
