# Kế hoạch kiểm thử chức năng Đối chiếu (`http://localhost:3000/results`)

## Goal
Kiểm thử end-to-end luồng duyệt và đối chiếu kết quả cận lâm sàng tại `http://localhost:3000/results` (`TestResults` → `Step2Review` → `Step3Approval`).

## Testcases & Tasks
- [x] **TC1 - Truy cập & tải danh sách `/results`:** **PASS** — Đã tải danh sách (`2/2` phiếu), có phiếu chờ duyệt (`Phạm Minh Thư`, `phieu_sieu_am_18w_minhthu.pdf`) với nút **Duyệt & Đối chiếu**.
- [x] **TC2 - Mở màn hình Đối chiếu (Bước 2):** **PASS** (cảnh báo 404 MinIO cho file seed `us_report_18w_minhthu.pdf`) — Mở Bước 2 với `DocumentViewer` bên trái và 4 nhóm chỉ số bên phải.
- [x] **TC3 - Kiểm tra 4 nhóm chỉ số & chỉnh sửa dữ liệu:** **PASS** — Mở đủ 4 accordion (I, II, III, IV), sửa mục `1. Tình trạng thai & Bánh nhau`, form cập nhật và hiện `* Có thông số đã được bác sĩ hiệu chỉnh thủ công`.
- [x] **TC4 - Chuyển sang Bước 3 (Xác nhận & Lưu):** **PASS** — Hiển thị Bước 3 với tóm tắt chỉ số, nút **Quay lại Bước 2 (Đối chiếu)** và 2 checkbox xác nhận.
- [x] **TC5 - Quay lại Bước 2 bảo toàn dữ liệu:** **PASS (re-test sau khi sửa)** — Giá trị `BPD = 58` và `1. Tình trạng thai & Bánh nhau = "TC5 preserved test note"` được giữ nguyên khi quay lại Bước 2.
- [x] **TC6 - Phê duyệt & Lưu hồ sơ:** **PASS** — Bỏ tick checkbox làm disable nút Lưu; khi tick đủ và nhấn **Xác nhận & Lưu hồ sơ**, `POST /api/v1/checkups` (201) và `POST /api/v1/ingest/files/.../verify` (200) thành công, trạng thái chuyển sang `Đã xác nhận`.

## Done When
- [x] Toàn bộ TC1–TC6 được thực thi trên trình duyệt tại `http://localhost:3000/results` và ghi nhận kết quả Pass/Fail kèm lỗi (nếu có).
