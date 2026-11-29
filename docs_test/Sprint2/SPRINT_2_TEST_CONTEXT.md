# Sprint 2 Test Context

**Tester:** Nhi | **Scope:** SP2 only | **Source:** branch `main`, commit `af5ee20e6f6a0c4dfea1ea707c8158a9d2e24213`.

This is test context, not a test-case document. No automation was run. Sprint 1, Sprint 3–4, clinical charts/alerts, reports and unimplemented Admin account management are out of scope. The Admin mapping queue is listed only as a dependency/status item; it is not a Sprint 2 test target until its approved contract and implementation are confirmed.

## 1. Scope and traceability

| Jira / PB | Backlog scope | Requirement | Type | Workbook status | Implementation status |
|---|---|---|---|---|---|
| PRC-30 / PB05-06 | Pregnancy schema, GA/EDD calculation, profile UI | US08 | Business | Done | Partial: API/calculator/UI exist; dating precedence pending |
| PRC-31 / PB04,07,08 | Visits, biometrics, two-step soft-delete API, Doctor timeline | US02, US10 | Business | Done | Partial: routes/models/UI exist; deletion policy pending |
| PRC-38 / PB09-10 | Multi-file upload, MinIO persistence, Celery dispatch | US09, EN-03 | Business/Technical | Done | Partial: source exists; runtime/performance pending |
| PRC-39 / PB11-12 | Digital PDF extraction, PaddleOCR/OpenCV, parsing | US21, EN-03 | Business Enabler/Technical | Done | Partial: extractors/worker exist; accuracy/limits pending |
| PRC-40 / PB13 | Split-screen verification, `is_verified`, Doctor edits/audit | US03, US19 | Business/Security | Done | Partial/Mock: barrier exists; Web mock data reference exists |
| PRC-41 / PB14 | Manual biometric fallback | US04 | Business | Done | Partial: Mobile/manual path exists; validation policy pending |
| PB24 / EPIC 8-P1 | Unknown OCR labels/mapping queue | US14 | Admin business | Done | Excluded from test execution: Admin workflow contract/implementation not confirmed |
| — | PLAN-2, REV-2 | Process/E2E review | Process/QA | Done | No independent test evidence supplied |

## 2. Business and data rules in scope

Confirmed by source/documents:

- Pregnancy profile, visit and biometric records are linked by internal identifiers.
- GA is stored as total integer days; presentation formatting must not change stored value.
- Uploaded original documents are stored privately; processing is asynchronous.
- A document may be pending/processing/extracted/verified/failed; verified clinical data requires the verification barrier.
- A Patient upload/entry must remain within the Patient’s permitted profile scope; Doctor access is subject to Sprint 1 authorization.
- Soft-delete/deletion request is a controlled workflow, not an unrestricted hard delete.

Pending Confirmation, not to be invented: LMP versus first-trimester ultrasound precedence; accepted date/GA limits; exact biometric ranges and requiredness; whether Patient manual entry always requires Doctor verification; file type/size/count limits beyond observed code; retry limits/retention; deletion anonymization/physical object deletion; mapping replay behavior; and the exact Doctor assignment model.

## 3. Requirements and acceptance criteria

### US08 / PRC-30 — Pregnancy profile and dating

Sources: `backend/app/api/pregnancy.py`, `backend/app/services/pregnancy_calculator.py`, `backend/app/schemas/pregnancy_profile.py`, `web_doctor/src/pages/PregnancyProfile.tsx`, `mobile_app/src/screens/PregnancySetupScreen.tsx`.

- Valid approved dating input creates/updates a profile and calculates GA/EDD deterministically.
- GA is persisted as integer days and only formatted at the UI layer.
- Invalid/missing/conflicting dates are rejected with a clear validation response.
- Profile access/update is limited by Sprint 1 scope rules; deleted/terminated profiles cannot accept new uploads.
- Date precedence, medical cutoffs and conflict resolution are Pending Confirmation.

### US02 / PRC-31 — Visit timeline and biometrics

