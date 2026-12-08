# Hệ thống Tư vấn Realtime (Thai phụ ↔ Bác sĩ) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng tính năng tư vấn realtime 2 chiều giữa thai phụ (Mobile App) và bác sĩ (Web Doctor) kèm thông báo tức thì và hàng đợi chung cho các ca chưa có bác sĩ phụ trách.

**Architecture:** Backend (`backend/`) cung cấp REST API quản lý luồng tư vấn, lịch sử tin nhắn, nhận/trả ca từ hàng đợi chung, upload ảnh qua MinIO, đồng thời chạy WebSocket Gateway (`/api/v1/ws/consultations`) kết hợp Redis Pub/Sub (`consultation:events`) để đẩy tin nhắn và thông báo tức thì. Web Doctor (`web_doctor/`) duy trì kết nối WebSocket toàn cục để hiện Toast/Badge thông báo và giao diện chat 2 tab ("Của tôi" / "Hàng đợi chung"); Mobile App (`mobile_app/`) cung cấp màn hình chat trực tiếp hỗ trợ gửi text, ảnh và thẻ chỉ số thai kỳ hiện tại.

**Architecture Diagram:**

```mermaid
graph LR
    subgraph "Mobile App (Expo/RN)"
        M_Home["HomeScreen (Badge)"] --> M_Chat["ConsultationScreen"]
        M_Chat --> M_WS["consultationSocket.ts"]
        M_Chat --> M_API["consultation.service.ts"]
    end

    subgraph "Backend Gateway (FastAPI)"
        REST["/api/v1/consultations/*"] --> SVC["consultation_service.py"]
        WS["/api/v1/ws/consultations"] --> CM["ws_manager.py"]
        SVC --> DB[(PostgreSQL 16)]
        SVC --> MinIO[(MinIO S3)]
        SVC --> Redis[(Redis Pub/Sub)]
        CM <--> Redis
    end

    subgraph "Web Doctor (React/Vite)"
        W_Ctx["ConsultationSocketContext (Toast/Badge)"] --> W_Page["Consultations.tsx"]
        W_Page --> W_API["consultation.service.ts"]
    end

    M_WS <--> WS
    M_API --> REST
    W_Ctx <--> WS
    W_API --> REST
```

**Tech Stack:** Python 3.11+, FastAPI, SQLAlchemy 2.0, Pydantic v2, Redis Pub/Sub (`redis.asyncio`), MinIO, React 18, TypeScript (Strict), Vite, Tailwind CSS, React Native / Expo 57, Pytest, Playwright.

