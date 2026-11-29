# Sprint 1 Test Context

**Tester:** Trâm | **Scope:** SP1 only | **Source:** branch `main`, commit `af5ee20e6f6a0c4dfea1ea707c8158a9d2e24213`.

This is test context, not a test-case document. No automation was run. Sprint 2–4, clinical analysis, reports and unimplemented Admin account management are out of scope.

## 1. Scope and traceability

| Jira / PB | Backlog scope | Requirement | Type | Workbook status | Implementation status |
|---|---|---|---|---|---|
| PRC-2 | Gitflow, repository, pre-commit, CI lint/test | EN-01 | Technical | Done | Partial: config exists; CI result not evidenced |
| PRC-5 | Docker/FastAPI, PostgreSQL/JSONB, Redis/Celery, MinIO | EN-02/EN-03 | Technical | Done | Partial: configuration/source exists; runtime pending |
| PRC-11 / PB01 | Doctor/Admin/Patient registration, login, JWT, forgot password UI | US01, US16 | Business | Done | Partial: API/UI exists; edge policy pending |
| PRC-12 / PB02 | 3-role RBAC, Web private routes, Patient data scope | US17, US18 | Security | Done | Partial: dependencies/routes exist; full matrix pending |
| PRC-13 / PB03 | Access audit table/interceptor | US19 | Security | Done | Partial: model/core exists; coverage/catalogue pending |
| — | PLAN-1, REV-1 | Process evidence | Process/QA | Done | Not a product behavior |

## 2. Business scope and rules

Confirmed by Proposal/User Story/Backlog:

- Roles are Doctor, Patient and Admin.
- JWT authenticates API requests; RBAC is enforced server-side.
- A user must not access data outside the permitted scope.
- Access/edit actions require auditability.
- PII must not be written to logs; internal identifiers are used where required.

Not approved in the source documents and therefore **Pending Confirmation**: exact per-endpoint permission matrix, Doctor-patient assignment model, Admin self-registration, password complexity, OTP expiry/attempt limits, refresh rotation, session revocation after password reset, audit retention, and audit-failure behavior.

## 3. Requirements and acceptance criteria

### US01 / PRC-11 — Authentication

Sources: `backend/app/api/auth.py`, `backend/app/core/security.py`, `web_doctor/src/pages/Login.tsx`, `Register.tsx`, `web_doctor/src/services/auth.service.ts`, `mobile_app/src/screens/LoginScreen.tsx`, register screens, `mobile_app/src/services/api.ts`.

- Valid active credentials return the documented token response and role context.
- Missing, malformed, invalid, expired and revoked credentials are rejected without protected data.
- Logout invalidates the approved session/refresh behavior.
- Doctor, Patient and Admin access is enforced by the API, not only by UI navigation.
- Registration/activation policy is followed as approved; unresolved details are Pending Confirmation.

### US16 / PRC-11 — Forgot password and account recovery

Sources: `backend/app/api/auth.py`, `backend/app/services/otp_service.py`, Web `ForgotPassword.tsx`/`ResetPassword.tsx`, Mobile forgot-password screens.

- Reset request does not reveal whether an identifier exists.
- Valid, unexpired, single-use OTP/reset token permits reset.
- Invalid, expired, reused and over-limit tokens are rejected.
- New password follows the approved policy and is never logged or returned.
- Existing-session revocation after reset is Pending Confirmation.

### US17 / PRC-12 — RBAC

Sources: `backend/app/core/security.py`, `backend/app/api/deps.py`, protected routers, Web private-route/auth code.

- Each protected API rejects unauthenticated and insufficient-role requests server-side.
- Doctor cannot call Admin-only functions; Patient cannot call Doctor/Admin functions unless explicitly permitted.
- Client route guards are consistent with, but do not replace, API authorization.
- Denied requests disclose no record data and return the documented error.

### US18 / PRC-12 — Data access scope

Sources: patient-scoped API/service calls and Mobile session code; complete staff scope is not documented.

- A Patient cannot read or modify another Patient’s profile/medical data by changing an ID.
- Scope is checked on direct API calls, not just screen navigation.
- Doctor/Admin cross-patient scope follows the approved assignment/administration policy (Pending Confirmation).

### US19 / PRC-13 — Audit trail

Sources: `backend/app/core/audit.py`, `backend/app/models/audit_log.py`, protected router usage.

- Required events identify actor role/internal ID, action, target internal ID, outcome and timestamp.
- PII is absent from application logs and error traces.
- The approved event list must cover the required access/edit actions; final catalogue, retention and immutability are Pending Confirmation.
- Audit failure must not silently grant protected access; exact behavior is Pending Confirmation.

## 4. APIs in scope

Prefix: `/api/v1/auth` in `backend/app/main.py`.

`POST /register`, `POST /login`, `GET /me`, `POST /send-otp`, `POST /verify-otp`, `POST /refresh`, `POST /forgot-password`, `POST /verify-reset-otp`, `POST /reset-password`, `POST /logout`.

Authorization: `backend/app/core/security.py`, `backend/app/api/deps.py`. Audit: `backend/app/core/audit.py`, `backend/app/models/audit_log.py`.

Infrastructure context: `docker-compose.yml`, `backend/Dockerfile`, `backend/app/core/database.py`, `backend/app/workers/celery_app.py`, `backend/app/services/storage_service.py`, `init-db/01-init.sql`. These are enablers; runtime acceptance still needs evidence.

## 5. Screens and source status

| Area | Screens/source | Status |
|---|---|---|
| Web Doctor/Admin | Login, Register, ForgotPassword, ResetPassword, auth service/API | Implemented/Partial |
| Mobile Patient | Login, Register flow, ForgotPassword, OTP, ResetPassword, API | Implemented/Partial |
| Server auth | Auth router, JWT/security, OTP service | Implemented/Partial |
| RBAC | Security dependencies/private routes | Implemented/Partial; permission matrix pending |
| Patient scope | API/service checks and client session scope | Partial |
| Audit | Audit model/core/interceptor references | Partial |
| Infrastructure | Docker/DB/Redis/MinIO/Celery configuration | Source exists; runtime status pending |

## 6. Test method allocation

| Requirement | Manual | Playwright | API | Unit | Integration |
|---|---:|---:|---:|---:|---:|
| Registration/login/logout UI | ✓ | ✓ | ✓ |  | ✓ |
| JWT expiry/refresh/revocation |  |  | ✓ | ✓ | ✓ |
| Forgot password/OTP boundaries | ✓ | ✓ | ✓ | ✓ | ✓ |
| RBAC by role |  |  | ✓ | ✓ | ✓ |
| Patient data scope/ID tampering |  |  | ✓ | ✓ | ✓ |
| Audit event payload/PII rule |  |  | ✓ | ✓ | ✓ |
| Docker/DB/Redis/MinIO wiring | ✓ |  |  |  | ✓ |
| CI/pre-commit |  |  |  | ✓ | ✓ |

## 7. Tester clarification list

Before final acceptance, the team must confirm: the role-permission matrix; who can self-register; OTP expiry/attempt/rate limits; reset-session behavior; Doctor assignment scope; audit event catalogue/retention; password policy; and whether a failed audit write blocks the business action. These are not inferred as business rules here.
