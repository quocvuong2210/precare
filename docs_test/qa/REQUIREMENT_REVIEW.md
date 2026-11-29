# PreCare Requirement Review

## 1. Review basis and status legend

This review compares:

- `docs_test/C1SE.22_USER STORY_PreCare_ver1.0.docx`
- `docs_test/C1SE.22_PROPOSAL_PreCare_ver1.2.docx`
- `docs_test/C1SE.22_Sprint_Backlog_Burndown (English).xlsx`
- The current repository source code and tests as inspected on 2026-11-29.

Source snapshot: branch `main`, commit `af5ee20e6f6a0c4dfea1ea707c8158a9d2e24213`. Working tree contained unrelated uncommitted files; this review did not use them as implementation evidence.

Status meanings: **Implemented** = supported by current source and tests where applicable; **Partial** = some workflow exists but at least one acceptance condition is not evidenced; **Mock/Scaffold** = UI or integration exists with placeholder/static data; **Not found** = no reliable implementation evidence; **Pending Confirmation** = the documents do not provide enough evidence to decide the business rule.

The Sprint Backlog is treated as delivery evidence, not as authority to change the approved business scope. Proposal v1.2 remains the scope baseline. No medical rule is inferred beyond the supplied documents and existing implementation.

## 2. Executive findings

| Area | Finding | Action for v1.1 |
|---|---|---|
| Scope | Proposal v1.2 explicitly separates RACA-Net from the project and bases Capstone 1 on a stable rule-based LMS service. | Remove RACA-Net as a mandatory acceptance condition. Keep external model fusion only as `Pending Confirmation` or future scope. |
| Backlog versus source | Sprint 1–2 backlog rows are marked Done, but the repository contains no clear Admin account-management API and contains mock OCR/UI data. | Do not mark the related stories fully accepted without evidence or clarification. |
| Clinical analysis | Rule engine, growth-reference APIs, safety-fusion service, persistence model and tests exist. | Specify the authoritative data source, boundary behavior, missing-data behavior, and version metadata. |
| OCR | Upload, storage, worker, PDF fast path and OCR/parser services exist. The Doctor OCR wizard imports `mockOcrData`. | Separate production API workflow from demo/mock UI behavior and require an explicit failure/retry state. |
| Patient app | Pregnancy setup, upload, manual entry, deletion request and chart screens exist. The chart explicitly describes illustrative data. | Make confirmed backend data a prerequisite for clinical display; do not claim a clinical chart from illustrative data. |
| Reports | Sprint 4 backlog is still To Do in the supplied workbook and no report-generation implementation was found in the current source inventory. | Keep US07/US13 as not implemented unless a separate source branch or artifact is confirmed. |
| Performance/security | `<2s`, `<30s`, HTTPS/TLS review and PII anonymization are Sprint 4 To Do items. | Treat these as unverified NFRs, not implemented acceptance criteria. |

## 3. User Story and Acceptance Criteria review

