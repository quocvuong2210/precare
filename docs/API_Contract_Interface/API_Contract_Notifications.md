# API CONTRACT & INTERFACE SPECIFICATION
## Notifications Center & System Alerts (`web_doctor` & `mobile_app`)

- **Module:** M-NOTIFICATION (Thông báo hệ thống & Cảnh báo lâm sàng)
- **Chuẩn CSDL:** PostgreSQL 16 (`notifications`)
- **Authentication:** Bearer JWT (`Authorization: Bearer <access_token>`)

---

## 1. Lấy danh sách thông báo của người dùng hiện tại
### `GET /api/v1/notifications`

- **Query Parameters:**
  - `unread_only` (`bool`, default `false`): Chỉ lọc thông báo chưa đọc.
  - `limit` (`int`, `1..100`, default `30`): Số lượng bản ghi tối đa.
  - `offset` (`int`, `>= 0`, default `0`): Vị trí bắt đầu.

#### Response `200 OK` (`NotificationListResponse`)
```json
{
  "items": [
    {
      "id": "8f2b1c40-7d1e-4b3a-9c5a-2b7a9e1f0011",
      "user_id": "2c92d8d7-8486-45a2-8d5c-5e0f5b5d0f21",
      "title": "Cảnh báo lâm sàng mức ĐỎ",
      "content": "Phân tích tầng L5 phát hiện cảnh báo mức RED cho dữ liệu sinh trắc ...",
      "is_read": false,
      "type": "new_analysis",
      "scheduled_for": null,
      "sent_at": "2026-11-30T05:15:00Z",
      "created_at": "2026-11-30T05:15:00Z"
    }
  ],
  "total": 12,
  "unread_count": 3
}
```
- **Giá trị `type` hợp lệ:** `"checkup_reminder" | "new_analysis" | "system" | "consultation_message"`

---

## 2. Đánh dấu một thông báo đã đọc
### `PATCH /api/v1/notifications/{notification_id}/read`

- **Path Parameter:** `notification_id` (`UUID`, required)
- **Ownership:** Chỉ chủ sở hữu (`notification.user_id == current_user.id`) mới được cập nhật; vi phạm hoặc không tồn tại trả về `404 Not Found`.

#### Response `200 OK` (`NotificationResponse`)
Trả về object `NotificationResponse` với `"is_read": true`.

---

## 3. Đánh dấu tất cả thông báo đã đọc
### `PATCH /api/v1/notifications/read-all`

#### Response `200 OK` (`NotificationMarkAllReadResponse`)
```json
{
  "marked_count": 3
}
```
