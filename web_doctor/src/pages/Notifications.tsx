import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  Info,
  RefreshCw,
} from 'lucide-react';
import { useNotify } from '../context/NotificationContext';
import { useSettings } from '../context/SettingsContext';
import {
  localizeNotificationText,
  NotificationTargetTab,
  resolveNotificationTarget,
} from '../lib/notificationNavigation';
import { NotificationType } from '../types/notification.types';

interface NotificationsPageProps {
  onNavigate: (tab: NotificationTargetTab, patientId: string | null) => void;
}

type FilterKey = 'all' | 'unread' | NotificationType;

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  onNavigate,
}) => {
  const {
    notifications,
    unreadCount,
    isLoadingNotifications,
    refreshNotifications,
    markAsRead,
    markAllAsRead,
  } = useNotify();
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';

  const [filter, setFilter] = useState<FilterKey>('all');

  const filtered = useMemo(() => {
    switch (filter) {
      case 'unread':
        return notifications.filter((n) => !n.is_read);
      case 'new_analysis':
      case 'checkup_reminder':
      case 'system':
        return notifications.filter((n) => n.type === filter);
      default:
        return notifications;
    }
  }, [notifications, filter]);

  const filterOptions: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: isEn ? `All (${notifications.length})` : `Tất cả (${notifications.length})` },
    { key: 'unread', label: isEn ? `Unread (${unreadCount})` : `Chưa đọc (${unreadCount})` },
    { key: 'new_analysis', label: isEn ? 'L5 Clinical Alerts' : 'Cảnh báo L5' },
    { key: 'checkup_reminder', label: isEn ? 'Checkups' : 'Khám thai' },
    { key: 'system', label: isEn ? 'System' : 'Hệ thống' },
  ];

  const getIcon = (type: NotificationType) => {
    if (type === 'new_analysis') {
      return (
        <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
          <Activity className="w-5 h-5" />
        </div>
      );
    }
    if (type === 'checkup_reminder') {
      return (
        <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
          <CalendarClock className="w-5 h-5" />
        </div>
      );
    }
    return (
      <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
        <Info className="w-5 h-5" />
      </div>
    );
  };

  return (
    <div className="space-y-5 w-full">
      {/* Toolbar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setFilter(opt.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                filter === opt.key
                  ? 'bg-[#275248] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshNotifications()}
            disabled={isLoadingNotifications}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoadingNotifications ? 'animate-spin' : ''}`}
            />
            {isEn ? 'Refresh' : 'Làm mới'}
          </button>
          <button
            type="button"
            onClick={() => void markAllAsRead()}
            disabled={unreadCount === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 border border-teal-200 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            {isEn ? 'Mark all read' : 'Đọc tất cả'}
          </button>
        </div>
      </div>

      {/* Notification Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-14 text-center space-y-2">
          <Bell className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">
            {isEn ? 'No notifications in this view' : 'Không có thông báo nào trong mục này'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const target = resolveNotificationTarget(item);
            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 transition-all ${
                  item.is_read
                    ? 'border-slate-200/80 bg-white'
                    : 'border-teal-200 bg-teal-50/30 shadow-xs'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  {getIcon(item.type)}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3
                        className={`text-sm leading-snug break-words ${
                          item.is_read
                            ? 'font-semibold text-slate-800'
                            : 'font-bold text-slate-900'
                        }`}
                      >
                        {localizeNotificationText(item.title, isEn, item.type, 'title')}
                      </h3>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {new Date(item.created_at).toLocaleString(
                          isEn ? 'en-US' : 'vi-VN'
                        )}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed whitespace-pre-line break-words">
                      {localizeNotificationText(item.content, isEn, item.type, 'content')}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!item.is_read) {
                            void markAsRead(item.id);
                          }
                          onNavigate(target.tab, target.patientId);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#275248] hover:bg-[#1f423a] px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                      >
                        {isEn ? target.actionLabelEn : target.actionLabelVi}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      {!item.is_read && (
                        <button
                          type="button"
                          onClick={() => void markAsRead(item.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {isEn ? 'Mark read' : 'Đánh dấu đã đọc'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
