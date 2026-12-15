# Design: Xóa nút xác nhận trùng lặp ở Bước 3 đối chiếu OCR (`Step3Approval`)

## Mục tiêu & Lý do
- **Vấn đề:** Ở bước 3 (`Step3Approval`) của quy trình duyệt OCR cho bác sĩ, màn hình đang hiển thị 2 nút xác nhận gọi cùng một hàm `handleSave` với cùng điều kiện khóa (`disabled`):
  1. Nút `"Xác nhận & Đồng bộ vào Hồ sơ bệnh nhân"` nằm trong thẻ xác nhận bên phải (ngay dưới các checkbox cam kết chuyên môn).
  2. Nút `"Xác nhận & Lưu hồ sơ"` nằm ở thanh cuối trang bên phải.
- **Mục tiêu:** Chỉ giữ lại 1 nút xác nhận duy nhất để tránh gây nhầm lẫn cho bác sĩ.
- **Không nằm trong phạm vi (Non-goals):** Không thay đổi logic `handleSave`, không thay đổi các checkbox xác nhận (`isChecked1`, `isChecked2`, `gaMismatchConfirmed`), và không thay đổi nút `"Xem lại đối chiếu OCR"`.

## Phương án đã cân nhắc
1. **Giữ nút trong thẻ xác nhận bên phải, xóa nút ở thanh dưới cùng (Đã chọn):**
   - Nút nằm liền kề các checkbox xác nhận nên thao tác tự nhiên hơn; thanh dưới cùng giữ lại nút quay lại `"Xem lại đối chiếu OCR"`.
2. **Giữ nút ở thanh dưới cùng, xóa nút trong thẻ bên phải:**
   - Tách rời checkbox xác nhận và nút hành động chính, gây bất tiện khi thao tác ở thẻ trên.

## Thay đổi dự kiến
- **File:** `web_doctor/src/components/ocr-workflow/Step3Approval.tsx`
- Xóa khối render nút `"Xác nhận & Lưu hồ sơ"` ở thanh cuối trang (khoảng dòng 728–752).
- Giữ nguyên nút `"Xem lại đối chiếu OCR"` ở thanh cuối trang và nút `"Xác nhận & Đồng bộ vào Hồ sơ bệnh nhân"` trong thẻ xác nhận bên phải.
- Giữ nguyên import `CheckCircle2` vì vẫn được dùng ở dòng 531.

## Kiểm chứng
- Chạy `npm run build` (hoặc `npx tsc --noEmit`) trong `web_doctor/` để đảm bảo không có lỗi TypeScript/build.
