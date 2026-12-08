# Thiết kế Hệ thống Tư vấn Realtime (Thai phụ ↔ Bác sĩ)

**Ngày:** 2026-12-06  
**Trạng thái:** Bản nháp chờ duyệt  
**Phạm vi:** Backend (`backend/`), Web Doctor (`web_doctor/`), Mobile App (`mobile_app/`), Database (`init-db/`), API Contract (`docs/API_Contract_Interface/`)

---

## 1. Mục tiêu & Lý do (Intent & Why)
Thai phụ sử dụng PreCare Mobile App thường phát sinh thắc mắc đột xuất về kết quả siêu âm, chỉ số sinh trắc thai nhi hoặc triệu chứng bất thường và cần trao đổi ngay với bác sĩ chuyên khoa. Hệ thống hiện tại chỉ có luồng tải hồ sơ lên chờ duyệt và thông báo dạng REST polling nên không hỗ trợ hỏi–đáp tức thì.

Tính năng **Tư vấn Realtime** cho phép:
- **Thai phụ (Mobile App):** Gửi câu hỏi văn bản, đính kèm ảnh (kết quả siêu âm/giấy xét nghiệm) hoặc đính kèm nhanh thẻ **chỉ số thai kỳ hiện tại** (GA, EFW, BPD/HC/AC/FL, cờ cảnh báo gần nhất) tới bác sĩ.
- **Bác sĩ (Web Doctor):** Nhận **thông báo tức thì** (badge chưa đọc trên thanh điều hướng, toast/pop-up thông báo, âm báo nhẹ tùy chọn) ngay khi có thắc mắc mới hoặc tin nhắn mới, và trả lời trực tiếp trên giao diện chat realtime.
- **Hàng đợi chung (Shared Queue):** Nếu thai phụ chưa được gán `primary_doctor_id` trong `pregnancy_profiles`, cuộc hội thoại tự động vào **Hàng đợi chung** để bất kỳ bác sĩ đang trực nào nhận xử lý (`claim`) và trở thành bác sĩ phụ trách cuộc hội thoại đó.

### Ngoài phạm vi (Non-Goals) & Điều cần tránh (Anti-Goals)
- **Non-Goals:** Gọi thoại/video (WebRTC), gửi file âm thanh/video, chat nhóm nhiều bệnh nhân, hoặc đẩy thông báo OS khi Mobile App đã tắt hoàn toàn (Expo Push Notification / FCM sẽ làm ở phase sau nếu cần; phase này cập nhật qua WebSocket khi mở app + REST badge).
- **Anti-Goals:**
  - Không để rò rỉ PII (họ tên, SĐT, nội dung tin nhắn) vào application logs hoặc Redis/WebSocket debug logs.
  - Không trả URL MinIO công khai cho ảnh đính kèm; mọi ảnh đính kèm phải dùng pre-signed URL ngắn hạn có kiểm tra quyền truy cập.
  - Không để tin nhắn rơi vào khoảng trống khi bác sĩ phụ trách không tồn tại (`primary_doctor_id IS NULL`) — luôn định tuyến về hàng đợi chung.

---

## 2. Ràng buộc kỹ thuật & Miền nghiệp vụ (Constraints)
1. **Kiến trúc Backend 3 tầng:** `Router (app/api/) → Service (app/services/) → ORM Model (app/models/)`, tuyệt đối không tạo tầng `repositories/`.
2. **Database:** Cập nhật đồng bộ SQLAlchemy ORM models (`backend/app/models/`) và `init-db/01-init.sql`. Mọi bảng chính dùng khóa `UUID`, có `created_at`, `updated_at`.
3. **API Contract & Type Sync:** Phải tạo tài liệu đặc tả tại `docs/API_Contract_Interface/API_Contract_CONSULTATION.md` và đồng bộ 100% TypeScript interfaces ở `web_doctor/src/types/` và `mobile_app/src/types/` (không dùng `any`).
4. **Đơn vị & Dữ liệu y tế:** Thẻ chỉ số thai kỳ đính kèm phải giữ nguyên quy ước GA lưu bằng `days` và format `"Xw Yd"` ở UI; ảnh đính kèm lưu trên MinIO qua `storage_service.py`.
5. **Tách nhánh Git:** Tách nhánh mới từ `main` (ví dụ `feat/realtime-consultation`) sau khi xử lý an toàn các thay đổi đang dở trên working tree hiện tại.

