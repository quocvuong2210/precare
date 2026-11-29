# PreCare User Story v1.1 Draft

## Scope and conventions

This draft keeps the existing `US01`–`US15` identifiers. The stories are written against Proposal v1.2. The clinical analysis baseline is the deterministic LMS/rule-based service. RACA-Net or another ML model is not a mandatory acceptance dependency; any future integration is **Pending Confirmation**.

Source snapshot used for implementation status: branch `main`, commit `af5ee20e6f6a0c4dfea1ea707c8158a9d2e24213`.

Acceptance criteria are intentionally testable. Clinical wording, patient guidance, retention/anonymization policy, and date precedence marked **Pending Confirmation** must be approved before final sign-off.

## Doctor stories

### US01 — Secure doctor authentication and access

As a Doctor, I want to register or sign in securely so that I can access only the clinical functions authorized for my role.

Acceptance Criteria:

- Given valid credentials and an active account, the system issues a JWT access token and the documented refresh-token behavior.
- Invalid credentials, expired tokens, revoked refresh tokens, locked accounts, and inactive accounts are rejected with the documented status and no sensitive detail.
- Doctor requests to Admin-only functions are denied server-side, even if the client route is manually invoked.
- Registration and email/OTP verification behavior is enforced according to the approved account policy (**Pending Confirmation** where self-registration rules are not approved).
- Authentication, authorization failures, and successful clinical actions required by the audit policy create audit records without PII in logs.

### US02 — View the prenatal visit timeline

As a Doctor, I want to view a patient’s chronological prenatal visits so that I can review the pregnancy progression in one place.

Acceptance Criteria:

- Only an authorized Doctor can retrieve a patient record within the permitted access scope.
- Visits are ordered deterministically by visit date and a stable tie-breaker; soft-deleted records are excluded.
- Each visit displays stored GA in total integer days and formats it for presentation without changing the stored value.
- The response includes explicit loading, empty, invalid-profile and server-error states in the client.
- The `<2 seconds` target is accepted only after measured evidence from the approved environment; otherwise it remains **Pending Confirmation**.

### US03 — Verify OCR data before clinical commit

As an authorized Doctor, I want to compare the original document with extracted metrics and explicitly approve them so that unverified OCR data cannot enter the clinical record.

Acceptance Criteria:

- The original document is retrieved through an authenticated, short-lived access mechanism and is displayed alongside the extracted fields.
- The system does not create or finalize clinical biometric data unless the authorized Doctor submits the required verification flag and current file/version identifier.
- A Doctor can correct extracted values before approval; corrections are attributable and auditable.
- Reject, expired, duplicate, and stale-verification submissions are not committed and return a clear state.
- Patient approval of clinical metrics is not allowed unless separately approved (**Pending Confirmation**).

### US04 — Enter biometric data manually

As an authorized user in the approved verification workflow, I want to enter biometric values manually when extraction is unavailable so that the record can still be completed safely.

Acceptance Criteria:

- The form supports the approved fields BPD, HC, AC, FL and EFW with their approved units.
- Requiredness, numeric type, medically approved ranges, GA/checkup association and cross-field validation are enforced by the backend and reflected by the client.
- Invalid or incomplete input cannot be committed.
- Manual entry follows the same verification and audit policy as corrected OCR data (**Pending Confirmation** for any approved exception).
- Repeated submission does not create unintended duplicate clinical records.

### US05 — View verified growth trajectory and percentile bands

As a Doctor, I want to view verified biometric trajectories against the approved growth references so that I can review growth over time.

Acceptance Criteria:

- The chart uses only records that satisfy the approved verification state.
- The chart displays the five required reference bands: 3rd, 10th, 50th, 90th and 97th percentiles, when reference data exists for the requested GA and metric.
- Each point identifies metric, visit date, GA, value, unit, percentile and reference/rule version where available.
- Missing reference data, missing percentile, empty history and service failure are shown as explicit non-clinical states; the UI does not fabricate a percentile.
- The selected reference standard and metric mapping are defined by the approved clinical configuration (**Pending Confirmation** where not specified).

