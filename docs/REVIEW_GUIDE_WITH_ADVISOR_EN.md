# PRECARE PROJECT REVIEW GUIDE WITH FACULTY ADVISOR

> **Project:** PreCare (`C1SE.22`) – A Clinical Decision Support System for Digitizing Paraclinical Records and Monitoring Fetal Growth Trajectories  
> **Purpose:** Provide a structured presentation flow for the advisor review, summarize the project's engineering and coding workflow, and transparently document domain-related and technical challenges that impacted schedule progress.

---

## PART 1: ADVISOR REVIEW PRESENTATION FLOW (EST. 20–25 MINUTES)

### 1.1. Presentation Principles
- **Start from the clinical problem, then move to architecture:** Frame the discussion around real pain points for obstetricians and expectant mothers before diving into tech stacks or libraries.
- **Clearly separate "Implemented & Verified" from "Scaffolded / Simulated":** Be completely transparent about current completion status (especially the distinction between the completed deterministic Rule Engine and the RACA-Net wrapper).
- **Emphasize clinical safety mechanisms (Safety First):** Faculty advisors prioritize whether OCR or AI mistakes could endanger patients.

---

### 1.2. Step-by-Step Presentation Script (5 Stages)

#### Stage 1: Problem Context, Objectives & Core Value (2–3 mins)
1. **The Clinical Problem:** Pregnancy ultrasound reports and lab results are often fragmented across paper records, scanned PDFs, and photos. Obstetricians struggle to stitch longitudinal data together to spot early growth abnormalities such as Fetal Growth Restriction (`FGR`) or sudden percentile drops.
2. **The PreCare Solution (3 Pillars):**
   - Automated paraclinical document digitization via an asynchronous hybrid OCR pipeline (`PDF Fast Path` + `PaddleOCR Slow Path`).
   - Longitudinal fetal growth trajectory tracking against international reference standards (**INTERGROWTH-21st** & **Hadlock**).
   - **Dual Safety Barrier:**
     1. *Confirmation Barrier:* Extracted OCR data is **never committed to official medical records** (`is_verified`) until a doctor reviews it side-by-side against the original document and explicitly approves it.
     2. *Safety Fusion Constraint:* $\text{Final Warning Level} = \max(\text{Clinical Rule Level}, \text{Model Prediction Level})$ — AI can only elevate a warning level and is strictly forbidden from downgrading a deterministic clinical red flag.

#### Stage 2: System Architecture & Separation of Concerns (3 mins)
Briefly walk through the 4 application modules in the repository:
- **Web Doctor Portal (`web_doctor/`):** React 18 + TypeScript Strict + Vite + Tailwind CSS + TanStack Query — portal for Obstetricians and System Admins.
- **Mobile Companion (`mobile_app/`):** React Native / Expo + TypeScript — app for Expectant Mothers to track gestational age, checkup schedules, upload/capture exam records, and view simplified growth charts.
- **Backend API Gateway & Workers (`backend/`):** FastAPI (strict 3-tier architecture: `Router -> Service -> ORM Model`) + PostgreSQL 16 + Redis + Celery Worker + MinIO Object Storage.
- **Analysis & ML Microservice (`analysis_service/`):** Stateless microservice on port `8001`, decoupling statistical/ML computation dependencies from the Backend Gateway.

#### Stage 3: End-to-End Business Workflow Demo (10–12 mins)
Follow **one continuous patient journey** rather than jumping randomly between tabs:
1. **Pregnancy Profile Management (`M-RECORD`):**
   - Create/view a `PregnancyProfile`; Gestational Age (`GA`) is stored strictly as integer **`ga_days`** in PostgreSQL and formatted as `"32w 2d"` only at the UI presentation layer.