| ID | Requirement issue | Current evidence | Assessment and required correction |
|---|---|---|---|
| US01 | “Register” is mixed with authentication and Admin-route denial. | Backend auth routes include register/login/refresh/logout/password flows; JWT and role dependency code exist. Audit model/core exist. | **Partial/Implemented core**. Clarify email verification, active/locked account behavior, refresh-token revocation, and which roles may self-register. Audit coverage for every action is not proven. |
| US02 | Timeline story requires load under 2 seconds and auto GA, but no measured evidence is supplied. | Checkup/pregnancy/records routes and `trajectory_service.py` exist; `TASK-9.1` is Sprint 4 To Do. | **Partial**. Keep timeline behavior; move performance threshold to NFR evidence. Define ordering, deleted-record filtering, and no-profile behavior. |
| US03 | “Doctor” approval is stated, while Sprint 2 includes Web/Mobile split-screen. | Ingest verification routes/models and `is_verified` barrier exist. Web wizard includes mock OCR data. | **Partial**. Restrict approval to authorized Doctor, define rejected/corrected states, and require original-file access via short-lived authenticated URL. Mobile approval authority is not confirmed. |
| US04 | “PaddleOCR extraction fails” is the trigger, but manual entry also needs validation and save semantics. | Manual entry screen/service and biometric schema exist. | **Partial**. Add required fields, units, ranges, GA/checkup association, duplicate submission behavior, and whether manual data still needs Doctor verification. |
| US05 | v1.0 says INTERGROWTH/Hadlock and “Z-scores/percentiles” without specifying reference selection. | Growth reference model/service/API, trajectory service, LMS/rule engine and web chart components exist. | **Partial**. Specify exact reference per metric/GA, source/version, five bands, missing-reference behavior, and whether the patient chart can display only verified records. |
| US06 | v1.0 contains threshold wording and RACA-Net safety fusion. | Rule engine, safety fusion service and tests exist; analysis model engine is a placeholder/scaffold. | **Partial**. Retain deterministic LMS/rule warnings under Proposal v1.2. Remove RACA-Net from mandatory acceptance. Define boundary points at P3/P10/P90/P97 and the authority of Doctor final validation. Clinical wording requires domain confirmation. |
| US07 | PDF is a full product feature but no Sprint 1–3 delivery exists; Sprint 4 is To Do. | No reliable current report-generation route/component was found in the source inventory. | **Not found**. Keep as planned scope only. Require authorization, content, data snapshot, error handling and secure download before acceptance. |
| US08 | LMP and first-trimester ultrasound are presented as equivalent inputs without precedence/conflict rules. | Pregnancy calculator and pregnancy-profile API/UI exist. | **Partial**. Specify accepted date ranges, timezone/date-only behavior, precedence, conflict validation, recalculation after update, and EDD ownership. Medical cutoffs are `Pending Confirmation` unless approved separately. |
| US09 | “Drag-and-drop” is not a mobile-native interaction and “under 30 seconds per file” is unverified. | Upload screens/services, MinIO and Celery task code exist; performance task is Sprint 4 To Do. | **Partial**. Replace platform-specific wording with multi-file selection/capture; define size/type/count limits, progress semantics, retry/idempotency, and processing states. |
| US10 | “Two-step soft-deletion” does not define requester/reviewer roles or final deletion/anonymization. | Deletion request model/routes, Web review UI, Mobile request UI and tests exist. | **Partial**. Specify request, review, approval/rejection, scope, audit, retention, and whether physical object deletion is required. Do not assert anonymization without approved policy. |
| US11 | “Simplified EFW chart” lacks data sufficiency and verified-record rules. | Mobile `ChartsScreen.tsx` explicitly contains illustrative-data wording; backend trajectory APIs exist. | **Mock/Partial**. Require confirmed records and define empty/loading/error states. Patient-facing interpretation text is `Pending Confirmation` by clinical/product owner. |
| US12 | Patient red/yellow guidance includes clinical advice not fully defined by Proposal v1.2. | `StatusSummaryCard` exists; rule and fusion data exist. | **Partial/Pending Confirmation**. Keep non-diagnostic limitation and disclaimer. Confirm exact Vietnamese copy and safe action guidance with the product/clinical owner; do not add medical advice from code. |
| US13 | Patient PDF is tied to the unverified report feature. | No reliable current report-generation implementation found. | **Not found**. Keep planned and define secure download, report version/snapshot and patient-language content. |
| US14 | Mapping queue references `unknown_biomarkers`, while current schema/source naming needs a single contract. | Sprint 2 says Done; ingest routes and OCR correction model exist. | **Partial**. Verify the actual persistence table/API/UI end-to-end. Define allowed mappings, reviewer role, correction audit, replay behavior and unknown-label lifecycle. |
| US15 | CRUD, lock/unlock, role assignment and statistics are broad and not present in the listed route set. | Auth/RBAC dependencies exist; no dedicated user-administration router was found. Sprint 4 `STORY-8.1` is To Do. | **Not found/Partial RBAC only**. Split account administration, lock state, role assignment and statistics into testable capabilities. Require Admin-only access and audit events. |

## 4. Cross-cutting inconsistencies and gaps

### Roles and authorization

- Documents identify Doctor, Patient and Admin. Current source clearly contains role dependencies, but the complete permission matrix is not documented in the three input documents.
- The OCR backlog assigns split-screen UI to Web/Mobile, while US03 gives approval authority to Doctor. **Pending Confirmation:** whether a Patient may review or approve extracted clinical metrics. Until confirmed, only an authorized Doctor should be allowed to commit clinical data.
- Admin account management is a Sprint 4 To Do item, so it must not be represented as delivered solely because RBAC middleware exists.

### Validation and data integrity

