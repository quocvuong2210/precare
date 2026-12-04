# HƯỚNG DẪN REVIEW DỰ ÁN PRECARE VỚI GIẢNG VIÊN HƯỚNG DẪN

> **Dự án:** PreCare (`C1SE.22`) – Nền tảng số hóa hồ sơ cận lâm sàng & theo dõi quỹ đạo tăng trưởng thai nhi hỗ trợ ra quyết định lâm sàng  
> **Mục đích tài liệu:** Chuẩn bị kịch bản trình bày buổi review với thầy, hệ thống hóa quy trình code chuẩn của dự án và tổng hợp trung thực các rào cản chuyên môn/kỹ thuật gây ảnh hưởng tiến độ.

---

## PHẦN 1: LUỒNG TRÌNH BÀY REVIEW VỚI THẦY (DỰ KIẾN 20–25 PHÚT)

### 1.1. Nguyên tắc trình bày
- **Đi từ bài toán lâm sàng đến kiến trúc kỹ thuật:** Không mở đầu bằng việc kể tên thư viện/framework, hãy bắt đầu từ nỗi đau của bác sĩ sản khoa và thai phụ.
- **Tách bạch rõ "Đã chạy thật + có kiểm thử" và "Đang ở mức khung/mô phỏng":** Tuyệt đối trung thực về phạm vi đã hoàn thành (đặc biệt giữa Rule Engine đã hoàn thiện và mô hình RACA-Net).
- **Nhấn mạnh cơ chế an toàn y tế (Safety First):** Thầy hướng dẫn thường quan tâm nhất đến việc AI/OCR sai thì hệ thống có gây nguy hiểm cho bệnh nhân không.

---

### 1.2. Kịch bản luồng trình bày chi tiết (5 chặng)

#### Chặng 1: Bối cảnh, Mục tiêu & Giá trị cốt lõi (2–3 phút)
1. **Vấn đề thực tế:** Phiếu siêu âm, xét nghiệm của thai phụ thường rời rạc (giấy, PDF, ảnh chụp), bác sĩ khó ghép nối theo chuỗi thời gian để nhìn xu hướng tăng trưởng thai nhi và dễ bỏ sót trường hợp thai chậm tăng trưởng (`FGR`) hoặc sụt giảm bách phân vị bất thường.
2. **Giải pháp PreCare (3 trụ cột):**
   - Số hóa tài liệu cận lâm sàng tự động qua pipeline OCR bất đồng bộ (`PDF Fast Path` + `PaddleOCR Slow Path`).
   - Theo dõi quỹ đạo tăng trưởng thai nhi theo chuỗi thời gian dựa trên chuẩn quốc tế (**INTERGROWTH-21st** & **Hadlock**).
   - **Rào chắn an toàn kép (Dual Safety Barrier):**
     1. *Confirmation Barrier:* Kết quả OCR **không tự động ghi vào bệnh án chính thức** (`is_verified`) nếu chưa có bác sĩ đối chiếu song song với ảnh gốc và xác nhận.
     2. *Safety Fusion Constraint:* $\text{Final Warning Level} = \max(\text{Clinical Rule Level}, \text{Model Prediction Level})$ — AI chỉ được phép nâng mức cảnh báo, tuyệt đối không được hạ mức cảnh báo cờ đỏ của hệ luật lâm sàng.

#### Chặng 2: Kiến trúc hệ thống & Phân tách trách nhiệm (3 phút)
Trình bày ngắn gọn sơ đồ 4 phân hệ trong repo:
- **Web Doctor Portal (`web_doctor/`):** React 18 + TypeScript Strict + Vite + Tailwind CSS + TanStack Query — cổng làm việc của Bác sĩ và Quản trị viên.
- **Mobile Companion (`mobile_app/`):** React Native / Expo + TypeScript — ứng dụng cho Thai phụ xem tuổi thai, lịch khám, chụp/tải phiếu khám và xem biểu đồ đơn giản hóa.
- **Backend API Gateway & Workers (`backend/`):** FastAPI (kiến trúc 3 tầng `Router -> Service -> ORM Model`) + PostgreSQL 16 + Redis + Celery Worker + MinIO Object Storage.
- **Analysis & ML Microservice (`analysis_service/`):** Microservice stateless chạy cổng `8001` tách biệt hoàn toàn thư viện tính toán/ML khỏi Backend Gateway.

