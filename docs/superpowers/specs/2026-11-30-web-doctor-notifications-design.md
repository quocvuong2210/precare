# Thiết kế Hệ thống Thông báo & Pop-up Toàn diện (`backend` + `web_doctor`)

**Ngày:** 2026-11-30  
**Phạm vi:** Backend Notification API + Event Hooks & Web Doctor Global Pop-up Toast + Notification Bell Center

---

## 1. Mục tiêu & Hiện trạng
- **Mục tiêu:** Mọi hoạt động trên `web_doctor` (thao tác của bác sĩ và sự kiện nghiệp vụ từ hệ thống) đều hiển thị **pop-up thông báo (Toast)** trực quan, đồng thời các sự kiện nghiệp vụ quan trọng được **lưu vào bảng `notifications`** và đồng bộ qua **chuông thông báo (`<Bell />`)** trên thanh header.
- **Hiện trạng:**
  - `init-db/01-init.sql` đã có bảng `notifications` (`id`, `user_id`, `title`, `content`, `is_read`, `type IN ('checkup_reminder', 'new_analysis', 'system')`, `scheduled_for`, `sent_at`, `created_at`).
  - `backend/app/` chưa có ORM model, schema, service, hay router cho `notifications`.
  - `web_doctor/src/App.tsx` có sẵn nút `<Bell />` tĩnh; các trang `Login`, `PatientDetail`, `PregnancyProfile`, `TestResults` đang tự dùng `toastMessage` cục bộ rời rạc.

---

## 2. Kiến trúc Backend (`backend/`)

Tuân thủ kiến trúc 3 tầng chuẩn (`Router -> Service -> ORM Model`, không dùng `repositories/`):

1. **ORM Model (`backend/app/models/notification.py`):**
   - Map chính xác với bảng `notifications` trong `init-db/01-init.sql`.
   - `type`: `'checkup_reminder' | 'new_analysis' | 'system'`.
2. **Pydantic v2 Schemas (`backend/app/schemas/notification.py`):**
   - `NotificationResponse`, `NotificationListResponse` (`items`, `total`, `unread_count`), `NotificationMarkReadResponse`.
3. **Service (`backend/app/services/notification_service.py`):**
   - `create_notification(db, user_id, title, content, notification_type="system", sent_at=...)`: helper an toàn (không chứa PII nhạy cảm trong log, bọc try/except để lỗi tạo notification không làm hỏng giao dịch nghiệp vụ chính).
   - `notify_doctors(db, title, content, notification_type="system")`: gửi thông báo tới các tài khoản `doctor` đang active khi có sự kiện chung (hoặc gửi trực tiếp cho `current_user.id` / `patient_id` tùy ngữ cảnh).
   - `list_user_notifications(db, user_id, unread_only, limit, offset)`
   - `mark_notification_read(db, notification_id, user_id)`
   - `mark_all_notifications_read(db, user_id)`
4. **API Router (`backend/app/api/notifications.py`, prefix `/api/v1/notifications`):**
   - `GET /api/v1/notifications`: Danh sách thông báo của `current_user` + `unread_count`.
   - `PATCH /api/v1/notifications/{notification_id}/read`: Đánh dấu 1 thông báo đã đọc (kiểm tra ownership `user_id == current_user.id`).
   - `PATCH /api/v1/notifications/read-all`: Đánh dấu toàn bộ thông báo của `current_user` đã đọc.
5. **Tích hợp Event Hooks tạo Notification ở Backend:**
   - **Hồ sơ thai kỳ (`pregnancy.py`):** Khi tạo mới hoặc cập nhật hồ sơ thai kỳ.
   - **Khám thai (`checkup.py`):** Khi tạo mới lần khám (`checkup_reminder` / `system`).
   - **Số hóa & Duyệt OCR (`ingest.py` & `tasks.py`):** Khi upload/OCR hoàn tất hoặc bác sĩ duyệt kết quả vào hồ sơ.
   - **Phân tích lâm sàng L5 (`safety_fusion_service.py` / `clinical_rule.py`):** Khi có cảnh báo mức `yellow` hoặc `red` (`new_analysis`).
   - **Yêu cầu xóa hồ sơ (`deletion_request.py`):** Khi có yêu cầu xóa mới hoặc khi yêu cầu được duyệt/từ chối (`system`).
6. **API Contract (`docs/API_Contract_Interface/`):**
   - Bổ sung tài liệu `API_Contract_Notifications.md` theo đúng quy tắc trong `AGENTS.md`.

---

## 3. Kiến trúc Frontend (`web_doctor/`)

1. **Types & Service:**
   - `web_doctor/src/types/notification.types.ts`: Khai báo strict TypeScript interfaces khớp 100% Pydantic schemas (zero `any`).
   - `web_doctor/src/services/notification.service.ts`: Gọi `/notifications`, `/notifications/{id}/read`, `/notifications/read-all` qua `api` Axios instance.
2. **Global Notification & Pop-up Context (`web_doctor/src/context/NotificationContext.tsx`):**
   - Quản lý hàng đợi **Pop-up Toast** (`success`, `error`, `warning`, `info`) với API `notify.success()`, `notify.error()`, `notify.warning()`, `notify.info()`.
   - Khi đã đăng nhập (`precare_token`), **polling** `GET /api/v1/notifications` mỗi 15 giây (chỉ khi tab active). Nếu phát hiện thông báo mới từ backend (so sánh `created_at` / `id` chưa từng thấy trong phiên), tự động bật **Pop-up Toast** tương ứng (`new_analysis` $\rightarrow$ `warning`/`info`, `system` $\rightarrow$ `info`, `checkup_reminder` $\rightarrow$ `info`).
3. **UI Components:**
   - `web_doctor/src/components/ToastContainer.tsx`: Hiển thị stack pop-up ở góc trên bên phải (`z-50`), có icon phân loại màu rõ ràng, nút đóng, thanh tiến trình tự ẩn (4–5s).
   - `web_doctor/src/components/NotificationBell.tsx`: Gắn vào header `App.tsx` thay cho nút chuông tĩnh; hiển thị badge số lượng chưa đọc, dropdown danh sách thông báo, nút "Đánh dấu tất cả đã đọc", click từng item để đánh dấu đã đọc.
4. **Phủ Pop-up cho mọi hoạt động trong `web_doctor`:**
   - `Login`, `Register`, `ForgotPassword`, `ResetPassword`, Logout (`App.tsx`).
   - `PregnancyProfile` (tạo mới, cập nhật, lỗi).
   - `PatientDetail` (đổi trạng thái, lưu kết quả, gửi yêu cầu xóa, lỗi).
   - `VisitTimeline` (thêm lần khám mới, lỗi).
   - `TestResults` (upload OCR, duyệt hồ sơ, xóa phiếu, retry OCR, lỗi).
   - `DeletionRequestsReview` (phê duyệt, từ chối yêu cầu xóa, lỗi).

---

## 4. Kiểm thử & Xác minh
- **Backend:** Unit + API tests bằng Pytest trên SQLite cho `notification_service` và `/api/v1/notifications` (ownership, mark read, unread count).
- **Frontend:** Chạy `npm run build` (`tsc && vite build`) đảm bảo strict TypeScript pass 0 lỗi.
