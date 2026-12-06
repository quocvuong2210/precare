# API CONTRACT & INTERFACE SPECIFICATION
## Tư vấn Realtime (Thai phụ ↔ Bác sĩ) (`web_doctor` & `mobile_app`)

- **Module:** M-CONSULTATION (Hỏi–đáp & Tư vấn Sản khoa Realtime)
- **Chuẩn CSDL:** PostgreSQL 16 (`consultation_threads`, `consultation_messages`, `notifications`) + MinIO Object Storage + Redis Pub/Sub (`consultation:events`)
- **Authentication:**
  - **REST API:** Bearer JWT (`Authorization: Bearer <access_token>`)
  - **WebSocket:** JWT Access Token qua query parameter (`wss://<host>/api/v1/ws/consultations?token=<access_jwt>`)
- **Quy ước dữ liệu y tế & bảo mật:**
  - `ga_days` luôn lưu và truyền dạng số nguyên ngày (`integer`, ví dụ `226`); chỉ format `"32w 2d"` ở tầng UI.
  - Ảnh đính kèm lưu trên MinIO dưới dạng `attachment_object_key`; backend sinh `attachment_url` là **pre-signed URL ngắn hạn** có kiểm tra quyền truy cập. Không trả URL công khai.
  - Không log PII (họ tên, SĐT, nội dung tin nhắn) vào application/Redis/WebSocket logs.

---

## 1. Tóm tắt Schema Cơ sở dữ liệu & Quy tắc Nghiệp vụ

### 1.1. Bảng `consultation_threads`
| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `patient_id` | `UUID` | FK → `users.id`, `NOT NULL`, indexed |
| `pregnancy_profile_id` | `UUID` | FK → `pregnancy_profiles.id`, `NULLABLE` |
| `assigned_doctor_id` | `UUID` | FK → `users.id`, `NULLABLE`, indexed. Mặc định lấy từ `pregnancy_profiles.primary_doctor_id`; nếu `NULL`, thread nằm ở **Hàng đợi chung** |
| `status` | `VARCHAR(30)` | `'waiting' \| 'active' \| 'closed'`. Mặc định `'waiting'` nếu `assigned_doctor_id IS NULL`, `'active'` nếu đã có bác sĩ |
| `subject` | `VARCHAR(255)` | `NULLABLE` — Tiêu đề ngắn/tóm tắt thắc mắc |
| `last_message_at` | `TIMESTAMPTZ` | Indexed |
| `patient_unread_count` | `INTEGER` | Default `0` |
| `doctor_unread_count` | `INTEGER` | Default `0` |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Audit timestamps |

- **Ràng buộc luồng mở:** Partial unique index trên `patient_id` với `WHERE status IN ('waiting', 'active')`. Mỗi thai phụ chỉ có tối đa **1 luồng đang mở** tại một thời điểm.
- **Quy tắc `claim`:** Khi bác sĩ nhận ca từ hàng đợi chung (`claim`), hệ thống chỉ cập nhật `consultation_threads.assigned_doctor_id` và `status = 'active'`, **không** thay đổi `pregnancy_profiles.primary_doctor_id`.

### 1.2. Bảng `consultation_messages`
| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `UUID` | PK |
| `thread_id` | `UUID` | FK → `consultation_threads.id` `ON DELETE CASCADE`, `NOT NULL`, indexed |
| `sender_id` | `UUID` | FK → `users.id`, `NOT NULL` |
| `sender_role` | `VARCHAR(20)` | `'patient' \| 'doctor'` |
| `message_type` | `VARCHAR(30)` | `'text' \| 'image' \| 'biometric_snapshot' \| 'system'` |
| `content` | `TEXT` | `NULLABLE` — Bắt buộc khi `message_type = 'text'` |
| `attachment_object_key` | `VARCHAR(512)` | `NULLABLE` — Object key trên MinIO (bắt buộc khi `message_type = 'image'`) |
| `biometric_snapshot` | `JSONB` | `NULLABLE` — Snapshot chỉ số thai kỳ tại thời điểm gửi (bắt buộc khi `message_type = 'biometric_snapshot'`) |
| `is_read` | `BOOLEAN` | Default `FALSE` |
| `read_at` | `TIMESTAMPTZ` | `NULLABLE` |
| `created_at` | `TIMESTAMPTZ` | Indexed |