#### Chặng 3: Demo luồng nghiệp vụ End-to-End (10–12 phút)
Đi theo **1 câu chuyện xuyên suốt của 1 hồ sơ thai phụ** (tránh nhảy tab rời rạc):
1. **Quản lý Hồ sơ Thai kỳ (`M-RECORD`):**
   - Tạo/xem hồ sơ thai kỳ (`PregnancyProfile`), tính tuổi thai (`GA`) lưu dưới dạng **số nguyên ngày (`ga_days`)** trong PostgreSQL, chỉ format `"32w 2d"` ở tầng hiển thị UI.
2. **Tiếp nhận & Đối chiếu Cận lâm sàng (`M-INGEST`):**
   - Tải lên phiếu siêu âm/PDF $\rightarrow$ Backend lưu file vào MinIO (truy cập qua pre-signed URL, không public URL), trả `HTTP 202 Accepted` và đẩy job sang Celery Worker.
   - Worker xử lý theo 2 nhánh: **Fast Path** (`pdf_extractor.py` cho PDF có text layer) hoặc **Slow Path** (`ocr_extractor.py` dùng PaddleOCR cho ảnh/scan) $\rightarrow$ tách chỉ số (`BPD`, `HC`, `AC`, `FL`, `EFW`).
   - Mở màn hình **đối chiếu song song** (ảnh gốc bên cạnh dữ liệu bóc tách) để bác sĩ kiểm tra, chỉnh sửa và ký xác nhận.
3. **Đánh giá Lâm sàng 3 mức & Biểu đồ (`M-ANALYSIS` & `M-VIZ`):**
   - Khi lưu lần khám (`POST /api/v1/checkups`) hoặc bấm đánh giá (`POST /api/v1/clinical-rules/evaluate`), hệ thống tự động tra bảng tham chiếu LMS (`growth_references` chuẩn `intergrowth_21st` / `hadlock`), tính **Z-score** và **Percentile**, đồng thời so sánh với lần khám có `gestational_age_days` nhỏ hơn gần nhất để bắt lỗi sụt giảm quỹ đạo `> 20` điểm bách phân vị.
   - Mở `CheckupDetailModal` / `ClinicalEvaluationPanel` chỉ cho thầy thấy:
     - Badge cảnh báo 3 mức (`green` / `yellow` / `red`) kèm cờ (`flags`).
     - Giải thích tách biệt cho **Bác sĩ** (chuyên môn) và **Thai phụ** (ngôn ngữ dễ hiểu) + **Disclaimer y tế cố định**.
4. **Quản trị & Bảo mật dữ liệu (`M-ADMIN` & Audit):**
   - Quy trình **yêu cầu xóa hồ sơ 2 bước** (`DeletionRequestsReview` — giữ nguyên vết kiểm toán, không xóa cứng dữ liệu y tế).
   - Nhật ký truy vết (`access_audit_logs`) và nguyên tắc **Zero-PII** trong log ứng dụng.