2. **Paraclinical Document Ingestion & Verification (`M-INGEST`):**
   - Upload an ultrasound scan/PDF $\rightarrow$ Backend stores the raw file in MinIO (accessed via short-lived pre-signed URLs, never public URLs), returns `HTTP 202 Accepted`, and queues a Celery task.
   - Worker routes between **Fast Path** (`pdf_extractor.py` for digital PDFs with a text layer) and **Slow Path** (`ocr_extractor.py` using PaddleOCR for images/scans) $\rightarrow$ extracts biometrics (`BPD`, `HC`, `AC`, `FL`, `EFW`).
   - Open the **split-screen verification view** (original document alongside extracted fields) for the doctor to inspect, edit, and verify.
3. **3-Level Clinical Evaluation & Visualization (`M-ANALYSIS` & `M-VIZ`):**
   - Upon creating a checkup (`POST /api/v1/checkups`) or triggering evaluation (`POST /api/v1/clinical-rules/evaluate`), the backend looks up LMS reference rows (`growth_references` for `intergrowth_21st` / `hadlock`), computes **Z-score** and **Percentile**, and compares against the closest prior visit with a smaller `gestational_age_days` to detect trajectory drops `> 20` percentile points.
   - Open `CheckupDetailModal` / `ClinicalEvaluationPanel` to demonstrate:
     - 3-level severity badge (`green` / `yellow` / `red`) and clinical `flags`.
     - Dual explanations tailored separately for **Doctors** (clinical terminology) and **Patients** (accessible language), plus the **mandatory fixed medical disclaimer**.
4. **Administration & Data Privacy (`M-ADMIN` & Audit):**
   - **Two-Step Record Deletion Approval** (`DeletionRequestsReview` — soft-delete policy preserving clinical auditability).
   - Automated audit trail (`access_audit_logs`) and **Zero-PII** logging policy.

#### Stage 4: Current Progress Status (Completed vs. Pending) (3 mins)
- **Completed & Verified with Tests/Builds:**
  - Docker Compose infrastructure (`PostgreSQL`, `Redis`, `MinIO`, `Backend`, `Celery`, `Web`, `Analysis Service`) & GitHub Actions CI workflows (`.github/workflows/ci-backend.yml`, `ci-web.yml`, `ci-analysis.yml`).
  - JWT Authentication + 3-role RBAC (`doctor`, `pregnant_woman`, `admin`) + Audit Trail.
  - Pregnancy Profile, Checkup Timeline, and Two-Step Deletion Request workflow.
  - Hybrid Document Upload & OCR Pipeline (Fast Path + Slow Path) + Split-screen verification UI.
  - **Story 5.1 (recently completed & pushed):** INTERGROWTH-21st & Hadlock LMS reference seeder (`#PRC-59`), Z-score & Percentile lookup/evaluation API (`#PRC-60`), 3-level Clinical Rule Engine with auto-evaluation on checkup creation (`#PRC-69`), and `ClinicalEvaluationPanel` on Web Doctor (`#PRC-70`) — verified with `10/10` passing backend unit tests and clean `web_doctor` production build.
- **In Progress / Current Limitations:**
  - `analysis_service/app/engines/model_engine.py`: The Safety Fusion function `fuse_warning_levels` (`max(rule, model)`) and fallback flow are implemented, while **RACA-Net** inference currently uses a parameter-simulated mode (`simulated_model_level`) because real longitudinal clinical training data is not yet available.
  - Sprint 4 deliverables per the schedule (`docs/project-plan/detailed_project_plan_precare.md`): Doctor & Patient PDF report generation (`M-REPORT`), OCR `< 30s` & API `< 2s` performance benchmarking, and full mobile chart synchronization.

#### Stage 5: Challenges & Guidance Request (3–5 mins)
Walk through Part 3 below and ask 2–3 concrete alignment questions (e.g., acceptable validation scope for RACA-Net given the absence of real hospital datasets — synthetic/public benchmark data vs. focusing on deterministic clinical rules + explainability).

---

