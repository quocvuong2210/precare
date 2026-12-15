import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCheck,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Search,
  Send,
  UserCheck,
  Wifi,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BiometricSnapshotCard,
  formatGaDays,
} from '../components/BiometricSnapshotCard';
import { ConsultationHandoffHistory } from '../components/ConsultationHandoffHistory';
import { useConsultationSocket } from '../context/ConsultationSocketContext';
import { useNotify } from '../context/NotificationContext';
import { useSettings } from '../context/SettingsContext';
import { consultationApi } from '../services/consultation.service';
import type {
  ConsultationMessageResponse,
  ConsultationPriority,
  ConsultationThreadResponse,
  ConsultationThreadScope,
  ConsultationThreadStatus,
  WsServerEvent,
} from '../types/consultation.types';

interface StoredDoctorUser {
  id?: string;
  full_name?: string;
  role?: string;
}

function getCurrentDoctor(): StoredDoctorUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('precare_user');
    return raw ? (JSON.parse(raw) as StoredDoctorUser) : null;
  } catch {
    return null;
  }
}

function getThreadIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('thread');
}

function createClientMsgId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatShortTime(isoDate: string, locale: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '';
  const now = new Date();
  const isToday =
    parsed.getDate() === now.getDate() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getFullYear() === now.getFullYear();

  if (isToday) {
    return parsed.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return parsed.toLocaleDateString(locale, {
    day: '2-digit',
    month: '2-digit',
  });
}

function formatMessageTime(isoDate: string, locale: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function localizeMessagePreview(preview: string | null, isEn: boolean): string | null {
  if (isEn && preview === '[Hình ảnh]') return '[Image]';
  if (isEn && preview === '[Chỉ số siêu âm]') return '[Ultrasound measurements]';
  return preview;
}

function sortMessagesAsc(
  items: ConsultationMessageResponse[]
): ConsultationMessageResponse[] {
  return [...items].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

function getStatusBadge(status: ConsultationThreadStatus, isEn: boolean): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'waiting':
      return {
        label: (isEn ? "Waiting" : "Chờ tiếp nhận"),
        className: 'bg-amber-50 text-amber-700 border-amber-200',
      };
    case 'active':
      return {
        label: (isEn ? "In consultation" : "Đang tư vấn"),
        className: 'bg-teal-50 text-teal-700 border-teal-200',
      };
    case 'closed':
      return {
        label: (isEn ? "Closed" : "Đã đóng"),
        className: 'bg-slate-100 text-slate-600 border-slate-200',
      };
  }
}

function PriorityBadge({ priority, isEn }: { priority: ConsultationPriority; isEn: boolean }) {
  if (!priority) return null;
  const high = priority === 2;
  const colors = high ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-amber-50 text-amber-800 border-amber-200';
  return (
    <span className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${colors}`}>
      {high ? (isEn ? "High priority" : "Ưu tiên cao") : (isEn ? "Priority" : "Ưu tiên")}
    </span>
  );
}

export const Consultations: React.FC = () => {
  const {
    isConnected,
    queueCount,
    subscribeEvents,
    sendWsMessage,
    sendMarkRead,
    sendTyping,
    refreshCounts,
  } = useConsultationSocket();
  const { notify } = useNotify();
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const locale = isEn ? 'en-US' : 'vi-VN';

  const currentDoctor = useMemo(() => getCurrentDoctor(), []);
  const currentDoctorId = currentDoctor?.id ?? null;

  const [activeScope, setActiveScope] =
    useState<ConsultationThreadScope>('mine');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  const [threads, setThreads] = useState<ConsultationThreadResponse[]>([]);
  const [mineCount, setMineCount] = useState<number>(0);
  const [liveQueueCount, setLiveQueueCount] = useState<number>(queueCount);
  const [isLoadingThreads, setIsLoadingThreads] = useState<boolean>(true);

  const [selectedThread, setSelectedThread] =
    useState<ConsultationThreadResponse | null>(null);
  const [messages, setMessages] = useState<ConsultationMessageResponse[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState<boolean>(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState<boolean>(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState<boolean>(false);

  const [draftText, setDraftText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [isUploadingImage, setIsUploadingImage] = useState<boolean>(false);
  const [isActionLoading, setIsActionLoading] = useState<boolean>(false);
  const [typingByThread, setTypingByThread] = useState<Record<string, boolean>>(
    {}
  );

  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);

  useEffect(() => {
    setZoomedImageUrl(null);
  }, [selectedThread?.id, selectedThread?.status, selectedThread?.assigned_doctor_id]);

  const selectedThreadIdRef = useRef<string | null>(null);
  selectedThreadIdRef.current = selectedThread?.id ?? null;

  const activeScopeRef = useRef<ConsultationThreadScope>(activeScope);
  activeScopeRef.current = activeScope;

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const remoteTypingTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const pendingClientIdsRef = useRef<Set<string>>(new Set());
  const shouldScrollToBottomRef = useRef<boolean>(true);
  const loadThreadsSeqRef = useRef<number>(0);
  const threadsRef = useRef<ConsultationThreadResponse[]>(threads);
  threadsRef.current = threads;

  useEffect(() => {
    setLiveQueueCount(queueCount);
  }, [queueCount]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadThreads = useCallback(
    async (scope: ConsultationThreadScope, search: string) => {
      const seq = ++loadThreadsSeqRef.current;
      setIsLoadingThreads(true);
      try {
        const res = await consultationApi.getThreads({
          scope,
          search: scope === 'mine' ? search || undefined : undefined,
          limit: 50,
          offset: 0,
        });
        if (seq !== loadThreadsSeqRef.current) return;
        setThreads(res.items);
        setLiveQueueCount(res.queue_count);
        if (scope === 'mine' && !search) {
          setMineCount(res.total);
        }
      } catch {
        if (seq !== loadThreadsSeqRef.current) return;
        notify.error((isEn ? "Unable to load consultations." : "Không thể tải danh sách tư vấn."));
      } finally {
        if (seq === loadThreadsSeqRef.current) {
          setIsLoadingThreads(false);
        }
      }
    },
    [isEn, notify]
  );

  // Initial load of mine count when starting on queue or vice versa
  useEffect(() => {
    void loadThreads(activeScope, debouncedSearch);
  }, [activeScope, debouncedSearch, loadThreads]);

  const markThreadAsRead = useCallback(
    async (thread: ConsultationThreadResponse) => {
      if (thread.doctor_unread_count <= 0) return;
      sendMarkRead(thread.id);
      setThreads((prev) =>
        prev.map((t) =>
          t.id === thread.id ? { ...t, doctor_unread_count: 0 } : t
        )
      );
      setSelectedThread((prev) =>
        prev && prev.id === thread.id
          ? { ...prev, doctor_unread_count: 0 }
          : prev
      );
      try {
        await consultationApi.markRead(thread.id);
        void refreshCounts();
      } catch {
        // Non-fatal; WS mark_read already sent
      }
    },
    [refreshCounts, sendMarkRead]
  );

  const selectThread = useCallback(
    (thread: ConsultationThreadResponse) => {
      if (selectedThreadIdRef.current !== thread.id) {
        setDraftText('');
      }
      shouldScrollToBottomRef.current = true;
      setSelectedThread(thread);
      if (typeof window !== 'undefined') {
        const targetSearch = `?thread=${encodeURIComponent(thread.id)}`;
        if (window.location.search !== targetSearch) {
          window.history.replaceState(
            null,
            '',
            `/consultations${targetSearch}`
          );
        }
      }
      void markThreadAsRead(thread);
    },
    [markThreadAsRead]
  );

  // Deep-link support for ?thread=<id> (mount & popstate only)
  const syncFromQueryParam = useCallback(async () => {
    const targetId = getThreadIdFromUrl();
    if (!targetId) return;

    const existing = threadsRef.current.find((t) => t.id === targetId);
    if (existing) {
      selectThread(existing);
      return;
    }

    try {
      const allRes = await consultationApi.getThreads({
        scope: 'all',
        limit: 50,
        offset: 0,
      });
      const found = allRes.items.find((t) => t.id === targetId);
      if (found) {
        const targetScope: ConsultationThreadScope =
          found.status === 'waiting' ? 'queue' : 'mine';
        if (activeScopeRef.current !== targetScope) {
          setActiveScope(targetScope);
        }
        selectThread(found);
      }
    } catch {
      // Ignore if thread cannot be fetched
    }
  }, [selectThread]);

  useEffect(() => {
    void syncFromQueryParam();
  }, [syncFromQueryParam]);

  useEffect(() => {
    const handlePopState = () => {
      void syncFromQueryParam();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [syncFromQueryParam]);

  // Clear typing stop timer on thread switch or unmount
  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current) {
        clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
    };
  }, [selectedThread?.id]);

  // Wait for claim before fetching any private conversation content.
  useEffect(() => {
    const threadId = selectedThread?.id;
    const canRead = selectedThread?.assigned_doctor_id === currentDoctorId && selectedThread?.status !== 'waiting';
    if (!threadId || !canRead) {
      setMessages([]);
      setHasMoreMessages(false);
      setIsLoadingMessages(false);
      return;
    }

    let cancelled = false;
    setIsLoadingMessages(true);
    shouldScrollToBottomRef.current = true;

    consultationApi
      .getMessages(threadId, { limit: 50, offset: 0 })
      .then((res) => {
        if (cancelled) return;
        setMessages(sortMessagesAsc(res.items));
        setHasMoreMessages(res.has_more);
      })
      .catch(() => {
        if (!cancelled) {
          notify.error((isEn ? "Unable to load message history." : "Không thể tải lịch sử tin nhắn."));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingMessages(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedThread?.id, selectedThread?.assigned_doctor_id, selectedThread?.status, currentDoctorId, isEn, notify]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (!shouldScrollToBottomRef.current) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, selectedThread?.id]);

  // Close image lightbox on Escape
  useEffect(() => {
    if (!zoomedImageUrl) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setZoomedImageUrl(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [zoomedImageUrl]);

  // Subscribe to realtime WebSocket events
  useEffect(() => {
    const unsubscribe = subscribeEvents((event: WsServerEvent) => {
      switch (event.event) {
        case 'message_ack': {
          const { client_msg_id, message_id, thread_id, created_at } =
            event.payload;
          if (selectedThreadIdRef.current === thread_id) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === client_msg_id
                  ? { ...m, id: message_id, created_at }
                  : m
              )
            );
          }
          pendingClientIdsRef.current.delete(client_msg_id);
          break;
        }

        case 'new_message': {
          const { message, thread_id, doctor_unread_count, priority } = event.payload;
          const isCurrentThread = selectedThreadIdRef.current === thread_id;
          setSelectedThread((current) =>
            current?.id === thread_id && priority > (current.priority ?? 0)
              ? { ...current, priority }
              : current
          );

          if (isCurrentThread) {
            shouldScrollToBottomRef.current = true;
            setMessages((prev) => {
              if (prev.some((m) => m.id === message.id)) {
                return prev.map((m) => (m.id === message.id ? message : m));
              }
              return sortMessagesAsc([...prev, message]);
            });

            if (message.sender_role === 'patient') {
              sendMarkRead(thread_id);
              void consultationApi.markRead(thread_id).catch(() => undefined);
            }
          }

          const previewText =
            message.message_type === 'image'
              ? '[Hình ảnh]'
              : message.message_type === 'biometric_snapshot'
                ? '[Chỉ số siêu âm]'
                : message.content || '';

          setThreads((prev) => {
            const exists = prev.some((t) => t.id === thread_id);
            if (!exists) return prev;
            const updated = prev.map((t) =>
              t.id === thread_id
                ? {
                    ...t,
                    last_message_at: message.created_at,
                    last_message_preview: previewText,
                    priority: priority > (t.priority ?? 0) ? priority : t.priority,
                    doctor_unread_count: isCurrentThread
                      ? 0
                      : doctor_unread_count,
                  }
                : t
            );
            return updated.sort(
              (a, b) =>
                new Date(b.last_message_at).getTime() -
                new Date(a.last_message_at).getTime()
            );
          });
          break;
        }

        case 'queue_alert': {
          const { thread } = event.payload;
          setSelectedThread((current) =>
            current?.id === thread.id && thread.priority > (current.priority ?? 0)
              ? { ...current, priority: thread.priority }
              : current
          );
          setLiveQueueCount((prev) => prev + 1);
          if (activeScopeRef.current === 'queue') {
            setThreads((prev) => {
              const filtered = prev.filter((t) => t.id !== thread.id);
              return [thread, ...filtered];
            });
          }
          break;
        }

        case 'thread_claimed': {
          const { thread_id } = event.payload;
          if (activeScopeRef.current === 'queue') {
            setThreads((prev) => prev.filter((thread) => thread.id !== thread_id));
          }

          setSelectedThread((prev) => prev?.id === thread_id && prev.status === 'waiting' ? null : prev);
          void refreshCounts();
          break;
        }

        case 'thread_handoff': {
          const { previous_thread_id } = event.payload;
          setThreads((previous) => previous.map((entry) =>
            entry.id === previous_thread_id ? { ...entry, status: 'closed' } : entry
          ));
          setSelectedThread((previous) => previous?.id === previous_thread_id
            ? { ...previous, status: 'closed' }
            : previous);
          if (selectedThreadIdRef.current === previous_thread_id) {
            setDraftText('');
            setTypingByThread((previous) => ({ ...previous, [previous_thread_id]: false }));
          }
          void refreshCounts();
          break;
        }

        case 'messages_read': {
          const { thread_id, reader_role, read_at } = event.payload;
          if (
            selectedThreadIdRef.current === thread_id &&
            reader_role === 'patient'
          ) {
            setMessages((prev) =>
              prev.map((m) =>
                m.sender_role === 'doctor' && !m.is_read
                  ? { ...m, is_read: true, read_at }
                  : m
              )
            );
          }
          break;
        }

        case 'typing': {
          const { thread_id, role, is_typing } = event.payload;
          if (role !== 'patient') break;

          const existingTimer = remoteTypingTimersRef.current.get(thread_id);
          if (existingTimer) {
            clearTimeout(existingTimer);
            remoteTypingTimersRef.current.delete(thread_id);
          }

          setTypingByThread((prev) => ({ ...prev, [thread_id]: is_typing }));

          if (is_typing) {
            const timeout = setTimeout(() => {
              remoteTypingTimersRef.current.delete(thread_id);
              setTypingByThread((prev) => ({ ...prev, [thread_id]: false }));
            }, 4000);
            remoteTypingTimersRef.current.set(thread_id, timeout);
          }
          break;
        }

        case 'error': {
          const { client_msg_id, message } = event.payload;
          if (client_msg_id && pendingClientIdsRef.current.has(client_msg_id)) {
            pendingClientIdsRef.current.delete(client_msg_id);
            setMessages((prev) => prev.filter((m) => m.id !== client_msg_id));
          }
          notify.error(isEn ? 'Unable to send the message.' : message || 'Gửi tin nhắn thất bại.');
          break;
        }

        default:
          break;
      }
    });

    return () => {
      unsubscribe();
      remoteTypingTimersRef.current.forEach((timer) => clearTimeout(timer));
      remoteTypingTimersRef.current.clear();
    };
  }, [isEn, notify, refreshCounts, sendMarkRead, subscribeEvents]);

  const handleLoadOlderMessages = async () => {
    if (!selectedThread || isLoadingOlder || messages.length === 0) return;
    const oldest = messages[0];
    setIsLoadingOlder(true);
    shouldScrollToBottomRef.current = false;
    try {
      const res = await consultationApi.getMessages(selectedThread.id, {
        limit: 50,
        before_id: oldest.id,
      });
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const older = res.items.filter((m) => !existingIds.has(m.id));
        return sortMessagesAsc([...older, ...prev]);
      });
      setHasMoreMessages(res.has_more);
    } catch {
      notify.error((isEn ? "Unable to load older messages." : "Không thể tải thêm tin nhắn cũ."));
    } finally {
      setIsLoadingOlder(false);
    }
  };

  const handleClaimThread = async () => {
    if (!selectedThread || isActionLoading) return;
    setIsActionLoading(true);
    try {
      const updated = await consultationApi.claimThread(selectedThread.id);
      setSelectedThread(updated);
      setActiveScope('mine');
      await loadThreads('mine', debouncedSearch);
      await refreshCounts();
      notify.success((isEn ? "Consultation accepted." : "Đã tiếp nhận ca tư vấn."));
    } catch {
      notify.error((isEn ? "Unable to accept this consultation." : "Không thể nhận ca tư vấn này."));
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReleaseThread = async () => {
    if (!selectedThread || isActionLoading) return;
    setIsActionLoading(true);
    try {
      const archived = await consultationApi.releaseThread(selectedThread.id);
      setSelectedThread(archived);
      setDraftText('');
      await loadThreads(activeScope, debouncedSearch);
      await refreshCounts();
      notify.info((isEn ? "Consultation returned to the shared queue." : "Đã trả ca tư vấn về hàng đợi chung."));
    } catch {
      notify.error((isEn ? "Unable to return the consultation to the queue." : "Không thể trả ca tư vấn về hàng đợi."));
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleCloseThread = async () => {
    if (!selectedThread || isActionLoading) return;
    setIsActionLoading(true);
    try {
      const updated = await consultationApi.closeThread(selectedThread.id);
      setSelectedThread(updated);
      await loadThreads(activeScope, debouncedSearch);
      await refreshCounts();
      notify.success((isEn ? "Consultation closed." : "Đã đóng ca tư vấn."));
    } catch {
      notify.error((isEn ? "Unable to close the consultation." : "Không thể đóng ca tư vấn."));
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDraftChange = (value: string) => {
    setDraftText(value);
    if (!selectedThread || selectedThread.status !== 'active') return;

    const now = Date.now();
    if (value.trim().length > 0 && now - lastTypingSentRef.current > 2000) {
      lastTypingSentRef.current = now;
      sendTyping(selectedThread.id, true);
    }

    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
    }
    typingStopTimerRef.current = setTimeout(() => {
      sendTyping(selectedThread.id, false);
    }, 2500);
  };

  const handleSendTextMessage = async () => {
    const trimmed = draftText.trim();
    if (!selectedThread || selectedThread.status !== 'active' || !trimmed) {
      return;
    }

    const threadId = selectedThread.id;
    const clientMsgId = createClientMsgId();
    const nowIso = new Date().toISOString();

    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    sendTyping(threadId, false);

    const optimistic: ConsultationMessageResponse = {
      id: clientMsgId,
      thread_id: threadId,
      sender_id: currentDoctorId ?? '',
      sender_role: 'doctor',
      sender_name: currentDoctor?.full_name ?? (isEn ? "Doctor" : "Bác sĩ"),
      message_type: 'text',
      content: trimmed,
      attachment_object_key: null,
      attachment_url: null,
      biometric_snapshot: null,
      is_read: false,
      read_at: null,
      created_at: nowIso,
    };

    pendingClientIdsRef.current.add(clientMsgId);
    shouldScrollToBottomRef.current = true;
    setMessages((prev) => [...prev, optimistic]);
    setDraftText('');

    const sentViaWs = sendWsMessage({
      client_msg_id: clientMsgId,
      thread_id: threadId,
      message_type: 'text',
      content: trimmed,
    });

    if (!sentViaWs) {
      setIsSending(true);
      try {
        const saved = await consultationApi.sendMessage(threadId, {
          message_type: 'text',
          content: trimmed,
        });
        pendingClientIdsRef.current.delete(clientMsgId);
        setMessages((prev) => {
          const withoutOptimistic = prev.filter((m) => m.id !== clientMsgId);
          if (withoutOptimistic.some((m) => m.id === saved.id)) {
            return withoutOptimistic;
          }
          return sortMessagesAsc([...withoutOptimistic, saved]);
        });
      } catch {
        pendingClientIdsRef.current.delete(clientMsgId);
        setMessages((prev) => prev.filter((m) => m.id !== clientMsgId));
        setDraftText(trimmed);
        notify.error((isEn ? "Unable to send the message. Try again." : "Gửi tin nhắn thất bại. Vui lòng thử lại."));
      } finally {
        setIsSending(false);
      }
    }
  };

  const handleImageUpload = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedThread || selectedThread.status !== 'active') return;

    const threadId = selectedThread.id;
    setIsUploadingImage(true);
    try {
      const uploaded = await consultationApi.uploadAttachment(threadId, file);
      const clientMsgId = createClientMsgId();

      const optimistic: ConsultationMessageResponse = {
        id: clientMsgId,
        thread_id: threadId,
        sender_id: currentDoctorId ?? '',
        sender_role: 'doctor',
        sender_name: currentDoctor?.full_name ?? (isEn ? "Doctor" : "Bác sĩ"),
        message_type: 'image',
        content: null,
        attachment_object_key: uploaded.attachment_object_key,
        attachment_url: uploaded.preview_url,
        biometric_snapshot: null,
        is_read: false,
        read_at: null,
        created_at: new Date().toISOString(),
      };

      pendingClientIdsRef.current.add(clientMsgId);
      shouldScrollToBottomRef.current = true;
      setMessages((prev) => [...prev, optimistic]);

      const sentViaWs = sendWsMessage({
        client_msg_id: clientMsgId,
        thread_id: threadId,
        message_type: 'image',
        attachment_object_key: uploaded.attachment_object_key,
      });

      if (!sentViaWs) {
        const saved = await consultationApi.sendMessage(threadId, {
          message_type: 'image',
          attachment_object_key: uploaded.attachment_object_key,
        });
        pendingClientIdsRef.current.delete(clientMsgId);
        setMessages((prev) => {
          const withoutOptimistic = prev.filter((m) => m.id !== clientMsgId);
          if (withoutOptimistic.some((m) => m.id === saved.id)) {
            return withoutOptimistic;
          }
          return sortMessagesAsc([...withoutOptimistic, saved]);
        });
      }
    } catch {
      notify.error((isEn ? "Unable to upload the image." : "Tải ảnh lên thất bại."));
    } finally {
      setIsUploadingImage(false);
    }
  };

  const isAssignedToMe =
    Boolean(selectedThread) &&
    selectedThread?.status === 'active' &&
    currentDoctorId !== null && selectedThread.assigned_doctor_id === currentDoctorId;

  const isPatientTyping = selectedThread
    ? Boolean(typingByThread[selectedThread.id])
    : false;

  const renderMessage = (msg: ConsultationMessageResponse, historical = false) => {
    if (msg.message_type === 'system') {
      return (
        <div key={msg.id} className="flex justify-center my-2">
          <span className="px-3 py-1 rounded-full bg-slate-200/70 text-[11px] font-medium text-slate-600">
            {msg.content}
          </span>
        </div>
      );
    }

    const isDoctor = msg.sender_role === 'doctor';

    return (
      <div
        key={msg.id}
        className={`flex flex-col ${
          isDoctor ? 'items-end' : 'items-start'
        }`}
      >
        {msg.message_type === 'biometric_snapshot' &&
        msg.biometric_snapshot ? (
          <div className="space-y-1.5">
            <BiometricSnapshotCard
              snapshot={msg.biometric_snapshot}
              isOwn={isDoctor}
            />
            {msg.content && (
              <div
                className={`px-3.5 py-2.5 rounded-2xl text-sm max-w-md whitespace-pre-wrap ${
                  isDoctor
                    ? 'bg-[#4D7D74] text-white'
                    : 'bg-white border border-slate-200 text-slate-800'
                }`}
              >
                {msg.content}
              </div>
            )}
          </div>
        ) : msg.message_type === 'image' && msg.attachment_url ? (
          <div
            className={`p-1.5 rounded-2xl max-w-xs border ${
              isDoctor
                ? 'bg-[#4D7D74] border-[#4D7D74]'
                : 'bg-white border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setZoomScale(1);
                setZoomedImageUrl(msg.attachment_url);
              }}
              className="block rounded-xl overflow-hidden cursor-zoom-in group relative"
            >
              <img
                src={msg.attachment_url}
                alt={isEn ? "Consultation attachment" : "Đính kèm tư vấn"}
                className="max-h-64 w-auto object-cover rounded-xl group-hover:opacity-95 transition-opacity"
              />
            </button>
            {msg.content && (
              <p
                className={`px-2 pt-1.5 pb-0.5 text-xs whitespace-pre-wrap ${
                  isDoctor ? 'text-white' : 'text-slate-700'
                }`}
              >
                {msg.content}
              </p>
            )}
          </div>
        ) : (
          <div
            className={`px-3.5 py-2.5 rounded-2xl text-sm max-w-[75%] whitespace-pre-wrap shadow-2xs ${
              isDoctor
                ? 'bg-[#4D7D74] text-white rounded-br-sm'
                : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
            }`}
          >
            {msg.content}
          </div>
        )}

        <div className="flex items-center gap-1 mt-1 px-1 text-[10px] text-slate-400">
          {historical && <span className="font-medium">{msg.sender_name || (isDoctor ? (isEn ? "Doctor" : "Bác sĩ") : (isEn ? "Patient" : "Thai phụ"))}</span>}
          {historical && <span>{new Date(msg.created_at).toLocaleDateString(locale)}</span>}
          <span>{formatMessageTime(msg.created_at, locale)}</span>
          {isDoctor && !historical && (
            <span
              title={msg.is_read ? (isEn ? "Read by patient" : "Thai phụ đã xem") : (isEn ? "Sent" : "Đã gửi")}
            >
              {msg.is_read ? (
                <CheckCheck className="w-3 h-3 text-teal-600" />
              ) : (
                <Check className="w-3 h-3 text-slate-400" />
              )}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="h-[calc(100vh-140px)] min-h-[600px] rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden flex">
      {/* Left Column: Scope Tabs, Search & Thread List */}
      <aside className="w-[340px] lg:w-[370px] border-r border-slate-200/80 flex flex-col shrink-0 bg-slate-50/40">
        {/* Tabs */}
        <div className="p-3.5 border-b border-slate-200/80 bg-white space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="grid grid-cols-2 gap-1.5 flex-1 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveScope('mine')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeScope === 'mine'
                    ? 'bg-white text-[#275248] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{isEn ? "Mine" : "Của tôi"}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    activeScope === 'mine'
                      ? 'bg-[#4D7D74] text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {mineCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveScope('queue')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeScope === 'queue'
                    ? 'bg-white text-[#275248] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{isEn ? "Shared queue" : "Hàng đợi chung"}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    liveQueueCount > 0
                      ? 'bg-amber-500 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {liveQueueCount}
                </span>
              </button>
            </div>

            <span
              title={
                isConnected
                  ? (isEn ? "Connected to live updates" : "Kết nối realtime đang hoạt động")
                  : (isEn ? "Disconnected from live updates" : "Đang mất kết nối realtime")
              }
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                isConnected
                  ? 'border-teal-200 bg-teal-50 text-teal-700'
                  : 'border-rose-200 bg-rose-50 text-rose-600'
              }`}
            >
              {isConnected ? (
                <Wifi className="w-4 h-4" />
              ) : (
                <WifiOff className="w-4 h-4" />
              )}
            </span>
          </div>

          {activeScope === 'mine' && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={isEn ? "Search by patient name..." : "Tìm theo tên thai phụ..."}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#4D7D74]/25 focus:border-[#4D7D74] focus:bg-white transition-all"
              />
            </div>
          )}
        </div>

        {/* Thread List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {isLoadingThreads ? (
            <div className="p-10 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-xs">{isEn ? "Loading consultations..." : "Đang tải danh sách..."}</span>
            </div>
          ) : threads.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-600">
                {activeScope === 'queue'
                  ? (isEn ? "The shared queue is empty" : "Hàng đợi chung đang trống")
                  : (isEn ? "No consultations yet" : "Chưa có cuộc tư vấn nào")}
              </p>
            </div>
          ) : (
            threads.map((thread) => {
              const isSelected = selectedThread?.id === thread.id;
              const statusBadge = getStatusBadge(thread.status, isEn);
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => selectThread(thread)}
                  className={`w-full text-left p-3.5 transition-colors cursor-pointer flex flex-col gap-1.5 ${
                    isSelected
                      ? 'bg-teal-50/70 border-l-4 border-l-[#4D7D74]'
                      : 'bg-white hover:bg-slate-50/80 border-l-4 border-l-transparent'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-800 truncate">
                          {thread.patient_name || (isEn ? "Patient" : "Thai phụ")}
                        </span>
                        {thread.current_ga_days !== null && (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-[10px] font-bold text-slate-700 shrink-0">
                            {formatGaDays(thread.current_ga_days)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] text-slate-400">
                        {formatShortTime(thread.last_message_at, locale)}
                      </span>
                      {thread.status === 'active' && thread.doctor_unread_count > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white min-w-[18px] text-center">
                          {thread.doctor_unread_count > 99
                            ? '99+'
                            : thread.doctor_unread_count}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 truncate">
                    {thread.status === 'waiting'
                      ? (isEn ? "Accept the case to view its details" : "Nội dung hiển thị sau khi nhận ca")
                      : localizeMessagePreview(thread.last_message_preview, isEn) || thread.subject || (isEn ? "No messages yet" : "Chưa có tin nhắn")}
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                      <PriorityBadge isEn={isEn} priority={thread.priority} />
                    </div>
                    {thread.assigned_doctor_name &&
                      thread.status === 'active' && (
                        <span className="text-[10px] text-slate-400 truncate max-w-[140px]">
                          BS. {thread.assigned_doctor_name}
                        </span>
                      )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Column: Chat Thread Area */}
      <section className="flex-1 flex flex-col min-w-0 bg-slate-50/30">
        {!selectedThread ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-teal-50 text-[#4D7D74] flex items-center justify-center">
              <MessageSquare className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-800">
                {isEn ? "Select a consultation" : "Chọn một ca tư vấn"}
              </h2>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                {isEn ? "Select a conversation from the list or accept a new case from the shared queue." : "Chọn cuộc trò chuyện ở danh sách bên trái hoặc nhận ca mới từ\n                Hàng đợi chung để bắt đầu tư vấn cho thai phụ."}
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <header className="px-5 py-3.5 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold text-slate-800 truncate">
                    {selectedThread.patient_name || (isEn ? "Patient" : "Thai phụ")}
                  </h2>
                  {selectedThread.current_ga_days !== null && (
                    <span className="px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-xs font-bold text-teal-800">
                      GA {formatGaDays(selectedThread.current_ga_days)}
                    </span>
                  )}
                  {(() => {
                    const badge = getStatusBadge(selectedThread.status, isEn);
                    return (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    );
                  })()}
                  <PriorityBadge isEn={isEn} priority={selectedThread.priority} />
                </div>
                {selectedThread.subject && (
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {isEn ? 'Subject' : 'Chủ đề'}: {selectedThread.subject}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {selectedThread.status === 'waiting' && (
                  <button
                    type="button"
                    onClick={() => void handleClaimThread()}
                    disabled={isActionLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4D7D74] hover:bg-[#3e665e] text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isActionLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UserCheck className="w-3.5 h-3.5" />
                    )}
                    <span>{isEn ? "Accept consultation" : "Nhận tư vấn"}</span>
                  </button>
                )}

                {isAssignedToMe && (
                  <button
                    type="button"
                    onClick={() => void handleReleaseThread()}
                    disabled={isActionLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>{isEn ? "Return to queue" : "Trả về hàng đợi"}</span>
                  </button>
                )}

                {(selectedThread.status === 'active' ||
                  selectedThread.status === 'waiting') && (
                  <button
                    type="button"
                    onClick={() => void handleCloseThread()}
                    disabled={isActionLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isEn ? "Close case" : "Đóng ca"}</span>
                  </button>
                )}
              </div>
            </header>
            <p className="px-5 py-2.5 text-sm text-slate-700 bg-slate-50 border-b border-slate-200/80">
              {isEn ? "Use chat for consultation and to explain results. It does not provide diagnoses, prescriptions, or emergency care." : "Chat dùng để tư vấn và giải thích chỉ số. Chat không chẩn đoán, kê đơn hay thay thế cấp cứu."}
            </p>

            {selectedThread.status === 'active' &&
              currentDoctorId &&
              selectedThread.assigned_doctor_id === currentDoctorId && (
                <ConsultationHandoffHistory
                  key={selectedThread.id}
                  threadId={selectedThread.id}
                  hasPreviousThread={Boolean(selectedThread.previous_thread_id)}
                  renderMessage={(msg) => renderMessage(msg, true)}
                />
              )}

            {/* Message List */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
              {hasMoreMessages && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    onClick={() => void handleLoadOlderMessages()}
                    disabled={isLoadingOlder}
                    className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                  >
                    {isLoadingOlder ? (isEn ? "Loading..." : "Đang tải...") : (isEn ? "Load older messages" : "Tải tin nhắn cũ hơn")}
                  </button>
                </div>
              )}

              {isLoadingMessages ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span className="text-xs">{isEn ? "Loading conversation..." : "Đang tải hội thoại..."}</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  {selectedThread.status === 'waiting'
                    ? (isEn ? "Accept this case to read the conversation." : "Nhận ca để xem nội dung tư vấn.")
                    : (isEn ? "No messages in this consultation yet." : "Chưa có tin nhắn nào trong ca tư vấn này.")}
                </div>
              ) : (
                messages.map((msg) => renderMessage(msg))
              )}

              {isPatientTyping && (
                <div className="flex items-center gap-2 text-xs text-slate-500 pl-1">
                  <span className="inline-flex gap-1 items-center bg-white border border-slate-200 rounded-full px-3 py-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" />
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                    <span className="ml-1 text-[11px]">
                      {isEn ? "Patient is typing..." : "Thai phụ đang nhập..."}
                    </span>
                  </span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Footer: Read-only Notice or Active Composer */}
            <footer className="p-3.5 bg-white border-t border-slate-200/80">
              {selectedThread.status === 'waiting' ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-amber-800">
                    {isEn ? "Accept this consultation to reply to the patient" : "Nhận tư vấn để bắt đầu trả lời thai phụ"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleClaimThread()}
                    disabled={isActionLoading}
                    className="px-3 py-1.5 rounded-lg bg-[#4D7D74] hover:bg-[#3e665e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {isEn ? "Accept consultation" : "Nhận tư vấn"}
                  </button>
                </div>
              ) : selectedThread.status === 'closed' ? (
                <div className="rounded-xl bg-slate-100 border border-slate-200 px-4 py-2.5 text-center text-xs font-medium text-slate-500">
                  {isEn ? "This consultation is closed." : "Ca tư vấn này đã được đóng."}
                </div>
              ) : (
                <div className="flex items-end gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleImageUpload(e)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingImage}
                    title={isEn ? "Send image" : "Gửi hình ảnh"}
                    className="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingImage ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ImageIcon className="w-4 h-4" />
                    )}
                  </button>

                  <textarea
                    rows={1}
                    value={draftText}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendTextMessage();
                      }
                    }}
                    placeholder={isEn ? "Type a message to the patient... (Enter to send)" : "Nhập nội dung tư vấn cho thai phụ... (Enter để gửi)"}
                    className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#4D7D74]/25 focus:border-[#4D7D74] focus:bg-white max-h-32"
                  />

                  <button
                    type="button"
                    onClick={() => void handleSendTextMessage()}
                    disabled={!draftText.trim() || isSending}
                    className="h-10 px-4 rounded-xl bg-[#4D7D74] hover:bg-[#3e665e] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    {isSending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>{isEn ? "Send" : "Gửi"}</span>
                  </button>
                </div>
              )}
            </footer>
          </>
        )}
      </section>

      {/* Zoomable Image Lightbox Modal */}
      {zoomedImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomedImageUrl(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 bg-slate-900/90 border border-slate-700 rounded-full px-3 py-1.5 text-white">
              <button
                type="button"
                onClick={() =>
                  setZoomScale((s) => Math.max(0.5, Number((s - 0.25).toFixed(2))))
                }
                title={isEn ? "Zoom out" : "Thu nhỏ"}
                className="p-1 hover:text-teal-300 cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold min-w-[44px] text-center">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  setZoomScale((s) => Math.min(3, Number((s + 0.25).toFixed(2))))
                }
                title={isEn ? "Zoom in" : "Phóng to"}
                className="p-1 hover:text-teal-300 cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <div className="w-px h-4 bg-slate-700 mx-1" />
              <button
                type="button"
                onClick={() => setZoomedImageUrl(null)}
                title={isEn ? "Close" : "Đóng"}
                className="p-1 hover:text-rose-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-auto max-h-[80vh] max-w-[90vw] rounded-2xl border border-slate-700 bg-slate-900 p-2">
              <img
                src={zoomedImageUrl}
                alt={isEn ? "Enlarged attachment" : "Ảnh phóng to"}
                style={{
                  transform: `scale(${zoomScale})`,
                  transformOrigin: 'center center',
                }}
                className="max-h-[75vh] w-auto object-contain transition-transform duration-150"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