#### Chặng 4: Hiện trạng tiến độ (Đã hoàn thành vs. Tồn đọng) (3 phút)
- **Đã hoàn thành & có kiểm thử chạy được:**
  - Hạ tầng Docker Compose (`PostgreSQL`, `Redis`, `MinIO`, `Backend`, `Celery`, `Web`, `Analysis Service`) & CI workflows (`.github/workflows/ci-backend.yml`, `ci-web.yml`, `ci-analysis.yml`).
  - Xác thực JWT + RBAC 3 vai trò (`doctor`, `pregnant_woman`, `admin`) + Audit Trail.
  - Quản lý hồ sơ thai kỳ, lịch sử lần khám, quy trình duyệt xóa 2 bước.
  - Pipeline Upload & OCR Hybrid (Fast Path + Slow Path) + màn hình đối chiếu OCR.
  - **Story 5.1 (vừa hoàn thiện & push):** Seeder bảng tham chiếu LMS INTERGROWTH-21st & Hadlock (`#PRC-59`), API tính Z-score & Percentile (`#PRC-60`), Clinical Rule Engine 3 mức kèm auto-evaluate khi tạo lần khám (`#PRC-69`), và giao diện `ClinicalEvaluationPanel` trên Web Doctor (`#PRC-70`) kèm `10/10` unit tests backend pass & `web_doctor` build pass.
- **Phần đang tiếp tục / còn hạn chế:**
  - `analysis_service/app/engines/model_engine.py`: Đã hoàn thiện hàm ràng buộc an toàn `fuse_warning_levels` (`max(rule, model)`) và fallback, nhưng phần suy luận **RACA-Net** hiện vẫn ở dạng mô phỏng tham số (`simulated_model_level`) do chưa có tập dữ liệu chuỗi thời gian sản khoa thực tế để train/nạp trọng số.
  - Các hạng mục Sprint 4 theo kế hoạch (`docs/project-plan/detailed_project_plan_precare.md`): Xuất báo cáo PDF cho Bác sĩ & Thai phụ (`M-REPORT`), tối ưu hiệu năng OCR `< 30s` & API `< 2s`, đồng bộ hoàn chỉnh biểu đồ phía Mobile.

#### Chặng 5: Báo cáo khó khăn & Xin định hướng từ thầy (3–5 phút)
Trình bày theo Phần 3 bên dưới và hỏi thầy 2–3 câu chốt hướng đi (ví dụ: phạm vi chấp nhận cho phần mô hình RACA-Net khi không có dữ liệu bệnh viện thật — dùng dữ liệu tổng hợp/public hay tập trung hoàn thiện Rule Engine + giải thích lâm sàng).

---

### 1.3. Câu hỏi thầy thường hỏi & Cách trả lời ngắn gọn
| Câu hỏi dự kiến của thầy | Gợi ý trả lời |
| :--- | :--- |
| **"Nếu OCR đọc nhầm số đo (ví dụ `AC` 230mm thành 23mm) thì sao?"** | Hệ thống có 2 lớp chặn: (1) Validate khoảng giá trị y tế ở Pydantic schema (`422`), và (2) *Confirmation Barrier* bắt buộc bác sĩ đối chiếu song song với ảnh phiếu gốc trước khi xác thực lưu bệnh án. |
| **"Công thức Hadlock / INTERGROWTH-21st lấy ở đâu, tính thế nào?"** | Lưu bảng tham số LMS (`L, M, S`) và 5 mốc bách phân vị (`p3, p10, p50, p90, p97`) theo từng ngày tuổi thai (`14–310` ngày) trong bảng `growth_references`, sau đó tính Z-score bằng phép biến đổi Box-Cox LMS và chuyển sang Percentile qua hàm phân phối chuẩn tích lũy $\Phi(Z)$. |
| **"Nếu AI đoán nhầm ca bệnh nặng thành bình thường thì sao?"** | Bị chặn bởi ràng buộc cứng `fuse_warning_levels`: $\max(\text{rule}, \text{model})$. Nếu Rule Engine đã báo `red` (vd `EFW < 3rd`), mô hình ML không bao giờ có quyền hạ xuống `yellow` hay `green`. |
| **"Sao chưa thấy mô hình Deep Learning chạy trên dữ liệu thật?"** | Thành thật trình bày vướng mắc về thiếu bộ dữ liệu chuỗi thời gian siêu âm thực tế (vấn đề bảo mật bệnh án & thiếu chuyên môn thu thập/gán nhãn y khoa); hiện đã chuẩn bị sẵn kiến trúc microservice + Safety Fusion + dữ liệu test tổng hợp, xin thầy tư vấn phương án đánh giá phù hợp cho hội đồng. |