### 1.3. Anticipated Advisor Questions & Concise Answers
| Expected Question | Suggested Response |
| :--- | :--- |
| **"What happens if OCR misreads a measurement (e.g., `AC` 230 mm as 23 mm)?"** | Two barriers catch this: (1) Pydantic medical range validation rejects out-of-bounds values (`422`), and (2) the *Confirmation Barrier* requires the doctor to review the original document side-by-side before verifying (`is_verified = True`). |
| **"Where do the Hadlock / INTERGROWTH-21st calculations come from?"** | LMS parameters (`L, M, S`) and 5 standard percentiles (`p3, p10, p50, p90, p97`) per gestational day (`14–310` days) are seeded into `growth_references`. Z-scores are computed via Box-Cox LMS transformation and converted to percentiles via the standard normal CDF $\Phi(Z)$. |
| **"What if the AI model predicts 'normal' for a critical case?"** | Hard-blocked by `fuse_warning_levels`: $\max(\text{rule}, \text{model})$. If the Rule Engine raises `red` (e.g., `EFW < 3rd` percentile), the ML model can never downgrade it to `yellow` or `green`. |
| **"Why isn't the Deep Learning model running on real clinical weights yet?"** | Explain transparently the barrier of lacking real longitudinal ultrasound datasets due to hospital privacy constraints and lack of clinical data labeling expertise. Emphasize that the stateless microservice, Safety Fusion enforcement, and synthetic test scaffolding are ready, and ask for the advisor's guidance on evaluation criteria. |

---

## PART 2: STANDARD CODING & ENGINEERING WORKFLOW

The project's development workflow is governed by [`git_flow.md`](../git_flow.md), [`AGENTS.md`](../AGENTS.md), and module-specific `AGENTS.md` files.

### 2.1. Git Flow & Branching Strategy
```text
main (clean, release-ready; never commit directly)
 └── develop (integration branch; must always build)
      ├── feature/#<issue>_<short-description>   (feature work)
      ├── bugfix/#<issue>_<short-description>    (dev bug fixes)
      └── release/<version>                      (release stabilization only)
           └── hotfix/<version>_<short-description> (urgent production fixes from main)
```

> **Current Repository Note:** On `origin`, branches are currently merged into `main` without an active `develop` branch. Going forward, the team should align on either initializing `develop` from `main` or formally updating `git_flow.md`.

**Standard 5-Step Task Workflow:**
1. **Branch Creation:** Pull the latest base branch $\rightarrow$ branch off following `feature/#<issue>_<short-description>` (lowercase, ASCII only, hyphens within descriptions, underscores separating segments, e.g., `feature/#PRC-69_clinical-rule-engine`).
2. **Stay Within Task Scope:** Keep each branch and commit focused on a single task; avoid committing unrelated files or OS-specific lockfile churn (e.g., Windows `package-lock.json` diffs).
3. **Follow Module Architectural Boundaries:**
   - **Backend (`backend/`):** Strict **3-tier architecture**:
     `API Router (app/api/)` $\rightarrow$ `Domain Service (app/services/)` $\rightarrow$ `ORM Model (app/models/)`
     *(No `repositories/` folder; no raw SQL or clinical math inside route handlers; no PyTorch/SciPy imports inside `backend/`).*
   - **Database:** Every clinical table requires a `UUID` primary key, `created_at`, `updated_at`, and soft-delete fields (`is_deleted` / `deleted_at`). Schema updates must be applied simultaneously to `init-db/01-init.sql` and `backend/app/models/`.
   - **Celery Workers (`backend/app/workers/`):** Tasks must be **idempotent** and accept only primitive IDs (e.g., `uploaded_file_id_str`), never large JSON blobs or raw images via Redis.
   - **Web Doctor (`web_doctor/`):** TypeScript `strict: true` (**zero `any`**), explicit clinical unit suffixes (`gaDays`, `efwGrams`, `acMm`, `afiCm`), no direct `axios`/`fetch` inside components, TanStack Query polling for `HTTP 202` OCR jobs, and zero PHI in `localStorage`.
   - **Analysis Service (`analysis_service/`):** Stateless microservice enforcing $\max(\text{rule}, \text{model})$ and graceful fallback to `/api/v1/rules`.