### 1.3. Mở rộng bảng `notifications`
- Cập nhật constraint `notifications_type_check`:
  `CHECK (type IN ('checkup_reminder', 'new_analysis', 'system', 'consultation_message'))`

---

## 2. Chuẩn DTOs Dùng chung (Shared Schemas)

### 2.1. `BiometricSnapshot`
| Trường | Kiểu | Bắt buộc | Ghi chú |
| :--- | :--- | :--- | :--- |
| `ga_days` | `integer` | Có | Tuổi thai tính bằng ngày (`14..310`) |
| `efw_grams` | `number \| null` | Không | Cân nặng ước tính (gram) |
| `bpd_mm` | `number \| null` | Không | Đường kính lưỡng đỉnh (mm) |
| `hc_mm` | `number \| null` | Không | Chu vi vòng đầu (mm) |
| `ac_mm` | `number \| null` | Không | Chu vi vòng bụng (mm) |
| `fl_mm` | `number \| null` | Không | Chiều dài xương đùi (mm) |
| `afi_cm` | `number \| null` | Không | Chỉ số ối (cm) |
| `anomaly_flags` | `string[]` | Không | Danh sách cờ cảnh báo (mặc định `[]`) |
| `recorded_at` | `string` | Có | ISO-8601 UTC datetime |

### 2.2. `ConsultationThreadResponse`
```json
{
  "id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "patient_id": "11111111-2222-3333-4444-555555555555",
  "patient_name": "Nguyễn Thị Minh A",
  "pregnancy_profile_id": "66666666-7777-8888-9999-000000000000",
  "current_ga_days": 226,
  "assigned_doctor_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  "assigned_doctor_name": "BS. Trần Văn B",
  "status": "active",
  "subject": "Hỏi về chỉ số AC tuần 32",
  "last_message_at": "2026-12-06T08:15:30Z",
  "last_message_preview": "Bác sĩ ơi, chỉ số AC của em hôm nay...",
  "patient_unread_count": 0,
  "doctor_unread_count": 2,
  "created_at": "2026-12-06T08:10:00Z",
  "updated_at": "2026-12-06T08:15:30Z"
}
```
- **Kiểu trường:**
  - `id`, `patient_id`: `string` (UUID)
  - `patient_name`, `assigned_doctor_name`, `subject`, `last_message_preview`: `string | null`
  - `pregnancy_profile_id`, `assigned_doctor_id`: `string | null` (UUID)
  - `current_ga_days`, `patient_unread_count`, `doctor_unread_count`: `integer` (`current_ga_days` là `integer | null`)
  - `status`: `"waiting" | "active" | "closed"`
  - `last_message_at`, `created_at`, `updated_at`: `string` (ISO-8601 UTC datetime)

### 2.3. `ConsultationMessageResponse`
```json
{
  "id": "f0e1d2c3-b4a5-4678-9012-3456789abcde",
  "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "sender_id": "11111111-2222-3333-4444-555555555555",
  "sender_role": "patient",
  "sender_name": "Nguyễn Thị Minh A",
  "message_type": "biometric_snapshot",
  "content": "Em gửi bác sĩ kết quả siêu âm sáng nay ạ.",
  "attachment_object_key": null,
  "attachment_url": null,
  "biometric_snapshot": {
    "ga_days": 226,
    "efw_grams": 1850.0,
    "bpd_mm": 81.2,
    "hc_mm": 295.0,
    "ac_mm": 278.5,
    "fl_mm": 62.0,
    "afi_cm": 13.4,
    "anomaly_flags": [],
    "recorded_at": "2026-12-06T07:30:00Z"
  },
  "is_read": false,
  "read_at": null,
  "created_at": "2026-12-06T08:15:30Z"
}
```
- **Kiểu trường:**
  - `id`, `thread_id`, `sender_id`: `string` (UUID)
  - `sender_role`: `"patient" | "doctor"`
  - `sender_name`, `content`, `attachment_object_key`, `attachment_url`: `string | null`
  - `message_type`: `"text" | "image" | "biometric_snapshot" | "system"`
  - `biometric_snapshot`: `BiometricSnapshot | null`
  - `is_read`: `boolean`
  - `read_at`: `string | null` (ISO-8601 UTC datetime)
  - `created_at`: `string` (ISO-8601 UTC datetime)