---

## PHẦN 2: QUY TRÌNH CODE CHUẨN CỦA DỰ ÁN PRECARE

Quy trình lập trình của dự án được quy chuẩn hóa trong [`git_flow.md`](../git_flow.md), [`AGENTS.md`](../AGENTS.md) và các `AGENTS.md` theo từng phân hệ.

### 2.1. Quy trình Git Flow & Quản lý Nhánh
```text
main (release sạch, tuyệt đối không commit trực tiếp)
 └── develop (nhánh tích hợp trung gian, luôn build được)
      ├── feature/#<issue>_<short-description>   (phát triển tính năng)
      ├── bugfix/#<issue>_<short-description>    (sửa lỗi trong quá trình dev)
      └── release/<version>                      (chốt phiên bản, chỉ fix bug cuối kỳ)
           └── hotfix/<version>_<short-description> (tách từ main khi prod lỗi khẩn)
```

> **Lưu ý thực tế tại repo hiện tại:** Trên remote hiện chủ yếu đang làm việc với `main` và các nhánh `feature/*` (chưa tạo nhánh `develop` trên remote). Khi tiếp tục mở rộng, team cần thống nhất tạo `develop` từ `main` để vận hành đúng 100% tài liệu `git_flow.md`.

**Quy trình làm 1 task chuẩn (5 bước):**
1. **Khởi tạo nhánh:** Pull nhánh gốc mới nhất $\rightarrow$ tách nhánh đúng chuẩn `feature/#<issue>_<short-description>` (viết thường, không dấu, gạch ngang cho mô tả, gạch dưới phân tách phần). Ví dụ: `feature/#PRC-69_clinical-rule-engine`.
2. **Làm đúng phạm vi task:** Không trộn nhiều task khác nhau vào cùng một nhánh hoặc cùng một commit; không đẩy các file rác/churn môi trường (như `package-lock.json` sinh ra do khác OS).
3. **Viết code theo ranh giới kiến trúc từng phân hệ:**
   - **Backend (`backend/`):** Tuân thủ nghiêm ngặt kiến trúc **3 tầng**:
     `API Router (app/api/)` $\rightarrow$ `Domain Service (app/services/)` $\rightarrow$ `ORM Model (app/models/)`
     *(Không tạo thư mục `repositories/`; không viết raw SQL hay công thức y khoa trong Router; không import PyTorch/SciPy trong `backend/`).*
   - **Database:** Bảng dữ liệu y tế bắt buộc có khóa chính `UUID`, `created_at`, `updated_at`, hỗ trợ soft-delete (`is_deleted` / `deleted_at`). Mọi thay đổi schema phải cập nhật **đồng thời** `init-db/01-init.sql` và `backend/app/models/`.
   - **Celery Worker (`backend/app/workers/`):** Task phải **idempotent** (chạy lại không sinh bản ghi/cảnh báo trùng) và chỉ truyền tham số ID nguyên thủy (như `uploaded_file_id_str`), không nhồi payload ảnh/JSON lớn qua Redis.
   - **Web Doctor (`web_doctor/`):** TypeScript `strict: true` (**zero `any`**), biến số đo y khoa bắt buộc gắn đơn vị (`gaDays`, `efwGrams`, `acMm`, `afiCm`), không gọi `axios`/`fetch` trực tiếp trong UI component, dùng TanStack Query polling cho tác vụ `HTTP 202`, không lưu thông tin bệnh nhân (PHI) vào `localStorage`.
   - **Analysis Service (`analysis_service/`):** Microservice stateless, bắt buộc giữ ràng buộc Safety Fusion $\max(\text{rule}, \text{model})$ và cơ chế fallback về `/api/v1/rules`.