---

## 3. Các phương án đã cân nhắc (Approaches)
1. **Phương án 1 — FastAPI WebSocket + Redis Pub/Sub + REST *(Đã chọn)*:**
   - REST API quản lý tạo/lấy danh sách hội thoại, lịch sử tin nhắn phân trang, `claim` ca từ hàng đợi chung, và upload ảnh lên MinIO.
   - WebSocket (`/api/v1/ws/consultations`) xác thực JWT qua query param/subprotocol kết hợp Redis Pub/Sub (`consultation:events`) để truyền tin nhắn 2 chiều và bắn thông báo realtime tới đúng bác sĩ (hoặc broadcast tới tất cả bác sĩ đang online đối với ca trong hàng đợi chung).
   - *Lý do chọn:* Tận dụng 100% stack sẵn có (`uvicorn[standard]`, `redis`), độ trễ thấp, hỗ trợ 2 chiều trên cả Web lẫn React Native mà không cần thêm dịch vụ bên thứ ba.
2. **Phương án 2 — Server-Sent Events (SSE) + REST POST:**
   - *Loại:* React Native không hỗ trợ `EventSource` chuẩn, khó mở rộng trạng thái 2 chiều (đang nhập, đã đọc tức thì).
3. **Phương án 3 — Short Polling thuần REST (2–3 giây/lần):**
   - *Loại:* Độ trễ cao, không đáp ứng trải nghiệm "ngay lập tức", gây tải DB liên tục.

---

## 4. Thiết kế Kiến trúc & Dữ liệu

### 4.1. Luồng tổng quan
```mermaid
sequenceDiagram
    participant P as Thai phụ (Mobile App)
    participant API as Backend (FastAPI + WS)
    participant DB as PostgreSQL & MinIO
    participant R as Redis Pub/Sub
    participant D as Bác sĩ (Web Doctor)

    P->>API: POST /api/v1/consultations/threads (hoặc mở thread active)
    API->>DB: Tạo/lấy ConsultationThread (assigned_doctor_id = primary_doctor_id hoặc NULL)
    P->>API: WS send_message (text / attachment_object_key / biometric_snapshot)
    API->>DB: Lưu ConsultationMessage + Tạo Notification (type='consultation_message')
    API->>R: Publish sự kiện new_message & new_notification
    R-->>API: Fan-out tới các WS connection của bác sĩ liên quan
    API-->>D: WS push: hiển thị Toast/Badge thông báo + tin nhắn mới tức thì
    D->>API: POST /api/v1/consultations/threads/{id}/claim (nếu ở hàng đợi chung)
    D->>API: WS send_message (phản hồi thai phụ)
    API->>DB: Lưu ConsultationMessage + Tạo Notification cho thai phụ
    R-->>API: Fan-out tới WS connection của thai phụ
    API-->>P: WS push: hiển thị câu trả lời của bác sĩ tức thì
```

### 4.2. Thiết kế Cơ sở dữ liệu
1. **Bảng `consultation_threads`:**
   - `id` (`UUID`, PK)
   - `patient_id` (`UUID`, FK → `users.id`, NOT NULL, indexed)
   - `pregnancy_profile_id` (`UUID`, FK → `pregnancy_profiles.id`, NULLABLE)
   - `assigned_doctor_id` (`UUID`, FK → `users.id`, NULLABLE, indexed) — Mặc định lấy từ `pregnancy_profiles.primary_doctor_id`; nếu `NULL`, thread nằm ở **Hàng đợi chung**.
   - `status` (`VARCHAR(30)`: `'waiting' | 'active' | 'closed'`, default `'waiting'` nếu chưa có bác sĩ hoặc `'active'` nếu đã gán). **Ràng buộc (đã chốt):** Mỗi thai phụ chỉ có tối đa **1 luồng đang mở** (`partial unique index` trên `patient_id` với `WHERE status IN ('waiting', 'active')`); khi bấm "Hỏi đáp Bác sĩ" trên Mobile, hệ thống tự get-or-create luồng đang mở này. Nếu luồng cũ đã `closed`, lần nhắn mới sẽ tạo luồng mới.
   - `subject` (`VARCHAR(255)`, NULLABLE) — Tiêu đề ngắn/tóm tắt thắc mắc đầu tiên
   - `last_message_at` (`TIMESTAMPTZ`, indexed)
   - `patient_unread_count` (`INTEGER`, default `0`)
   - `doctor_unread_count` (`INTEGER`, default `0`)
   - `created_at`, `updated_at` (`TIMESTAMPTZ`)
