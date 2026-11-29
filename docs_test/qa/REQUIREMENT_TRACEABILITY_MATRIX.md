# PreCare Requirement Traceability Matrix

## Traceability legend

`Implemented` means source evidence exists for the core behavior. `Partial` means the story has source evidence but not all acceptance conditions. `Mock/Scaffold` means visible UI or placeholder integration exists without proof of production data flow. `Not found` means no reliable implementation evidence was found. `Pending Confirmation` means a business or clinical decision is still required.

Source snapshot: branch `main`, commit `af5ee20e6f6a0c4dfea1ea707c8158a9d2e24213`. The working tree had unrelated uncommitted changes; they are not used as evidence.

## User Story to Sprint, Jira, Product Backlog and source

| User Story | Sprint / backlog task(s) | Jira ID | Product Backlog ID | Current source evidence | Delivery assessment |
|---|---|---|---|---|---|
| US01 | SP1: STORY-2.1; auth API and Web/Mobile auth UI | PRC-11 | PB01 | `backend/app/api/auth.py`, `backend/app/core/security.py`, `web_doctor/src/services/auth.service.ts`, `mobile_app/src/services/api.ts` | Partial: core auth exists; full audit/verification policy not proven |
| US02 | SP2: STORY-3.2; doctor timeline | PRC-31 | PB08 | `backend/app/api/checkup.py`, `backend/app/services/trajectory_service.py`, `web_doctor/src/components/VisitTimeline.tsx`, `web_doctor/src/services/checkup.service.ts` | Partial: timeline exists; `<2s` is SP4 To Do and edge cases need confirmation |
| US03 | SP2: STORY-4.3; split-screen and `is_verified` barrier | PRC-40 | PB13 | `backend/app/api/ingest.py`, `backend/app/models/biometric_data.py`, `web_doctor/src/components/ocr-workflow/UploadVerificationWizard.tsx`, `Step2Review.tsx`, `Step3Approval.tsx` | Partial/Mock: barrier exists; wizard imports `mockOcrData` |
| US04 | SP2: STORY-4.4; manual fallback | PRC-41 | PB14 | `mobile_app/src/screens/ManualResultEntryScreen.tsx`, `mobile_app/src/services/manualEntry.service.ts`, backend biometric schemas/models | Partial: manual path exists; complete validation/verification policy needs confirmation |
| US05 | SP3: STORY-5.1 and STORY-6.1 | PRC-51, PRC-73 | PB15, PB19 | `backend/app/services/growth_reference_service.py`, `backend/app/api/growth_reference.py`, `backend/app/services/trajectory_service.py`, `web_doctor/src/components/TrajectoryChart.tsx`, `GrowthChartsSection.tsx` | Partial: chart/reference infrastructure exists; five-band verified production path needs evidence |
| US06 | SP3: STORY-5.2; TASK-5.4; red flags and guardrail | PRC-52, PRC-54 | PB16, PB18 | `analysis_service/app/engines/rule_engine.py`, `backend/app/services/clinical_rule_engine.py`, `backend/app/services/safety_fusion_service.py`, `backend/tests/test_safety_fusion_l5.py`, `analysis_service/tests/test_safety_override.py` | Partial: deterministic rule and safety tests exist; RACA-Net is scaffold and removed from mandatory v1.2 scope |
| US07 | SP4: STORY-7.1; doctor PDF | PRC-83 | PB22 | No reliable current report-generation route/component found in inspected source inventory | Not found; backlog status To Do |
| US08 | SP2: STORY-3.1; pregnancy profile and GA/EDD | PRC-30 | PB05-06 | `backend/app/services/pregnancy_calculator.py`, `backend/app/api/pregnancy.py`, `backend/app/schemas/pregnancy_profile.py`, `mobile_app/src/screens/PregnancySetupScreen.tsx`, `web_doctor/src/pages/PregnancyProfile.tsx` | Partial: calculation/profile exists; source precedence/conflict policy pending |
| US09 | SP2: STORY-4.1 and STORY-4.2; upload, worker, OCR | PRC-38, PRC-39 | PB09-12 | `backend/app/api/ingest.py`, `backend/app/workers/tasks.py`, `backend/app/services/storage_service.py`, `backend/app/services/pdf_extractor.py`, `backend/app/services/ocr_extractor.py`, `mobile_app/src/screens/UploadScreen.tsx` | Partial: pipeline exists; `<30s` is SP4 To Do; UI/platform and failure semantics need confirmation |
| US10 | SP2: STORY-3.2; two-step deletion | PRC-31 | PB04, PB07 | `backend/app/api/deletion_request.py`, `backend/app/models/deletion_request.py`, `web_doctor/src/components/DeletionRequestsReview.tsx`, `mobile_app/src/screens/profile/DeletionRequestScreen.tsx` | Partial: request/review flow exists; retention/anonymization policy pending |
| US11 | SP3: STORY-6.2; mobile EFW chart | PRC-78 | PB20 | `mobile_app/src/screens/ChartsScreen.tsx`, `mobile_app/src/services/api.ts` | Mock/Partial: screen exists and explicitly mentions illustrative data |
| US12 | SP3: STORY-6.2; patient status summary | PRC-78 | PB20 | `mobile_app/src/components/StatusSummaryCard.tsx`, analysis/trajectory API types and services | Partial: UI exists; exact patient guidance and non-green handling require confirmation |
| US13 | SP4: STORY-7.2; patient PDF | PRC-87 | PB23 | No reliable current report-generation/viewer implementation found in inspected source inventory | Not found; backlog status To Do |
| US14 | SP2: STORY-8.2; Admin mapping queue | — | PB24 | `backend/app/api/ingest.py`, `backend/app/models/ocr_correction_log.py`, `web_doctor/src/components/ReviewIngestQueue.tsx` | Partial: related source exists; exact unknown-label persistence/API contract needs reconciliation |
| US15 | SP4: STORY-8.1; Admin user management | PRC-92 | PB25 | `backend/app/api/deps.py`, `backend/app/core/security.py` show RBAC dependencies; no dedicated account-admin router found | Not found for CRUD/lock/role/statistics; backlog status To Do |