### US06 — Display deterministic three-level clinical support warnings

As a Doctor, I want deterministic rule-based warning levels and explanations so that I can use the result as clinical support while retaining final clinical authority.

Acceptance Criteria:

- The rule service returns a warning level limited to Green, Yellow or Red and includes the rule version and applicable explanation.
- The approved boundary behavior for P3, P10, P90 and P97 is implemented consistently across backend and clients (**Pending Confirmation** for boundary inclusivity).
- A missing or invalid input does not silently produce a reassuring warning.
- The UI displays the approved fixed limitation disclaimer and does not present the result as an automated diagnosis or treatment instruction.
- Final clinical validation remains with the examining Doctor.
- RACA-Net/model downgrade prevention is not a mandatory v1.1 criterion because Proposal v1.2 removes the model from the committed baseline. Future model fusion is **Pending Confirmation**.

### US07 — Export a doctor clinical report

As a Doctor, I want to preview and export an authorized clinical report so that I can share a traceable summary with approved care stakeholders.

Acceptance Criteria:

- The report contains only the authorized patient snapshot, verified metrics, trajectory content, warning/rule metadata and approved references.
- Preview and export fail safely when the record is missing, unauthorized, incomplete or unavailable.
- The exported file is retrieved through an authenticated, non-public mechanism and the access is auditable.
- Report content, template, retention and sharing policy are approved before acceptance (**Pending Confirmation**).

## Patient stories

### US08 — Create and maintain a pregnancy profile

As a Patient, I want to provide an approved pregnancy dating input so that the system can calculate and display my pregnancy profile.

Acceptance Criteria:

- The form accepts the approved dating inputs and validates date format, requiredness and approved date range.
- The backend stores GA as total integer days and formats it only at presentation time.
- EDD and current GA are calculated deterministically from the approved source and reference date.
- Conflicting LMP and first-trimester ultrasound inputs are rejected or resolved according to an approved precedence rule (**Pending Confirmation**).
- A Patient can read and update only their own permitted profile data.

### US09 — Upload examination documents asynchronously

As a Patient, I want to select or capture multiple approved PDF/image documents and track processing so that the app remains usable during ingestion.

Acceptance Criteria:

- The client validates approved file types, size/count limits and capture/selection errors before upload (**Pending Confirmation** for exact limits).
- Each file has an explicit queued, uploading, processing, extracted, failed or retryable state.
- Original files are stored privately and processing is dispatched without sending large payloads through the broker.
- Retry is safe and idempotent; a failed file does not falsely appear as extracted or verified.
- The `<30 seconds per file` target is accepted only after measured evidence; otherwise it is **Pending Confirmation**.

### US10 — Request medical-record deletion

As a Patient, I want to submit a controlled deletion request so that my privacy request can be reviewed and processed according to policy.

Acceptance Criteria:

- The Patient can submit a request only for records within their own scope and receives a request status and identifier.
- A separate authorized reviewer can approve or reject the request; the requester cannot approve their own request.
- Duplicate, already-processed, unauthorized and invalid-scope requests are rejected safely.
- Every decision is auditable and the clinical record is not made inaccessible before the approved transition.
- The final retention, anonymization and object-storage deletion behavior is **Pending Confirmation** and must not be implied by this story.

### US11 — View a simplified verified EFW chart

As a Patient, I want to view a simple EFW growth chart based on confirmed records so that I can understand the information between visits.

Acceptance Criteria:

- The chart uses confirmed/approved records only and never uses illustrative or mock values in the production clinical path.
- The chart presents patient-friendly labels, units, loading, empty, unavailable and error states.
- The chart includes a fixed limitation disclaimer and does not claim diagnosis or prescribe treatment.
- Exact explanatory wording and accessibility thresholds are approved in Vietnamese (**Pending Confirmation**).

### US12 — View a non-diagnostic pregnancy status summary

As a Patient, I want to see a clear status summary so that I know when to contact my care team without self-diagnosing.

Acceptance Criteria:

