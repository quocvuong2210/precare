# Remove Login Role Selector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the non-functional "Vai trò người dùng" (`Bác sĩ` / `Quản trị viên`) toggle from the Web Doctor/Admin login screen so post-login routing relies solely on the authenticated user's role returned by the backend.

**Architecture:** Clean up `web_doctor/src/pages/Login.tsx` by removing the `role` UI state, `defaultRole` prop, `handleRoleChange`, and the segmented toggle JSX. Post-login routing continues to read `authResponse.user.role` directly and pass it to `onLoginSuccess` / `onSuccess` for `App.tsx` to render either `AdminWorkspace` or the Doctor Dashboard.

**Architecture Diagram:**

```mermaid
graph LR
    A[Login Form: Email + Password + reCAPTCHA] --> B[POST /api/v1/auth/login]
    B --> C{authResponse.user.role}
    C -->|admin| D[AdminWorkspace]
    C -->|doctor| E[Doctor Dashboard]
    C -->|pregnant_woman| F[Block with Mobile App Notice]
```

**Tech Stack:** React 18, TypeScript (Strict), Vite, Tailwind CSS.

**Spec:** [2026-12-09-remove-login-role-selector-design.md](file:///d:/IT/NCKH/precare/docs/superpowers/specs/2026-12-09-remove-login-role-selector-design.md)

## Global Constraints

- Only modify [Login.tsx](file:///d:/IT/NCKH/precare/web_doctor/src/pages/Login.tsx); do not alter `App.tsx` or backend `/api/v1/auth/login`.
- Preserve `LoginProps` compatibility for `onSuccess`, `onLoginSuccess`, `onNavigateToRegister`, and `onGoToRegister`.
- Preserve `pregnant_woman` login block message and reCAPTCHA / forgot-password / registration flows.
- TypeScript strict mode (`tsc && vite build`) must pass with zero errors.

## Review Focus

- `authResponse.user.role === 'pregnant_woman'` must still be rejected with `"Tài khoản thai phụ vui lòng đăng nhập trên ứng dụng PreCare Mobile."`.
- `authResponse.user.role === 'admin'` and `'doctor'` must still call `onLoginSuccess(userRole)` and `onSuccess(...)` with the backend-returned role.
- No unused `role`, `setRole`, `handleRoleChange`, or `defaultRole` references remain in `Login.tsx` (which would fail strict TypeScript `noUnusedLocals`).
- `App.tsx` `<Login ... />` call site must compile cleanly without prop errors.

---

### Task 1: Remove Role Selector UI and Unused State from `Login.tsx`

**Files:**
- Modify: [Login.tsx](file:///d:/IT/NCKH/precare/web_doctor/src/pages/Login.tsx#L24-L53)
- Modify: [Login.tsx](file:///d:/IT/NCKH/precare/web_doctor/src/pages/Login.tsx#L111-L116)
- Modify: [Login.tsx](file:///d:/IT/NCKH/precare/web_doctor/src/pages/Login.tsx#L219-L223)
- Modify: [Login.tsx](file:///d:/IT/NCKH/precare/web_doctor/src/pages/Login.tsx#L335-L370)

**Interfaces:**
- Consumes: `authApi.login({ email, password })` returning `{ user: { role: 'doctor' | 'admin' | 'pregnant_woman', ... }, tokens }`
- Produces: `Login: React.FC<LoginProps>` without `defaultRole` or role toggle UI

- [ ] **Step 1: Remove `defaultRole`, `role` state, and `handleRoleChange` in `Login.tsx`**

```diff
 export interface LoginProps {
   onSuccess?: (authData: { user: any; token: string }) => void;
   onLoginSuccess?: (role: 'doctor' | 'admin') => void;
   onNavigateToRegister?: () => void;
   onGoToRegister?: () => void;
-  defaultRole?: 'doctor' | 'admin';
 }
```

Remove `defaultRole = 'doctor'` from `Login` props destructuring, remove `const [role, setRole] = useState<'doctor' | 'admin'>(defaultRole);`, and remove `handleRoleChange`.

- [ ] **Step 2: Derive `userRole` strictly from `authResponse.user.role` in `handleSubmit`**

```diff
         localStorage.setItem('precare_user', JSON.stringify(authResponse.user));
-        const userRole = (authResponse.user.role as 'doctor' | 'admin') || role;
+        const userRole = authResponse.user.role as 'doctor' | 'admin';
         if (onLoginSuccess) {
```

- [ ] **Step 3: Update subtitle and remove the Role Selector JSX block in `Login.tsx`**

```diff
             <p className="mt-3 text-[13px] text-slate-500 leading-normal">
-              Vui lòng đăng nhập để truy cập hệ thống bệnh án điện tử.
+              Vui lòng đăng nhập để truy cập hệ thống (dành cho Bác sĩ &amp; Quản trị viên).
             </p>
           </div>
 
           <form onSubmit={handleSubmit} noValidate>
-            {/* Role selector */}
-            <div className="mb-6">
-              ...
-            </div>
```

- [ ] **Step 4: Verify TypeScript & production build**

Run in `web_doctor/`:
```powershell
npm run build
```
Expected: `tsc && vite build` exits with code `0` and no TypeScript/bundle errors.

- [ ] **Step 5: Commit**

```bash
git add web_doctor/src/pages/Login.tsx docs/superpowers/specs/2026-12-09-remove-login-role-selector-design.md docs/superpowers/plans/2026-12-09-remove-login-role-selector.md
git commit -m "refactor(fe): remove non-functional role selector from login UI"
```
