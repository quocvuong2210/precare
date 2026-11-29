# Sprint 1 Test Context

## Scope and source snapshot

Sprint 1 scope is the foundation, authentication, three-role RBAC and audit trail work listed in `C1SE.22_Sprint_Backlog_Burndown (English).xlsx`.

- Branch: `main`
- Commit: `af5ee20e6f6a0c4dfea1ea707c8158a9d2e24213`
- Backlog window: 14/09/2026–04/10/2026
- Theme: EPIC 1 INFRA-DEVOPS and EPIC 2 M-AUTH
- This document defines test context only. It does not contain test cases and no automation test was run for this review.

## Sprint 1 traceability

| Backlog row | Jira | Requirement link | Type | Workbook status |
|---|---|---|---|---|
| Sprint planning/task assignment | — | Process activity | Process task | Done |
| Git repository, Gitflow, pre-commit hooks | PRC-2 | EN-01 | Technical Task | Done |
| CI linting and automated test-suite setup | PRC-2 | EN-01 | Technical Task | Done |
| FastAPI Dockerfile and Docker Compose | PRC-5 | EN-02 | Technical Task | Done |
| PostgreSQL 15+/JSONB | PRC-5 | EN-02 | Technical Task | Done |
| Redis broker and Celery worker | PRC-5 | EN-02, US21 | Technical Task / Enabler | Done |
| MinIO/local S3 for original records | PRC-5 | EN-02, US09 | Technical Task / Enabler | Done |
| Doctor/Admin registration, login, JWT APIs | PRC-11 / PB01 | US01, US16 | Business Story | Done |
| Web Doctor/Admin registration/login/forgot password | PRC-11 / PB01 | US01, US16 | Business Story | Done |
| Mobile Patient registration/login/forgot password | PRC-11 / PB01 | US01, US16 | Business Story | Done |
| Three-role backend RBAC | PRC-12 / PB02 | US17 | Security Story | Done |
| Web private Doctor/Admin routes | PRC-12 / PB02 | US17 | Security Story | Done |
| Patient personal data scope | PRC-12 / PB02 | US18 | Security Story | Done |
| Access audit log table/interceptor | PRC-13 / PB03 | US19 | Security Story | Done |
| Sprint review/retrospective | — | QA-01 process evidence | Process task | Done |

“Done” is the workbook status, not independent acceptance. Source evidence is recorded below; unresolved acceptance conditions remain `Pending Confirmation`.

## Sprint 1 User Stories and Acceptance Criteria

### US01 — Secure authentication

Source: `backend/app/api/auth.py`, `backend/app/core/security.py`, `web_doctor/src/services/auth.service.ts`, `mobile_app/src/services/api.ts`, Web Login/Register pages and Mobile auth screens.

- Valid active credentials return the documented JWT response.
- Missing, invalid, expired and revoked credentials are rejected.
- Doctor, Patient and Admin role identity is carried through the authenticated context.
- Registration, activation/OTP and self-registration policy are **Pending Confirmation** where the source documents do not approve them.
- No sensitive credential detail is exposed in errors or logs.

### US16 — Recover access securely

Source: `backend/app/api/auth.py`, `backend/app/services/otp_service.py`, `web_doctor/src/pages/ForgotPassword.tsx`, `ResetPassword.tsx`, and Mobile forgot-password screens.

- A user can request a reset through the approved identifier without account enumeration.
- Valid, unexpired, single-use OTP/reset token permits reset; invalid/expired/reused/over-limit attempts fail.
- New password follows the approved password policy.
- Existing-session revocation after reset is **Pending Confirmation**.

### US17 — Enforce role-based access

Source: `backend/app/core/security.py`, `backend/app/api/deps.py`, protected routers, Web private routes and Mobile session handling.

- Every protected API rejects missing/invalid/expired/insufficient-role credentials server-side.
- Client route protection does not replace server authorization.
- The Doctor/Patient/Admin permission matrix is one approved contract (**Pending Confirmation**).
- Denied requests disclose no protected data.