- The summary is derived from the approved backend rule result and displays only Green, Yellow or Red states defined by the approved configuration.
- The app shows the fixed limitation disclaimer and does not generate diagnoses, medication names, dosages or individualized treatment plans.
- Missing, stale, unverified or unavailable analysis is not rendered as Green.
- Patient guidance text and escalation wording are approved by the product/clinical owner (**Pending Confirmation**).

### US13 — View and download a patient report

As a Patient, I want to view and download an approved simplified report so that I can keep an understandable record of my pregnancy information.

Acceptance Criteria:

- The report contains only the Patient’s authorized, verified data and approved patient-facing explanations.
- The file is downloaded through an authenticated mechanism and is not exposed as a public URL.
- Missing data, expired access and server errors are handled without creating a misleading report.
- Template, storage behavior, language and sharing policy are **Pending Confirmation** until approved.

## Admin stories

### US14 — Review unknown OCR labels

As an Admin, I want to review and map unknown extracted labels to approved standard variables so that the ingestion pipeline can be governed consistently.

Acceptance Criteria:

- Unknown labels are persisted with source file/context, status and audit metadata; they are not silently discarded.
- Only an authorized Admin can create, change or reject a mapping.
- A mapping is limited to the approved variable/unit catalogue and cannot directly overwrite a verified clinical result.
- Corrections are auditable and replay behavior for affected pending files is explicit (**Pending Confirmation**).
- The API, database table name and UI use one agreed contract; the backlog term `unknown_biomarkers` must be reconciled with current source names before acceptance.

### US15 — Administer user accounts and roles

As an Admin, I want to manage user account state and roles so that access is centrally governed.

Acceptance Criteria:

- Only an authorized Admin can list, view, lock/unlock and assign approved roles.
- A user cannot remove the last active Admin or grant a role outside the approved role catalogue.
- Locked users cannot obtain or refresh an active session; existing-session behavior is defined and tested (**Pending Confirmation**).
- All account, lock and role changes are audited without PII in application logs.
- Statistics, if retained, have defined measures, time scope and access policy (**Pending Confirmation**).

## Deferred or out-of-scope items

- RACA-Net model weights, production inference and model-driven warning elevation are not committed by Proposal v1.2. Keep them as future scope unless the Product Owner re-approves them.
- Performance, load balancing, high concurrency, HTTPS/TLS, anonymization and uptime claims require separate NFR evidence; they are not satisfied by a source-code reference alone.
- PDF report stories remain planned until the Sprint 4 backlog and implementation evidence are updated.

## Additional stories and traceable enablers from the Sprint Backlog

### US16 — Recover access securely

As a registered user, I want to recover my account through the approved OTP/reset flow so that I can regain access without administrator intervention.

Acceptance Criteria:

- The user can request a reset using the approved identifier and receives only a non-sensitive response.
- A valid, unexpired, single-use verification code/token permits password reset; invalid, expired, reused and over-limit attempts are rejected.
- The new password satisfies the approved password policy and does not expose the previous password.
- After reset, token/session behavior follows the approved security policy (**Pending Confirmation** for whether existing sessions are revoked).
- The flow is available only for the roles and channels approved by the Product Owner; no role or account enumeration is disclosed.

### US17 — Enforce role-based access

As a system owner, I want Doctor, Patient and Admin permissions enforced on the server so that users cannot access functions outside their role.

Acceptance Criteria:

- Every protected endpoint rejects missing, invalid, expired and insufficient-role credentials.
- Client private routes are consistent with server enforcement but are not relied on as the security boundary.
- Role names and allowed operations come from one approved permission matrix (**Pending Confirmation**).
- A denied request does not reveal protected record data.

### US18 — Enforce patient data scope

As a Patient, I want my records limited to my own account, while authorized Doctors/Admins access only their approved scope, so that medical data is not cross-exposed.

Acceptance Criteria:

- A Patient cannot read, edit, upload for, or request deletion of another Patient’s data by changing an identifier.
- Cross-patient Doctor/Admin access follows the approved assignment/administration rule (**Pending Confirmation**).
- Scope is enforced at the API/service layer for direct calls and client navigation.
- Unauthorized scope attempts return the documented error and create an audit event if required by the approved audit catalogue.