- The domain requires strict units and GA storage conventions, but the User Story document does not state units or required ranges. The v1.1 draft therefore makes units explicit where source/domain rules already support them and marks clinical cutoffs as `Pending Confirmation`.
- Acceptance criteria need negative cases: invalid dates, missing biometric values, out-of-range values, duplicate uploads, deleted records, stale verification, expired URLs/tokens, unavailable analysis service, and failed worker tasks.
- The source contains both `records` and `v1/records` router registration. This is an API-contract duplication risk and should be confirmed before release.

### Mock versus real behavior

- `web_doctor/src/components/ocr-workflow/mockOcrData.ts` is imported by the OCR workflow and `TestResults.tsx` contains demo/static display behavior. These areas must be labeled demo/mock unless proven to use backend payloads in the executed path.
- `mobile_app/src/screens/ChartsScreen.tsx` states that displayed chart data can be illustrative. A chart UI is not evidence that the clinical trajectory requirement is implemented.
- `analysis_service/app/engines/model_engine.py` and the RACA-Net references do not establish a real model artifact/inference pipeline. Proposal v1.2 removes this from the mandatory project scope.

### API, contract and operational gaps

- API contracts exist under `docs/API_Contract_Interface/`, but this review found no evidence that every current route/schema change is synchronized with Web and Mobile types.
- Pre-signed storage behavior exists in `storage_service.py`; acceptance must verify that raw documents are never exposed as public URLs.
- Audit logging models/core exist, but story criteria should state which reads, writes, approvals, role changes, deletion decisions and failed authorization attempts are mandatory audit events.
- Performance, HTTPS/TLS, anonymization and load/scalability are not verified by the supplied source/backlog state. Mark them as pending evidence.

## 5. Requirement decisions for v1.1

1. Keep US01–US15 IDs unchanged.
2. Preserve Sprint, Jira and Product Backlog references in the traceability matrix.
3. Align analysis scope to Proposal v1.2: deterministic LMS/rule-based clinical support is in scope; RACA-Net is not a mandatory delivered capability.
4. Do not claim PDF reporting, Admin user management, performance targets or security hardening as complete while Sprint 4 remains To Do in the supplied backlog and source evidence is absent.
5. Use `Pending Confirmation` for unresolved clinical wording, patient guidance, deletion retention/anonymization policy, date precedence and approval authority.
6. Treat this review as a requirements baseline update, not as a test-case specification.

## 6. Task-level review: Sprint Backlog to requirement type

The following closes the gap between the 15 original stories and the actual backlog rows. `Technical Task` and `NFR` are traceable requirements/enablers, but are not business user stories.