---

## 3. REST API Endpoints (`/api/v1/consultations`)

### 3.1. Lấy danh sách hội thoại
#### `GET /api/v1/consultations/threads`

- **Phân quyền:** `patient`, `doctor`
- **Query Parameters:**
  - `scope` (`"mine" | "queue" | "all"`, default `"mine"`):
    - Đối với `doctor`: `"mine"` = các ca có `assigned_doctor_id == current_user.id`; `"queue"` = các ca ở Hàng đợi chung (`assigned_doctor_id IS NULL` và `status == 'waiting'`); `"all"` = gộp cả `"mine"` và `"queue"`.
    - Đối với `patient`: luôn trả về các thread của `current_user.id` (tham số `scope` bị bỏ qua).
  - `status` (`"waiting" | "active" | "closed" | null`, optional): Lọc theo trạng thái luồng.
  - `search` (`string | null`, optional): Tìm kiếm theo tên thai phụ (chỉ áp dụng cho `doctor`).
  - `limit` (`integer`, `1..100`, default `30`)
  - `offset` (`integer`, `>= 0`, default `0`)

#### Response `200 OK` (`ConsultationThreadListResponse`)
```json
{
  "items": [
    {
      "id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
      "patient_id": "11111111-2222-3333-4444-555555555555",
      "patient_name": "Nguyễn Thị Minh A",
      "pregnancy_profile_id": "66666666-7777-8888-9999-000000000000",
      "current_ga_days": 226,
      "assigned_doctor_id": null,
      "assigned_doctor_name": null,
      "status": "waiting",
      "subject": "Tư vấn chỉ số siêu âm tuần 32",
      "last_message_at": "2026-12-06T08:15:30Z",
      "last_message_preview": "Bác sĩ ơi, cho em hỏi...",
      "patient_unread_count": 0,
      "doctor_unread_count": 1,
      "created_at": "2026-12-06T08:10:00Z",
      "updated_at": "2026-12-06T08:15:30Z"
    }
  ],
  "total": 1,
  "queue_count": 1,
  "unread_total": 1
}
```
- **Kiểu trường bổ sung:**
  - `total`: `integer`
  - `queue_count`: `integer` (tổng số ca `waiting` hiện có trong Hàng đợi chung; trả `0` cho `patient`)
  - `unread_total`: `integer` (tổng `doctor_unread_count` với `doctor`, hoặc tổng `patient_unread_count` với `patient`)

---

### 3.2. Tạo hoặc lấy luồng tư vấn đang mở (Get-or-Create)
#### `POST /api/v1/consultations/threads`

- **Phân quyền:** Chỉ `patient` (`403 Forbidden` nếu `doctor` gọi).
- **Hành vi:** Kiểm tra thai phụ đã có thread nào ở trạng thái `'waiting'` hoặc `'active'` chưa. Nếu có, trả về ngay thread đó (`200 OK` hoặc `201 Created` tùy trạng thái; khuyến nghị trả `200 OK` nếu đã tồn tại, `201 Created` nếu tạo mới). Nếu chưa có, tạo thread mới với `assigned_doctor_id = pregnancy_profile.primary_doctor_id` (nếu có) → `status = 'active'`, ngược lại `assigned_doctor_id = null` → `status = 'waiting'`.

#### Request Body (`ConsultationThreadCreateRequest`)
```json
{
  "subject": "Hỏi về kết quả siêu âm tuần 32"
}
```
- `subject`: `string | null` (max length `255`, optional)

#### Response `200 OK` / `201 Created` (`ConsultationThreadResponse`)
Trả về object `ConsultationThreadResponse`.

---

### 3.3. Bác sĩ nhận ca từ Hàng đợi chung
#### `POST /api/v1/consultations/threads/{thread_id}/claim`

