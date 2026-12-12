export type NotificationType = 'checkup_reminder' | 'new_analysis' | 'system' | 'consultation_message';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface NotificationItem {
  id: string;
  user_id: string;
  title: string;
  content: string;
  is_read: boolean;
  type: NotificationType;
  scheduled_for: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  total: number;
  unread_count: number;
}

export interface NotificationMarkAllReadResponse {
  marked_count: number;
}

export interface ToastPopup {
  id: string;
  variant: ToastVariant;
  title: string;
  message?: string;
  durationMs: number;
}
