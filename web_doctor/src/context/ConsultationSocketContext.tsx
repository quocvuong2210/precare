import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { MessageSquare, ArrowRight, X, AlertCircle } from 'lucide-react';
import {
  buildConsultationWsUrl,
  consultationApi,
} from '../services/consultation.service';
import type {
  ConsultationMessageResponse,
  WsClientEvent,
  WsSendMessagePayload,
  WsServerEvent,
} from '../types/consultation.types';
import { useSettings } from './SettingsContext';

type WsEventListener = (event: WsServerEvent) => void;

interface ConsultationToast {
  id: string;
  threadId: string;
  message?: ConsultationMessageResponse;
  variant: 'message' | 'queue';
}

interface ConsultationSocketContextValue {
  isConnected: boolean;
  unreadTotal: number;
  queueCount: number;
  lastEvent: WsServerEvent | null;
  subscribeEvents: (listener: WsEventListener) => () => void;
  sendWsMessage: (payload: WsSendMessagePayload) => boolean;
  sendMarkRead: (threadId: string) => void;
  sendTyping: (threadId: string, isTyping: boolean) => void;
  refreshCounts: () => Promise<void>;
}

const ConsultationSocketContext = createContext<
  ConsultationSocketContextValue | undefined
>(undefined);

const HEARTBEAT_INTERVAL_MS = 25_000;
const BASE_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;
const TOAST_DURATION_MS = 6_000;
const MAX_TOASTS = 3;
const TOAST_DEDUP_WINDOW_MS = 2_000;

interface StoredAuthUser {
  id?: string;
  role?: string;
}

function getDoctorAuthState(): { authenticated: boolean; token: string | null } {
  if (typeof window === 'undefined') {
    return { authenticated: false, token: null };
  }
  const token = localStorage.getItem('precare_token');
  if (!token || token.startsWith('mock')) {
    return { authenticated: false, token: null };
  }
  try {
    const rawUser = localStorage.getItem('precare_user');
    if (!rawUser) {
      return { authenticated: false, token: null };
    }
    const parsed = JSON.parse(rawUser) as StoredAuthUser;
    if (parsed.role !== 'doctor') {
      return { authenticated: false, token: null };
    }
    return { authenticated: true, token };
  } catch {
    return { authenticated: false, token: null };
  }
}

