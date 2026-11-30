# Web Doctor Notifications & Global Pop-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng hệ thống thông báo toàn diện cho `web_doctor` kết hợp Backend Notification API (tận dụng bảng `notifications` trong `init-db/01-init.sql`), event hooks cho mọi hoạt động nghiệp vụ, chuông thông báo polling trên header và Global Toast Pop-up thống nhất cho toàn bộ thao tác người dùng.

**Architecture:** Backend dùng kiến trúc 3 tầng (`Router -> Service -> ORM Model`), lưu thông báo vào bảng `notifications` và gắn helper `create_notification`/`notify_doctors` an toàn (non-blocking) vào các sự kiện nghiệp vụ. Frontend `web_doctor` bọc app trong `NotificationProvider` quản lý hàng đợi Toast Pop-up toàn cục và polling `GET /api/v1/notifications` mỗi 15 giây để cập nhật `NotificationBell` và tự động bật pop-up khi có thông báo mới từ backend.

**Architecture Diagram:**

```mermaid
graph TD
    subgraph "Backend (FastAPI + SQLAlchemy)"
        EV["Event Hooks (pregnancy, checkup, ingest, tasks, safety_fusion, deletion_request)"] --> NS["notification_service.py"]
        NR["notifications.py (/api/v1/notifications)"] --> NS
        NS --> NM["Notification ORM Model (notifications table)"]
    end

    subgraph "Web Doctor (React + TypeScript)"
        APP["App.tsx + NotificationProvider"] --> TC["ToastContainer (Global Pop-up)"]
        APP --> NB["NotificationBell (Header Dropdown)"]
        PAGES["All Pages & Modals (useNotify)"] --> TC
        APP -- "Poll 15s / Mark Read" --> NSVC["notification.service.ts"]
        NSVC --> NR
    end
```

**Tech Stack:** Python 3.11+, FastAPI, SQLAlchemy 2.0+, Pydantic v2, Pytest; React 18, TypeScript (Strict), Axios, Tailwind CSS, Lucide Icons.