4. **API Contract Sync:**
   - Any endpoint or DTO change in `backend/app/schemas/` or `backend/app/api/` must be synchronized in:
     1. `docs/API_Contract_Interface/` (e.g., `API_Contract_STORY-5.1_Clinical_Analysis_Rules.md`).
     2. TypeScript interfaces in `web_doctor/src/types/` (and `mobile_app/` where applicable).
5. **Commit, Verification & Pull Request:**
   - Use small, focused Conventional Commits: `<type>(<scope>): <imperative summary>` (`feat(be): ...`, `feat(fe): ...`, `fix(worker): ...`).
   - Self-review diffs + run AI review, strip dead code and debug logs (`console.log`, `print`), and run local tests/builds (`pytest` in `backend/`, `npm run build` in `web_doctor/`) before pushing.
   - Open a PR linking the issue, goal, and test/screenshot evidence; require bot + at least 1 human approval and passing CI checks (`ci-backend.yml`, `ci-web.yml`, `ci-analysis.yml`) before merging.

---

### 2.2. Pre-Push / Pre-Merge Checklist
- [ ] Branch follows `git_flow.md` naming and no direct commits were made to `main`.
- [ ] Commits are scoped cleanly without unintended lockfile or temporary artifacts.
- [ ] Backend compile & `pytest` pass; Frontend `tsc && vite build` passes cleanly.
- [ ] `docs/API_Contract_Interface/` and `web_doctor/src/types/` are synced with backend schemas.
- [ ] Zero-PII logging and mandatory clinical disclaimers are preserved.

---

## PART 3: CHALLENGES ENCOUNTERED WITHOUT DOMAIN EXPERTISE (AND SCHEDULE IMPACT)

Because the team consists of software engineering students building a specialized **obstetrics + evidence-based clinical decision support + medical AI** platform, the lack of domain expertise was the primary driver of rework and schedule delays.

### 3.1. Obstetrics & Clinical Domain Knowledge Gaps
1. **Medical Terminology & UI Naming Confusion:**
   - Early iterations labeled fetal ultrasound records as *"Lab Test Results"* (*Kết quả xét nghiệm*) or exposed engineering jargon (*"OCR Worker"*, *"Document Upload"*) directly in the doctor UI. Recognizing that laboratory assays (blood/urine) and obstetric biometry ultrasounds (`BPD`, `HC`, `AC`, `FL`) are clinically distinct required rewriting terminology standards and refactoring UI navigation (`docs/PRECARE_FUNCTIONAL_SPECIFICATION_AND_WORKFLOWS.md`).
2. **Unit Mismatches & Gestational Age (GA) Representation:**
   - Real-world reports mix formats: `"32w 2d"` for GA, `kg` vs `g` for fetal weight, and `cm` vs `mm` depending on the ultrasound machine.
   - Without strict normalization (`ga_days` stored as integer days in PostgreSQL, cranial/abdominal/femur lengths in `mm`, `EFW` in `g`, `AFI` in `cm`), a single `cm`-to-`mm` mismatch completely corrupts Z-scores and `FGR` alerts. Significant time was spent enforcing Pydantic range validations and unit-suffixed TypeScript fields.
3. **Complexity of LMS Growth Reference Standards (INTERGROWTH-21st & Hadlock):**
   - Fetal assessment cannot rely on static adult thresholds; it requires day-by-day lookup (`14–310` days) using Box-Cox **LMS (`L, M, S`)** parameters, distinguishing normal vs. log-normal distributions across metrics (`CRL`, `BPD`, `HC`, `AC`, `FL`, `EFW`).
   - Translating obstetric biostatistics papers into verified mathematical code and reference seeders required extensive cross-checking.