- **Phân quyền:** Chỉ `doctor` (`403 Forbidden` nếu `patient` gọi).
- **Path Parameter:** `thread_id` (`string`, UUID, required)
- **Request Body:** Không có (empty body).
- **Hành vi:**
  - Nếu thread không tồn tại → `404 Not Found`.
  - Nếu thread đã `closed` hoặc đã có `assigned_doctor_id` khác → `409 Conflict`.
  - Cập nhật `assigned_doctor_id = current_user.id`, `status = 'active'`. Không thay đổi `pregnancy_profiles.primary_doctor_id`.
  - Phát sự kiện Redis/WS `thread_claimed` tới các bác sĩ khác và thai phụ.

#### Response `200 OK` (`ConsultationThreadResponse`)
Trả về object `ConsultationThreadResponse` với `assigned_doctor_id` và `status: "active"`.

---

### 3.4. Bác sĩ trả ca về Hàng đợi chung
#### `POST /api/v1/consultations/threads/{thread_id}/release`

- **Phân quyền:** Chỉ `doctor` đang phụ trách (`thread.assigned_doctor_id == current_user.id`); nếu không phải bác sĩ phụ trách → `403 Forbidden`.
- **Path Parameter:** `thread_id` (`string`, UUID, required)
- **Request Body:** Không có (empty body).
- **Hành vi:**
  - Nếu thread đã `closed` → `409 Conflict`.
  - Đặt `assigned_doctor_id = null`, `status = 'waiting'`.
  - Phát sự kiện Redis/WS `queue_alert` tới các bác sĩ đang kết nối.

#### Response `200 OK` (`ConsultationThreadResponse`)
Trả về object `ConsultationThreadResponse` với `assigned_doctor_id: null` và `status: "waiting"`.

---

### 3.5. Đóng cuộc tư vấn
#### `POST /api/v1/consultations/threads/{thread_id}/close`

- **Phân quyền:** `patient` (chủ sở hữu `thread.patient_id == current_user.id`) hoặc `doctor` (đang phụ trách `thread.assigned_doctor_id == current_user.id`).
- **Path Parameter:** `thread_id` (`string`, UUID, required)
- **Request Body:** Không có (empty body).
- **Hành vi:** Chuyển `status = 'closed'`. Nếu đã `closed` thì trả về idempotent `200 OK`.

#### Response `200 OK` (`ConsultationThreadResponse`)
Trả về object `ConsultationThreadResponse` với `status: "closed"`.

---

### 3.6. Lấy lịch sử tin nhắn của luồng tư vấn
#### `GET /api/v1/consultations/threads/{thread_id}/messages`

- **Phân quyền:**
  - `patient`: chỉ xem được khi `thread.patient_id == current_user.id`.
  - `doctor`: xem được khi `thread.assigned_doctor_id == current_user.id` HOẶC thread đang ở Hàng đợi chung (`thread.status == 'waiting' && thread.assigned_doctor_id IS NULL`) để xem trước nội dung trước khi `claim`.
  - Vi phạm quyền → `403 Forbidden`.
- **Path Parameter:** `thread_id` (`string`, UUID, required)
- **Query Parameters:**
  - `limit` (`integer`, `1..100`, default `50`)
  - `before_id` (`string | null`, UUID, optional): Cursor phân trang ngược (lấy các tin nhắn cũ hơn message có `id == before_id`).
  - `offset` (`integer`, `>= 0`, default `0`): Fallback offset pagination nếu không truyền `before_id`.

#### Response `200 OK` (`ConsultationMessageListResponse`)
```json
{
  "items": [
    {
      "id": "f0e1d2c3-b4a5-4678-9012-3456789abcde",
      "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
      "sender_id": "11111111-2222-3333-4444-555555555555",
      "sender_role": "patient",
      "sender_name": "Nguyễn Thị Minh A",
      "message_type": "text",
      "content": "Bác sĩ ơi, em thấy hơi đau âm ỉ bụng dưới.",
      "attachment_object_key": null,
      "attachment_url": null,
      "biometric_snapshot": null,
      "is_read": true,
      "read_at": "2026-12-06T08:16:00Z",
      "created_at": "2026-12-06T08:15:30Z"
    }
  ],
  "total": 1,
  "has_more": false
}
```
- **Kiểu trường:**
  - `items`: `ConsultationMessageResponse[]` (sắp xếp theo `created_at ASC` trong trang trả về)
  - `total`: `integer`
  - `has_more`: `boolean`