### US18 — Enforce patient data scope

Source: patient-scoped API/service calls and Mobile account/session code; exact permitted Doctor/Admin scope is not fully documented.

- A Patient cannot access another Patient’s profile, visits, files, biometrics or deletion requests by changing an ID.
- Doctor/Admin cross-patient access follows the approved assignment/administration policy (**Pending Confirmation**).
- Scope checks apply to direct API calls, not only UI navigation.

### US19 — Record an audit trail

Source: `backend/app/core/audit.py`, `backend/app/models/audit_log.py`, auth/protected router usage where present.

- Required audit events contain actor role/id, action, target internal identifier, outcome and timestamp.
- PII is not written to application logs or error traces.
- The final mandatory event catalogue, audit failure behavior and immutability/retention policy are **Pending Confirmation**.

## Sprint 1 Business Rules

Only rules supported by the supplied documents are listed:

- Three roles exist: Doctor, Patient and Admin.
- JWT is used for authenticated API access.
- RBAC must prevent access outside the permitted role.
- Patient data must be scope-limited.
- Access/audit logging is required for accountability.
- No PII in logs; use internal identifiers where logging is required.

The following are deliberately not invented: Doctor assignment model, Admin self-registration, exact password complexity, OTP expiry/attempt limits, refresh-token rotation, session revocation after reset, audit retention, and the complete per-endpoint permission matrix. These are `Pending Confirmation`.

## Screens in scope

### Web Doctor/Admin

- `web_doctor/src/pages/Login.tsx`
- `web_doctor/src/pages/Register.tsx`
- `web_doctor/src/pages/ForgotPassword.tsx`
- `web_doctor/src/pages/ResetPassword.tsx`
- `web_doctor/src/services/auth.service.ts`
- `web_doctor/src/services/api.ts`

### Mobile Patient

- `mobile_app/src/screens/LoginScreen.tsx`
- `mobile_app/src/screens/register/RegisterScreen.tsx`
- `mobile_app/src/screens/register/RegisterDetailScreen.tsx`
- `mobile_app/src/screens/forgot-password/ForgotPasswordScreen.tsx`
- `mobile_app/src/screens/forgot-password/OtpVerificationScreen.tsx`
- `mobile_app/src/screens/forgot-password/ResetPasswordScreen.tsx`
- `mobile_app/src/services/api.ts`

## APIs in scope

Backend router prefix: `/api/v1/auth` in `backend/app/main.py`.

- `POST /register`
- `POST /login`
- `GET /me`
- `POST /send-otp`
- `POST /verify-otp`
- `POST /refresh`
- `POST /forgot-password`
- `POST /verify-reset-otp`
- `POST /reset-password`
- `POST /logout`

Authorization support: `backend/app/core/security.py` and `backend/app/api/deps.py`. Audit support: `backend/app/core/audit.py` and `backend/app/models/audit_log.py`.

## Deployment/technical context

- Docker/FastAPI: `backend/Dockerfile`, `docker-compose.yml`.
- PostgreSQL/JSONB: `backend/app/core/database.py`, `init-db/01-init.sql`.
- Redis/Celery: `backend/app/workers/celery_app.py`, `backend/app/workers/tasks.py`.
- MinIO/S3: `backend/app/services/storage_service.py`.

These are enabling infrastructure, not proof that runtime containers, migrations, CI or performance targets passed. Runtime verification is outside this context and remains pending.

## Implementation status summary

| Capability | Status |
|---|---|
| Auth route and JWT foundation | Implemented/Partial: code exists; full security policy evidence pending |
| Web Doctor/Admin auth UI | Implemented/Partial |
| Mobile Patient auth UI | Implemented/Partial |
| Forgot password UI/API | Implemented/Partial; edge-policy behavior pending |
| Server-side RBAC dependencies | Implemented/Partial; permission matrix pending |
| Patient data scope | Partial; complete cross-patient policy pending |
| Audit model/core | Implemented/Partial; event coverage and policy pending |
| Infrastructure foundation | Source configuration exists; runtime acceptance pending |