Sources: `backend/app/api/checkup.py`, `backend/app/models/checkup.py`, `backend/app/models/biometric_data.py`, `web_doctor/src/components/VisitTimeline.tsx`, `web_doctor/src/services/checkup.service.ts`.

- Authorized Doctor can retrieve visits for an allowed pregnancy profile.
- Visits are ordered deterministically and deleted records are excluded.
- Visit and biometric payloads validate types, identifiers, units and required fields according to the approved contract.
- Empty, missing profile, unauthorized, deleted and server-error states are explicit.
- The Sprint 4 `<2s` target is out of scope here and remains unverified.

### US10 / PRC-31 — Deletion request workflow

Sources: `backend/app/api/deletion_request.py`, `backend/app/models/deletion_request.py`, `mobile_app/src/screens/profile/DeletionRequestScreen.tsx`, Web deletion review components.

- Patient can create a request only for an in-scope profile/record.
- Requests expose `pending`, `approved` or `rejected` state as implemented by the API contract.
- A processed request cannot be processed again; invalid/unauthorized IDs are rejected.
- Reviewer authorization and decision are auditable; requester self-approval is not allowed.
- Final retention, anonymization and object-storage deletion are Pending Confirmation.

### US09 / PRC-38 — Multi-file asynchronous upload

Sources: `backend/app/api/ingest.py`, `backend/app/services/storage_service.py`, `backend/app/workers/celery_app.py`, `backend/app/workers/tasks.py`, `mobile_app/src/screens/UploadScreen.tsx`, Web OCR upload components.

- Valid file selection/upload returns asynchronous acceptance and tracking identifiers.
- Batch upload rejects empty input and enforces the implemented maximum (source shows maximum 10 files per batch); other limits require confirmation.
- Original files are stored privately and a worker is dispatched without placing large payloads in Redis.
- Each file/batch exposes pending/processing/extracted/failed states and polling does not block the client.
- Unauthorized profile, terminated/deleted profile, invalid type/size and storage/queue failure are handled without a false success.

### US21 / PRC-39 — Document extraction outcome

Sources: `backend/app/services/pdf_extractor.py`, `backend/app/services/ocr_extractor.py`, `backend/app/workers/tasks.py`, `backend/app/models/uploaded_file.py`.

- Digital-born PDFs use the available text/table fast path when applicable; images/scans use the available OCR pipeline when configured.
- Extracted payload preserves approved field names/units and includes extraction status/metadata.
- Missing/unparseable fields remain missing or failed; they are not silently converted into verified clinical values.
- Worker failure moves the file to failed/retryable state and does not create verified biometrics.
- OCR accuracy, confidence threshold and `<30s/file` are not accepted without approved evidence; performance is Sprint 4 NFR and out of scope.

### US03 / PRC-40 — Human verification barrier

Sources: `backend/app/api/ingest.py`, `backend/app/models/biometric_data.py`, `web_doctor/src/components/ocr-workflow/UploadVerificationWizard.tsx`, `Step1Upload.tsx`, `Step2Review.tsx`, `Step3Approval.tsx`, `ReviewIngestQueue.tsx`.

- Original document and extracted values can be reviewed together through the approved authenticated access path.
- Clinical data is not committed as verified without the required Doctor verification action/flag.
- Doctor corrections are validated and attributable; stale, duplicate, rejected or failed submissions are not committed.
- Patient approval is not assumed; authority remains Pending Confirmation if product policy differs.
- Web workflow imports `mockOcrData.ts`; any path using static data is Mock and cannot prove backend acceptance.

### US04 / PRC-41 — Manual fallback

Sources: `mobile_app/src/screens/ManualResultEntryScreen.tsx`, `mobile_app/src/services/manualEntry.service.ts`, backend checkup/biometric schemas and models.

- User can enter the approved manual fields with the approved units.
- Invalid, incomplete, non-numeric or out-of-range values are rejected by the backend and reflected by the UI.
- Manual records use the implemented status distinction (`pending_verification` for Patient self-entry; Doctor path may be `verified` as indicated in `checkup.py`).
- Duplicate/retry submission does not create unintended duplicates.
- Exact range rules and whether every manual record requires Doctor approval are Pending Confirmation.