export const ConsultationSocketProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const [authVersion, setAuthVersion] = useState<number>(0);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [unreadTotal, setUnreadTotal] = useState<number>(0);
  const [queueCount, setQueueCount] = useState<number>(0);
  const [lastEvent, setLastEvent] = useState<WsServerEvent | null>(null);
  const [toasts, setToasts] = useState<ConsultationToast[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const intentionalCloseRef = useRef<boolean>(false);
  const listenersRef = useRef<Set<WsEventListener>>(new Set());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const recentToastThreadsRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ConsultationToast, 'id'>) => {
      const now = Date.now();
      const lastShown = recentToastThreadsRef.current.get(toast.threadId);
      if (lastShown && now - lastShown < TOAST_DEDUP_WINDOW_MS) {
        return;
      }
      recentToastThreadsRef.current.set(toast.threadId, now);

      const id = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev, { ...toast, id }].slice(-MAX_TOASTS));

      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, TOAST_DURATION_MS);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  const navigateToThread = useCallback(
    (threadId: string, toastId: string) => {
      dismissToast(toastId);
      if (typeof window === 'undefined') return;
      const targetUrl = `/consultations?thread=${encodeURIComponent(threadId)}`;
      window.history.pushState(null, '', targetUrl);
      window.dispatchEvent(new PopStateEvent('popstate'));
    },
    [dismissToast]
  );

  const refreshCounts = useCallback(async () => {
    const { authenticated } = getDoctorAuthState();
    if (!authenticated) {
      setUnreadTotal(0);
      setQueueCount(0);
      return;
    }
    try {
      const data = await consultationApi.getThreads({ scope: 'all', limit: 1 });
      setUnreadTotal(data.unread_total);
      setQueueCount(data.queue_count);
    } catch {
      // Keep current counts on transient network error
    }
  }, []);

  const scheduleRefreshCounts = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshCounts();
    }, 300);
  }, [refreshCounts]);

  const sendRawEvent = useCallback((event: WsClientEvent): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      ws.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }, []);

  const sendWsMessage = useCallback(
    (payload: WsSendMessagePayload): boolean => {
      return sendRawEvent({ event: 'send_message', payload });
    },
    [sendRawEvent]
  );

  const sendMarkRead = useCallback(
    (threadId: string) => {
      sendRawEvent({ event: 'mark_read', payload: { thread_id: threadId } });
    },
    [sendRawEvent]
  );

  const sendTyping = useCallback(
    (threadId: string, isTyping: boolean) => {
      sendRawEvent({
        event: 'typing',
        payload: { thread_id: threadId, is_typing: isTyping },
      });
    },
    [sendRawEvent]
  );

  const subscribeEvents = useCallback((listener: WsEventListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  // Listen for auth state changes across tabs or within the app
  useEffect(() => {
    const handleAuthChange = () => {
      setAuthVersion((v) => v + 1);
    };
    window.addEventListener('precare:user-updated', handleAuthChange);
    window.addEventListener('precare:auth-changed', handleAuthChange);
    window.addEventListener('storage', handleAuthChange);
    return () => {
      window.removeEventListener('precare:user-updated', handleAuthChange);
      window.removeEventListener('precare:auth-changed', handleAuthChange);
      window.removeEventListener('storage', handleAuthChange);
    };
  }, []);

  // Manage WebSocket lifecycle & initial count fetch
  useEffect(() => {
    const clearTimers = () => {
      if (heartbeatTimerRef.current) {
        clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };

    const { authenticated, token } = getDoctorAuthState();
    if (!authenticated || !token) {
      intentionalCloseRef.current = true;
      clearTimers();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setIsConnected(false);
      setUnreadTotal(0);
      setQueueCount(0);
      return;
    }

    intentionalCloseRef.current = false;
    reconnectAttemptRef.current = 0;
    void refreshCounts();

    const connect = () => {
      if (intentionalCloseRef.current) return;
      const currentAuth = getDoctorAuthState();
      if (!currentAuth.authenticated || !currentAuth.token) return;

      const wsUrl = buildConsultationWsUrl(currentAuth.token);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        reconnectAttemptRef.current = 0;
        setIsConnected(true);

        if (heartbeatTimerRef.current) {
          clearInterval(heartbeatTimerRef.current);
        }
        heartbeatTimerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                event: 'ping',
                payload: { timestamp: new Date().toISOString() },
              })
            );
          }
        }, HEARTBEAT_INTERVAL_MS);
      };

      ws.onmessage = (msgEvent: MessageEvent<string>) => {
        let parsed: WsServerEvent;
        try {
          parsed = JSON.parse(msgEvent.data) as WsServerEvent;
        } catch {
          return;
        }

        setLastEvent(parsed);
        listenersRef.current.forEach((listener) => {
          try {
            listener(parsed);
          } catch {
            // Isolate subscriber errors
          }
        });

        switch (parsed.event) {
          case 'new_message': {
            const { message, thread_id } = parsed.payload;
            if (message.sender_role === 'patient') {
              setUnreadTotal((prev) => prev + 1);
              scheduleRefreshCounts();

              pushToast({
                threadId: thread_id,
                message,
                variant: 'message',
              });
            }
            break;
          }
          case 'queue_alert': {
            const { thread } = parsed.payload;
            scheduleRefreshCounts();
            pushToast({
              threadId: thread.id,
              variant: 'queue',
            });
            break;
          }
          case 'thread_claimed': {
            setQueueCount((prev) => Math.max(0, prev - 1));
            scheduleRefreshCounts();
            break;
          }
          case 'messages_read': {
            if (parsed.payload.reader_role === 'doctor') {
              setUnreadTotal((prev) =>
                Math.max(0, prev - parsed.payload.marked_count)
              );
              scheduleRefreshCounts();
            }
            break;
          }
          case 'notification': {
            scheduleRefreshCounts();
            pushToast({
              threadId: parsed.payload.thread_id,
              variant: 'message',
            });
            break;
          }
          default:
            break;
        }
      };

      ws.onclose = (closeEvent: CloseEvent) => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setIsConnected(false);
        if (heartbeatTimerRef.current) {
          clearInterval(heartbeatTimerRef.current);
          heartbeatTimerRef.current = null;
        }

        // Do not reconnect on intentional close or auth/permission rejection
        if (
          intentionalCloseRef.current ||
          closeEvent.code === 4001 ||
          closeEvent.code === 4003
        ) {
          return;
        }

        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current += 1;
        const delay =
          Math.min(
            BASE_RECONNECT_DELAY_MS * Math.pow(2, attempt),
            MAX_RECONNECT_DELAY_MS
          ) + Math.floor(Math.random() * 500);

        reconnectTimerRef.current = setTimeout(() => {
          reconnectTimerRef.current = null;
          connect();
        }, delay);
      };

      ws.onerror = () => {
        // Browser will trigger onclose after onerror
      };
    };

    connect();

    return () => {
      intentionalCloseRef.current = true;
      clearTimers();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setIsConnected(false);
    };
  }, [authVersion, pushToast, refreshCounts, scheduleRefreshCounts]);

  // Cleanup toast timers on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const contextValue = useMemo<ConsultationSocketContextValue>(
    () => ({
      isConnected,
      unreadTotal,
      queueCount,
      lastEvent,
      subscribeEvents,
      sendWsMessage,
      sendMarkRead,
      sendTyping,
      refreshCounts,
    }),
    [
      isConnected,
      unreadTotal,
      queueCount,
      lastEvent,
      subscribeEvents,
      sendWsMessage,
      sendMarkRead,
      sendTyping,
      refreshCounts,
    ]
  );

  return (
    <ConsultationSocketContext.Provider value={contextValue}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-label={isEn ? 'Consultation notifications' : 'Thông báo tư vấn trực tuyến'}
          className="fixed bottom-5 right-5 z-[100] flex flex-col gap-3 w-full max-w-sm pointer-events-none px-4 sm:px-0"
        >
          {toasts.map((toast) => {
            const isQueue = toast.variant === 'queue';
            const sender = toast.message?.sender_name;
            const title = isQueue
              ? (isEn ? 'Shared consultation queue' : 'Hàng đợi tư vấn')
              : sender
                ? (isEn ? `New message from ${sender}` : `Tin nhắn mới từ ${sender}`)
                : (isEn ? 'New consultation message' : 'Tin nhắn tư vấn mới');
            const body = isQueue
              ? (isEn ? 'A consultation is waiting in the shared queue.' : 'Có ca tư vấn mới trong hàng đợi chung.')
              : toast.message?.message_type === 'image'
                ? (isEn ? 'Sent an image' : 'Đã gửi một hình ảnh')
                : toast.message?.message_type === 'biometric_snapshot'
                  ? (isEn ? 'Sent ultrasound measurements' : 'Đã gửi chỉ số siêu âm mới')
                  : toast.message?.content || (isEn ? 'A patient sent you a message.' : 'Thai phụ vừa gửi tin nhắn.');
            return (
              <div
                key={toast.id}
                role="status"
                className={`pointer-events-auto rounded-2xl border bg-white p-4 shadow-xl transition-all duration-300 ${
                  isQueue
                    ? 'border-amber-200 border-l-4 border-l-amber-500 ring-4 ring-amber-500/10'
                    : 'border-teal-200 border-l-4 border-l-[#4D7D74] ring-4 ring-teal-500/10'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isQueue
                        ? 'bg-amber-100 text-amber-600'
                        : 'bg-teal-50 text-[#4D7D74]'
                    }`}
                  >
                    {isQueue ? (
                      <AlertCircle className="w-5 h-5" />
                    ) : (
                      <MessageSquare className="w-5 h-5" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-800 leading-snug truncate">
                      {title}
                    </p>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2 break-words">
                      {body}
                    </p>
                    <button
                      type="button"
                      onClick={() => navigateToThread(toast.threadId, toast.id)}
                      className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#4D7D74] hover:text-[#3a6159] cursor-pointer"
                    >
                      <span>{isEn ? 'View now' : 'Xem ngay'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissToast(toast.id)}
                    aria-label={isEn ? 'Dismiss consultation notification' : 'Đóng thông báo tư vấn'}
                    className="text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg p-1 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ConsultationSocketContext.Provider>
  );
};

export function useConsultationSocket(): ConsultationSocketContextValue {
  const ctx = useContext(ConsultationSocketContext);
  if (!ctx) {
    throw new Error(
      'useConsultationSocket must be used within a ConsultationSocketProvider'
    );
  }
  return ctx;
}
