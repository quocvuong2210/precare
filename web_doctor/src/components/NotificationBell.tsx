import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCheck,
  Info,
  Loader2,
} from 'lucide-react';
import { useNotify } from '../context/NotificationContext';
import { useSettings } from '../context/SettingsContext';
import {
  localizeNotificationText,
  NotificationTargetTab,
  resolveNotificationTarget,
} from '../lib/notificationNavigation';
import { NotificationType } from '../types/notification.types';

interface NotificationBellProps {
  onNavigate?: (tab: NotificationTargetTab, patientId: string | null) => void;
}

function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Vừa xong';
  if (diffMins < 60) return `${diffMins} phút trước`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ngày trước`;
}

function getTypeBadge(type: NotificationType): React.ReactNode {
  switch (type) {
    case 'new_analysis':
      return (
        <span className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
          <Activity className="w-4 h-4" />
        </span>
      );
    case 'checkup_reminder':
      return (
        <span className="w-8 h-8 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
          <CalendarClock className="w-4 h-4" />
        </span>
      );
    default:
      return (
        <span className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
          <Info className="w-4 h-4" />
        </span>
      );
  }
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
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

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleToggle = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      void refreshNotifications();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label={isEn ? 'Notifications' : 'Thông báo'}
        aria-expanded={isOpen}
        className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 relative transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center absolute -top-1 -right-1 shadow-sm ring-2 ring-rose-300 animate-pulse">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-[420px] rounded-2xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden animate-dropdown-enter">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50/70">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-800">
                {isEn ? 'Notifications' : 'Thông báo'}
              </h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-700">
                  {unreadCount} {isEn ? 'new' : 'mới'}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void markAllAsRead()}
              disabled={unreadCount === 0}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 disabled:text-slate-400 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              {isEn ? 'Mark all read' : 'Đọc tất cả'}
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {isLoadingNotifications && notifications.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-slate-400 gap-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-xs">
                  {isEn ? 'Loading notifications...' : 'Đang tải thông báo...'}
                </span>
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-10 px-4 text-center text-slate-500 text-xs">
                {isEn
                  ? 'No notifications from the system yet.'
                  : 'Chưa có thông báo nào từ hệ thống.'}
              </div>
            ) : (
              notifications.map((item) => {
                const target = resolveNotificationTarget(item);
                return (
                  <div
                    key={item.id}
                    className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                      item.is_read
                        ? 'bg-white hover:bg-slate-50'
                        : 'bg-teal-50/40 hover:bg-teal-50/70'
                    }`}
                  >
                    {getTypeBadge(item.type)}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-xs leading-snug break-words ${
                            item.is_read
                              ? 'font-semibold text-slate-700'
                              : 'font-bold text-slate-900'
                          }`}
                        >
                          {localizeNotificationText(item.title, isEn, item.type, 'title')}
                        </p>
                        {!item.is_read && (
                          <span className="w-2 h-2 rounded-full bg-teal-600 shrink-0 mt-1" />
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">
                        {localizeNotificationText(item.content, isEn, item.type, 'content')}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">
                          {formatRelativeTime(item.created_at)}
                        </span>
                        <div className="flex items-center gap-2">
                          {!item.is_read && (
                            <button
                              type="button"
                              onClick={() => void markAsRead(item.id)}
                              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              {isEn ? 'Mark read' : 'Đã đọc'}
                            </button>
                          )}
                          {onNavigate && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!item.is_read) {
                                  void markAsRead(item.id);
                                }
                                setIsOpen(false);
                                onNavigate(target.tab, target.patientId);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2 py-0.5 text-[11px] font-semibold text-teal-800 transition-colors cursor-pointer"
                            >
                              {isEn ? target.actionLabelEn : target.actionLabelVi}
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {onNavigate && (
            <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-center">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onNavigate('notifications', null);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#275248] hover:text-[#1f423a] cursor-pointer"
              >
                {isEn ? 'View all notifications' : 'Xem tất cả thông báo'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