## 4. APIs and screens in scope

### Pregnancy/checkup/deletion

- Pregnancy router prefix: `/api/v1/pregnancy-profiles`; inspect create/list/detail/update/status routes in `backend/app/api/pregnancy.py`.
- Checkup router prefix: `/api/v1/checkups`; `GET /pregnancy-profile/{id}`, `POST /` in `backend/app/api/checkup.py`.
- Deletion router prefix: `/api/v1/deletion-requests`; `POST /`, `GET /`, `PATCH /{request_id}/review`.

### Ingest

Prefix `/api/v1/ingest` in `backend/app/main.py`:

- Upload single/batch (`202 Accepted`), task status, batch status, file detail/list, delete eligible uploaded file, retry failed file, verification/review endpoints.
- Exact route signatures must be taken from `backend/app/api/ingest.py` and the API contract before test design; this context does not replace contract documentation.

### Screens/source

- Web: `PregnancyProfile.tsx`, `VisitTimeline.tsx`, `PatientDetail.tsx`, `ocr-workflow/Step1Upload.tsx`, `Step2Review.tsx`, `Step3Approval.tsx`, `UploadVerificationWizard.tsx`, `DocumentViewer.tsx`.
- Mobile: `PregnancySetupScreen.tsx`, `UploadScreen.tsx`, `ManualResultEntryScreen.tsx`, profile/history/records screens.
- Services: `web_doctor/src/services/{pregnancyProfile,checkup,ingest,patient}.service.ts`; `mobile_app/src/services/{api,manualEntry}.service.ts`.

## 5. State and exception catalogue

| Area | Normal states | Exceptions to cover |
|---|---|---|
| Pregnancy | create, active, update | invalid/conflicting dates, duplicate active profile, deleted/terminated profile, unauthorized ID |
| Visit | created, listed | missing profile, deleted visit, invalid biometrics, wrong scope, duplicate submission |
| Upload | pending → processing → extracted/failed → verified where approved | empty batch, >10 files, invalid type/size, queue/storage failure, retry wrong state, unauthorized profile |
| Verification | review → corrected/approved | no verification flag, stale file, rejected submission, missing fields, patient attempting Doctor action |
| Deletion | pending → approved/rejected | repeat review, self-approval, wrong scope, already deleted |

## 6. Test method allocation

| Requirement | Manual | Playwright | API | Unit | Integration |
|---|---:|---:|---:|---:|---:|
| Pregnancy setup/GA/EDD UI | ✓ | ✓ | ✓ | ✓ | ✓ |
| Timeline and profile scope | ✓ | ✓ | ✓ |  | ✓ |
| Deletion request/review | ✓ | ✓ | ✓ | ✓ | ✓ |
| Upload selection/progress/polling | ✓ | ✓ | ✓ |  | ✓ |
| PDF/OCR parser field mapping |  |  |  | ✓ | ✓ |
| Worker status/retry/idempotency |  |  | ✓ | ✓ | ✓ |
| Verification barrier/corrections | ✓ | ✓ | ✓ | ✓ | ✓ |
| Manual entry validation/status | ✓ | ✓ | ✓ | ✓ | ✓ |
| Mock-vs-backend data path | ✓ | ✓ | ✓ |  | ✓ |

## 7. Scope exclusions and confirmations

Excluded: SP1 authentication implementation except as a prerequisite for authorization; SP3 LMS/percentiles/alerts/charts; SP4 reports/performance/security benchmark; Admin account CRUD/lock/role/statistics. The SP2 Admin mapping queue is not a test target until its role, API, persistence and replay contract are confirmed.

Tester must obtain confirmation for dating precedence, accepted medical ranges/required fields, manual-verification authority, upload limits beyond the source-visible batch maximum, OCR confidence/accuracy, retry/retention, deletion/anonymization, and the exact API contract for verification/mapping.