2. **Bảng `consultation_messages`:**
   - `id` (`UUID`, PK)
   - `thread_id` (`UUID`, FK → `consultation_threads.id` ON DELETE CASCADE, NOT NULL, indexed)
   - `sender_id` (`UUID`, FK → `users.id`, NOT NULL)
   - `sender_role` (`VARCHAR(20)`: `'patient' | 'doctor'`)
   - `message_type` (`VARCHAR(30)`: `'text' | 'image' | 'biometric_snapshot' | 'system'`)
   - `content` (`TEXT`, NULLABLE — bắt buộc nếu `message_type = 'text'`)
   - `attachment_object_key` (`VARCHAR(512)`, NULLABLE — key trên MinIO, backend tự sinh pre-signed URL khi trả response)
   - `biometric_snapshot` (`JSONB`, NULLABLE — lưu snapshot tại thời điểm gửi: `ga_days`, `efw_grams`, `bpd_mm`, `hc_mm`, `ac_mm`, `fl_mm`, `afi_cm`, `anomaly_flags`, `recorded_at`)
   - `is_read` (`BOOLEAN`, default `FALSE`)
   - `read_at` (`TIMESTAMPTZ`, NULLABLE)
   - `created_at` (`TIMESTAMPTZ`, indexed)
3. **Mở rộng bảng `notifications`:**
   - Cập nhật constraint `notifications_type_check` thành: `CHECK (type IN ('checkup_reminder', 'new_analysis', 'system', 'consultation_message'))`.
   - Khi có tin nhắn mới từ thai phụ: tạo `Notification` cho `assigned_doctor_id` (hoặc gửi sự kiện WS `queue_alert` tới tất cả bác sĩ đang kết nối nếu `assigned_doctor_id IS NULL`; khi bác sĩ `claim` hoặc trả lời sẽ ghi `Notification` cụ thể).

### 4.3. Backend API & WebSocket (`backend/`)
- **REST Endpoints (`/api/v1/consultations`):**
  - `GET /threads`: Lấy danh sách hội thoại của user hiện tại (bác sĩ có query `scope=mine|queue|all` để xem ca của mình hoặc **Hàng đợi chung**; thai phụ xem các thread của mình).
  - `POST /threads`: Thai phụ gọi get-or-create luồng đang mở (`waiting` hoặc `active`). Nếu đã có luồng mở thì trả về ngay; nếu chưa có thì tạo mới.
  - `POST /threads/{thread_id}/claim`: Bác sĩ nhận ca từ hàng đợi chung (`assigned_doctor_id` đang `NULL` → gán bằng `current_user.id`, chuyển `status = 'active'`, phát sự kiện `thread_claimed` qua Redis để các bác sĩ khác thấy ca đã được nhận). **Quyết định nghiệp vụ (đã chốt):** Chỉ gán `assigned_doctor_id` trên `consultation_threads`, **không** thay đổi `pregnancy_profiles.primary_doctor_id`. Bác sĩ xem được tên thai phụ, tuổi thai tóm tắt, ảnh và thẻ chỉ số đính kèm ngay trong khung chat (nếu bác sĩ không phải `primary_doctor_id`, không mở quyền sửa hồ sơ `PatientDetail`).
  - `POST /threads/{thread_id}/release`: *(Quyết định kỹ thuật mặc định)* Cho phép bác sĩ đang phụ trách trả ca về lại Hàng đợi chung (`assigned_doctor_id = NULL`, `status = 'waiting'`), phát sự kiện `queue_alert` tới các bác sĩ khác.
  - `POST /threads/{thread_id}/close`: Bác sĩ hoặc thai phụ đóng cuộc tư vấn (`status = 'closed'`).
  - `GET /threads/{thread_id}/messages`: Lấy lịch sử tin nhắn (cursor/offset pagination), kèm pre-signed URL cho `attachment_object_key`. *(Quyết định kỹ thuật mặc định)* Bác sĩ đã xác thực được phép xem trước (read-only) tin nhắn của ca ở trạng thái `waiting` trong Hàng đợi chung để nắm nội dung trước khi bấm `claim`.
  - `POST /threads/{thread_id}/messages`: Gửi tin nhắn qua REST (fallback khi WS tạm ngắt, vẫn lưu DB + publish Redis).
  - `POST /threads/{thread_id}/attachments`: Upload ảnh đính kèm lên MinIO (`consultations/{thread_id}/...`), trả về `attachment_object_key` + `preview_url`.
  - `PATCH /threads/{thread_id}/read`: Đánh dấu đã đọc các tin nhắn từ phía đối diện và reset `unread_count`.
