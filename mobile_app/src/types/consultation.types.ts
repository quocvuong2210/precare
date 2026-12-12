export type ConsultationThreadStatus = 'waiting' | 'active' | 'closed';

export type ConsultationPriority = 0 | 1 | 2;
export type ConsultationPriorityTopic = 'abdominal_pain' | 'bleeding_or_fluid' | 'swelling_or_blood_pressure' | 'reduced_fetal_movement';

export type ConsultationSenderRole = 'patient' | 'doctor';

export type ConsultationClientMessageType = 'text' | 'image' | 'biometric_snapshot';

export type ConsultationMessageType = ConsultationClientMessageType | 'system';

export type ConsultationThreadScope = 'mine' | 'queue' | 'all';

export interface BiometricSnapshot {
  ga_days: number;
  efw_grams: number | null;
  bpd_mm: number | null;
  hc_mm: number | null;
  ac_mm: number | null;
  fl_mm: number | null;
  afi_cm: number | null;
  anomaly_flags: string[];
  recorded_at: string;
}

export interface ConsultationThreadCreateRequest {
  subject?: string | null;
}

export interface ConsultationThreadResponse {
  id: string;
  patient_id: string | null;
  patient_name: string | null;
  pregnancy_profile_id: string | null;
  current_ga_days: number | null;
  assigned_doctor_id: string | null;
  assigned_doctor_name: string | null;
  status: ConsultationThreadStatus;
  priority: ConsultationPriority;
  previous_thread_id: string | null;
  subject: string | null;
  last_message_at: string;
  last_message_preview: string | null;
  patient_unread_count: number;
  doctor_unread_count: number;
  created_at: string;
  updated_at: string;
}

export interface ConsultationThreadListResponse {
  items: ConsultationThreadResponse[];
  total: number;
  queue_count: number;
  unread_total: number;
}

export interface ConsultationMessageCreate {
  message_type: ConsultationClientMessageType;
  content?: string | null;
  attachment_object_key?: string | null;
  biometric_snapshot?: BiometricSnapshot | null;
  priority_topic?: ConsultationPriorityTopic | null;
}

export interface ConsultationMessageResponse {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_role: ConsultationSenderRole;
  sender_name: string | null;
  message_type: ConsultationMessageType;
  content: string | null;
  attachment_object_key: string | null;
  attachment_url: string | null;
  biometric_snapshot: BiometricSnapshot | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface ConsultationMessageListResponse {
  items: ConsultationMessageResponse[];
  total: number;
  has_more: boolean;
}

export interface AttachmentUploadResponse {
  attachment_object_key: string;
  preview_url: string;
}

export interface ConsultationMarkReadResponse {
  thread_id: string;
  marked_count: number;
  read_at: string;
}

export interface GetConsultationThreadsParams {
  scope?: ConsultationThreadScope;
  status?: ConsultationThreadStatus | null;
  search?: string | null;
  limit?: number;
  offset?: number;
}

export interface GetConsultationMessagesParams {
  limit?: number;
  before_id?: string | null;
  offset?: number;
}

// ============================================================================
// WebSocket Events (Client -> Server)
// ============================================================================

export interface WsSendMessagePayload {
  client_msg_id: string;
  thread_id: string;
  message_type: ConsultationClientMessageType;
  content?: string | null;
  attachment_object_key?: string | null;
  biometric_snapshot?: BiometricSnapshot | null;
  priority_topic?: ConsultationPriorityTopic | null;
}

export interface WsTypingPayload {
  thread_id: string;
  is_typing: boolean;
}

export interface WsMarkReadPayload {
  thread_id: string;
}

export interface WsPingPayload {
  timestamp?: string | null;
}

export type WsClientEvent =
  | { event: 'ping'; payload: WsPingPayload }
  | { event: 'send_message'; payload: WsSendMessagePayload }
  | { event: 'typing'; payload: WsTypingPayload }
  | { event: 'mark_read'; payload: WsMarkReadPayload };

// ============================================================================
// WebSocket Events (Server -> Client)
// ============================================================================

export interface WsPongPayload {
  timestamp: string;
}

export interface WsMessageAckPayload {
  client_msg_id: string;
  message_id: string;
  thread_id: string;
  created_at: string;
}

export interface WsNewMessagePayload {
  message: ConsultationMessageResponse;
  thread_id: string;
  priority: ConsultationPriority;
  patient_unread_count: number;
  doctor_unread_count: number;
}

export interface WsQueueAlertPayload {
  thread: ConsultationThreadResponse;
  message: ConsultationMessageResponse | null;
}

export interface WsThreadClaimedPayload {
  thread_id: string;
  assigned_doctor_id: string | null;
  assigned_doctor_name: string | null;
  status: 'active';
}

export interface WsThreadHandoffPayload {
  previous_thread_id: string;
  thread: ConsultationThreadResponse | null;
}

export interface WsNotificationPayload {
  id: string;
  type: 'consultation_message';
  title: string;
  content: string;
  thread_id: string;
  created_at: string;
}

export interface WsTypingServerPayload {
  thread_id: string;
  user_id: string;
  role: ConsultationSenderRole;
  is_typing: boolean;
}

export interface WsMessagesReadPayload {
  thread_id: string;
  reader_id: string;
  reader_role: ConsultationSenderRole;
  read_at: string;
  marked_count: number;
}

export interface WsErrorPayload {
  code: string;
  message: string;
  client_msg_id: string | null;
}

export type WsServerEvent =
  | { event: 'pong'; payload: WsPongPayload }
  | { event: 'message_ack'; payload: WsMessageAckPayload }
  | { event: 'new_message'; payload: WsNewMessagePayload }
  | { event: 'queue_alert'; payload: WsQueueAlertPayload }
  | { event: 'thread_claimed'; payload: WsThreadClaimedPayload }
  | { event: 'thread_handoff'; payload: WsThreadHandoffPayload }
  | { event: 'notification'; payload: WsNotificationPayload }
  | { event: 'typing'; payload: WsTypingServerPayload }
  | { event: 'messages_read'; payload: WsMessagesReadPayload }
  | { event: 'error'; payload: WsErrorPayload };