| Sprint | Jira | Backlog task area | Type | Evidence/status | Requirement disposition |
|---|---|---|---|---|---|
| SP1 | PRC-2 | Gitflow, repository, pre-commit, CI lint/test | Technical Task | `.github/`, package/config files exist; CI outcome not re-run | Keep as EN-01. Do not convert to a user story. Verification evidence pending. |
| SP1 | PRC-5 | Docker/FastAPI, PostgreSQL JSONB, Redis/Celery, MinIO | Technical Task | `docker-compose.yml`, Dockerfiles, database/core, Celery and storage services exist | Keep as EN-02. Runtime health and persistence require environment evidence. |
| SP1 | PRC-11 | Doctor/Admin/Mother registration, login, forgot password | Business Story | `backend/app/api/auth.py`; Web auth pages; Mobile auth and forgot-password screens | Split into US01 (authentication) and US16 (forgot password). Admin account management is not implied. |
| SP1 | PRC-12 | Three-role RBAC, private routes, patient data scope | Business/Security Story | `backend/app/core/security.py`, `api/deps.py`, client route/auth code | Split into US17 (RBAC) and US18 (data scope). Complete permission matrix remains Pending Confirmation. |
| SP1 | PRC-13 | Access audit log interceptor | Security Story | `backend/app/core/audit.py`, `audit_log.py`; coverage of all actions not proven | Add US19. Define mandatory event catalogue without inventing events. |
| SP2 | PRC-30 | Pregnancy schema, GA/EDD, profile UI | Business Story | Calculator, pregnancy API/schemas, Web/Mobile screens exist | US08, Partial. Dating precedence and medical cutoffs Pending Confirmation. |
| SP2 | PRC-31 | Visits, biometrics, two-step soft delete, timeline | Business Story | Checkup/deletion APIs/models and timeline UI exist | US02 and US10, Partial. Deletion policy Pending Confirmation. |
| SP2 | PRC-38 | Multi-file upload, MinIO persistence, Celery dispatch | Business Story + Technical Task | Ingest API, storage and worker code exist | US09 plus EN-03. `<30s` is not evidenced. |
| SP2 | PRC-39 | PDF text extraction, PaddleOCR/OpenCV, parsing | Technical/Business Enabler | `pdf_extractor.py`, `ocr_extractor.py`, worker code exist | Add US21 for observable processing outcome; exact OCR accuracy is not approved. |
| SP2 | PRC-40 | Split-screen verification and `is_verified` barrier | Business Story | Ingest verification code and Web wizard exist; mock import present | US03, Partial/Mock. Doctor authority and reject/correction states need confirmation. |
| SP2 | PRC-41 | Manual ingest fallback | Business Story | Mobile manual entry and backend biometric paths exist | US04, Partial. Validation and verification policy need approval. |
| SP2 | PRC-38/39/40/41 | E2E upload → OCR → verify review | QA/Process Task | Backlog marks review Done; no new tests were run | Trace as QA-01; not a delivered business story. |
| SP2 | — | PRC-30/31/38/39/40/41 | Technical/QA | — | All rows are preserved in the matrix even where Jira is shared. |
| SP2 | — | PB24 mapping queue | Business Story | Ingest correction model/UI/routes exist | US14, Partial. Naming and replay contract need reconciliation. |
| SP3 | PRC-51 | LMS tables, Hadlock formula, Z-score/percentile | Business/Technical Story | Growth reference/rule services and tests exist | US05 and US20. Exact reference/version mapping requires approved configuration. |
| SP3 | PRC-52 | Three-tier alerts, explanations, rule metadata | Business Story | Rule engine and analysis persistence exist | US06, Partial. Boundary inclusivity and wording Pending Confirmation. |
| SP3 | PRC-53 | Internal analysis API and fallback | Technical/Business Enabler | `analysis_client.py`, internal/clinical routes exist | Add US22. Define fallback observable behavior; no ML requirement inferred. |
| SP3 | PRC-54 | Safety guardrail and unit tests | Safety/QA Task | Safety fusion code/tests exist | Add QA-02. Proposal v1.2 makes RACA-Net optional; rule baseline remains in scope. |
| SP3 | PRC-73 | Doctor trajectory, five bands, red flags | Business Story | Web trajectory components/services exist | US05/US06, Partial; verified-data path needs evidence. |
| SP3 | PRC-78 | Patient EFW chart, status card, velocity delta | Business Story | Mobile chart/status UI and trajectory types exist; chart mentions illustrative data | US11/US12 plus US23 for velocity delta. Mock/Partial. |
| SP4 | PRC-83 | Doctor PDF template, preview/export | Business Story | No reliable current implementation found; backlog To Do | US07, Not found. |
| SP4 | PRC-87 | Patient PDF, mobile viewer/download, disclaimer/filter | Business/Safety Story | No reliable report implementation; disclaimer requirement is documented | US13 plus US24 for disclaimer. Report Not found; wording Pending Confirmation. |
| SP4 | PRC-92 | Admin account list, lock/unlock, roles, statistics | Business Story | No dedicated user-admin router found; backlog To Do | US15, Not found beyond RBAC foundations. |
| SP4 | PRC-97 | `<2s`/`<30s` benchmark, PII anonymization, HTTPS/TLS | NFR/Security Task | Backlog To Do; no benchmark evidence | Add NFR-01 (performance) and NFR-02 (security/privacy). Do not mark implemented. |

### Sprint 1 focused findings

- Authentication is one backlog row but contains distinct capabilities: registration/login, OTP/email verification, refresh/logout, forgot password, and role-specific access. The v1.1 draft separates them so each can be tested independently.
- JWT presence is not equivalent to complete security acceptance. Token expiry, refresh revocation, locked/inactive account behavior and unauthorized server-side denial need explicit evidence.
- RBAC middleware/private routes are evidence of an enforcement mechanism, not proof of the complete Doctor/Patient/Admin permission matrix.
- Patient data scope is a separate requirement from role assignment. The source contains patient-scoped client/API behavior, but the allowed cross-patient Doctor/Admin scope is not fully specified.
- Audit model/core code exists, but PRC-13 needs an approved event catalogue and evidence for reads, edits, verification, deletion decisions, role changes and denied access. No new audit events are invented here.
- Forgot-password screens and backend endpoints exist, but OTP expiry, retry limits, token single-use and post-reset session behavior must be confirmed from the approved security policy before acceptance.