- **WebSocket Endpoint (`/api/v1/ws/consultations`):**
  - Xác thực JWT token (`?token=<access_jwt>`), kiểm tra user active.
  - Quản lý kết nối theo `user_id` và `role` (`patient` / `doctor`) qua `ConnectionManager` + Redis Pub/Sub listener chạy nền trong lifespan của FastAPI.
  - **Events Client → Server:** `ping`, `send_message`, `typing`, `mark_read`.
  - **Events Server → Client:** `pong`, `new_message`, `message_ack`, `thread_claimed`, `queue_alert`, `notification`, `typing`, `messages_read`, `error`.

### 4.4. Web Doctor (`web_doctor/`)
- **Notification & Badge toàn cục:**
  - Tạo `ConsultationSocketProvider` (hoặc hook dùng chung ở layout đã đăng nhập của bác sĩ) kết nối `/api/v1/ws/consultations` với auto-reconnect (exponential backoff).
  - Hiển thị badge số ca chờ/tin nhắn chưa đọc trên Sidebar tại mục **"Tư vấn trực tuyến"** và chuông thông báo; hiện **Toast thông báo nổi** kèm nút *"Xem ngay"* khi có thắc mắc mới từ thai phụ.
- **Trang Tư vấn (`/consultations`):**
  - Bố cục 2 cột:
    - **Cột trái:** 2 tab **"Của tôi"** và **"Hàng đợi chung"** (hiển thị số lượng ca đang chờ), tìm kiếm theo tên/mã hồ sơ, trạng thái unread.
    - **Cột phải:** Khung chat realtime hiển thị tên thai phụ, tuổi thai hiện tại (link nhanh sang `PatientDetail`), nút **"Nhận tư vấn"** nếu đang ở hàng đợi chung, danh sách tin nhắn (hỗ trợ xem ảnh phóng to & render **Thẻ chỉ số thai kỳ** trực quan), ô nhập tin nhắn + nút gửi.

### 4.5. Mobile App (`mobile_app/`)
- **Điểm vào (Entry Point):**
  - Thêm nút/thẻ **"Hỏi đáp Bác sĩ"** nổi bật ở `HomeScreen` (và/hoặc nút truy cập nhanh trên `MainTabs`/header) kèm badge số tin nhắn chưa đọc.
- **Màn hình Tư vấn (`ConsultationScreen.tsx`):**
  - Bấm vào từ `HomeScreen` sẽ vào thẳng màn hình chat duy nhất của luồng đang mở (không cần màn hình danh sách phiên trung gian).
  - Kết nối WebSocket qua `consultationSocket.ts` (auto-reconnect khi app active, fallback REST khi mạng yếu).
  - Hiển thị trạng thái rõ ràng cho thai phụ: *"Đang kết nối với BS. [Tên]"* hoặc *"Đang chờ bác sĩ trực tiếp nhận..."*.
  - Cho phép:
    1. Nhắn tin văn bản tức thì.
    2. Chọn/chụp ảnh (tái sử dụng `expo-image-picker`) gửi lên `/attachments` rồi bắn tin nhắn ảnh.
    3. Nút **"Đính kèm chỉ số thai kỳ hiện tại"** (tự lấy dữ liệu lần khám/biometric gần nhất của hồ sơ active để gửi thành thẻ tóm tắt cho bác sĩ xem ngay).

---

## 5. Phần để lại cho người triển khai (Left to the Builder)
- Chi tiết CSS/Tailwind class, màu sắc cụ thể (tuân theo `colors.ts` trên Mobile và design system sẵn có trên Web Doctor).
- Thời gian `ping/pong` heartbeat (đề xuất 25s) và công thức backoff reconnect cụ thể.
- Cấu trúc chi tiết các file test unit/integration cho Backend (`pytest`) và component/E2E cho Web/Mobile.