## Sprint-level reconciliation

| Sprint | Backlog state in supplied Excel | Source-level conclusion |
|---|---|---|
| SP1 | All listed tasks marked Done | Infrastructure/auth/RBAC/audit foundations are present. Full acceptance still requires evidence for audit coverage, account policy and negative authorization cases. |
| SP2 | All listed tasks marked Done | Pregnancy, visit, upload, OCR, verification, manual entry and deletion-related source exists. OCR UI includes mock data, and mapping/verification contracts require end-to-end confirmation. |
| SP3 | STORY-5.1/5.2 In Progress; STORY-5.3, TASK-5.4 and visualization tasks To Do | Current source has more analysis/chart infrastructure than the backlog status alone proves, but acceptance must rely on executable evidence, not the presence of files. RACA-Net is not a v1.2 baseline requirement. |
| SP4 | All listed tasks To Do; actual hours 0 | PDF reports, Admin account management, performance benchmarks, PII anonymization and HTTPS/TLS review cannot be reported as delivered. |

## Source-to-requirement evidence index

| Capability | Primary source locations | Notes |
|---|---|---|
| Authentication/RBAC | `backend/app/api/auth.py`, `backend/app/core/security.py`, `backend/app/api/deps.py` | Server-side role dependencies exist; complete permission matrix is not documented. |
| Pregnancy and GA | `backend/app/services/pregnancy_calculator.py`, `backend/app/api/pregnancy.py`, `backend/app/schemas/pregnancy_profile.py` | GA calculation/profile routes exist; dating precedence is not established. |
| Visits/biometrics | `backend/app/api/checkup.py`, `backend/app/models/checkup.py`, `backend/app/models/biometric_data.py` | Soft-delete/status fields exist. |
| Upload/storage/worker | `backend/app/api/ingest.py`, `backend/app/services/storage_service.py`, `backend/app/workers/tasks.py` | Async and private-storage paths exist; runtime performance is unverified. |
| OCR/PDF extraction | `backend/app/services/ocr_extractor.py`, `backend/app/services/pdf_extractor.py` | Parser services exist; client workflow still has mock data references. |
| Verification/mapping | `backend/app/api/ingest.py`, `backend/app/models/ocr_correction_log.py`, `web_doctor/src/components/ocr-workflow/`, `web_doctor/src/components/ReviewIngestQueue.tsx` | End-to-end contract and reviewer permissions need confirmation. |
| Clinical rules | `analysis_service/app/engines/rule_engine.py`, `backend/app/services/clinical_rule_engine.py`, `backend/app/services/growth_reference_service.py` | Rule/reference infrastructure exists. Clinical boundary policy must be approved. |
| Safety fusion | `backend/app/services/safety_fusion_service.py`, `backend/tests/test_safety_fusion_l5.py`, `analysis_service/tests/test_safety_override.py` | Guardrail implementation/tests exist, but Proposal v1.2 makes external ML non-mandatory. |
| Trajectory/chart UI | `backend/app/services/trajectory_service.py`, `web_doctor/src/components/TrajectoryChart.tsx`, `web_doctor/src/components/GrowthChartsSection.tsx`, `mobile_app/src/screens/ChartsScreen.tsx` | Web and mobile UI exist; mobile explicitly allows illustrative data. |
| Deletion workflow | `backend/app/api/deletion_request.py`, `backend/app/models/deletion_request.py`, Web deletion components, Mobile deletion screen | Request/review workflow exists; final deletion policy pending. |
| Reports | No reliable report-generation implementation found in inspected current source inventory | SP4 To Do. |
| Admin user management | No dedicated user-admin router found in inspected current source inventory | RBAC is not equivalent to account administration. |

