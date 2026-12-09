# Design: Remove Role Selector from Web Login UI

**Date:** 2026-12-09  
**Size:** Small change  
**Target:** `web_doctor/src/pages/Login.tsx`

## 1. Intent & Why
The Web Doctor/Admin login screen currently displays a **"Vai trò người dùng"** (`Bác sĩ` / `Quản trị viên`) segmented toggle. In practice, `authApi.login()` only sends `email` and `password` to `POST /api/v1/auth/login`, and routing after login is determined entirely by `authResponse.user.role` returned from the backend. Having a non-functional role toggle misleads users into thinking the toggle controls which portal or role they log into.

## 2. Goals, Non-Goals, Anti-Goals
- **Goals:**
  - Remove the **"Vai trò người dùng"** toggle UI and its unused `role` / `handleRoleChange` / `defaultRole` state from `Login.tsx`.
  - Keep post-login role-based routing intact (`authResponse.user.role` determines `admin` vs `doctor` workspace, while `pregnant_woman` remains blocked with the existing mobile-app message).
  - Update the login subtitle (if needed) to clarify the portal serves both Bác sĩ and Quản trị viên.
- **Non-Goals:**
  - Modifying backend `/api/v1/auth/login` or `App.tsx` role-based routing logic.
  - Changing reCAPTCHA, forgot-password, or registration flows.
- **Anti-Goals:**
  - Do not break `LoginProps` (`onLoginSuccess`, `onSuccess`) compatibility with `App.tsx`.

## 3. Approaches Considered
1. **Remove the role selector from UI (Chosen):**
   - *How:* Remove the `role` state and toggle block in `Login.tsx`; rely solely on `authResponse.user.role` from the backend.
   - *Trade-off:* Cleaner, standard RBAC login UX without false affordance; slightly less visual signposting on buttons, mitigated by keeping a clear subtitle.
2. **Keep toggle and enforce strict role matching (Rejected):**
   - *How:* Reject login if `authResponse.user.role !== selectedRole`.
   - *Trade-off:* Adds unnecessary friction when a user enters valid credentials on the wrong tab.

## 4. Implementation Summary
- In `web_doctor/src/pages/Login.tsx`:
  - Remove `defaultRole` prop (or keep optional/unused only if needed — `App.tsx` does not pass it, so removing it is clean), `role` state, and `handleRoleChange`.
  - Remove the `Role selector` JSX block (`Vai trò người dùng` / `Bác sĩ` / `Quản trị viên`).
  - Derive `userRole` directly from `authResponse.user.role as 'doctor' | 'admin'` without falling back to UI `role` state.
  - Keep subtitle concise: *"Vui lòng đăng nhập để truy cập hệ thống (dành cho Bác sĩ & Quản trị viên)."*
- Verify with TypeScript build (`npm run build` or `tsc --noEmit`) in `web_doctor/`.
