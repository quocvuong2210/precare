import { requestAuthenticatedJson } from './api';
import type {
  NotificationItem,
  NotificationListResponse,
  NotificationMarkAllReadResponse,
} from '../types/notification.types';

export function fetchNotifications(limit = 30, offset = 0): Promise<NotificationListResponse> {
  return requestAuthenticatedJson(`/notifications?limit=${limit}&offset=${offset}`);
}

export function markNotificationRead(id: string): Promise<NotificationItem> {
  return requestAuthenticatedJson(`/notifications/${encodeURIComponent(id)}/read`, 'PATCH');
}

export function markAllNotificationsRead(): Promise<NotificationMarkAllReadResponse> {
  return requestAuthenticatedJson('/notifications/read-all', 'PATCH');
}