## Traceability limitations

- The supplied User Story v1.0 does not contain Jira IDs or Product Backlog IDs; those links are recovered from the Sprint Backlog where available.
- Some backlog rows use `STORY-4.3`, `STORY-4.4`, `STORY-8.2`, `STORY-7.1` and similar IDs that do not map one-to-one to US01–US15. The matrix preserves both identifiers rather than renaming them.
- “Done” in the workbook is not treated as proof of implementation. Source execution, integration evidence and approved business/clinical decisions remain required.

## Complete task-level matrix: every Sprint 1–4 Jira

This section traces each Jira-bearing task in the Excel, including technical and non-functional work. A Jira may map to more than one requirement because the backlog groups several capabilities in one row.

| Sprint | Jira | Backlog task summary | Requirement ID(s) | Type | Source evidence | Status |
|---|---|---|---|---|---|---|
| SP1 | PRC-2 | Git repository, Gitflow, pre-commit hooks, CI lint/test | EN-01 | Technical Task | `.github/`, package/config files | Partial; CI execution not evidenced |
| SP1 | PRC-5 | Docker/FastAPI, PostgreSQL JSONB, Redis/Celery, MinIO | EN-02, EN-03 | Technical Task | `docker-compose.yml`, Dockerfiles, `database.py`, `celery_app.py`, `storage_service.py` | Partial; runtime health pending |
| SP1 | PRC-11 | User table, hashing, registration/login/JWT; Web and Mobile auth UI | US01, US16 | Business Story | `backend/app/api/auth.py`, `core/security.py`, Web auth pages/services, Mobile auth screens | Partial |
| SP1 | PRC-12 | Three-role RBAC, Web private routes, Patient data scope | US17, US18 | Security Story | `core/security.py`, `api/deps.py`, client auth/private-route code | Partial; complete permission matrix pending |
| SP1 | PRC-13 | Access audit log table and read/edit interceptor | US19 | Security Story | `core/audit.py`, `models/audit_log.py` | Partial; event catalogue/coverage pending |
| SP2 | PRC-30 | Pregnancy records, GA calculation, profile and EDD UI | US08 | Business Story | `pregnancy_calculator.py`, `api/pregnancy.py`, schemas, Web/Mobile profile screens | Partial |
| SP2 | PRC-31 | Visits, biometrics, soft-delete API, Doctor timeline | US02, US10 | Business Story | `api/checkup.py`, deletion routes/models, `VisitTimeline.tsx` | Partial |
| SP2 | PRC-38 | Multi-file upload, MinIO persistence, Celery dispatch | US09, EN-03 | Business Story / Technical Task | `api/ingest.py`, storage, workers, Mobile upload | Partial; performance pending |
| SP2 | PRC-39 | Digital PDF fast path, PaddleOCR/OpenCV, regex/table parsing | US21, EN-03 | Business Enabler / Technical Task | `pdf_extractor.py`, `ocr_extractor.py`, worker tasks | Partial; exact accuracy/limits pending |
| SP2 | PRC-40 | Split-screen comparison, `is_verified`, Doctor edit audit | US03, US19 | Business/Security Story | ingest verification code, biometric status, Web OCR wizard | Partial; mock UI import present |
| SP2 | PRC-41 | Manual biometric fallback | US04 | Business Story | Mobile manual entry screen/service, backend schemas/models | Partial |
| SP2 | PRC-92 | — | — | — | — | No SP2 PRC-92 row; PRC-92 is SP4 only |
| SP2 | PRC-38/39/40/41 | Sprint 2 E2E review task | QA-01 | QA/Process Task | Workbook review row; no new tests run | Process evidence only |
| SP2 | — | Admin mapping queue / unknown labels | US14 | Business Story | ingest routes, OCR correction model, Web queue UI | Partial; exact persistence contract pending |
| SP3 | PRC-51 | LMS tables, Hadlock formula, Z-score/percentile output | US05, US20 | Business/Technical Story | growth reference service/API, rule engine, tests | Partial |
| SP3 | PRC-52 | Three-tier warnings, explanations, rule metadata | US06 | Business Story | rule engine, clinical rule service, analysis model | Partial; boundaries pending |
| SP3 | PRC-53 | Internal analysis API and fallback | US22 | Technical/Business Enabler | `analysis_client.py`, internal analysis routes | Partial; runtime fallback evidence pending |
| SP3 | PRC-54 | `max(rule, model)` guardrail and unit tests | QA-02 | Safety/QA Task | `safety_fusion_service.py`, backend/analysis tests | Implemented for available code; RACA-Net not baseline scope |
| SP3 | PRC-73 | Doctor trajectory charts, five bands, red flags | US05, US06 | Business Story | Web chart components and trajectory service | Partial |
| SP3 | PRC-78 | Patient EFW chart, status card, velocity delta | US11, US12, US23 | Business Story | Mobile chart/status components, trajectory types/services | Mock/Partial; illustrative data noted |
| SP4 | PRC-83 | Doctor PDF template, preview/export | US07 | Business Story | No reliable current report implementation found | Not found; backlog To Do |
| SP4 | PRC-87 | Patient PDF, viewer/download, disclaimer/filter | US13, US24 | Business/Safety Story | No reliable report implementation found; disclaimer in requirements | Not found/Partial |
| SP4 | PRC-92 | Admin users, lock/unlock, roles, statistics | US15 | Business Story | RBAC support only; no dedicated user-admin router found | Not found; backlog To Do |
| SP4 | PRC-97 | Performance benchmark, PII anonymization, HTTPS/TLS, demo prep | NFR-01, NFR-02 | NFR/Security Task | Backlog only; no benchmark evidence | Not verified; backlog To Do |

