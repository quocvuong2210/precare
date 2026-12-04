# API Contract — Admin Portal (`/api/v1/admin`)

Tất cả endpoint dưới đây yêu cầu Bearer JWT của tài khoản có `role = "admin"` (`Depends(RoleChecker(["admin"]))`). Tài khoản `doctor` hoặc `pregnant_woman` sẽ nhận `HTTP 403 Forbidden`.

## 1. `GET /api/v1/admin/users`
- **Query params:** `role` (`doctor | pregnant_woman | admin`), `is_active` (`bool`), `search` (`string`)
- **Response (`200 OK`):** `Array<{ id, email, full_name, phone_number, role, is_active, created_at }>`

## 2. `GET /api/v1/admin/doctors`
- **Response (`200 OK`):** Danh sách bác sĩ đang hoạt động (`role = "doctor"`, `is_active = true`).

## 3. `POST /api/v1/admin/doctors`
- **Request Body:** `{ full_name, email, password, phone_number? }`
- **Response (`201 Created`):** `AdminUserItem` + ghi `audit_logs` (`ADMIN_CREATE_DOCTOR`).

## 4. `PATCH /api/v1/admin/users/{user_id}/status`
- **Request Body:** `{ is_active: boolean }`
- **Response (`200 OK`):** `AdminUserItem` (khi khóa tài khoản sẽ thu hồi toàn bộ `RefreshToken` đang hoạt động) + ghi `audit_logs` (`ADMIN_UPDATE_USER_STATUS`).

## 5. `PATCH /api/v1/admin/pregnancy-profiles/{profile_id}/assign-doctor`
- **Request Body:** `{ doctor_id: UUID }`
- **Response (`200 OK`):** `{ profile_id, primary_doctor_id, primary_doctor_name, updated_at }` + ghi `audit_logs` (`ADMIN_ASSIGN_DOCTOR`).

## 6. `GET /api/v1/admin/audit-logs`
- **Query params:** `action` (`string`), `limit` (`1..500`, mặc định `100`)
- **Response (`200 OK`):** `Array<{ id, user_id, actor_role, action, target_table, target_id, ip_address, accessed_at }>` (tuân thủ Zero PII).