4. **Đồng bộ Hợp đồng API (API Contract Sync):**
   - Khi thay đổi API/DTO ở `backend/app/schemas/` hoặc `backend/app/api/`, phải cập nhật đồng thời:
     1. Tài liệu trong `docs/API_Contract_Interface/` (ví dụ: `API_Contract_STORY-5.1_Clinical_Analysis_Rules.md`).
     2. Interface TypeScript trong `web_doctor/src/types/` (và `mobile_app/` nếu dùng chung).
5. **Commit, Kiểm thử & Tạo Pull Request:**
   - Commit nhỏ, rõ mục đích theo Conventional Commits: `<type>(<scope>): <imperative summary>` (ví dụ: `feat(be): ...`, `feat(fe): ...`, `fix(worker): ...`).
   - Tự review diff + dùng AI rà soát lại code, xóa code thừa/debug log (`console.log`, `print`), chạy kiểm thử local (`pytest` ở backend, `npm run build` ở web) trước khi push.
   - Tạo PR kèm mô tả issue, mục tiêu, ảnh/log bằng chứng đã test, chờ bot + ít nhất 1 thành viên review/approve và pass CI (`ci-backend.yml`, `ci-web.yml`, `ci-analysis.yml`) trước khi merge.

---

### 2.2. Checklist ngắn trước khi Push / Merge PR
- [ ] Đúng tên nhánh theo `git_flow.md` và không commit thẳng vào `main`.
- [ ] Commit đúng phạm vi task, không dính file thừa (`package-lock.json` ngoài ý muốn, file tạm).
- [ ] Backend compile & unit test (`pytest`) pass; Frontend `tsc && vite build` pass không lỗi TypeScript.
- [ ] Đã đồng bộ `docs/API_Contract_Interface/` và `web_doctor/src/types/` nếu có thay đổi API.
- [ ] Không log thông tin định danh cá nhân (Zero-PII) và giữ nguyên Disclaimer y tế bắt buộc.

---

## PHẦN 3: CÁC VẤN ĐỀ KHÓ KHĂN GẶP PHẢI (ĐẶC BIỆT KHI THIẾU CHUYÊN MÔN) LÀM CHẬM TIẾN ĐỘ

Vì nhóm thực hiện là sinh viên CNTT nhưng xây dựng sản phẩm chuyên sâu về **Sản phụ khoa + Y học chứng cứ + AI y tế**, khoảng trống kiến thức chuyên ngành là nguyên nhân chính khiến nhiều hạng mục bị chậm so với kế hoạch ban đầu.

### 3.1. Khó khăn do thiếu chuyên môn Y khoa (Sản phụ khoa)
1. **Nhầm lẫn thuật ngữ lâm sàng và giao diện người dùng:**
   - Ban đầu đặt tên chức năng là *"Kết quả xét nghiệm"* cho cả phiếu siêu âm thai nhi, hoặc bê nguyên thuật ngữ kỹ thuật (*"OCR Worker"*, *"Document Upload"*) lên giao diện bác sĩ. Sau khi rà lại mới nhận ra xét nghiệm (máu/nước tiểu) và siêu âm sinh trắc thai (`BPD`, `HC`, `AC`, `FL`) khác hẳn bản chất, buộc phải viết lại bộ quy chuẩn đặt tên và sửa UI nhiều lần (được ghi lại trong `docs/PRECARE_FUNCTIONAL_SPECIFICATION_AND_WORKFLOWS.md`).