### US19 — Record access and security audit trail

As a system owner, I want security-relevant clinical actions recorded so that access and accountability can be reviewed.

Acceptance Criteria:

- The approved audit event catalogue identifies actor role/id, action, target record identifier, outcome and timestamp without PII in logs.
- At minimum, events required by the approved catalogue are created for record access/edit, verification, deletion decisions, role/account changes and denied access (**Pending Confirmation** for the final catalogue).
- Audit records cannot be edited through ordinary user functions.
- Audit failures do not silently authorize a protected clinical action; failure behavior is **Pending Confirmation**.

### US20 — Use versioned clinical reference data

As a Doctor, I want analysis results to identify the reference/rule version used so that the displayed clinical support result is traceable.

Acceptance Criteria:

- Analysis responses identify the approved reference/rule version when a result is produced.
- The same GA, metric, unit and reference selection produce deterministic output for the same configuration.
- Missing reference data returns an explicit unavailable result rather than an invented percentile.
- The approved reference source and selection policy are **Pending Confirmation** where not stated by Proposal v1.2.

### US21 — Track document processing outcome

As a user, I want each uploaded document to expose its processing state so that I know whether action is required.

Acceptance Criteria:

- The system exposes queued, processing, extracted, verification-required, failed and retryable states as applicable to the approved workflow.
- A worker failure does not create verified biometric data.
- Retry is idempotent and preserves the original file reference and audit trail.
- Exact retry count, timeout and retention rules are **Pending Confirmation**.

### US22 — Provide clinical analysis service fallback

As the backend, I want to call the approved analysis service and fall back to the deterministic rule engine when the service is unavailable so that clinical-support processing remains predictable.

Acceptance Criteria:

- The backend sends only the approved DTO and units to the analysis service.
- An unavailable, timed-out or invalid analysis response produces the documented fallback state and does not fabricate a model result.
- The response records the rule/reference version and whether fallback was used.
- RACA-Net/model integration is not required by v1.1; any future model contract is **Pending Confirmation**.

### US23 — Show longitudinal growth change

As a Doctor, I want the approved change across visits shown so that I can review trajectory movement in context.

Acceptance Criteria:

- The comparison uses chronologically ordered, eligible records and identifies the compared visits.
- Missing or incomparable visits show “unavailable” rather than zero.
- Any threshold that triggers a warning is taken from an approved clinical rule; no new threshold is introduced here (**Pending Confirmation**).

### US24 — Display a fixed clinical limitation disclaimer

As a Doctor or Patient, I want a persistent limitation disclaimer so that the system is not mistaken for an autonomous diagnostic or prescribing tool.

Acceptance Criteria:

- The approved disclaimer is visible in the relevant clinical-support views and reports.
- The disclaimer cannot be dismissed where Proposal v1.2 requires it.
- The UI and report do not generate automated diagnoses, medication names, dosages or treatment plans.
- Exact wording and placement are **Pending Confirmation**.

## Technical enablers and NFRs (not user stories)

- **EN-01 / PRC-2:** repository, Gitflow, pre-commit and CI foundation. Acceptance is build/lint/test pipeline evidence; no business behavior is added.
- **EN-02 / PRC-5:** Docker, PostgreSQL/JSONB, Redis/Celery and MinIO foundation. Acceptance is service configuration and runtime health evidence.
- **EN-03 / PRC-38–39:** private object storage, asynchronous workers and extraction pipeline. Business-visible behavior is covered by US09/US21.
- **QA-01 / SP2 review:** upload → OCR → verify review activity. This is a validation task, not a user story.
- **QA-02 / PRC-54:** safety guardrail unit-test activity. This is a QA task; the deterministic safety rule remains part of US06.
- **NFR-01 / PRC-97:** record-load and worker processing performance targets. Exact test environment and percentile/measurement method are **Pending Confirmation**.
- **NFR-02 / PRC-97:** HTTPS/TLS, PII anonymization and privacy controls. Exact deployment and anonymization policy are **Pending Confirmation**.
