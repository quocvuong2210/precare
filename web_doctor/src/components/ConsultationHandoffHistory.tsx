import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useSettings } from '../context/SettingsContext';
import { consultationApi } from '../services/consultation.service';
import type { ConsultationMessageResponse } from '../types/consultation.types';

interface ConsultationHandoffHistoryProps {
  threadId: string;
  hasPreviousThread: boolean;
  renderMessage: (message: ConsultationMessageResponse) => ReactNode;
}

export function ConsultationHandoffHistory({
  threadId,
  hasPreviousThread,
  renderMessage,
}: ConsultationHandoffHistoryProps) {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const [messages, setMessages] = useState<ConsultationMessageResponse[]>([]);
  const [request, setRequest] = useState({ offset: 0 });
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    consultationApi.getHandoffHistory(threadId, request.offset, controller.signal)
      .then(({ items, has_more }) => {
        if (controller.signal.aborted) return;
        setMessages((current) => [...items, ...current]);
        setHasMore(has_more);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [request, threadId]);

  useLayoutEffect(() => {
    if (request.offset === 0 && !loading && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [loading, request.offset]);

  const load = (offset: number) => {
    setLoading(true);
    setFailed(false);
    setRequest({ offset });
  };

  if (!hasPreviousThread && !failed && messages.length === 0) return null;

  return (
    <details open className="shrink-0 border-b border-slate-200 bg-slate-50">
      <summary className="cursor-pointer px-5 py-2.5 text-sm font-semibold text-slate-700">
        {isEn ? 'Handoff history' : 'Lịch sử bàn giao'} <span className="ml-1 text-xs font-normal text-slate-500">{isEn ? 'Read only' : 'Chỉ đọc'}</span>
      </summary>
      <div ref={scrollRef} className="max-h-56 space-y-3 overflow-y-auto px-5 pb-3">
        {loading && <p role="status" className="text-xs text-slate-600">{isEn ? 'Loading handoff history…' : 'Đang tải lịch sử bàn giao…'}</p>}
        {failed && (
          <div role="alert" className="flex items-center gap-2 text-xs text-slate-700">
            <span>{isEn ? 'Unable to load handoff history.' : 'Không thể tải lịch sử bàn giao.'}</span>
            <button type="button" onClick={() => load(request.offset)} className="font-semibold text-teal-700 underline">
              {isEn ? 'Try again' : 'Thử lại'}
            </button>
          </div>
        )}
        {hasMore && !loading && !failed && (
          <button type="button" onClick={() => load(messages.length)} className="text-xs font-semibold text-teal-700 underline">
            {isEn ? 'Load older messages' : 'Tải thêm tin nhắn cũ'}
          </button>
        )}
        {!loading && !failed && messages.length === 0 && (
          <p className="text-xs text-slate-600">{isEn ? 'No messages in previous consultations.' : 'Các ca trong lịch sử bàn giao chưa có tin nhắn.'}</p>
        )}
        {messages.map(renderMessage)}
      </div>
    </details>
  );
}