2. **Sai lệch đơn vị đo và cách biểu diễn Tuổi thai (GA):**
   - Trong thực tế khám bệnh, bác sĩ ghi tuổi thai là `"32w 2d"`, cân nặng lúc ghi `kg` lúc ghi `g`, kích thước thai lúc ghi `cm` lúc ghi `mm` tùy máy siêu âm.
   - Nếu không chuẩn hóa sớm từ đầu (`ga_days` lưu số nguyên ngày trong DB, chỉ số đầu/bụng/đùi lưu `mm`, `EFW` lưu `g`, `AFI` lưu `cm`), chỉ cần sai lệch 1 đơn vị (`cm` vs `mm`) sẽ làm Z-score và cảnh báo `FGR` sai hoàn toàn. Nhóm mất nhiều thời gian để rà soát, ép kiểu validate Pydantic và gắn hậu tố đơn vị vào tên biến Frontend.
3. **Phức tạp của công thức tham chiếu LMS (INTERGROWTH-21st & Hadlock):**
   - Để đánh giá thai nhi bất thường không thể dùng ngưỡng cố định như người lớn, mà phải nội suy/tra bảng theo **từng ngày tuổi thai (`14–310` ngày)** với bộ 3 tham số **LMS (`L, M, S`)** qua biến đổi Box-Cox, tách biệt phân bố chuẩn vs log-chuẩn cho từng chỉ số (`CRL`, `BPD`, `HC`, `AC`, `FL`, `EFW`).
   - Do không có nền tảng sinh thống kê sản khoa, việc đọc tài liệu y khoa gốc, chuyển hóa thành công thức toán học chính xác và tạo bộ dữ liệu seed chuẩn hóa mất nhiều thời gian kiểm chứng chéo.
4. **Logic đánh giá theo Quỹ đạo dọc (Longitudinal Trajectory):**
   - Theo hướng dẫn chuyên môn, một thai nhi vẫn nằm trong vùng bình thường (`10th–90th`) nhưng nếu **tụt $> 20$ điểm bách phân vị** giữa các lần khám vẫn phải bật cờ vàng cảnh báo.
   - Khi lập trình thực tế dễ mắc lỗi logic: so sánh theo thứ tự thời gian *bấm nút phân tích* (`analyzed_at`) thay vì thứ tự *tuổi thai thực tế của lần khám* (`gestational_age_days`). Nếu bác sĩ nhập bổ sung hoặc đánh giá lại phiếu khám cũ hơn, hệ thống dễ so sánh ngược tuần thai lớn với tuần thai nhỏ (lỗi này vừa phải sửa và bổ sung test hồi quy trong `#PRC-69`).
5. **Trách nhiệm pháp lý & Rào chắn an toàn y tế:**
   - Khi tự làm phần mềm y tế mà không có bác sĩ đồng hành thường xuyên, nhóm mất nhiều vòng trao đổi để thiết kế đúng các cơ chế phòng ngừa rủi ro: *Confirmation Barrier* (bác sĩ phải đối chiếu mới lưu), *2-Step Deletion Approval* (không xóa mất dấu vết bệnh án), *Mandatory Disclaimer*, và *Safety Fusion* $\max(\text{rule}, \text{model})$.

---

### 3.2. Khó khăn do thiếu dữ liệu thực tế & Chuyên môn AI/ML Y tế
1. **Không tiếp cận được dữ liệu phiếu khám và chuỗi thời gian bệnh viện thật:**
   - Do quy định bảo mật dữ liệu bệnh nhân (PHI/PII), nhóm không có tập dữ liệu phiếu siêu âm đa dạng từ các bệnh viện thật để huấn luyện và đánh giá.
   - **Hệ quả lên OCR (`M-INGEST`):** Mỗi phòng khám có mẫu phiếu, font chữ, cách viết tắt khác nhau (vd lúc ghi `ĐKLĐ`, lúc ghi `BPD`, lúc ghi đơn vị dính liền số). Bộ parser Regex/Heuristic rất khó phủ hết 100% trường hợp ngay từ đầu, buộc nhóm phải thiết kế thêm cơ chế hàng đợi từ điển chỉ số lạ (`unknown_biomarkers`) và màn hình cho bác sĩ sửa tay.
   - **Hệ quả lên mô hình RACA-Net (`M-ANALYSIS`):** Mô hình Deep Learning chuỗi thời gian đòi hỏi dữ liệu dọc tối thiểu $N \ge 2$ lần khám cách nhau $\ge 14$ ngày có nhãn kết cục lâm sàng chuẩn. Vì thiếu dữ liệu huấn luyện thực tế đạt chuẩn, phần `ModelEngine` hiện mới dừng ở khung tích hợp + ràng buộc an toàn Safety Fusion, phải đặt trọng tâm đảm bảo **Rule Engine** chạy chính xác tuyệt đối trước.