---

### 3.7. Gửi tin nhắn qua REST (Fallback khi WebSocket gián đoạn)
#### `POST /api/v1/consultations/threads/{thread_id}/messages`

- **Phân quyền:**
  - `patient`: `thread.patient_id == current_user.id`
  - `doctor`: `thread.assigned_doctor_id == current_user.id` (nếu thread đang `waiting`, bác sĩ cần `claim` trước; gửi thẳng khi chưa `claim` trả `409 Conflict`).
  - Nếu `thread.status == 'closed'` → `409 Conflict`.
- **Path Parameter:** `thread_id` (`string`, UUID, required)

#### Request Body (`ConsultationMessageCreateRequest`)
```json
{
  "message_type": "text",
  "content": "Chào em, em mô tả rõ hơn cơn đau nhé.",
  "attachment_object_key": null,
  "biometric_snapshot": null
}
```
- **Validation:**
  - `message_type`: `"text" | "image" | "biometric_snapshot"` (client không tự gửi `"system"`)
  - Nếu `message_type == "text"`: `content` bắt buộc, không rỗng.
  - Nếu `message_type == "image"`: `attachment_object_key` bắt buộc.
  - Nếu `message_type == "biometric_snapshot"`: `biometric_snapshot` bắt buộc.

#### Response `201 Created` (`ConsultationMessageResponse`)
Trả về object `ConsultationMessageResponse`. Đồng thời backend tạo `Notification` (`type = 'consultation_message'`) và publish sự kiện `new_message` qua Redis Pub/Sub.

---

### 3.8. Upload ảnh đính kèm cho cuộc tư vấn
#### `POST /api/v1/consultations/threads/{thread_id}/attachments`

- **Phân quyền:** `patient` (`thread.patient_id == current_user.id`) hoặc `doctor` (`thread.assigned_doctor_id == current_user.id`).
- **Path Parameter:** `thread_id` (`string`, UUID, required)
- **Content-Type:** `multipart/form-data`
- **Form Field:** `file` (`UploadFile`, required) — Chỉ chấp nhận ảnh (`image/jpeg`, `image/png`, `image/webp`, `image/heic`), dung lượng tối đa `10 MB` (`413 Payload Too Large` nếu vượt quá, `400 Bad Request` nếu sai định dạng).
- **Lưu trữ:** Upload lên MinIO tại key `consultations/{thread_id}/{uuid}.{ext}`.

#### Response `201 Created` (`ConsultationAttachmentResponse`)
```json
{
  "attachment_object_key": "consultations/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d/9a8b7c6d.jpg",
  "preview_url": "https://minio.local/precare-uploads/consultations/...?X-Amz-Signature=..."
}
```
- **Kiểu trường:**
  - `attachment_object_key`: `string`
  - `preview_url`: `string` (pre-signed URL ngắn hạn)

---

### 3.9. Đánh dấu đã đọc tin nhắn trong luồng
#### `PATCH /api/v1/consultations/threads/{thread_id}/read`

- **Phân quyền:** `patient` (`thread.patient_id == current_user.id`) hoặc `doctor` (`thread.assigned_doctor_id == current_user.id`).
- **Path Parameter:** `thread_id` (`string`, UUID, required)
- **Request Body:** Không có (empty body).
- **Hành vi:** Đánh dấu `is_read = true`, `read_at = now()` cho toàn bộ tin nhắn gửi từ phía đối diện chưa đọc, reset `patient_unread_count = 0` (nếu `patient` đọc) hoặc `doctor_unread_count = 0` (nếu `doctor` đọc), và phát sự kiện WS `messages_read`.

#### Response `200 OK` (`ConsultationMarkReadResponse`)
```json
{
  "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "marked_count": 3,
  "read_at": "2026-12-06T08:20:00Z"
}
```
- **Kiểu trường:**
  - `thread_id`: `string` (UUID)
  - `marked_count`: `integer`
  - `read_at`: `string` (ISO-8601 UTC datetime)