4. **Longitudinal Trajectory Logic Pitfalls:**
   - Clinical guidelines flag a `> 20` percentile point drop across consecutive exams even when the current measurement remains inside the `10th–90th` normal band.
   - Implementation-wise, sorting prior records by `analyzed_at` (evaluation timestamp) instead of `gestational_age_days` caused subtle bugs when doctors backfilled or re-evaluated an earlier visit — requiring a dedicated fix and regression test in `#PRC-69`.
5. **Medical Safety & Liability Safeguards:**
   - Designing clinically defensible workflows without a full-time obstetrician on the team took multiple iterations to establish safeguards: *Confirmation Barrier*, *2-Step Deletion Approval*, *Mandatory Medical Disclaimer*, and the *Safety Fusion* constraint $\max(\text{rule}, \text{model})$.

---

### 3.2. Scarcity of Real Clinical Data & Medical AI/ML Expertise
1. **Lack of Real Hospital Ultrasound Reports & Longitudinal Datasets:**
   - Due to patient privacy (PHI/PII) restrictions, the team did not have access to diverse, real-world hospital ultrasound datasets.
   - **Impact on OCR (`M-INGEST`):** Clinics use wildly inconsistent layouts, fonts, and abbreviations (e.g., Vietnamese `ĐKLĐ` vs `BPD`, units attached to numbers). Regex/heuristic parsers cannot achieve 100% coverage upfront, forcing the team to build an `unknown_biomarkers` mapping queue and manual split-screen verification UI.
   - **Impact on RACA-Net (`M-ANALYSIS`):** Training a time-aware deep learning model requires longitudinal records with $N \ge 2$ visits spaced $\ge 14$ days apart and verified clinical outcomes. Without real labeled datasets, `ModelEngine` currently remains at the wrapper + Safety Fusion stage, while development priority shifted to making the deterministic Rule Engine rock-solid first.
2. **Vietnamese OCR Pipeline & Async Performance Tuning:**
   - Running `PaddleOCR` across Windows/Docker environments introduced CPU/MKLDNN compatibility issues (`FLAGS_use_mkldnn=0`), and synchronous image OCR would block FastAPI workers. Resolving this added engineering overhead to build a **Hybrid Pipeline** (PyMuPDF Fast Path for digital PDFs vs. Celery + PaddleOCR Slow Path for scans) paired with `HTTP 202` frontend polling.

---

### 3.3. Multi-Platform Architecture & Team Coordination Overhead
1. **Synchronizing 4 Codebases in Parallel:**
   - Maintaining `web_doctor`, `mobile_app`, `backend` (+ Celery), and `analysis_service` alongside `PostgreSQL`, `Redis`, and `MinIO` meant schema changes could easily break downstream clients. The team had to pause feature work to establish formal `API_Contract_Interface` specs and per-module `AGENTS.md` rules.
2. **Git Flow Discipline & Cross-OS Environment Friction:**
   - Working across Windows and macOS led to `CRLF`/`LF` warnings, unintended `package-lock.json` modifications, and overlapping feature changes unless `git diff` was carefully audited prior to each commit.

---

### 3.4. Summary of Schedule Impact & Mitigations
| Challenge Category | Schedule Impact | Implemented Mitigation |
| :--- | :--- | :--- |
| Obstetric domain gaps (LMS, units, trajectory) | Schema revisions, UI terminology rewrites, Sprint 3 delays | Standardized domain glossary, strict unit validation in Pydantic/TS, boundary unit tests (`test_clinical_rule_engine.py`). |
| No real clinic scans for OCR | Brittle regex matching, prolonged parser tuning | Hybrid PDF Fast/Slow Path, split-screen verification barrier, `unknown_biomarkers` dictionary mapping queue. |
| No longitudinal dataset for RACA-Net | Unable to train clinically reliable ML weights yet | Prioritized deterministic Rule Engine as clinical backbone; enforced `max(rule, model)` Safety Fusion ready for future weights. |
| Multi-service coordination (Web/Mobile/BE/ML) | Contract drift and local setup friction | Story-based docs in `docs/API_Contract_Interface/`, module `AGENTS.md` rules, and automated CI checks per service. |