2. **Tối ưu Pipeline OCR tiếng Việt chạy thực tế:**
   - Tích hợp `PaddleOCR` trên môi trường server/Windows/Docker phát sinh nhiều lỗi cấu hình CPU/MKLDNN (`FLAGS_use_mkldnn=0`), thời gian xử lý ảnh nặng nếu chạy đồng bộ sẽ làm treo API. Nhóm phải mất thêm công sức tách luồng **Hybrid** (Fast Path đọc thẳng text layer PDF bằng PyMuPDF vs. Slow Path OCR bằng Celery Worker) và cài đặt cơ chế polling trạng thái `HTTP 202` ở Frontend.

---

### 3.3. Khó khăn về Kiến trúc đa phân hệ & Phối hợp kỹ thuật
1. **Chi phí đồng bộ giữa 4 codebase chạy song song:**
   - Dự án vừa có Web (`web_doctor`), Mobile (`mobile_app`), Backend (`backend`), Celery Worker, vừa có Microservice ML (`analysis_service`) cùng `PostgreSQL`, `Redis`, `MinIO`.
   - Khi một thành viên sửa cấu trúc API hoặc schema DB, các bên còn lại rất dễ bị lỗi lệch kiểu dữ liệu hoặc vỡ build. Nhóm phải dừng lại viết bộ `API_Contract_Interface` và `AGENTS.md` để chuẩn hóa giao tiếp.
2. **Kỷ luật Git Flow & Sự khác biệt môi trường dev:**
   - Thành viên làm trên Windows/macOS khác nhau dễ phát sinh lỗi line ending (`CRLF` vs `LF`), thay đổi `package-lock.json` ngoài ý muốn, hoặc đẩy code chồng phạm vi giữa các feature nếu không kiểm tra kỹ `git diff` trước khi commit.

---

### 3.4. Tóm tắt tác động & Cách nhóm đã khắc phục
| Nhóm khó khăn | Tác động đến tiến độ | Biện pháp khắc phục đã triển khai |
| :--- | :--- | :--- |
| Thiếu kiến thức sản khoa (LMS, đơn vị, quỹ đạo) | Phải sửa lại schema, đổi tên UI nhiều lần, chậm Sprint 3 | Ban hành quy chuẩn thuật ngữ thống nhất, ép validate đơn vị ở Pydantic/TS, viết unit test kiểm tra biên lâm sàng (`test_clinical_rule_engine.py`). |
| Thiếu dữ liệu phiếu khám thật cho OCR | Parser dễ hụt chỉ số lạ, thời gian test/tinh chỉnh regex kéo dài | Tách luồng Hybrid PDF Fast/Slow Path, xây màn hình đối chiếu song song + bảng `unknown_biomarkers` để mở rộng từ điển dần. |
| Thiếu dữ liệu dọc cho RACA-Net | Chưa thể huấn luyện mô hình ML đạt độ tin cậy lâm sàng | Hoàn thiện Rule Engine deterministic làm nền tảng an toàn, cài đặt cứng Safety Fusion `max(rule, model)` để sẵn sàng cắm trọng số ML sau này. |
| Đồng bộ đa nền tảng (Web/Mobile/BE/ML) | Lỗi lệch API contract và lỗi môi trường cục bộ | Tài liệu hóa từng Story trong `docs/API_Contract_Interface/`, áp dụng `AGENTS.md` + CI check tự động cho Backend, Web, Analysis Service. |
