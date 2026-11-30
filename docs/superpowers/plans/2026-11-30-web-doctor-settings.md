# Web Doctor Settings, Bilingual i18n, Font Scaling & Collapsible Sidebar Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Xây dựng trang Cài đặt hoàn chỉnh cho `web_doctor` đồng bộ 2 chiều với Backend DB (`user_preferences`), hỗ trợ chuyển ngôn ngữ Anh/Việt, chỉnh cỡ chữ toàn hệ thống, thu gọn/mở rộng thanh sidebar, cấu hình chuẩn lâm sàng mặc định, cấu hình thông báo pop-up & chu kỳ polling, và đổi mật khẩu bác sĩ.

**Architecture:** Backend lưu cấu hình cá nhân trong bảng `user_preferences` (1-1 với `users`) qua kiến trúc 3 tầng (`Router -> Service -> ORM Model`). Frontend `web_doctor` dùng `SettingsContext` đọc `localStorage` tức thì lúc khởi tạo và đồng bộ với Backend khi đăng nhập/thay đổi, cập nhật `html` root `font-size` (`14px | 16px | 18px`), cung cấp từ điển `vi`/`en` (`t()`), và điều khiển trạng thái thu gọn Sidebar (`260px` $\leftrightarrow$ `76px`).

**Architecture Diagram:**

```mermaid
graph TD
    subgraph "Backend (FastAPI + PostgreSQL)"
        PR["preferences.py (/api/v1/preferences)"] --> PS["user_preference_service.py"]
        PS --> PM["UserPreference ORM (user_preferences)"]
        AR["auth.py (/change-password)"] --> US["User Model"]
    end

    subgraph "Web Doctor (React + TypeScript)"
        SC["SettingsContext (localStorage + Backend Sync)"] --> HTML["documentElement.style.fontSize (14/16/18px)"]
        SC --> I18N["i18n Dictionary (vi / en)"]
        SC --> APP["App.tsx (Collapsible Sidebar 260px <-> 76px)"]
        SC --> SET["Settings.tsx (4 Sections + Live Preview)"]
        SC --> NC["NotificationContext (popupEnabled + pollSeconds)"]
        SC --> GC["GrowthChartsSection / TrajectoryChart (defaultStandard + autoOpenDelta)"]
    end
```

**Tech Stack:** Python 3.11+, FastAPI, SQLAlchemy 2.0+, Pydantic v2, Pytest; React 18, TypeScript (Strict), Axios, Tailwind CSS, Lucide Icons.

## Global Constraints
- Backend tuân thủ kiến trúc 3 tầng (`app/api/` -> `app/services/` -> `app/models/`), không dùng `repositories/`.
- Mọi thay đổi schema cập nhật cả `backend/app/models/` và `init-db/01-init.sql`.
- Mọi endpoint mới phải có API Contract tại `docs/API_Contract_Interface/`.
- Frontend `web_doctor`: `strict: true`, zero `any`.

---

### Task 1: Backend `UserPreference` Model, Schema, Service, API & `init-db/01-init.sql`

**Files:**
- Modify: `init-db/01-init.sql`
- Create: `backend/app/models/user_preference.py`
- Create: `backend/app/schemas/user_preference.py`
- Create: `backend/app/services/user_preference_service.py`
- Create: `backend/app/api/preferences.py`
- Modify: `backend/app/api/auth.py` (add `POST /change-password` if not present)
- Modify: `backend/app/main.py`
- Create: `docs/API_Contract_Interface/API_Contract_User_Preferences.md`
- Test: `backend/tests/test_user_preferences_api.py`

- [ ] **Step 1:** Write failing Pytest tests in `backend/tests/test_user_preferences_api.py` (`GET /api/v1/preferences` auto-creates defaults, `PUT /api/v1/preferences` updates fields, `POST /api/v1/auth/change-password` validates old password).
- [ ] **Step 2:** Run pytest to verify RED.
- [ ] **Step 3:** Implement `user_preferences` table in `init-db/01-init.sql`, `UserPreference` model, Pydantic v2 schemas, `user_preference_service.py`, `preferences.py` router, `change-password` in `auth.py`, register in `main.py`, and write `API_Contract_User_Preferences.md`.
- [ ] **Step 4:** Run pytest to verify GREEN.

---

### Task 2: Frontend `SettingsContext`, `i18n`, & `preferences.service.ts`

**Files:**
- Create: `web_doctor/src/types/settings.types.ts`
- Create: `web_doctor/src/services/preferences.service.ts`
- Create: `web_doctor/src/i18n/translations.ts`
- Create: `web_doctor/src/context/SettingsContext.tsx`
- Modify: `web_doctor/src/main.tsx`

- [ ] **Step 1:** Define strict TS types (`LanguageCode = 'vi' | 'en'`, `TextSizeMode = 'small' | 'default' | 'large'`, `UserPreferences`).
- [ ] **Step 2:** Create `preferences.service.ts` (`fetchPreferences`, `updatePreferences`, `changePassword`).
- [ ] **Step 3:** Create `translations.ts` with complete `vi` & `en` keys for Navigation, Header, Common Actions, and Settings Page.
- [ ] **Step 4:** Create `SettingsContext.tsx` (syncs `localStorage` + Backend API, applies root `html` font-size `14px`/`16px`/`18px`, exposes `t()` and `updatePreferences`) and wrap `<App />` in `main.tsx`.

---

### Task 3: Collapsible Sidebar in `App.tsx`, `Settings.tsx` Page & Integration

**Files:**
- Create: `web_doctor/src/pages/Settings.tsx`
- Modify: `web_doctor/src/App.tsx`
- Modify: `web_doctor/src/context/NotificationContext.tsx` (respect `popupAlertsEnabled` & `notificationPollSeconds`)
- Modify: `web_doctor/src/components/GrowthChartsSection.tsx` (respect `defaultGrowthStandard`)
- Modify: `web_doctor/src/components/TrajectoryChart.tsx` (respect `autoOpenDeltaTable`)

- [ ] **Step 1:** Implement `Settings.tsx` with 4 clean clinical sections (Appearance & Language + Live Typography Preview, Clinical Defaults, Notification Preferences, Account & Change Password).
- [ ] **Step 2:** Update `App.tsx` sidebar to support smooth collapse/expand (`260px` $\leftrightarrow$ `76px`), toggle button, collapsed icon tooltips, localized labels, and route `activeTab === 'settings'` to `<Settings />`.
- [ ] **Step 3:** Wire `NotificationContext`, `GrowthChartsSection`, and `TrajectoryChart` to read preferences from `SettingsContext`.
- [ ] **Step 4:** Run `npm run build` (`tsc && vite build`) in `web_doctor/` and `pytest` in `backend/` to verify 0 errors.
