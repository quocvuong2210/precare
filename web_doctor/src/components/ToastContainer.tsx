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
    icon: React.ReactNode;
    titleColor: string;
  }
> = {
  success: {
    container: 'bg-white border-emerald-200 shadow-emerald-900/10',
    icon: <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />,
    titleColor: 'text-emerald-900',
  },
  error: {
    container: 'bg-white border-rose-200 shadow-rose-900/10',
    icon: <XCircle className="w-5 h-5 text-rose-600 shrink-0" />,
    titleColor: 'text-rose-900',
  },
  warning: {
    container: 'bg-white border-amber-200 shadow-amber-900/10',
    icon: <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />,
    titleColor: 'text-amber-900',
  },
  info: {
    container: 'bg-white border-teal-200 shadow-teal-900/10',
    icon: <Info className="w-5 h-5 text-teal-600 shrink-0" />,
    titleColor: 'text-teal-900',
  },
};

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useNotify();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Thông báo hệ thống"
      className="fixed top-5 right-5 z-[100] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0"
    >
      {toasts.map((toast) => {
        const style = VARIANT_STYLES[toast.variant];
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-lg transition-all animate-in fade-in slide-in-from-top-2 duration-200 ${style.container}`}
          >
            <div className="mt-0.5">{style.icon}</div>
            <div className="flex-1 min-w-0">
              <p className={`text-sm font-semibold leading-snug ${style.titleColor}`}>
                {toast.title}
              </p>
              {toast.message && (
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed break-words">
                  {toast.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Đóng thông báo"
              className="text-slate-400 hover:text-slate-600 rounded-md p-0.5 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
