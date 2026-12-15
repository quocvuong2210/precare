import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';

import { useAppSettings } from '../context/AppSettingsContext';
import { colors } from '../theme/colors';
import {
  fetchCheckupHistoryFromDB,
  fetchClinicalRuleResults,
  fetchPregnancyProfileFromDB,
  type CheckupRecordFromDB,
  type ClinicalRuleResult,
} from '../services/api';
import {
  consultationApi,
  getConsultationAccessToken,
} from '../services/consultation.service';
import { consultationSocket } from '../services/consultationSocket';
import { consultationTemplateGroups, type ConsultationTemplate } from './consultationTemplates';
import { consultationScopeNotice, detectUrgentConsultationTopic, urgentConsultationNotice } from './consultationSafety';
import type {
  BiometricSnapshot,
  ConsultationMessageCreate,
  ConsultationMessageResponse,
  ConsultationThreadResponse,
  WsServerEvent,
} from '../types/consultation.types';

type LocalSendStatus = 'sending' | 'sent' | 'failed';

interface UiConsultationMessage extends ConsultationMessageResponse {
  clientMsgId?: string;
  localStatus?: LocalSendStatus;
  localPreviewUri?: string;
}

function generateClientMsgId(): string {
  return `client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatGaDays(gaDays: number): string {
  const safeDays = Math.max(0, Math.floor(gaDays));
  const weeks = Math.floor(safeDays / 7);
  const days = safeDays % 7;
  return `${weeks}w ${days}d`;
}

function formatDoctorName(name: string | null, prefix: 'BS.' | 'Dr.'): string {
  const trimmedName = name?.trim() ?? '';
  if (!trimmedName || /^(bs|dr)(\.|\s)/i.test(trimmedName)) {
    return trimmedName;
  }
  return `${prefix} ${trimmedName}`;
}

function formatMessageTime(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const hours = String(parsed.getHours()).padStart(2, '0');
  const minutes = String(parsed.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function formatSnapshotDate(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  const day = String(parsed.getDate()).padStart(2, '0');
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const year = parsed.getFullYear();
  return `${day}/${month}/${year}`;
}

function sortMessagesNewestFirst(
  items: UiConsultationMessage[]
): UiConsultationMessage[] {
  return [...items].sort((a, b) => {
    const timeDiff =
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    if (Number.isFinite(timeDiff) && timeDiff !== 0) {
      return timeDiff;
    }
    return b.id.localeCompare(a.id);
  });
}

function getProfileIdFromResponse(profile: unknown): string | null {
  if (!profile || typeof profile !== 'object') {
    return null;
  }
  const record = profile as Record<string, unknown>;
  const candidate =
    record.id ?? record.profile_id ?? record.pregnancy_profile_id;
  return typeof candidate === 'string' && candidate.trim().length > 0
    ? candidate.trim()
    : null;
}

export default function ConsultationScreen() {
  const navigation = useNavigation();
  const { preferences, theme, fontStyle } = useAppSettings();
  const isEn = preferences.language === 'en';

  const [thread, setThread] = useState<ConsultationThreadResponse | null>(null);
  const [messages, setMessages] = useState<UiConsultationMessage[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(
    consultationSocket.isConnected()
  );
  const [doctorTyping, setDoctorTyping] = useState<boolean>(false);

  const [inputText, setInputText] = useState<string>('');
  const [showTemplates, setShowTemplates] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<ConsultationTemplate | null>(null);
  const [changingDoctor, setChangingDoctor] = useState(false);
  const [uploadingImage, setUploadingImage] = useState<boolean>(false);
  const [sendingSnapshot, setSendingSnapshot] = useState<boolean>(false);
  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);

  const isMountedRef = useRef<boolean>(true);
  const threadRef = useRef<ConsultationThreadResponse | null>(null);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doctorTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const isLocalTypingRef = useRef<boolean>(false);

  useEffect(() => {
    threadRef.current = thread;
  }, [thread]);

  const sendTypingEvent = useCallback((isTyping: boolean) => {
    const activeThread = threadRef.current;
    if (!activeThread || activeThread.status === 'closed') {
      return;
    }
    if (isLocalTypingRef.current === isTyping) {
      return;
    }
    isLocalTypingRef.current = isTyping;
    consultationSocket.send({
      event: 'typing',
      payload: {
        thread_id: activeThread.id,
        is_typing: isTyping,
      },
    });
  }, []);

  const clearTypingTimers = useCallback(() => {
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (doctorTypingTimerRef.current) {
      clearTimeout(doctorTypingTimerRef.current);
      doctorTypingTimerRef.current = null;
    }
  }, []);

  const loadThread = useCallback(async (activeThread: ConsultationThreadResponse) => {
    if (!isMountedRef.current) return;
    if (threadRef.current?.id !== activeThread.id) {
      setMessages([]);
      setDoctorTyping(false);
      setPreviewImageUri(null);
    }
    threadRef.current = activeThread;
    setThread(activeThread);
    const messageList = await consultationApi.getMessages(activeThread.id, { limit: 50 });
    if (!isMountedRef.current || threadRef.current?.id !== activeThread.id) return;

    setMessages((previous) => {
      const merged = new Map(previous.map((item) => [item.id, item]));
      for (const item of messageList.items) merged.set(item.id, { ...item, localStatus: 'sent' });
      return sortMessagesNewestFirst([...merged.values()]);
    });
    if (activeThread.status !== 'closed') {
      await consultationApi.markRead(activeThread.id).catch(() => undefined);
    }
  }, []);

  const handleServerEvent = useCallback((serverEvent: WsServerEvent) => {
    if (!isMountedRef.current) {
      return;
    }
    const activeThread = threadRef.current;

    switch (serverEvent.event) {
      case 'thread_handoff': {
        const { previous_thread_id, thread: nextThread } = serverEvent.payload;
        if (activeThread?.id === previous_thread_id && nextThread) {
          void loadThread(nextThread).catch(() => {
            if (isMountedRef.current) {
              setLoadError(isEn ? 'Could not load the new consultation.' : 'Chưa tải được ca tư vấn mới.');
            }
          });
        }
        break;
      }
      case 'thread_claimed': {
        const { payload } = serverEvent;
        if (!activeThread || payload.thread_id !== activeThread.id || !payload.assigned_doctor_id) {
          return;
        }
        setThread((prev) =>
          prev
            ? {
                ...prev,
                assigned_doctor_id: payload.assigned_doctor_id,
                assigned_doctor_name: payload.assigned_doctor_name,
                status: payload.status,
              }
            : prev
        );
        break;
      }

      case 'message_ack': {
        const { payload } = serverEvent;
        if (!activeThread || payload.thread_id !== activeThread.id) {
          return;
        }
        setMessages((prev) => {
          const alreadyHasServerId = prev.some(
            (m) => m.id === payload.message_id
          );
          if (alreadyHasServerId) {
            return prev.filter(
              (m) =>
                !(
                  m.clientMsgId === payload.client_msg_id &&
                  m.id !== payload.message_id
                )
            );
          }
          return sortMessagesNewestFirst(
            prev.map((m) =>
              m.clientMsgId === payload.client_msg_id
                ? {
                    ...m,
                    id: payload.message_id,
                    created_at: payload.created_at,
                    localStatus: 'sent',
                  }
                : m
            )
          );
        });
        break;
      }

      case 'new_message': {
        const { payload } = serverEvent;
        if (!activeThread || payload.thread_id !== activeThread.id) {
          return;
        }
        const incoming = payload.message;
        setMessages((prev) => {
          const existsById = prev.some((m) => m.id === incoming.id);
          if (existsById) {
            return sortMessagesNewestFirst(
              prev.map((m) =>
                m.id === incoming.id
                  ? { ...m, ...incoming, localStatus: 'sent' }
                  : m
              )
            );
          }
          // Reconcile matching optimistic message if message_ack hasn't arrived yet
          const optimisticIndex = prev.findIndex(
            (m) =>
              m.localStatus === 'sending' &&
              m.sender_role === incoming.sender_role &&
              m.message_type === incoming.message_type &&
              (m.content ?? null) === (incoming.content ?? null) &&
              (m.attachment_object_key ?? null) ===
                (incoming.attachment_object_key ?? null)
          );
          if (optimisticIndex !== -1) {
            const next = [...prev];
            next[optimisticIndex] = {
              ...incoming,
              clientMsgId: prev[optimisticIndex].clientMsgId,
              localStatus: 'sent',
            };
            return sortMessagesNewestFirst(next);
          }
          return sortMessagesNewestFirst([
            { ...incoming, localStatus: 'sent' },
            ...prev,
          ]);
        });

        if (incoming.sender_role === 'doctor') {
          setDoctorTyping(false);
          const markedViaWs = consultationSocket.send({
            event: 'mark_read',
            payload: { thread_id: activeThread.id },
          });
          if (!markedViaWs) {
            void consultationApi.markRead(activeThread.id).catch(() => undefined);
          }
        }
        break;
      }

      case 'messages_read': {
        const { payload } = serverEvent;
        if (
          !activeThread ||
          payload.thread_id !== activeThread.id ||
          payload.reader_role !== 'doctor'
        ) {
          return;
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.sender_role === 'patient' && !m.is_read
              ? { ...m, is_read: true, read_at: payload.read_at }
              : m
          )
        );
        break;
      }

      case 'typing': {
        const { payload } = serverEvent;
        if (
          !activeThread ||
          payload.thread_id !== activeThread.id ||
          payload.role !== 'doctor'
        ) {
          return;
        }
        setDoctorTyping(payload.is_typing);
        if (doctorTypingTimerRef.current) {
          clearTimeout(doctorTypingTimerRef.current);
          doctorTypingTimerRef.current = null;
        }
        if (payload.is_typing) {
          doctorTypingTimerRef.current = setTimeout(() => {
            if (isMountedRef.current) {
              setDoctorTyping(false);
            }
          }, 4000);
        }
        break;
      }

      case 'error': {
        const { payload } = serverEvent;
        if (payload.client_msg_id) {
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMsgId === payload.client_msg_id
                ? { ...m, localStatus: 'failed' }
                : m
            )
          );
        }
        Alert.alert(
          isEn ? 'Unable to send message' : 'Không thể gửi tin nhắn',
          payload.message
        );
        break;
      }

      default:
        break;
    }
  }, [isEn, loadThread]);

  const initializeConsultation = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const activeThread = await consultationApi.getOrCreateThread();
      await loadThread(activeThread);
      if (!isMountedRef.current) return;
      await consultationSocket.connect(getConsultationAccessToken);
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      const message =
        error instanceof Error
          ? error.message
          : isEn
            ? 'Unable to load consultation session.'
            : 'Không thể tải phiên tư vấn. Vui lòng thử lại.';
      setLoadError(message);
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [isEn, loadThread]);

  useEffect(() => {
    isMountedRef.current = true;
    const unsubscribeEvents = consultationSocket.subscribe(handleServerEvent);
    const unsubscribeConnection = consultationSocket.onConnectionChange(
      (connected) => {
        if (isMountedRef.current) {
          setWsConnected(connected);
          if (connected) {
            const previousId = threadRef.current?.id;
            void consultationApi.getOrCreateThread().then((latest) => {
              if (isMountedRef.current && threadRef.current?.id === previousId) return loadThread(latest);
            }).catch(() => undefined);
          }
        }
      }
    );

    void initializeConsultation();

    return () => {
      isMountedRef.current = false;
      sendTypingEvent(false);
      clearTypingTimers();
      unsubscribeEvents();
      unsubscribeConnection();
      consultationSocket.disconnect();
    };
  }, [
    clearTypingTimers,
    handleServerEvent,
    initializeConsultation,
    loadThread,
    sendTypingEvent,
  ]);

  const dispatchMessage = useCallback(
    async (
      payload: ConsultationMessageCreate,
      options?: { localPreviewUri?: string }
    ) => {
      const activeThread = threadRef.current;
      if (!activeThread?.patient_id) {
        return;
      }
      if (activeThread.status === 'closed') {
        Alert.alert(
          isEn ? 'Consultation closed' : 'Phiên tư vấn đã đóng',
          isEn
            ? 'This consultation thread has been closed.'
            : 'Cuộc tư vấn này đã kết thúc.'
        );
        return;
      }

      const clientMsgId = generateClientMsgId();
      const nowIso = new Date().toISOString();
      const optimisticMessage: UiConsultationMessage = {
        id: clientMsgId,
        clientMsgId,
        thread_id: activeThread.id,
        sender_id: activeThread.patient_id,
        sender_role: 'patient',
        sender_name: activeThread.patient_name,
        message_type: payload.message_type,
        content: payload.content ?? null,
        attachment_object_key: payload.attachment_object_key ?? null,
        attachment_url: options?.localPreviewUri ?? null,
        biometric_snapshot: payload.biometric_snapshot ?? null,
        is_read: false,
        read_at: null,
        created_at: nowIso,
        localStatus: 'sending',
        localPreviewUri: options?.localPreviewUri,
      };

      setMessages((prev) =>
        sortMessagesNewestFirst([optimisticMessage, ...prev])
      );

      const sentViaWs = consultationSocket.send({
        event: 'send_message',
        payload: {
          client_msg_id: clientMsgId,
          thread_id: activeThread.id,
          message_type: payload.message_type,
          content: payload.content ?? null,
          attachment_object_key: payload.attachment_object_key ?? null,
          biometric_snapshot: payload.biometric_snapshot ?? null,
          priority_topic: payload.priority_topic ?? null,
        },
      });

      if (sentViaWs) {
        return;
      }

      try {
        const created = await consultationApi.sendMessageRest(
          activeThread.id,
          payload
        );
        if (!isMountedRef.current) {
          return;
        }
        setMessages((prev) =>
          sortMessagesNewestFirst(
            prev.map((m) =>
              m.clientMsgId === clientMsgId
                ? { ...created, clientMsgId, localStatus: 'sent' }
                : m
            )
          )
        );
      } catch (error) {
        if (!isMountedRef.current) {
          return;
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMsgId === clientMsgId ? { ...m, localStatus: 'failed' } : m
          )
        );
        const msg =
          error instanceof Error
            ? error.message
            : isEn
              ? 'Failed to send message.'
              : 'Gửi tin nhắn thất bại.';
        Alert.alert(isEn ? 'Error' : 'Lỗi', msg);
      }
    },
    [isEn]
  );

  const handleInputChange = useCallback(
    (text: string) => {
      setInputText(text);
      if (text.trim().length > 0) {
        sendTypingEvent(true);
        if (typingStopTimerRef.current) {
          clearTimeout(typingStopTimerRef.current);
        }
        typingStopTimerRef.current = setTimeout(() => {
          sendTypingEvent(false);
        }, 2500);
      } else {
        setSelectedTemplate(null);
        if (typingStopTimerRef.current) {
          clearTimeout(typingStopTimerRef.current);
          typingStopTimerRef.current = null;
        }
        sendTypingEvent(false);
      }
    },
    [sendTypingEvent]
  );

  function selectTemplate(template: ConsultationTemplate) {
    handleInputChange(template.message[preferences.language]);
    setSelectedTemplate(template);
    setShowTemplates(false);
    if ((template.priorityTopic === 'bleeding_or_fluid' || template.priorityTopic === 'reduced_fetal_movement') && template.guidance) {
      Alert.alert(isEn ? 'Seek in-person care now' : 'Bạn nên đi khám trực tiếp ngay', template.guidance[preferences.language]);
    }
  }

  const handleSendText = useCallback(() => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      return;
    }
    setInputText('');
    setSelectedTemplate(null);
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    sendTypingEvent(false);
    const urgentTopic = detectUrgentConsultationTopic(trimmed);
    if (urgentTopic && urgentTopic !== selectedTemplate?.priorityTopic) {
      Alert.alert(isEn ? 'Seek in-person care now' : 'Bạn nên đi khám trực tiếp ngay', urgentConsultationNotice[preferences.language]);
    }
    void dispatchMessage({
      message_type: 'text',
      content: trimmed,
      priority_topic: urgentTopic ?? selectedTemplate?.priorityTopic,
    });
  }, [dispatchMessage, inputText, isEn, preferences.language, selectedTemplate, sendTypingEvent]);

  const uploadPickedAsset = useCallback(
    async (asset: ImagePicker.ImagePickerAsset) => {
      const activeThread = threadRef.current;
      if (!activeThread) {
        return;
      }
      setUploadingImage(true);
      try {
        const fileName =
          asset.fileName ?? `consultation_img_${Date.now()}.jpg`;
        const mimeType = asset.mimeType ?? 'image/jpeg';
        const uploadRes = await consultationApi.uploadAttachment(
          activeThread.id,
          {
            uri: asset.uri,
            name: fileName,
            type: mimeType,
          }
        );
        await dispatchMessage(
          {
            message_type: 'image',
            attachment_object_key: uploadRes.attachment_object_key,
          },
          { localPreviewUri: uploadRes.preview_url || asset.uri }
        );
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
            : isEn
              ? 'Unable to upload image.'
              : 'Không thể tải ảnh lên. Vui lòng thử lại.';
        Alert.alert(isEn ? 'Upload error' : 'Lỗi tải ảnh', msg);
      } finally {
        if (isMountedRef.current) {
          setUploadingImage(false);
        }
      }
    },
    [dispatchMessage, isEn]
  );

  const launchLibrary = useCallback(async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        isEn ? 'Permission required' : 'Chưa cấp quyền',
        isEn
          ? 'Please allow photo library access in Settings.'
          : 'Hãy cho phép ứng dụng truy cập thư viện ảnh trong Cài đặt.'
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (result.canceled || !result.assets[0]) {
      return;
    }
    await uploadPickedAsset(result.assets[0]);
  }, [isEn, uploadPickedAsset]);

  const launchCamera = useCallback(async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        isEn ? 'Permission required' : 'Chưa cấp quyền',
        isEn
          ? 'Please allow camera access in Settings.'
          : 'Hãy cho phép ứng dụng dùng camera trong Cài đặt.'
      );
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (result.canceled || !result.assets[0]) {
      return;
    }
    await uploadPickedAsset(result.assets[0]);
  }, [isEn, uploadPickedAsset]);

  const handlePickImage = useCallback(() => {
    if (uploadingImage || !threadRef.current) {
      return;
    }
    Alert.alert(
      isEn ? 'Attach image' : 'Đính kèm hình ảnh',
      isEn
        ? 'Choose image source to send to the doctor'
        : 'Chọn nguồn ảnh gửi cho bác sĩ',
      [
        {
          text: isEn ? 'Photo library' : 'Thư viện ảnh',
          onPress: () => {
            void launchLibrary();
          },
        },
        {
          text: isEn ? 'Take photo' : 'Chụp ảnh',
          onPress: () => {
            void launchCamera();
          },
        },
        { text: isEn ? 'Cancel' : 'Hủy', style: 'cancel' },
      ]
    );
  }, [isEn, launchCamera, launchLibrary, uploadingImage]);

  const handleSendBiometricSnapshot = useCallback(async () => {
    if (sendingSnapshot || !threadRef.current) {
      return;
    }
    setSendingSnapshot(true);
    try {
      const profile = await fetchPregnancyProfileFromDB();
      const profileId = getProfileIdFromResponse(profile);
      if (!profileId) {
        Alert.alert(
          isEn ? 'No pregnancy profile' : 'Chưa có hồ sơ thai kỳ',
          isEn
            ? 'Please complete your pregnancy profile before sharing biometric metrics.'
            : 'Vui lòng hoàn tất hồ sơ thai kỳ trước khi gửi chỉ số cho bác sĩ.'
        );
        return;
      }

      const checkups: CheckupRecordFromDB[] =
        await fetchCheckupHistoryFromDB(profileId);
      const checkupsWithBio = checkups.filter((c) => c.biometric_data !== null);
      if (checkupsWithBio.length === 0) {
        Alert.alert(
          isEn ? 'No biometric records' : 'Chưa có chỉ số thai kỳ',
          isEn
            ? 'You do not have any ultrasound or biometric measurements recorded yet.'
            : 'Bạn chưa có dữ liệu chỉ số sinh trắc thai kỳ nào. Hãy tải phiếu khám hoặc nhập kết quả trước.'
        );
        return;
      }

      const sortedCheckups = [...checkupsWithBio].sort((a, b) => {
        const timeA = new Date(a.checkup_date || a.created_at).getTime();
        const timeB = new Date(b.checkup_date || b.created_at).getTime();
        return timeB - timeA;
      });
      const latest = sortedCheckups[0];
      const bio = latest.biometric_data;
      if (!bio) {
        return;
      }

      let anomalyFlags: string[] = [];
      try {
        const ruleResults: ClinicalRuleResult[] =
          await fetchClinicalRuleResults(profileId);
        const matched = ruleResults.find(
          (r) =>
            r.biometric_data_id === bio.id || r.checkup_id === latest.id
        );
        if (matched && Array.isArray(matched.flags)) {
          anomalyFlags = matched.flags;
        }
      } catch {
        // Clinical flags are optional if analysis history is unavailable
      }

      const snapshot: BiometricSnapshot = {
        ga_days: Math.max(0, Math.round(latest.gestational_age?.days ?? 0)),
        efw_grams: bio.efw ?? null,
        bpd_mm: bio.bpd ?? null,
        hc_mm: bio.hc ?? null,
        ac_mm: bio.ac ?? null,
        fl_mm: bio.fl ?? null,
        afi_cm: null,
        anomaly_flags: anomalyFlags,
        recorded_at: latest.checkup_date || latest.created_at,
      };

      await dispatchMessage({
        message_type: 'biometric_snapshot',
        content: isEn
          ? `Shared fetal biometry (${formatGaDays(snapshot.ga_days)})`
          : `Đính kèm chỉ số thai kỳ (${formatGaDays(snapshot.ga_days)})`,
        biometric_snapshot: snapshot,
      });
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : isEn
            ? 'Unable to load biometric metrics.'
            : 'Không thể lấy chỉ số thai kỳ gần nhất.';
      Alert.alert(isEn ? 'Error' : 'Lỗi', msg);
    } finally {
      if (isMountedRef.current) {
        setSendingSnapshot(false);
      }
    }
  }, [dispatchMessage, isEn, sendingSnapshot]);

  const headerStatusText = useMemo(() => {
    if (!thread) {
      return isEn ? 'Connecting...' : 'Đang kết nối...';
    }
    const displayDoc = formatDoctorName(thread.assigned_doctor_name, isEn ? 'Dr.' : 'BS.');
    if (displayDoc) {
      return isEn
        ? `Connected with ${displayDoc}`
        : `Đang kết nối với ${displayDoc}`;
    }
    return isEn
      ? 'Waiting for a doctor to accept...'
      : 'Đang chờ bác sĩ trực tiếp nhận...';
  }, [isEn, thread]);

  const renderBiometricCard = (
    snapshot: BiometricSnapshot,
    isPatient: boolean
  ) => {
    const metrics: Array<{ label: string; value: string }> = [];
    if (snapshot.efw_grams !== null) {
      metrics.push({ label: 'EFW', value: `${Math.round(snapshot.efw_grams)} g` });
    }
    if (snapshot.bpd_mm !== null) {
      metrics.push({ label: 'BPD', value: `${snapshot.bpd_mm} mm` });
    }
    if (snapshot.hc_mm !== null) {
      metrics.push({ label: 'HC', value: `${snapshot.hc_mm} mm` });
    }
    if (snapshot.ac_mm !== null) {
      metrics.push({ label: 'AC', value: `${snapshot.ac_mm} mm` });
    }
    if (snapshot.fl_mm !== null) {
      metrics.push({ label: 'FL', value: `${snapshot.fl_mm} mm` });
    }
    if (snapshot.afi_cm !== null) {
      metrics.push({ label: 'AFI', value: `${snapshot.afi_cm} cm` });
    }

    const cardBg = isPatient ? 'rgba(255, 255, 255, 0.14)' : theme.tealSoft;
    const cardBorder = isPatient
      ? 'rgba(255, 255, 255, 0.28)'
      : theme.tealBorder;
    const titleColor = isPatient ? colors.white : theme.tealText;
    const valueColor = isPatient ? colors.white : theme.text;
    const mutedColor = isPatient ? '#D8F7F2' : theme.muted;

    return (
      <View
        style={[
          styles.snapshotCard,
          { backgroundColor: cardBg, borderColor: cardBorder },
        ]}
      >
        <View style={styles.snapshotHeader}>
          <View style={styles.snapshotTitleRow}>
            <Ionicons name="pulse" size={16} color={titleColor} />
            <Text
              style={[
                styles.snapshotTitle,
                fontStyle(13.5, { min: 12.5 }),
                { color: titleColor },
              ]}
            >
              {isEn ? 'Fetal Biometry' : 'Chỉ số thai kỳ'} •{' '}
              {formatGaDays(snapshot.ga_days)}
            </Text>
          </View>
          <Text
            style={[
              styles.snapshotDate,
              fontStyle(11.5, { min: 10.5 }),
              { color: mutedColor },
            ]}
          >
            {formatSnapshotDate(snapshot.recorded_at)}
          </Text>
        </View>

        <View style={styles.snapshotGrid}>
          {metrics.map((metric) => (
            <View key={metric.label} style={styles.snapshotMetricItem}>
              <Text
                style={[
                  styles.snapshotMetricLabel,
                  fontStyle(11, { min: 10 }),
                  { color: mutedColor },
                ]}
              >
                {metric.label}
              </Text>
              <Text
                style={[
                  styles.snapshotMetricValue,
                  fontStyle(13.5, { min: 12.5 }),
                  { color: valueColor },
                ]}
              >
                {metric.value}
              </Text>
            </View>
          ))}
        </View>

        {snapshot.anomaly_flags.length > 0 ? (
          <View style={styles.flagsWrap}>
            {snapshot.anomaly_flags.map((flag, idx) => (
              <View
                key={`${flag}-${idx}`}
                style={[
                  styles.flagBadge,
                  {
                    backgroundColor: isPatient
                      ? 'rgba(254, 240, 138, 0.22)'
                      : theme.badgeWarnBg,
                  },
                ]}
              >
                <Ionicons
                  name="warning-outline"
                  size={12}
                  color={isPatient ? '#FEF08A' : theme.badgeWarnText}
                />
                <Text
                  style={[
                    styles.flagText,
                    fontStyle(11.5, { min: 10.5 }),
                    {
                      color: isPatient ? '#FEF08A' : theme.badgeWarnText,
                    },
                  ]}
                >
                  {flag}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  };

  const renderMessage = ({ item }: { item: UiConsultationMessage }) => {
    if (item.message_type === 'system') {
      return (
        <View style={styles.systemMessageWrap}>
          <View
            style={[
              styles.systemPill,
              { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
            ]}
          >
            <Text
              style={[
                styles.systemText,
                fontStyle(12, { min: 11 }),
                { color: theme.muted },
              ]}
            >
              {item.content || ''}
            </Text>
          </View>
        </View>
      );
    }

    const isPatient = item.sender_role === 'patient';
    const senderName = isPatient ? '' : formatDoctorName(item.sender_name, 'BS.');
    const imageUri = item.attachment_url || item.localPreviewUri || null;
    const bubbleBg = isPatient ? colors.primary : theme.surface;
    const bubbleBorder = isPatient ? colors.primaryDark : theme.border;
    const textColor = isPatient ? colors.white : theme.text;
    const metaColor = isPatient ? '#D8F7F2' : theme.muted;

    return (
      <View
        style={[
          styles.messageRow,
          isPatient ? styles.messageRowRight : styles.messageRowLeft,
        ]}
      >
        {senderName ? (
          <Text
            style={[
              styles.senderName,
              fontStyle(11.5, { min: 10.5 }),
              { color: theme.muted },
            ]}
          >
            {senderName}
          </Text>
        ) : null}

        <View
          style={[
            styles.messageBubble,
            isPatient ? styles.bubbleRight : styles.bubbleLeft,
            { backgroundColor: bubbleBg, borderColor: bubbleBorder },
          ]}
        >
          {item.message_type === 'image' && imageUri ? (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setPreviewImageUri(imageUri)}
            >
              <Image
                source={{ uri: imageUri }}
                style={styles.messageImage}
                resizeMode="cover"
              />
            </TouchableOpacity>
          ) : null}

          {item.message_type === 'biometric_snapshot' &&
          item.biometric_snapshot
            ? renderBiometricCard(item.biometric_snapshot, isPatient)
            : null}

          {item.content ? (
            <Text
              style={[
                styles.messageText,
                fontStyle(14.5, { lineHeight: 20, min: 13.5 }),
                { color: textColor },
                (item.message_type === 'image' ||
                  item.message_type === 'biometric_snapshot') &&
                  styles.captionSpacing,
              ]}
            >
              {item.content}
            </Text>
          ) : null}

          <View style={styles.metaRow}>
            <Text
              style={[
                styles.timeText,
                fontStyle(10.5, { min: 10 }),
                { color: metaColor },
              ]}
            >
              {formatMessageTime(item.created_at)}
            </Text>
            {isPatient ? (
              <View style={styles.statusIconWrap}>
                {item.localStatus === 'sending' ? (
                  <Ionicons name="time-outline" size={12} color={metaColor} />
                ) : item.localStatus === 'failed' ? (
                  <Ionicons
                    name="alert-circle-outline"
                    size={13}
                    color="#FECACA"
                  />
                ) : (
                  <Ionicons
                    name={item.is_read ? 'checkmark-done' : 'checkmark'}
                    size={13}
                    color={item.is_read ? '#A7F3D0' : metaColor}
                  />
                )}
              </View>
            ) : null}
          </View>
        </View>
      </View>
    );
  };

  const canSendText = inputText.trim().length > 0 && thread?.status !== 'closed' && !changingDoctor;
  const urgentDraft = detectUrgentConsultationTopic(inputText);
  const handoffText = thread?.previous_thread_id
    ? thread.assigned_doctor_name
      ? (isEn ? `${thread.assigned_doctor_name} has taken over your consultation.` : `${thread.assigned_doctor_name} đã tiếp nhận ca tư vấn mới của bạn.`)
      : (isEn ? 'Your previous chat was archived. A new doctor can accept this consultation.' : 'Cuộc trò chuyện trước đã được lưu. Ca mới đang chờ bác sĩ khác tiếp nhận.')
    : null;

  async function changeDoctor() {
    const activeThread = threadRef.current;
    if (!activeThread || activeThread.status !== 'active' || changingDoctor) return;
    setChangingDoctor(true);
    try {
      const successor = await consultationApi.changeDoctor(activeThread.id);
      if (threadRef.current?.id === activeThread.id) await loadThread(successor);
    } catch {
      if (isMountedRef.current) {
        Alert.alert(isEn ? 'Unable to change doctor' : 'Chưa thể đổi bác sĩ', isEn ? 'Please try again.' : 'Bạn có thể thử lại.');
      }
    } finally {
      if (isMountedRef.current) setChangingDoctor(false);
    }
  }

  function confirmDoctorChange() {
    Alert.alert(
      isEn ? 'Change consulting doctor?' : 'Đổi bác sĩ tư vấn?',
      isEn
        ? 'Your current chat will be archived. A new consultation will wait for another doctor.'
        : 'Cuộc trò chuyện hiện tại sẽ được lưu vào lịch sử. Ca mới sẽ chờ bác sĩ khác tiếp nhận.',
      [
        { text: isEn ? 'Cancel' : 'Hủy', style: 'cancel' },
        { text: isEn ? 'Change doctor' : 'Đổi bác sĩ', onPress: () => void changeDoctor() },
      ],
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={['top', 'bottom']}
    >
      <StatusBar style={preferences.darkMode ? 'light' : 'dark'} />

      <View
        style={[
          styles.header,
          { backgroundColor: theme.surface, borderBottomColor: theme.border },
        ]}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={[styles.backButton, { backgroundColor: theme.surfaceAlt }]}
          accessibilityRole="button"
          accessibilityLabel={isEn ? 'Go back' : 'Quay lại'}
        >
          <Ionicons name="arrow-back" size={20} color={theme.text} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text
            numberOfLines={1}
            style={[
              styles.headerTitle,
              fontStyle(16, { min: 15, max: 18 }),
              { color: theme.text },
            ]}
          >
            {isEn ? 'Doctor Consultation' : 'Hỏi đáp Bác sĩ'}
          </Text>
          <View style={styles.headerStatusRow}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: wsConnected ? '#10B981' : '#F59E0B' },
              ]}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.headerSubtitle,
                fontStyle(12, { min: 11 }),
                { color: theme.muted },
              ]}
            >
              {doctorTyping
                ? isEn
                  ? 'Doctor is typing...'
                  : 'Bác sĩ đang nhập...'
                : headerStatusText}
            </Text>
          </View>
        </View>
        {thread?.status === 'active' && (
          <Pressable
            accessibilityRole="button"
            disabled={changingDoctor}
            onPress={confirmDoctorChange}
            style={styles.changeDoctorButton}
          >
            <Text style={[fontStyle(14), { color: theme.tealText, fontWeight: '700' }]}>
              {changingDoctor ? (isEn ? 'Changing…' : 'Đang đổi…') : (isEn ? 'Change doctor' : 'Đổi bác sĩ')}
            </Text>
          </Pressable>
        )}
      </View>

      <View style={[styles.scopeNotice, { backgroundColor: theme.surfaceAlt, borderBottomColor: theme.border }]}>
        <Text style={[fontStyle(14, { lineHeight: 20 }), { color: theme.textSecondary }]}>
          {consultationScopeNotice[preferences.language]}
        </Text>
      </View>
      {handoffText && (
        <View style={[styles.scopeNotice, { backgroundColor: theme.tealSoft, borderBottomColor: theme.tealBorder }]}>
          <Text accessibilityLiveRegion="polite" style={[fontStyle(15), { color: theme.tealText }]}>
            {handoffText}
          </Text>
        </View>
      )}

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text
            style={[
              styles.stateText,
              fontStyle(14, { min: 13 }),
              { color: theme.muted },
            ]}
          >
            {isEn
              ? 'Loading consultation...'
              : 'Đang kết nối phòng tư vấn...'}
          </Text>
        </View>
      ) : loadError ? (
        <View style={styles.centerState}>
          <Ionicons
            name="cloud-offline-outline"
            size={42}
            color={theme.muted}
          />
          <Text
            style={[
              styles.stateText,
              fontStyle(14, { min: 13 }),
              { color: theme.textSecondary },
            ]}
          >
            {loadError}
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => {
              void initializeConsultation();
            }}
          >
            <Text style={[styles.retryButtonText, fontStyle(14, { min: 13 })]}>
              {isEn ? 'Try again' : 'Thử lại'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === 'ios' ? 6 : 0}
        >
          {messages.length === 0 ? (
            <View style={[styles.flex, styles.emptyWrap]}>
              <View
                style={[
                  styles.emptyIconWrap,
                  { backgroundColor: theme.tealSoft },
                ]}
              >
                <Ionicons
                  name="chatbubbles-outline"
                  size={28}
                  color={colors.primary}
                />
              </View>
              <Text
                style={[
                  styles.emptyTitle,
                  fontStyle(15.5, { min: 14 }),
                  { color: theme.text },
                ]}
              >
                {isEn
                  ? 'Start a conversation with your doctor'
                  : 'Bắt đầu trao đổi với bác sĩ'}
              </Text>
              <Text
                style={[
                  styles.emptySubtitle,
                  fontStyle(13, { lineHeight: 19, min: 12 }),
                  { color: theme.muted },
                ]}
              >
                {isEn
                  ? 'Send a question, attach an ultrasound image, or share your latest fetal biometry.'
                  : 'Bạn có thể đặt câu hỏi, gửi ảnh phiếu siêu âm hoặc đính kèm chỉ số thai kỳ gần nhất.'}
              </Text>
            </View>
          ) : (
            <FlatList
              data={messages}
              keyExtractor={(item) => item.clientMsgId ?? item.id}
              renderItem={renderMessage}
              inverted
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
            />
          )}

          <View
            style={[
              styles.composerContainer,
              {
                backgroundColor: theme.surface,
                borderTopColor: theme.border,
              },
            ]}
          >
            {thread && thread.status !== 'closed' && (
              <View style={styles.templatePanel}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showTemplates }}
                  onPress={() => setShowTemplates((visible) => !visible)}
                  style={styles.templateToggle}
                >
                  <Text style={[styles.templateHeading, fontStyle(15), { color: theme.tealText }]}>
                    {isEn ? 'Suggested questions' : 'Câu hỏi gợi ý'}
                  </Text>
                  <Ionicons name={showTemplates ? 'chevron-up' : 'chevron-down'} size={16} color={theme.tealText} />
                </Pressable>
                {showTemplates && (
                  <ScrollView style={styles.templateScroll} contentContainerStyle={styles.templateGroups} keyboardShouldPersistTaps="handled">
                    {consultationTemplateGroups.map((group) => (
                      <View key={group.label.en} style={styles.templateGroup}>
                        <Text style={[styles.templateHeading, fontStyle(14), { color: theme.text }]}>
                          {group.label[preferences.language]}
                        </Text>
                        <View style={styles.templateChips}>
                          {group.templates.map((template) => (
                            <Pressable
                              key={template.label.en}
                              accessibilityRole="button"
                              accessibilityState={{ selected: selectedTemplate === template }}
                              onPress={() => selectTemplate(template)}
                              style={[styles.templateChip, { borderColor: theme.tealBorder, backgroundColor: theme.tealSoft }]}
                            >
                              <Text style={[fontStyle(14), { color: theme.tealText }]}>{template.label[preferences.language]}</Text>
                            </Pressable>
                          ))}
                        </View>
                      </View>
                    ))}
                  </ScrollView>
                )}
                {(urgentDraft || selectedTemplate?.guidance) && (
                  <View style={[styles.templateNotice, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                    <Text accessibilityLiveRegion="polite" style={[styles.templateNoticeText, fontStyle(15), { color: theme.text }]}>
                      {urgentDraft ? urgentConsultationNotice[preferences.language] : selectedTemplate?.guidance?.[preferences.language]}
                    </Text>
                    {!urgentDraft && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={isEn ? 'Clear suggested topic' : 'Bỏ chủ đề gợi ý'}
                        onPress={() => setSelectedTemplate(null)}
                        style={styles.templateDismiss}
                      >
                        <Ionicons name="close" size={19} color={theme.muted} />
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            )}
            <View style={styles.quickAttachRow}>
              <TouchableOpacity
                style={[
                  styles.snapshotAttachBtn,
                  {
                    backgroundColor: theme.tealSoft,
                    borderColor: theme.tealBorder,
                  },
                ]}
                onPress={() => {
                  void handleSendBiometricSnapshot();
                }}
                disabled={sendingSnapshot || thread?.status === 'closed'}
              >
                {sendingSnapshot ? (
                  <ActivityIndicator size="small" color={theme.tealText} />
                ) : (
                  <Ionicons name="pulse" size={16} color={theme.tealText} />
                )}
                <Text
                  style={[
                    styles.snapshotAttachText,
                    fontStyle(12.5, { min: 11.5 }),
                    { color: theme.tealText },
                  ]}
                >
                  {isEn
                    ? 'Share fetal biometry'
                    : 'Gửi kèm chỉ số thai kỳ'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.inputRow}>
              <TouchableOpacity
                style={[
                  styles.iconBtn,
                  { backgroundColor: theme.surfaceAlt },
                ]}
                onPress={handlePickImage}
                disabled={uploadingImage || thread?.status === 'closed'}
                accessibilityLabel={isEn ? 'Attach image' : 'Đính kèm ảnh'}
              >
                {uploadingImage ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons
                    name="image-outline"
                    size={22}
                    color={colors.primary}
                  />
                )}
              </TouchableOpacity>

              <TextInput
                value={inputText}
                onChangeText={handleInputChange}
                placeholder={
                  thread?.status === 'closed'
                    ? isEn
                      ? 'Thread is closed'
                      : 'Phiên tư vấn đã đóng'
                    : isEn
                      ? 'Type a message...'
                      : 'Nhập câu hỏi cho bác sĩ...'
                }
                placeholderTextColor={theme.muted}
                editable={thread?.status !== 'closed'}
                multiline
                maxLength={2000}
                style={[
                  styles.textInput,
                  fontStyle(14.5, { min: 13.5 }),
                  {
                    backgroundColor: theme.surfaceAlt,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
              />

              <TouchableOpacity
                style={[
                  styles.sendBtn,
                  !canSendText && styles.sendBtnDisabled,
                ]}
                onPress={handleSendText}
                disabled={!canSendText}
                accessibilityLabel={isEn ? 'Send message' : 'Gửi tin nhắn'}
              >
                <Ionicons name="send" size={18} color={colors.white} />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      <Modal
        visible={previewImageUri !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImageUri(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={styles.modalCloseBtn}
            onPress={() => setPreviewImageUri(null)}
          >
            <Ionicons name="close" size={26} color={colors.white} />
          </Pressable>
          {previewImageUri ? (
            <Image
              source={{ uri: previewImageUri }}
              style={styles.modalImage}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: { flex: 1 },
  headerTitle: { fontSize: 16, fontWeight: '800' },
  headerStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    gap: 6,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  headerSubtitle: { flex: 1, fontSize: 12, fontWeight: '500' },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 12,
  },
  stateText: { textAlign: 'center', fontSize: 14 },
  retryButton: {
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  retryButtonText: { color: colors.white, fontWeight: '700' },
  listContent: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexGrow: 1,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 48,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 15.5, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: {
    marginTop: 6,
    fontSize: 13,
    textAlign: 'center',
  },
  systemMessageWrap: {
    alignItems: 'center',
    marginVertical: 8,
  },
  systemPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
  },
  systemText: { fontSize: 12, textAlign: 'center' },
  messageRow: {
    marginVertical: 4,
    maxWidth: '84%',
  },
  messageRowRight: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  messageRowLeft: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  senderName: {
    fontSize: 11.5,
    fontWeight: '600',
    marginBottom: 3,
    marginLeft: 4,
  },
  messageBubble: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 1,
  },
  bubbleRight: {
    borderBottomRightRadius: 4,
  },
  bubbleLeft: {
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 14.5,
  },
  captionSpacing: {
    marginTop: 6,
  },
  messageImage: {
    width: 210,
    height: 160,
    borderRadius: 10,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 4,
    gap: 4,
  },
  timeText: { fontSize: 10.5 },
  statusIconWrap: { marginLeft: 2 },
  snapshotCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    minWidth: 220,
  },
  snapshotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  snapshotTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  snapshotTitle: { fontSize: 13.5, fontWeight: '800' },
  snapshotDate: { fontSize: 11.5 },
  snapshotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  snapshotMetricItem: {
    minWidth: '28%',
  },
  snapshotMetricLabel: { fontSize: 11, fontWeight: '600' },
  snapshotMetricValue: { fontSize: 13.5, fontWeight: '800', marginTop: 1 },
  flagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  flagBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  flagText: { fontSize: 11.5, fontWeight: '700' },
  composerContainer: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
  },
  templatePanel: { gap: 8 },
  scopeNotice: { paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1 },
  changeDoctorButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  templateToggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6 },
  templateHeading: { fontWeight: '700' },
  templateScroll: { maxHeight: 224 },
  templateGroups: { gap: 10 },
  templateGroup: { gap: 5 },
  templateChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  templateChip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1 },
  templateNotice: { flexDirection: 'row', alignItems: 'center', paddingLeft: 10, borderRadius: 12, borderWidth: 1 },
  templateNoticeText: { flex: 1, paddingVertical: 8 },
  templateDismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  quickAttachRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  snapshotAttachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  snapshotAttachText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 110,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14.5,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseBtn: {
    position: 'absolute',
    top: 48,
    right: 20,
    zIndex: 10,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalImage: {
    width: '94%',
    height: '80%',
  },
});