---

## 4. WebSocket Contract (`/api/v1/ws/consultations`)

### 4.1. Kết nối & Xác thực
- **URL:** `wss://<host>/api/v1/ws/consultations?token=<access_jwt>`
- **Xác thực:** Backend giải mã JWT từ query `token`, kiểm tra `user.is_active == True` và `role IN ('patient', 'doctor')`.
- **Mã đóng kết nối (Close Codes):**
  - `4001`: Token thiếu, hết hạn hoặc không hợp lệ.
  - `4003`: Tài khoản bị khóa hoặc role không được phép.
- **Heartbeat:** Client gửi `ping` mỗi `25` giây; server trả `pong`.
- **Định dạng gói tin chung:** Mọi frame JSON đều tuân theo envelope:
```json
{
  "event": "<event_name>",
  "payload": {}
}
```

---

### 4.2. Events Client → Server

#### 1. `ping`
```json
{
  "event": "ping",
  "payload": {
    "timestamp": "2026-12-06T08:15:00Z"
  }
}
```
- `timestamp`: `string | null` (ISO-8601 UTC, optional)

#### 2. `send_message`
```json
{
  "event": "send_message",
  "payload": {
    "client_msg_id": "tmp-1733472930001",
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "message_type": "text",
    "content": "Em gửi bác sĩ câu hỏi ạ.",
    "attachment_object_key": null,
    "biometric_snapshot": null
  }
}
```
- **Kiểu trường:**
  - `client_msg_id`: `string` (required — client-generated correlation ID để đối chiếu với `message_ack` hoặc `error`)
  - `thread_id`: `string` (UUID, required)
  - `message_type`: `"text" | "image" | "biometric_snapshot"` (required)
  - `content`: `string | null`
  - `attachment_object_key`: `string | null`
  - `biometric_snapshot`: `BiometricSnapshot | null`

#### 3. `typing`
```json
{
  "event": "typing",
  "payload": {
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "is_typing": true
  }
}
```
- **Kiểu trường:**
  - `thread_id`: `string` (UUID, required)
  - `is_typing`: `boolean` (required)

#### 4. `mark_read`
```json
{
  "event": "mark_read",
  "payload": {
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d"
  }
}
```
- **Kiểu trường:**
  - `thread_id`: `string` (UUID, required)

---

### 4.3. Events Server → Client

#### 1. `pong`
```json
{
  "event": "pong",
  "payload": {
    "timestamp": "2026-12-06T08:15:00Z"
  }
}
```
- `timestamp`: `string` (ISO-8601 UTC)

#### 2. `message_ack`
Xác nhận riêng cho sender khi `send_message` đã được lưu DB thành công.
```json
{
  "event": "message_ack",
  "payload": {
    "client_msg_id": "tmp-1733472930001",
    "message_id": "f0e1d2c3-b4a5-4678-9012-3456789abcde",
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "created_at": "2026-12-06T08:15:30Z"
  }
}
```
- **Kiểu trường:** `client_msg_id` (`string`), `message_id` (`string`, UUID), `thread_id` (`string`, UUID), `created_at` (`string`, ISO-8601 UTC).

#### 3. `new_message`
Đẩy tin nhắn mới tới các bên liên quan của thread (thai phụ và bác sĩ phụ trách).
```json
{
  "event": "new_message",
  "payload": {
    "message": {
      "id": "f0e1d2c3-b4a5-4678-9012-3456789abcde",
      "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
      "sender_id": "11111111-2222-3333-4444-555555555555",
      "sender_role": "patient",
      "sender_name": "Nguyễn Thị Minh A",
      "message_type": "text",
      "content": "Em gửi bác sĩ câu hỏi ạ.",
      "attachment_object_key": null,
      "attachment_url": null,
      "biometric_snapshot": null,
      "is_read": false,
      "read_at": null,
      "created_at": "2026-12-06T08:15:30Z"
    },
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "patient_unread_count": 0,
    "doctor_unread_count": 1
  }
}
```
- **Kiểu trường:** `message` (`ConsultationMessageResponse`), `thread_id` (`string`, UUID), `patient_unread_count` (`integer`), `doctor_unread_count` (`integer`).