**Spec:** [2026-12-06-realtime-consultation-design.md](file:///d:/IT/NCKH/precare/docs/superpowers/specs/2026-12-06-realtime-consultation-design.md)

## Global Constraints

- **Kiến trúc Backend 3 tầng:** `Router (app/api/) → Service (app/services/) → ORM Model (app/models/)`, tuyệt đối không tạo thư mục `repositories/`.
- **Zero PII in Logs:** Không log họ tên, SĐT, email hay nội dung tin nhắn; chỉ log `user_id`, `thread_id`, `message_id` (UUID).
- **MinIO Pre-signed URLs:** Không trả URL công khai; ảnh đính kèm trả về qua pre-signed URL ngắn hạn có kiểm tra quyền truy cập.
- **Database Sync:** Mọi thay đổi bảng/constraint phải cập nhật đồng thời cả SQLAlchemy models (`backend/app/models/`) và `init-db/01-init.sql`.
- **API Contract & Strict Types:** Đồng bộ tài liệu `docs/API_Contract_Interface/API_Contract_CONSULTATION.md` với Pydantic schemas và TypeScript interfaces ở cả `web_doctor/src/types/` và `mobile_app/src/types/` (cấm `any`).
- **Nghiệp vụ đã chốt:** Mỗi thai phụ chỉ có tối đa 1 luồng đang mở (`waiting` hoặc `active`); bác sĩ `claim` ca chỉ gán `assigned_doctor_id` trên `consultation_threads` (không đổi `pregnancy_profiles.primary_doctor_id`).

## Review Focus

1. **Race condition khi 2 bác sĩ cùng bấm `claim` 1 ca trong Hàng đợi chung:** Chỉ bác sĩ đầu tiên thành công (`200 OK`), bác sĩ thứ hai nhận `409 Conflict` nhờ cập nhật có điều kiện (`assigned_doctor_id IS NULL AND status = 'waiting'`).
2. **WebSocket JWT không hợp lệ hoặc hết hạn:** Handshake bị đóng ngay với mã `4001` (`Unauthorized`), không rò rỉ kết nối vào `ConnectionManager`.
3. **Bác sĩ cố gửi tin nhắn vào ca `waiting` chưa `claim`:** Bị từ chối (`403 Forbidden` ở REST / `error` event ở WS); chỉ cho phép xem trước (read-only) khi ở trạng thái `waiting`.
4. **Thai phụ chưa có `PregnancyProfile` active vẫn gửi thắc mắc được:** `pregnancy_profile_id` và `assigned_doctor_id` đều là `NULL`, thread vào thẳng Hàng đợi chung (`status = 'waiting'`).
5. **Mất kết nối WebSocket tạm thời trên Mobile/Web:** Client tự động reconnect với exponential backoff và đồng bộ lại tin nhắn mới qua `GET /threads/{thread_id}/messages` để không bị mất tin.

---

## Phần 0: Chuẩn bị nhánh Git, Hợp đồng API & Database Schema

### Task 1: Tách nhánh sạch từ `main` và tạo API Contract

**Files:**
- Create: `docs/API_Contract_Interface/API_Contract_CONSULTATION.md`

**Interfaces:**
- Produces: Hợp đồng REST (`/api/v1/consultations/*`) và WebSocket (`/api/v1/ws/consultations`) chuẩn cho cả 3 phân hệ.

- [ ] **Step 1: Kiểm tra và bảo toàn thay đổi hiện tại, tách nhánh `feat/realtime-consultation` từ `main`**

```powershell
git stash push -u -m "wip-before-realtime-consultation"
git checkout main
git pull origin main
git checkout -b feat/realtime-consultation
```

- [ ] **Step 2: Tạo tài liệu hợp đồng API `docs/API_Contract_Interface/API_Contract_CONSULTATION.md`**

Ghi rõ các REST endpoints (`GET /threads`, `POST /threads`, `POST /threads/{id}/claim`, `POST /threads/{id}/release`, `POST /threads/{id}/close`, `GET /threads/{id}/messages`, `POST /threads/{id}/messages`, `POST /threads/{id}/attachments`, `PATCH /threads/{id}/read`) và schema các WebSocket events (`ping`/`pong`, `send_message`, `new_message`, `queue_alert`, `thread_claimed`, `notification`, `typing`, `messages_read`, `error`).

- [ ] **Step 3: Commit API Contract**

```powershell
git add docs/API_Contract_Interface/API_Contract_CONSULTATION.md
git commit -m "docs(domain): add realtime consultation API and WebSocket contract"
```

---

### Task 2: Cập nhật Database Schema (`init-db/01-init.sql`) & ORM Models (`backend/app/models/`)

**Files:**
- Modify: `init-db/01-init.sql:216-228` (mở rộng `notifications_type_check` và thêm 2 bảng mới)
- Modify: `backend/app/models/notification.py:30-36`
- Modify: `backend/app/services/notification_service.py:12`
- Create: `backend/app/models/consultation.py`
- Modify: `backend/app/main.py:25-35` (import models để `create_all` nhận diện)
- Test: `backend/tests/test_consultation_models.py`

**Interfaces:**
- Produces:
  - `ConsultationThread` (`id`, `patient_id`, `pregnancy_profile_id`, `assigned_doctor_id`, `status`, `subject`, `last_message_at`, `patient_unread_count`, `doctor_unread_count`, `created_at`, `updated_at`)
  - `ConsultationMessage` (`id`, `thread_id`, `sender_id`, `sender_role`, `message_type`, `content`, `attachment_object_key`, `biometric_snapshot`, `is_read`, `read_at`, `created_at`)
  - `VALID_NOTIFICATION_TYPES = {"checkup_reminder", "new_analysis", "system", "consultation_message"}`

- [ ] **Step 1: Viết unit test kiểm tra constraint 1 luồng mở/thai phụ và `notification.type = 'consultation_message'`**

```python
# backend/tests/test_consultation_models.py
import uuid
import pytest
from sqlalchemy.exc import IntegrityError
from app.models.consultation import ConsultationThread, ConsultationMessage
from app.models.notification import Notification

def test_single_open_thread_per_patient_constraint(db_session, sample_patient):
    t1 = ConsultationThread(patient_id=sample_patient.id, status="waiting")
    db_session.add(t1)
    db_session.commit()

    t2 = ConsultationThread(patient_id=sample_patient.id, status="active")
    db_session.add(t2)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

def test_notification_accepts_consultation_message_type(db_session, sample_doctor):
    n = Notification(
        user_id=sample_doctor.id,
        title="Thắc mắc mới",
        content="Thai phụ vừa gửi câu hỏi",
        type="consultation_message",
    )
    db_session.add(n)
    db_session.commit()
    assert n.type == "consultation_message"
```

- [ ] **Step 2: Chạy test để xác nhận fail trước khi implement**

Run: `cd backend; pytest tests/test_consultation_models.py -v`
Expected: FAIL (`ModuleNotFoundError: No module named 'app.models.consultation'`).

- [ ] **Step 3: Tạo `backend/app/models/consultation.py`, cập nhật `notification.py`, `notification_service.py` và `init-db/01-init.sql`**

Đảm bảo `ConsultationThread` có partial unique index `uq_open_consultation_per_patient` trên `patient_id` với `postgresql_where=(status.in_(["waiting", "active"]))` và `sqlite_where=(status.in_(["waiting", "active"]))` (tương tự `PregnancyProfile` ở [pregnancy_profile.py](file:///d:/IT/NCKH/precare/backend/app/models/pregnancy_profile.py#L48)) để chạy được cả trên SQLite test lẫn PostgreSQL.

- [ ] **Step 4: Chạy test để xác nhận pass**

Run: `cd backend; pytest tests/test_consultation_models.py -v`
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**

```powershell
git add init-db/01-init.sql backend/app/models/consultation.py backend/app/models/notification.py backend/app/services/notification_service.py backend/app/main.py backend/tests/test_consultation_models.py
git commit -m "feat(db): add consultation_threads, consultation_messages and notification type"
```

---

## Phần 1: Backend (`backend/`)

### Task 3: Pydantic Schemas & Domain Service cho Tư vấn (`consultation_service.py`)

**Files:**
- Create: `backend/app/schemas/consultation.py`
- Create: `backend/app/services/consultation_service.py`
- Test: `backend/tests/test_consultation_service.py`

**Interfaces:**
- Consumes: `ConsultationThread`, `ConsultationMessage`, `PregnancyProfile`, `create_notification`, `notify_doctors`, `storage_service`
- Produces:
  - Schemas: `BiometricSnapshot`, `ConsultationThreadResponse`, `ConsultationMessageCreate`, `ConsultationMessageResponse`, `ConsultationThreadListResponse`, `AttachmentUploadResponse`
  - Service functions:
    - `get_or_create_patient_thread(db: Session, patient_id: UUID, subject: Optional[str] = None) -> ConsultationThread`
    - `list_threads_for_user(db: Session, user: User, scope: str = "mine", limit: int = 30, offset: int = 0) -> Tuple[List[ConsultationThread], int]`
    - `claim_thread(db: Session, thread_id: UUID, doctor: User) -> ConsultationThread`
    - `release_thread(db: Session, thread_id: UUID, doctor: User) -> ConsultationThread`
    - `close_thread(db: Session, thread_id: UUID, user: User) -> ConsultationThread`
    - `create_message(db: Session, thread_id: UUID, sender: User, payload: ConsultationMessageCreate) -> ConsultationMessage`
    - `list_messages(db: Session, thread_id: UUID, user: User, limit: int = 50, offset: int = 0) -> Tuple[List[ConsultationMessage], int]`
    - `mark_thread_read(db: Session, thread_id: UUID, user: User) -> int`

- [ ] **Step 1: Viết unit tests cho service (bao gồm 5 edge cases trọng yếu)**

Các test cần có:
- `test_get_or_create_thread_without_pregnancy_profile_goes_to_queue`: Thai phụ chưa có `PregnancyProfile` → tạo thread `status="waiting"`, `assigned_doctor_id=None`.
- `test_get_or_create_thread_with_primary_doctor_is_active`: Thai phụ có `primary_doctor_id` → tạo thread `status="active"`, `assigned_doctor_id=primary_doctor_id`.
- `test_claim_thread_race_condition_returns_conflict`: Bác sĩ A claim thành công; bác sĩ B claim cùng thread → raise `ConsultationConflictError` (409); `primary_doctor_id` trên `PregnancyProfile` vẫn giữ nguyên.
- `test_doctor_cannot_send_message_to_unclaimed_waiting_thread`: Gửi tin vào thread `waiting` → raise `ConsultationForbiddenError` (403); nhưng `list_messages` (read-only) vẫn thành công.
- `test_create_message_increments_unread_and_creates_notification`: Thai phụ gửi tin → `doctor_unread_count += 1` và tạo `Notification(type="consultation_message")`.

- [ ] **Step 2: Chạy test xác nhận fail**

Run: `cd backend; pytest tests/test_consultation_service.py -v`
Expected: FAIL (`ModuleNotFoundError`).

- [ ] **Step 3: Implement `backend/app/schemas/consultation.py` và `backend/app/services/consultation_service.py`**

Tách riêng các exception domain (`ConsultationNotFoundError`, `ConsultationForbiddenError`, `ConsultationConflictError`, `ConsultationValidationError`). Khi trả `ConsultationMessageResponse`, nếu có `attachment_object_key` thì sinh pre-signed URL qua `storage_service`.

- [ ] **Step 4: Chạy test xác nhận pass**

Run: `cd backend; pytest tests/test_consultation_service.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add backend/app/schemas/consultation.py backend/app/services/consultation_service.py backend/tests/test_consultation_service.py
git commit -m "feat(be): add consultation schemas and domain service"
```

---

### Task 4: WebSocket Manager & Redis Pub/Sub (`ws_manager.py`)

**Files:**
- Create: `backend/app/services/ws_manager.py`
- Modify: `backend/app/main.py` (gắn startup/shutdown lifespan để chạy Redis Pub/Sub listener)
- Test: `backend/tests/test_ws_manager.py`

**Interfaces:**
- Consumes: `settings.REDIS_URL`, `ConsultationMessageResponse`
- Produces:
  - `ConsultationWSManager`: `connect(ws, user_id, role)`, `disconnect(ws, user_id)`, `publish_event(event_type: str, target_user_ids: List[str], target_roles: List[str], payload: dict)`, `dispatch_local_event(event: dict)`
  - Global singleton `ws_manager`

- [ ] **Step 1: Viết unit test cho `ConsultationWSManager` (mock Redis Pub/Sub & WebSocket)**

Kiểm tra:
- `dispatch_local_event` gửi đúng tới `target_user_ids` (ví dụ bác sĩ được gán hoặc thai phụ).
- Sự kiện `queue_alert` / `thread_claimed` với `target_roles=["doctor"]` gửi tới toàn bộ bác sĩ đang kết nối.
- Kết nối bị drop được tự dọn khỏi dictionary mà không làm văng exception cho các kết nối khác.

- [ ] **Step 2: Chạy test xác nhận fail**

Run: `cd backend; pytest tests/test_ws_manager.py -v`
Expected: FAIL.

- [ ] **Step 3: Implement `backend/app/services/ws_manager.py` và gắn lifespan vào `backend/app/main.py`**

Dùng `redis.asyncio` subscribe kênh `consultation:events`. Có cơ chế fallback an toàn nếu Redis tạm thời mất kết nối (log warning không chứa PII, không làm crash FastAPI startup trong môi trường test).

- [ ] **Step 4: Chạy test xác nhận pass**

Run: `cd backend; pytest tests/test_ws_manager.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add backend/app/services/ws_manager.py backend/app/main.py backend/tests/test_ws_manager.py
git commit -m "feat(be): add WebSocket connection manager with Redis Pub/Sub"
```

---

### Task 5: REST & WebSocket Router (`backend/app/api/consultations.py`)

**Files:**
- Create: `backend/app/api/consultations.py`
- Modify: `backend/app/main.py` (include router với prefix `/api/v1`)
- Test: `backend/tests/test_consultations_api.py`

**Interfaces:**
- Consumes: `consultation_service`, `ws_manager`, `get_current_user`, `decode_access_token`
- Produces:
  - REST prefix `/api/v1/consultations`: `GET /threads`, `POST /threads`, `POST /threads/{thread_id}/claim`, `POST /threads/{thread_id}/release`, `POST /threads/{thread_id}/close`, `GET /threads/{thread_id}/messages`, `POST /threads/{thread_id}/messages`, `POST /threads/{thread_id}/attachments`, `PATCH /threads/{thread_id}/read`
  - WebSocket: `WS /api/v1/ws/consultations?token=<jwt>`

- [ ] **Step 1: Viết API & WebSocket integration tests (`TestClient`)**

Kiểm tra:
- `POST /api/v1/consultations/threads` với token thai phụ → `200`/`201`.
- `POST /api/v1/consultations/threads/{id}/claim` với token bác sĩ → `200`; gọi lại lần 2 bởi bác sĩ khác → `409`.
- `WS /api/v1/ws/consultations?token=invalid` → đóng kết nối với code `4001`.
- `WS /api/v1/ws/consultations?token=<valid>` → gửi `{"type": "ping"}` nhận `{"type": "pong"}`; gửi `send_message` lưu DB và trả `message_ack`.

- [ ] **Step 2: Chạy test xác nhận fail**

Run: `cd backend; pytest tests/test_consultations_api.py -v`
Expected: FAIL (`404 Not Found`).

- [ ] **Step 3: Implement `backend/app/api/consultations.py` và đăng ký trong `backend/app/main.py`**

- [ ] **Step 4: Chạy toàn bộ test consultation Backend**

Run: `cd backend; pytest tests/test_consultation*.py tests/test_ws_manager.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add backend/app/api/consultations.py backend/app/main.py backend/tests/test_consultations_api.py
git commit -m "feat(be): expose consultation REST and WebSocket endpoints"
```

---

## Phần 2: Web Doctor (`web_doctor/`)

### Task 6: Types, API Service & Global `ConsultationSocketContext` (Thông báo Realtime)

**Files:**
- Create: `web_doctor/src/types/consultation.types.ts`
- Create: `web_doctor/src/services/consultation.service.ts`
- Create: `web_doctor/src/context/ConsultationSocketContext.tsx`
- Modify: `web_doctor/src/App.tsx` (bọc `ConsultationSocketProvider`, thêm tab `'consultations'`, badge unread trên Sidebar & Toast thông báo nổi)

**Interfaces:**
- Consumes: `/api/v1/consultations/*`, `/api/v1/ws/consultations`
- Produces:
  - `useConsultationSocket()` hook: `{ isConnected, unreadTotal, queueCount, lastEvent, sendWsMessage, sendMarkRead, sendTyping }`
  - Toast notification nổi góc phải khi có `new_message` / `queue_alert` từ thai phụ, bấm "Xem ngay" điều hướng tới `/consultations?thread=<id>`.

- [ ] **Step 1: Tạo `web_doctor/src/types/consultation.types.ts` (strict TypeScript, khớp 100% Pydantic schemas)**
- [ ] **Step 2: Tạo `web_doctor/src/services/consultation.service.ts` (gọi REST API qua `api` instance sẵn có)**
- [ ] **Step 3: Tạo `web_doctor/src/context/ConsultationSocketContext.tsx` (quản lý WebSocket, heartbeat 25s, exponential backoff reconnect, đếm `unreadTotal` & `queueCount`, hiển thị Toast realtime)**
- [ ] **Step 4: Tích hợp vào `web_doctor/src/App.tsx` (thêm route `/consultations`, mục Sidebar "Tư vấn trực tuyến" với badge đỏ khi có tin mới/ca chờ)**
- [ ] **Step 5: Chạy typecheck & build để xác nhận không lỗi TypeScript**

Run: `cd web_doctor; npm run build`
Expected: `tsc && vite build` thành công với exit code 0.

- [ ] **Step 6: Commit**

```powershell
git add web_doctor/src/types/consultation.types.ts web_doctor/src/services/consultation.service.ts web_doctor/src/context/ConsultationSocketContext.tsx web_doctor/src/App.tsx
git commit -m "feat(fe): add consultation types, service and realtime socket context"
```

---

### Task 7: Giao diện Tư vấn Bác sĩ (`Consultations.tsx`)

**Files:**
- Create: `web_doctor/src/components/BiometricSnapshotCard.tsx` (render thẻ chỉ số GA, EFW, BPD/HC/AC/FL, cờ cảnh báo từ tin nhắn của thai phụ)
- Create: `web_doctor/src/pages/Consultations.tsx` (bố cục 2 cột: Cột trái tab "Của tôi" / "Hàng đợi chung"; Cột phải khung chat realtime, nút "Nhận tư vấn" / "Trả về hàng đợi" / "Đóng ca", xem ảnh phóng to)
- Modify: `web_doctor/src/App.tsx` (render `<Consultations />` khi `tab === 'consultations'`)

**Interfaces:**
- Consumes: `consultationApi`, `useConsultationSocket()`

- [ ] **Step 1: Tạo `BiometricSnapshotCard.tsx` hiển thị chỉ số thai kỳ đính kèm (format `ga_days` sang `Xw Yd`)**
- [ ] **Step 2: Tạo `Consultations.tsx` với luồng xem trước `waiting` (read-only + nút "Nhận tư vấn") → sau khi `claim` mới mở ô nhập tin nhắn; cập nhật realtime khi nhận `new_message` / `thread_claimed` / `queue_alert`**
- [ ] **Step 3: Gắn `<Consultations />` vào `web_doctor/src/App.tsx`**
- [ ] **Step 4: Chạy build kiểm tra TypeScript & Vite**

Run: `cd web_doctor; npm run build`
Expected: Exit code 0.

- [ ] **Step 5: Commit**

```powershell
git add web_doctor/src/components/BiometricSnapshotCard.tsx web_doctor/src/pages/Consultations.tsx web_doctor/src/App.tsx
git commit -m "feat(fe): add realtime doctor consultation page and queue UI"
```

---

## Phần 3: Mobile App (`mobile_app/`)

### Task 8: Types, API Service & WebSocket Client trên Mobile

**Files:**
- Create: `mobile_app/src/types/consultation.types.ts`
- Create: `mobile_app/src/services/consultation.service.ts`
- Create: `mobile_app/src/services/consultationSocket.ts`

**Interfaces:**
- Consumes: `api` client (`mobile_app/src/services/api.ts`), `SecureStore` token
- Produces:
  - `consultationApi` (`getOrCreateThread`, `getMessages`, `sendMessageRest`, `uploadAttachment`, `markRead`)
  - `ConsultationSocketClient` (kết nối `/api/v1/ws/consultations?token=...`, auto-reconnect khi `AppState === 'active'`, heartbeat 25s, fallback sang `sendMessageRest` nếu socket chưa mở)

- [ ] **Step 1: Tạo `mobile_app/src/types/consultation.types.ts` (đồng bộ 100% với Backend)**
- [ ] **Step 2: Tạo `mobile_app/src/services/consultation.service.ts` (hỗ trợ upload ảnh multipart `FormData` tới `/attachments`)**
- [ ] **Step 3: Tạo `mobile_app/src/services/consultationSocket.ts`**
- [ ] **Step 4: Kiểm tra TypeScript**

Run: `cd mobile_app; npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 5: Commit**

```powershell
git add mobile_app/src/types/consultation.types.ts mobile_app/src/services/consultation.service.ts mobile_app/src/services/consultationSocket.ts
git commit -m "feat(mobile): add consultation types, REST service and WebSocket client"
```

---

### Task 9: Màn hình Tư vấn Thai phụ (`ConsultationScreen.tsx`) & Điểm vào trên `HomeScreen`

**Files:**
- Create: `mobile_app/src/screens/ConsultationScreen.tsx`
- Modify: `mobile_app/src/navigation/AppNavigator.tsx:31-70` (thêm `Consultation: undefined` vào `RootStackParamList` và `<Stack.Screen>`)
- Modify: `mobile_app/src/screens/HomeScreen.tsx` (thêm thẻ/nút "Hỏi đáp Bác sĩ" kèm badge số tin chưa đọc từ bác sĩ)

**Interfaces:**
- Consumes: `consultationApi`, `ConsultationSocketClient`, `expo-image-picker`, dữ liệu lần khám gần nhất của thai phụ (để đính kèm `BiometricSnapshot`)

- [ ] **Step 1: Tạo `mobile_app/src/screens/ConsultationScreen.tsx`**

Bao gồm:
- Header hiển thị trạng thái kết nối: *"Đang kết nối với BS. [Tên]"* hoặc *"Đang chờ bác sĩ trực tiếp nhận..."*.
- Danh sách tin nhắn đảo ngược (`FlatList`), hiển thị bubble text, ảnh đính kèm và thẻ `BiometricSnapshot` gọn đẹp theo `colors.ts`.
- Thanh công cụ gửi tin: ô nhập text, nút chọn/chụp ảnh (`expo-image-picker`), nút **"Gửi kèm chỉ số thai kỳ"** (lấy từ hồ sơ active hiện tại), nút gửi.

- [ ] **Step 2: Đăng ký `Consultation` trong `AppNavigator.tsx` và thêm nút "Hỏi đáp Bác sĩ" trên `HomeScreen.tsx`**
- [ ] **Step 3: Chạy kiểm tra TypeScript**

Run: `cd mobile_app; npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```powershell
git add mobile_app/src/screens/ConsultationScreen.tsx mobile_app/src/navigation/AppNavigator.tsx mobile_app/src/screens/HomeScreen.tsx
git commit -m "feat(mobile): add ConsultationScreen and HomeScreen entry card"
```

---

## Phần 4: Kiểm thử tích hợp End-to-End & Xác minh cuối

### Task 10: Xác minh toàn hệ thống trước khi hoàn tất

- [ ] **Step 1: Chạy toàn bộ Pytest Backend**
  Run: `cd backend; pytest -v`
  Expected: Toàn bộ suite pass, không có regression.

- [ ] **Step 2: Build Web Doctor & Typecheck Mobile App**
  Run: `cd web_doctor; npm run build` và `cd mobile_app; npx tsc --noEmit`
  Expected: Cả hai pass với exit code 0.

- [ ] **Step 3: Kiểm tra luồng thật (Docker Compose / Local)**
  - Thai phụ gửi thắc mắc từ Mobile App (hoặc Swagger/WS test) → Bác sĩ thấy Toast & Badge trên Web Doctor ngay lập tức.
  - Nếu `primary_doctor_id` trống → Ca xuất hiện ở tab **"Hàng đợi chung"** → Bác sĩ bấm **"Nhận tư vấn"** → Ca chuyển sang **"Của tôi"** và biến mất khỏi hàng đợi của bác sĩ khác → Bác sĩ nhắn lại và thai phụ nhận ngay lập tức.
