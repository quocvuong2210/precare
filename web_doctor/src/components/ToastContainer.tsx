import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from 'lucide-react';
import { useNotify } from '../context/NotificationContext';
import { ToastVariant } from '../types/notification.types';

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    container: string;
    iconBg: string;
    icon: React.ReactNode;
    titleColor: string;
    barColor: string;
  }
> = {
  success: {
    container:
      'bg-white border-emerald-200 border-l-4 border-l-emerald-500 ring-4 ring-emerald-500/10 shadow-xl shadow-emerald-950/10',
    iconBg: 'bg-emerald-100',
    icon: <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />,
    titleColor: 'text-emerald-950',
    barColor: 'bg-emerald-500',
  },
  error: {
    container:
      'bg-white border-rose-200 border-l-4 border-l-rose-500 ring-4 ring-rose-500/15 shadow-xl shadow-rose-950/15',
    iconBg: 'bg-rose-100 animate-pulse',
    icon: <XCircle className="w-5 h-5 text-rose-600 shrink-0" />,
    titleColor: 'text-rose-950',
    barColor: 'bg-rose-500',
  },
  warning: {
    container:
      'bg-white border-amber-200 border-l-4 border-l-amber-500 ring-4 ring-amber-500/15 shadow-xl shadow-amber-950/10',
    iconBg: 'bg-amber-100 animate-pulse',
    icon: <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />,
    titleColor: 'text-amber-950',
    barColor: 'bg-amber-500',
  },
  info: {
    container:
      'bg-white border-teal-200 border-l-4 border-l-teal-600 ring-4 ring-teal-500/10 shadow-xl shadow-teal-950/10',
    iconBg: 'bg-teal-100',
    icon: <Info className="w-5 h-5 text-teal-700 shrink-0" />,
    titleColor: 'text-teal-950',
    barColor: 'bg-teal-600',
  },
};

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useNotify();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Thông báo hệ thống"
      className="fixed top-5 right-5 z-[100] flex flex-col gap-3 w-full max-w-md pointer-events-none px-4 sm:px-0"
    >
      {toasts.map((toast) => {
        const style = VARIANT_STYLES[toast.variant];
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto relative overflow-hidden rounded-2xl border p-4 animate-toast-pop transition-all duration-300 ${style.container}`}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${style.iconBg}`}
              >
                {style.icon}
              </div>
              <div className="flex-1 min-w-0 pt-0.5">
                <p className={`text-sm font-bold leading-snug ${style.titleColor}`}>
                  {toast.title}
                </p>
                {toast.message && (
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">
                    {toast.message}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Đóng thông báo"
                className="text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg p-1 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-100">
              <div
                className={`h-full ${style.barColor}`}
                style={{
                  animation: `toastProgress ${toast.durationMs}ms linear forwards`,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