## Non-Jira backlog rows

| Sprint | Backlog row | Requirement link | Type | Trace status |
|---|---|---|---|---|
| SP1 | PLAN-1 | Process baseline | Planning | Workbook says Done |
| SP1 | TASK-1.1 (PRC-2) | EN-01 | Technical Task | Covered above under PRC-2 |
| SP1 | TASK-1.2 (PRC-5) | EN-02/EN-03 | Technical Task | Covered above under PRC-5 |
| SP1 | REV-1 | QA/process evidence | Review/Retrospective | Workbook says Done; no additional tests run |
| SP2 | PLAN-2 | Process baseline | Planning | Workbook says Done |
| SP2 | REV-2 | QA-01 | Review/E2E activity | Workbook says Done; no additional tests run |
| SP3 | PLAN-3 | Scope confirmation | Planning | Workbook says Done |
| SP3 | TASK-5.4 | QA-02 | QA/Safety Task | Covered above under PRC-54 |
| SP3 | REV-3 | QA/process evidence | Review/Retrospective | Workbook says To Do |
| SP4 | PLAN-4 | Acceptance checklist | Planning | Workbook says To Do |
| SP4 | TASK-9.1 | NFR-01 | NFR Task | Covered above under PRC-97 |
| SP4 | TASK-9.2 | NFR-02 | Security Task | Covered above under PRC-97 |
| SP4 | REV-4 | Release evidence | Review/Code Freeze | Workbook says To Do |

## Added requirement identifiers

| ID | Meaning | Origin |
|---|---|---|
| US16 | Forgot-password/access recovery | SP1 PRC-11 |
| US17 | Server-side three-role RBAC | SP1 PRC-12 |
| US18 | Patient and approved staff data scope | SP1 PRC-12 |
| US19 | Access/security audit trail | SP1 PRC-13 and SP2 PRC-40 |
| US20 | Versioned clinical reference data | SP3 PRC-51/52 |
| US21 | Observable async document-processing state | SP2 PRC-38/39 |
| US22 | Analysis API and deterministic fallback | SP3 PRC-53 |
| US23 | Longitudinal growth change/velocity comparison | SP3 PRC-78 |
| US24 | Fixed clinical limitation disclaimer | SP4 PRC-87 |
| EN-01 | Repository/Gitflow/CI foundation | SP1 PRC-2 |
| EN-02 | Docker/database/broker/storage foundation | SP1 PRC-5 |
| EN-03 | Async storage/extraction infrastructure | SP1/SP2 PRC-5, PRC-38, PRC-39 |
| QA-01 | SP2 upload-to-verification review activity | SP2 review row |
| QA-02 | Safety guardrail verification activity | SP3 PRC-54 |
| NFR-01 | Performance targets and measurement | SP4 PRC-97 |
| NFR-02 | TLS/PII/privacy controls | SP4 PRC-97 |
