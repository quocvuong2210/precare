import * as SecureStore from 'expo-secure-store';
import {
  API_BASE_URL,
  currentAccessToken,
  handleResponse,
} from './api';
import { uploadMultipartViaXHR } from './upload.service';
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

const ACCESS_TOKEN_STORAGE_KEY = 'precare_access_token';

export interface ConsultationAttachmentFile {
  uri: string;
  name: string;
  type: string;
}

export async function getConsultationAccessToken(): Promise<string | null> {
  if (currentAccessToken) {
    return currentAccessToken;
  }
  const stored = await SecureStore.getItemAsync(ACCESS_TOKEN_STORAGE_KEY).catch(
    () => null
  );
  return stored || null;
}

export function buildConsultationWsUrl(token: string): string {
  const cleanBase = API_BASE_URL.replace(/\/+$/, '');
  const wsBase = cleanBase
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://');
  const wsUrl = wsBase.endsWith('/api/v1')
    ? `${wsBase}/ws/consultations`
    : `${wsBase}/api/v1/ws/consultations`;

  return `${wsUrl}?token=${encodeURIComponent(token)}`;
}

function buildQueryString(
  params: Record<string, string | number | undefined | null>
): string {
  const entries = Object.entries(params).filter(
    ([, value]) => value !== undefined && value !== null && value !== ''
  );
  if (entries.length === 0) {
    return '';
  }
  const searchParams = new URLSearchParams();
  for (const [key, value] of entries) {
    searchParams.append(key, String(value));
  }
  return `?${searchParams.toString()}`;
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getConsultationAccessToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...headers,
      ...(init.headers as Record<string, string> | undefined),
    },
  });

  return (await handleResponse(response)) as T;
}

export const consultationApi = {
  async getOrCreateThread(subject?: string): Promise<ConsultationThreadResponse> {
    return requestJson<ConsultationThreadResponse>('/consultations/threads', {
      method: 'POST',
      body: JSON.stringify({ subject: subject ?? null }),
    });
  },

  async getThreads(
    params?: GetConsultationThreadsParams
  ): Promise<ConsultationThreadListResponse> {
    const qs = buildQueryString({
      scope: params?.scope ?? 'mine',
      status: params?.status ?? undefined,
      search: params?.search ?? undefined,
      limit: params?.limit ?? 30,
      offset: params?.offset ?? 0,
    });
    return requestJson<ConsultationThreadListResponse>(
      `/consultations/threads${qs}`,
      { method: 'GET' }
    );
  },

  async getMessages(
    threadId: string,
    params?: GetConsultationMessagesParams
  ): Promise<ConsultationMessageListResponse> {
    const encodedThreadId = encodeURIComponent(threadId);
    const qs = buildQueryString({
      limit: params?.limit ?? 50,
      before_id: params?.before_id ?? undefined,
      offset: params?.offset ?? 0,
    });
    return requestJson<ConsultationMessageListResponse>(
      `/consultations/threads/${encodedThreadId}/messages${qs}`,
      { method: 'GET' }
    );
  },

  async sendMessageRest(
    threadId: string,
    payload: ConsultationMessageCreate
  ): Promise<ConsultationMessageResponse> {
    const encodedThreadId = encodeURIComponent(threadId);
    return requestJson<ConsultationMessageResponse>(
      `/consultations/threads/${encodedThreadId}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  async uploadAttachment(
    threadId: string,
    file: ConsultationAttachmentFile
  ): Promise<AttachmentUploadResponse> {
    const encodedThreadId = encodeURIComponent(threadId);
    const token = await getConsultationAccessToken();
    const formData = new FormData();
    formData.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as unknown as Blob);

    return uploadMultipartViaXHR<AttachmentUploadResponse>(
      `${API_BASE_URL}/consultations/threads/${encodedThreadId}/attachments`,
      formData,
      token ?? undefined
    );
  },

  async markRead(threadId: string): Promise<ConsultationMarkReadResponse> {
    const encodedThreadId = encodeURIComponent(threadId);
    return requestJson<ConsultationMarkReadResponse>(
      `/consultations/threads/${encodedThreadId}/read`,
      { method: 'PATCH' }
    );
  },

  async closeThread(threadId: string): Promise<ConsultationThreadResponse> {
    const encodedThreadId = encodeURIComponent(threadId);
    return requestJson<ConsultationThreadResponse>(
      `/consultations/threads/${encodedThreadId}/close`,
      { method: 'POST' }
    );
  },

  async changeDoctor(threadId: string): Promise<ConsultationThreadResponse> {
    return requestJson<ConsultationThreadResponse>(
      `/consultations/threads/${encodeURIComponent(threadId)}/change-doctor`,
      { method: 'POST' }
    );
  },
};