#### 4. `queue_alert`
Broadcast tới **tất cả bác sĩ đang online** khi có ca mới vào Hàng đợi chung (`assigned_doctor_id == null`) hoặc ca vừa có tin nhắn mới trong Hàng đợi chung hoặc vừa được `release`.
```json
{
  "event": "queue_alert",
  "payload": {
    "thread": {
      "id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
      "patient_id": "11111111-2222-3333-4444-555555555555",
      "patient_name": "Nguyễn Thị Minh A",
      "pregnancy_profile_id": "66666666-7777-8888-9999-000000000000",
      "current_ga_days": 226,
      "assigned_doctor_id": null,
      "assigned_doctor_name": null,
      "status": "waiting",
      "subject": "Hỏi về kết quả siêu âm tuần 32",
      "last_message_at": "2026-12-06T08:15:30Z",
      "last_message_preview": "Em gửi bác sĩ câu hỏi ạ.",
      "patient_unread_count": 0,
      "doctor_unread_count": 1,
      "created_at": "2026-12-06T08:10:00Z",
      "updated_at": "2026-12-06T08:15:30Z"
    },
    "message": null
  }
}
```
- **Kiểu trường:** `thread` (`ConsultationThreadResponse`), `message` (`ConsultationMessageResponse | null`).

#### 5. `thread_claimed`
Gửi tới các bác sĩ đang online (để gỡ ca khỏi Hàng đợi chung trên UI) và tới thai phụ của thread.
```json
{
  "event": "thread_claimed",
  "payload": {
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "assigned_doctor_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    "assigned_doctor_name": "BS. Trần Văn B",
    "status": "active"
  }
}
```
- **Kiểu trường:** `thread_id` (`string`, UUID), `assigned_doctor_id` (`string`, UUID), `assigned_doctor_name` (`string`), `status` (`"active"`).

#### 6. `notification`
Đẩy thông báo tức thì (`type = "consultation_message"`) để hiển thị Toast/Badge ở client.
```json
{
  "event": "notification",
  "payload": {
    "id": "99999999-8888-7777-6666-555555555555",
    "type": "consultation_message",
    "title": "Tin nhắn tư vấn mới",
    "content": "Nguyễn Thị Minh A: Em gửi bác sĩ câu hỏi ạ.",
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "created_at": "2026-12-06T08:15:30Z"
  }
}
```
- **Kiểu trường:** `id` (`string`, UUID), `type` (`"consultation_message"`), `title` (`string`), `content` (`string`), `thread_id` (`string`, UUID), `created_at` (`string`, ISO-8601 UTC).

#### 7. `typing`
```json
{
  "event": "typing",
  "payload": {
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "user_id": "11111111-2222-3333-4444-555555555555",
    "role": "patient",
    "is_typing": true
  }
}
```
- **Kiểu trường:** `thread_id` (`string`, UUID), `user_id` (`string`, UUID), `role` (`"patient" | "doctor"`), `is_typing` (`boolean`).

#### 8. `messages_read`
```json
{
  "event": "messages_read",
  "payload": {
    "thread_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "reader_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    "reader_role": "doctor",
    "read_at": "2026-12-06T08:20:00Z",
    "marked_count": 2
  }
}
```
- **Kiểu trường:** `thread_id` (`string`, UUID), `reader_id` (`string`, UUID), `reader_role` (`"patient" | "doctor"`), `read_at` (`string`, ISO-8601 UTC), `marked_count` (`integer`).

#### 9. `error`
```json
{
  "event": "error",
  "payload": {
    "code": "THREAD_CLOSED",
    "message": "Cuộc tư vấn đã đóng, không thể gửi thêm tin nhắn.",
    "client_msg_id": "tmp-1733472930001"
  }
}
```
- **Kiểu trường:**
  - `code`: `string` (`"INVALID_EVENT" | "VALIDATION_ERROR" | "FORBIDDEN" | "THREAD_NOT_FOUND" | "THREAD_CLOSED" | "THREAD_NOT_CLAIMED" | "INTERNAL_ERROR"`)
  - `message`: `string`
  - `client_msg_id`: `string | null`
