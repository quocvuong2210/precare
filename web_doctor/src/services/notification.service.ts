import api from './api';
import {
  NotificationItem,
  NotificationListResponse,
  NotificationMarkAllReadResponse,
} from '../types/notification.types';

export interface FetchNotificationsParams {
  unreadOnly?: boolean;
  limit?: number;
  offset?: number;
}

export async function fetchNotifications(
  params: FetchNotificationsParams = {}
): Promise<NotificationListResponse> {
  const response = await api.get<NotificationListResponse>('/notifications', {
    params: {
      unread_only: params.unreadOnly ?? false,
      limit: params.limit ?? 30,
      offset: params.offset ?? 0,
    },
  });
  return response.data;
}

export async function markNotificationRead(
  notificationId: string
): Promise<NotificationItem> {
  const response = await api.patch<NotificationItem>(
    `/notifications/${notificationId}/read`
  );
  return response.data;
}

export async function markAllNotificationsRead(): Promise<NotificationMarkAllReadResponse> {
  const response = await api.patch<NotificationMarkAllReadResponse>(
    '/notifications/read-all'
  );
  return response.data;
}
