import { useSettings } from './SettingsContext';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notification.service';
import {
  NotificationItem,
  ToastPopup,
  ToastVariant,
} from '../types/notification.types';
import { localizeNotificationText } from '../lib/notificationNavigation';

interface NotifyFnOptions {
  title?: string;
  durationMs?: number;
}

interface NotificationContextValue {
  toasts: ToastPopup[];
  notifications: NotificationItem[];
  unreadCount: number;
  isLoadingNotifications: boolean;
  dismissToast: (id: string) => void;
  showToast: (
    variant: ToastVariant,
    message: string,
    options?: NotifyFnOptions
  ) => void;
  notify: {
    success: (message: string, options?: NotifyFnOptions) => void;
    error: (message: string, options?: NotifyFnOptions) => void;
    warning: (message: string, options?: NotifyFnOptions) => void;
    info: (message: string, options?: NotifyFnOptions) => void;
  };
  refreshNotifications: () => Promise<void>;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  resetNotificationState: () => void;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(
  undefined
);

const DEFAULT_TITLES: Record<ToastVariant, string> = {
  success: 'Thành công',
  error: 'Lỗi hệ thống',
  warning: 'Cảnh báo',
  info: 'Thông báo hệ thống',
};

const ENGLISH_TOAST_TITLES: Record<ToastVariant, string> = {
  success: 'Success',
  error: 'Error',
  warning: 'Warning',
  info: 'Notice',
};

const ENGLISH_TOAST_MESSAGES: Record<string, string> = {
  'Tài liệu đã được gắn với một lần khám.': 'The document was linked to a visit.',
  'Đã xóa phiếu cận lâm sàng khỏi hàng đợi.':
    'The paraclinical document was removed from the queue.',
  'Đã đánh dấu tất cả thông báo là đã đọc.': 'All notifications marked as read.',
  'Không thể đánh dấu thông báo đã đọc.':
    'Unable to mark the notification as read.',
  'Không thể đánh dấu tất cả thông báo đã đọc.':
    'Unable to mark all notifications as read.',
  'Đã cập nhật hồ sơ thai kỳ.': 'Pregnancy profile updated.',
};

function localizeToastText(
  value: string,
  isEnglish: boolean,
  variant: ToastVariant
): string {
  if (!isEnglish || !/[À-ỹ]/.test(value)) return value;

  const exactTranslation = ENGLISH_TOAST_MESSAGES[value];
  if (exactTranslation) return exactTranslation;

  return variant === 'success'
    ? 'The action completed successfully.'
    : variant === 'error'
      ? 'The action could not be completed. Please try again.'
      : variant === 'warning'
        ? 'Please review this notice.'
        : 'There is an update.';
}

const POLL_INTERVAL_MS = 15000;
const MAX_VISIBLE_TOASTS = 5;

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { preferences } = useSettings();
  const [toasts, setToasts] = useState<ToastPopup[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isLoadingNotifications, setIsLoadingNotifications] =
    useState<boolean>(false);

  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef<boolean>(false);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (
      variant: ToastVariant,
      message: string,
      options?: NotifyFnOptions
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const durationMs = options?.durationMs ?? (variant === 'error' ? 5000 : 4000);
      const isEnglish = preferences.language === 'en';
      const title = isEnglish
        ? ENGLISH_TOAST_TITLES[variant]
        : options?.title ?? DEFAULT_TITLES[variant];

      const nextToast: ToastPopup = {
        id,
        variant,
        title,
        message: localizeToastText(message, isEnglish, variant),
        durationMs,
      };

      setToasts((prev) => [...prev, nextToast].slice(-MAX_VISIBLE_TOASTS));

      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [preferences.language]
  );

  const notify = useMemo(
    () => ({
      success: (message: string, options?: NotifyFnOptions) =>
        showToast('success', message, options),
      error: (message: string, options?: NotifyFnOptions) =>
        showToast('error', message, options),
      warning: (message: string, options?: NotifyFnOptions) =>
        showToast('warning', message, options),
      info: (message: string, options?: NotifyFnOptions) =>
        showToast('info', message, options),
    }),
    [showToast]
  );

  const refreshNotifications = useCallback(async () => {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('precare_token')
        : null;
    if (!token || token.startsWith('mock')) {
      return;
    }

    setIsLoadingNotifications(true);
    try {
      const res = await fetchNotifications({ limit: 30, offset: 0 });
      setNotifications(res.items);
      setUnreadCount(res.unread_count);

      if (!initializedRef.current) {
        res.items.forEach((item) => seenIdsRef.current.add(item.id));
        initializedRef.current = true;
      } else if (preferences.popup_alerts_enabled) {
        const incoming = res.items.filter(
          (item) => !item.is_read && !seenIdsRef.current.has(item.id)
        );
        res.items.forEach((item) => seenIdsRef.current.add(item.id));
        incoming.slice(0, 3).forEach((item) => {
          const variant: ToastVariant =
            item.type === 'new_analysis' ? 'warning' : 'info';
          const isEnglish = preferences.language === 'en';
          showToast(
            variant,
            localizeNotificationText(item.content, isEnglish, item.type, 'content'),
            {
            title: localizeNotificationText(item.title, isEnglish, item.type, 'title'),
            durationMs: item.type === 'new_analysis' ? 6000 : 4500,
            }
          );
        });
      }
    } catch {
      // Silent on background poll errors to avoid spamming error pop-ups every 15s
    } finally {
      setIsLoadingNotifications(false);
    }
  }, [showToast]);

  const markAsRead = useCallback(async (notificationId: string) => {
    try {
      const updated = await markNotificationRead(notificationId);
      setNotifications((prev) =>
        prev.map((item) => (item.id === notificationId ? updated : item))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      showToast(
        'error',
        preferences.language === 'en'
          ? 'Unable to mark the notification as read.'
          : 'Không thể đánh dấu thông báo đã đọc.'
      );
    }
  }, [preferences.language, showToast]);

  const markAllAsRead = useCallback(async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
      showToast(
        'success',
        preferences.language === 'en'
          ? 'All notifications marked as read.'
          : 'Đã đánh dấu tất cả thông báo là đã đọc.'
      );
    } catch {
      showToast(
        'error',
        preferences.language === 'en'
          ? 'Unable to mark all notifications as read.'
          : 'Không thể đánh dấu tất cả thông báo đã đọc.'
      );
    }
  }, [preferences.language, showToast]);

  const resetNotificationState = useCallback(() => {
    setNotifications([]);
    setUnreadCount(0);
    seenIdsRef.current.clear();
    initializedRef.current = false;
  }, []);

  useEffect(() => {
    void refreshNotifications();
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void refreshNotifications();
      }
    }, (preferences.notification_poll_seconds || 15) * 1000);

    return () => {
      clearInterval(intervalId);
    };
  }, [refreshNotifications]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((timer) => clearTimeout(timer));
      timersRef.current.clear();
    };
  }, []);

  const value = useMemo<NotificationContextValue>(
    () => ({
      toasts,
      notifications,
      unreadCount,
      isLoadingNotifications,
      dismissToast,
      showToast,
      notify,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      resetNotificationState,
    }),
    [
      toasts,
      notifications,
      unreadCount,
      isLoadingNotifications,
      dismissToast,
      showToast,
      notify,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      resetNotificationState,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
};

export function useNotify(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotify must be used within a NotificationProvider');
  }
  return ctx;
}
