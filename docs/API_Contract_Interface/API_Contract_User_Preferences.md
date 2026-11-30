# API CONTRACT & INTERFACE SPECIFICATION
## User Preferences & Doctor Account Settings (`web_doctor`)

- **Module:** M-SETTINGS (Cấu hình Giao diện, Chuẩn Lâm sàng & Tài khoản Bác sĩ)
- **Chuẩn CSDL:** PostgreSQL 16 (`user_preferences`, `users`)
- **Authentication:** Bearer JWT (`Authorization: Bearer <access_token>`)

---

## 1. Lấy cấu hình cá nhân
### `GET /api/v1/preferences`

#### Response `200 OK` (`UserPreferenceResponse`)
```json
{
  "id": "8f2b1c40-7d1e-4b3a-9c5a-2b7a9e1f0011",
  "user_id": "2c92d8d7-8486-45a2-8d5c-5e0f5b5d0f21",
  "language": "vi",
  "text_size": "default",
  "sidebar_collapsed": false,
  "default_growth_standard": "intergrowth_21st",
  "auto_open_delta_table": true,
  "popup_alerts_enabled": true,
  "notification_poll_seconds": 15,
  "updated_at": "2026-11-30T06:50:00Z"
}
```

---

## 2. Cập nhật cấu hình cá nhân
### `PUT /api/v1/preferences`

- **Request Body (`UserPreferenceUpdate`, các trường optional):**
```json
{
  "language": "en",
  "text_size": "large",
  "sidebar_collapsed": true,
  "default_growth_standard": "hadlock",
  "auto_open_delta_table": true,
  "popup_alerts_enabled": true,
  "notification_poll_seconds": 30
}
```
- **Response `200 OK`:** `UserPreferenceResponse`.

---

## 3. Đổi mật khẩu nhanh
### `POST /api/v1/auth/change-password`

- **Request Body (`ChangePasswordRequest`):**
```json
{
  "current_password": "OldPassword123!",
  "new_password": "NewPassword123!"
}
```
- **Response `200 OK`:** `{ "success": true, "message": "Đổi mật khẩu thành công." }`
- **Error `400 Bad Request`:** Mật khẩu hiện tại không chính xác.