**Spec:** [`2026-11-30-web-doctor-notifications-design.md`](file:///d:/IT/NCKH/precare/docs/superpowers/specs/2026-11-30-web-doctor-notifications-design.md)

## Global Constraints
- Backend tuân thủ kiến trúc 3 tầng (`app/api/` -> `app/services/` -> `app/models/`), **không** tạo `repositories/`.
- Zero PII trong log: Không log họ tên, SĐT, địa chỉ bệnh nhân; chỉ tham chiếu UUID.
- Frontend `web_doctor`: `strict: true`, **zero `any`**, mọi HTTP call qua `src/services/`.
- Mọi endpoint mới phải có API Contract tại `docs/API_Contract_Interface/`.

## Review Focus
- Lỗi tạo notification ở event hook không được làm rollback hoặc crash giao dịch nghiệp vụ chính (bọc `try/except`, không `raise` ra ngoài).
- IDOR / Ownership: `PATCH /api/v1/notifications/{id}/read` chỉ cho phép user sở hữu (`user_id == current_user.id`) đánh dấu đã đọc, trả `404` nếu không tồn tại hoặc thuộc user khác.
- Polling `GET /api/v1/notifications` chỉ chạy khi đã có `precare_token` hợp lệ và tự dừng khi logout hoặc unmount, tránh memory leak / 401 loop.
- Khi `GET /api/v1/notifications` lỗi mạng tạm thời, polling không được spam pop-up lỗi liên tục mỗi 15 giây.
- `ToastContainer` phải hiển thị rõ ràng, không che khuất tương tác chính (`pointer-events-none` ở wrapper, `pointer-events-auto` ở từng toast) và hỗ trợ đóng thủ công lẫn tự ẩn.

---

### Task 1: Backend Notification Model, Schemas, Service & API Router

**Files:**
- Create: `backend/app/models/notification.py`
- Create: `backend/app/schemas/notification.py`
- Create: `backend/app/services/notification_service.py`
- Create: `backend/app/api/notifications.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_notifications_api.py`

**Interfaces:**
- Produces:
  - `Notification` (SQLAlchemy model matching `notifications` table)
  - `create_notification(db: Session, user_id: UUID, title: str, content: str, notification_type: str = "system", commit: bool = False) -> Optional[Notification]`
  - `notify_doctors(db: Session, title: str, content: str, notification_type: str = "system", exclude_user_id: Optional[UUID] = None, commit: bool = False) -> int`
  - `list_user_notifications(db: Session, user_id: UUID, unread_only: bool = False, limit: int = 30, offset: int = 0) -> Tuple[List[Notification], int, int]`
  - `mark_notification_read(db: Session, notification_id: UUID, user_id: UUID) -> Optional[Notification]`
  - `mark_all_notifications_read(db: Session, user_id: UUID) -> int`

- [ ] **Step 1: Write failing tests in `backend/tests/test_notifications_api.py`**
  - Test `create_notification` & `notify_doctors`
  - Test `GET /api/v1/notifications` returns user's own notifications + `unread_count`
  - Test `PATCH /api/v1/notifications/{id}/read` enforces ownership (404 for other user's notification)
  - Test `PATCH /api/v1/notifications/read-all` marks all unread notifications for `current_user`
- [ ] **Step 2: Run test to verify it fails**
  - Run: `.\.venv\Scripts\python.exe -m pytest tests/test_notifications_api.py -v`
  - Expected: FAIL (`ModuleNotFoundError`)
- [ ] **Step 3: Implement `notification.py` (model), `notification.py` (schemas), `notification_service.py`, `notifications.py` (router), and register router in `main.py`**
- [ ] **Step 4: Run test to verify it passes**
  - Run: `.\.venv\Scripts\python.exe -m pytest tests/test_notifications_api.py -v`
  - Expected: PASS

---

### Task 2: Backend Event Hooks & API Contract Documentation

**Files:**
- Modify: `backend/app/api/pregnancy.py`
- Modify: `backend/app/api/checkup.py`
- Modify: `backend/app/api/ingest.py`
- Modify: `backend/app/workers/tasks.py`
- Modify: `backend/app/services/safety_fusion_service.py`
- Modify: `backend/app/api/deletion_request.py`
- Create: `docs/API_Contract_Interface/API_Contract_Notifications.md`
- Test: `backend/tests/test_notifications_api.py` (verify non-blocking behavior when notification fails)

**Interfaces:**
- Consumes: `create_notification`, `notify_doctors` from `app.services.notification_service`

- [ ] **Step 1: Add test ensuring `create_notification` swallows DB errors cleanly without breaking caller**
- [ ] **Step 2: Add non-blocking notification calls on:**
  - `pregnancy.py`: create & update profile (`system`)
  - `checkup.py`: create checkup (`checkup_reminder`)
  - `ingest.py` & `tasks.py`: OCR completed / approved (`system`)
  - `safety_fusion_service.py`: warning level `yellow` or `red` (`new_analysis`)
  - `deletion_request.py`: new deletion request & approve/reject (`system`)
- [ ] **Step 3: Write `docs/API_Contract_Interface/API_Contract_Notifications.md`**
- [ ] **Step 4: Run full backend test suite**
  - Run: `.\.venv\Scripts\python.exe -m pytest -v`
  - Expected: All tests PASS

---

### Task 3: Frontend Notification Types, Service, Context, ToastContainer & NotificationBell

**Files:**
- Create: `web_doctor/src/types/notification.types.ts`
- Create: `web_doctor/src/services/notification.service.ts`
- Create: `web_doctor/src/context/NotificationContext.tsx`
- Create: `web_doctor/src/components/ToastContainer.tsx`
- Create: `web_doctor/src/components/NotificationBell.tsx`

**Interfaces:**
- Produces:
  - `NotificationProvider`
  - `useNotify(): { success, error, warning, info, notifications, unreadCount, markAsRead, markAllAsRead, refreshNotifications }`
  - `NotificationBell` component
  - `ToastContainer` component

- [ ] **Step 1: Create `notification.types.ts` matching Pydantic `NotificationResponse` / `NotificationListResponse` (zero `any`)**
- [ ] **Step 2: Create `notification.service.ts` with `fetchNotifications`, `markNotificationRead`, `markAllNotificationsRead`**
- [ ] **Step 3: Create `NotificationContext.tsx` with toast queue (auto-dismiss 4.5s, max 5 visible), 15s polling when authenticated (`precare_token`), and automatic pop-up when new backend notifications arrive**
- [ ] **Step 4: Create `ToastContainer.tsx` and `NotificationBell.tsx`**

---

### Task 4: Wire Provider, Header Bell & Auth Lifecycle into `main.tsx` and `App.tsx`

**Files:**
- Modify: `web_doctor/src/main.tsx`
- Modify: `web_doctor/src/App.tsx`

- [ ] **Step 1: Wrap `<App />` with `<NotificationProvider>` in `main.tsx`**
- [ ] **Step 2: Render `<ToastContainer />` at root of `App.tsx`, replace static `<Bell />` button with `<NotificationBell />`, trigger `notify.info` on logout and `refreshNotifications` on login**

---

### Task 5: Wire Global Pop-up (`useNotify`) into Auth, Dashboard, Deletion & Visit Flows

**Files:**
- Modify: `web_doctor/src/pages/Login.tsx`
- Modify: `web_doctor/src/pages/Register.tsx`
- Modify: `web_doctor/src/pages/ForgotPassword.tsx`
- Modify: `web_doctor/src/pages/ResetPassword.tsx`
- Modify: `web_doctor/src/pages/Dashboard.tsx`
- Modify: `web_doctor/src/components/DeletionRequestsReview.tsx`
- Modify: `web_doctor/src/components/VisitTimeline.tsx`

- [ ] **Step 1: Replace local toast in `Login.tsx` with `useNotify`, add success/error pop-ups to `Register.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx`**
- [ ] **Step 2: Add pop-ups for all actions & errors in `Dashboard.tsx`, `DeletionRequestsReview.tsx`, `VisitTimeline.tsx`**

---

### Task 6: Replace Local Toasts in `PatientDetail`, `PregnancyProfile`, `TestResults` & Final Verification

**Files:**
- Modify: `web_doctor/src/pages/PatientDetail.tsx`
- Modify: `web_doctor/src/pages/PregnancyProfile.tsx`
- Modify: `web_doctor/src/pages/TestResults.tsx`

- [ ] **Step 1: Replace `toastMessage` state + inline toast JSX in `PatientDetail.tsx`, `PregnancyProfile.tsx`, `TestResults.tsx` with `useNotify` (covering both success and error/warning actions)**
- [ ] **Step 2: Run TypeScript & Vite build verification**
  - Run: `npm run build` in `web_doctor/`
  - Expected: `tsc && vite build` exits 0 with 0 TypeScript errors
- [ ] **Step 3: Run full backend Pytest verification**
  - Run: `.\.venv\Scripts\python.exe -m pytest -v` in `backend/`
  - Expected: All tests PASS
