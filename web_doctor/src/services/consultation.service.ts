import api from './api';
import type {
  AttachmentUploadResponse,
  ConsultationMarkReadResponse,
  ConsultationMessageCreate,
  ConsultationMessageListResponse,
  ConsultationMessageResponse,
  ConsultationThreadListResponse,
  ConsultationThreadResponse,
  GetConsultationMessagesParams,
  GetConsultationThreadsParams,
} from '../types/consultation.types';

export function buildConsultationWsUrl(token: string): string {
  const envApiUrl = import.meta.env.VITE_API_URL as string | undefined;
  const baseStr =
    api.defaults.baseURL || envApiUrl || window.location.origin;
  const parsed = new URL(baseStr, window.location.origin);
  const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const wsPath = cleanPath.endsWith('/api/v1')
    ? `${cleanPath}/ws/consultations`
    : `${cleanPath}/api/v1/ws/consultations`;

  return `${wsProtocol}//${parsed.host}${wsPath}?token=${encodeURIComponent(token)}`;
}

export const consultationApi = {
  async getThreads(
    params?: GetConsultationThreadsParams
  ): Promise<ConsultationThreadListResponse> {
    const response = await api.get<ConsultationThreadListResponse>(
      '/consultations/threads',
      {
        params: {
          scope: params?.scope ?? 'mine',
          status: params?.status ?? undefined,
          search: params?.search ?? undefined,
          limit: params?.limit ?? 30,
          offset: params?.offset ?? 0,
        },
      }
    );
    return response.data;
  },

  async claimThread(threadId: string): Promise<ConsultationThreadResponse> {
    const response = await api.post<ConsultationThreadResponse>(
      `/consultations/threads/${threadId}/claim`
    );
    return response.data;
  },

  async releaseThread(threadId: string): Promise<ConsultationThreadResponse> {
    const response = await api.post<ConsultationThreadResponse>(
      `/consultations/threads/${threadId}/release`
    );
    return response.data;
  },

  async closeThread(threadId: string): Promise<ConsultationThreadResponse> {
    const response = await api.post<ConsultationThreadResponse>(
      `/consultations/threads/${threadId}/close`
    );
    return response.data;
  },

  async getMessages(
    threadId: string,
    params?: GetConsultationMessagesParams
  ): Promise<ConsultationMessageListResponse> {
    const response = await api.get<ConsultationMessageListResponse>(
      `/consultations/threads/${threadId}/messages`,
      {
        params: {
          limit: params?.limit ?? 50,
          before_id: params?.before_id ?? undefined,
          offset: params?.offset ?? 0,
        },
      }
    );
    return response.data;
  },

  async getHandoffHistory(
    threadId: string,
    offset: number,
    signal: AbortSignal
  ): Promise<ConsultationMessageListResponse> {
    const response = await api.get<ConsultationMessageListResponse>(
      `/consultations/threads/${threadId}/handoff-history`,
      { params: { offset }, signal }
    );
    return response.data;
  },

  async sendMessage(
    threadId: string,
    payload: ConsultationMessageCreate
  ): Promise<ConsultationMessageResponse> {
    const response = await api.post<ConsultationMessageResponse>(
      `/consultations/threads/${threadId}/messages`,
      payload
    );
    return response.data;
  },

  async uploadAttachment(
    threadId: string,
    file: File
  ): Promise<AttachmentUploadResponse> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post<AttachmentUploadResponse>(
      `/consultations/threads/${threadId}/attachments`,
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );
    return response.data;
  },

  async markRead(threadId: string): Promise<ConsultationMarkReadResponse> {
    const response = await api.patch<ConsultationMarkReadResponse>(
      `/consultations/threads/${threadId}/read`
    );
    return response.data;
  },
};
