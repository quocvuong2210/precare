import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import ScreenHeader from '../components/ScreenHeader';
import { computeExpectedGaDays, evaluateGaMismatch } from '../utils/gaMismatch';
import { useAppSettings } from '../context/AppSettingsContext';
import { colors } from '../theme/colors';
import type { MainTabParamList } from '../navigation/MainTabs';
import type { UploadStackParamList } from '../navigation/UploadNavigator';
import {
  API_BASE_URL,
  currentUserProfile,
  fetchCheckupHistoryFromDB,
  fetchPregnancyProfileFromDB,
  restoreSession,
  requireActivePregnancyProfileId,
  isUuid,
} from '../services/api';
import {
  ingestUploadSingle,
  ingestUploadBatch,
  getIngestTaskStatus,
  getIngestBatchStatus,
  getIngestFileDetail,
  deleteIngestFile,
  getProfileIngestFiles,
  retryIngestFile,
  submitConfirmedOcrCheckup,
  resolveFileMimeType,
  type IngestFileDetailData,
} from '../services/upload.service';

type Props = CompositeScreenProps<
  NativeStackScreenProps<UploadStackParamList, 'UploadHome'>,
  BottomTabScreenProps<MainTabParamList, 'Upload'>
>;

/* =========================================================================
   8 ĐẦU API PARACLINICAL INGEST & QUEUE (CHUẨN SWAGGER)
   ========================================================================= */
export const INGEST_ENDPOINTS = {
  uploadSingle: `${API_BASE_URL}/ingest/upload`,
  uploadBatch: `${API_BASE_URL}/ingest/upload-batch`,
  taskStatus: (taskId: string) =>
    `${API_BASE_URL}/ingest/tasks/${encodeURIComponent(taskId)}/status`,
  batchStatus: (batchId: string) =>
    `${API_BASE_URL}/ingest/batches/${encodeURIComponent(batchId)}/status`,
  fileDetail: (fileId: string) =>
    `${API_BASE_URL}/ingest/files/${encodeURIComponent(fileId)}`,
  deleteFile: (fileId: string) =>
    `${API_BASE_URL}/ingest/files/${encodeURIComponent(fileId)}`,
  profileFiles: (profileId: string) =>
    `${API_BASE_URL}/ingest/profiles/${encodeURIComponent(profileId)}/files`,
  retryFile: (fileId: string) =>
    `${API_BASE_URL}/ingest/files/${encodeURIComponent(fileId)}/retry`,
};

export const API_UPLOAD_URL = INGEST_ENDPOINTS.uploadSingle;

export const DEFAULT_RULE_VERSION = 'WHO-Hadlock-Percentile-v1.2';
export const DEFAULT_MODEL_VERSION = 'PreCare-OCR-L1-v1.0';
export const MANUAL_MODEL_VERSION = 'PreCare-ManualEntry-L1-v1.0';

export type Status = 'processing' | 'done' | 'submitted' | 'pending' | 'failed';
export type SeverityLevel = 'normal' | 'warning' | 'danger';

export type MedicalMetric = {
  key: string;
  label: string;
  value: string;
  unit: string;
  refRange: string;
  percentile?: number;
  severity: SeverityLevel;
  clinicalNote: string;
  webClinicalNote?: string;
  missingFromOcr?: boolean;
  isEstimated?: boolean;
};

export type MedicalAnalysisResult = {
  recordType: string;
  checkupDate?: string;
  gestationalWeek: number;
  gestationalDays: number;
  gestationalAge: string;
  summary: string;
  appConclusion?: string;
  doctorConclusion: string;
  percentileDropNote?: string | null;
  rule_version?: string;
  model_version?: string;
  overallSeverity: SeverityLevel;
  metrics: MedicalMetric[];
  savedToProfile: boolean;
};

export type UploadItem = {
  id: string;
  fileId?: string;
  taskId?: string;
  batchId?: string;
  profileId?: string;
  checkupId?: string | null;
  presignedUrl?: string;
  verificationUrl?: string;
  progressPercentage?: number;
  stageMessage?: string;
  canRetry?: boolean;
  isTimedOut?: boolean;
  errorMessage?: string;
  name: string;
  time: string;
  status: Status;
  uri?: string;
  mimeType?: string;
  analysis?: MedicalAnalysisResult;
};

const MAX_SIZE = 20 * 1024 * 1024;
const POLL_INTERVAL_MS = 2000;
// CPU OCR takes several minutes on this worker; allow up to six minutes for completion.
const MAX_POLL_ATTEMPTS = 180;
const DATABASE_CHECKUP_METRIC_KEYS = new Set(['bpd', 'hc', 'ac', 'fl', 'efw', 'weight', 'bp']);

const STATUS_STYLE: Record<Status, { label: string; bg: string; color: string }> = {
  processing: { label: 'Đang phân tích...', bg: '#FEF9C3', color: '#A16207' },
  pending:    { label: 'Chờ đối chiếu', bg: '#DBEAFE', color: '#1D4ED8' },
  submitted:  { label: 'Chờ bác sĩ duyệt', bg: '#FEF9C3', color: '#A16207' },
  done:       { label: 'Bác sĩ đã duyệt', bg: '#CCFBF1', color: colors.primaryDark },
  failed:     { label: 'Trích xuất lỗi',    bg: '#FEE2E2', color: '#DC2626' },
};

const SEVERITY_THEME: Record<
  SeverityLevel,
  {
    cardBg: string;
    border: string;
    valueColor: string;
    badgeBg: string;
    badgeColor: string;
    badgeLabel: string;
    icon: keyof typeof Ionicons.glyphMap;
  }
> = {
  normal: {
    cardBg: '#FFFFFF',
    border: '#E2E8F0',
    valueColor: '#0F172A',
    badgeBg: '#DCFCE7',
    badgeColor: '#15803D',
    badgeLabel: 'Mức Xanh (10th–90th)',
    icon: 'checkmark-circle',
  },
  warning: {
    cardBg: '#FEFCE8',
    border: '#FACC15',
    valueColor: '#A16207',
    badgeBg: '#FEF08A',
    badgeColor: '#854D0E',
    badgeLabel: 'Mức Vàng (Cần theo dõi)',
    icon: 'warning',
  },
  danger: {
    cardBg: '#FEF2F2',
    border: '#EF4444',
    valueColor: '#DC2626',
    badgeBg: '#FEE2E2',
    badgeColor: '#991B1B',
    badgeLabel: 'Mức Đỏ (<3rd / >97th)',
    icon: 'alert-circle',
  },
};

type RangePair = [number, number];
type WeeklyFetalStandard = {
  bpd: RangePair;
  hc: RangePair;
  ac: RangePair;
  fl: RangePair;
  efw: RangePair;
};

const FETAL_GROWTH_BY_WEEK: Record<number, WeeklyFetalStandard> = {
  12: { bpd: [18, 24], hc: [65, 85],   ac: [52, 68],   fl: [7, 12],  efw: [12, 20] },
  13: { bpd: [21, 28], hc: [78, 98],   ac: [64, 82],   fl: [10, 15], efw: [20, 32] },
  14: { bpd: [25, 32], hc: [92, 114],  ac: [76, 96],   fl: [13, 19], efw: [35, 55] },
  15: { bpd: [29, 36], hc: [105, 128], ac: [88, 108],  fl: [16, 22], efw: [58, 88] },
  16: { bpd: [32, 39], hc: [118, 142], ac: [98, 120],  fl: [19, 25], efw: [85, 125] },
  17: { bpd: [35, 43], hc: [130, 156], ac: [110, 134], fl: [22, 28], efw: [120, 170] },
  18: { bpd: [39, 46], hc: [144, 170], ac: [122, 146], fl: [25, 31], efw: [165, 230] },
  19: { bpd: [42, 49], hc: [155, 182], ac: [133, 158], fl: [28, 34], efw: [215, 295] },
  20: { bpd: [45, 52], hc: [166, 194], ac: [144, 170], fl: [31, 37], efw: [275, 375] },
  21: { bpd: [48, 55], hc: [178, 206], ac: [154, 182], fl: [33, 40], efw: [340, 455] },
  22: { bpd: [50, 58], hc: [188, 218], ac: [165, 193], fl: [36, 42], efw: [410, 550] },
  23: { bpd: [53, 60], hc: [198, 228], ac: [174, 203], fl: [38, 45], efw: [490, 650] },
  24: { bpd: [54, 62], hc: [206, 236], ac: [182, 208], fl: [39, 46], efw: [600, 780] },
  25: { bpd: [58, 66], hc: [218, 248], ac: [195, 225], fl: [43, 49], efw: [680, 900] },
  26: { bpd: [61, 69], hc: [228, 258], ac: [205, 236], fl: [45, 52], efw: [800, 1060] },
  27: { bpd: [64, 72], hc: [238, 268], ac: [216, 248], fl: [48, 54], efw: [920, 1230] },
  28: { bpd: [67, 75], hc: [248, 278], ac: [226, 260], fl: [50, 56], efw: [1060, 1410] },
  29: { bpd: [70, 78], hc: [258, 288], ac: [236, 270], fl: [52, 59], efw: [1210, 1610] },
  30: { bpd: [72, 80], hc: [266, 296], ac: [246, 282], fl: [54, 61], efw: [1380, 1820] },
  31: { bpd: [75, 83], hc: [274, 304], ac: [256, 292], fl: [57, 63], efw: [1550, 2050] },
  32: { bpd: [77, 85], hc: [282, 312], ac: [266, 304], fl: [59, 65], efw: [1730, 2280] },
  33: { bpd: [80, 88], hc: [290, 320], ac: [276, 314], fl: [61, 67], efw: [1930, 2530] },
  34: { bpd: [82, 90], hc: [296, 326], ac: [286, 324], fl: [63, 69], efw: [2130, 2790] },
  35: { bpd: [84, 92], hc: [303, 333], ac: [295, 334], fl: [65, 71], efw: [2340, 3050] },
  36: { bpd: [86, 94], hc: [309, 339], ac: [304, 344], fl: [66, 73], efw: [2540, 3300] },
  37: { bpd: [88, 96], hc: [314, 344], ac: [313, 354], fl: [68, 75], efw: [2740, 3540] },
  38: { bpd: [89, 97], hc: [319, 349], ac: [321, 362], fl: [70, 76], efw: [2920, 3760] },
  39: { bpd: [90, 98], hc: [323, 353], ac: [329, 370], fl: [71, 78], efw: [3080, 3950] },
  40: { bpd: [91, 99], hc: [327, 357], ac: [336, 378], fl: [72, 79], efw: [3220, 4100] },
  41: { bpd: [91, 100], hc: [328, 360], ac: [340, 382], fl: [73, 80], efw: [3300, 4200] },
};

export function getPregnancyStageInfo(week: number) {
  const clampedWeek = Math.max(12, Math.min(41, Math.round(week || 24)));
  const month = Math.min(9, Math.max(3, Math.ceil(clampedWeek / 4.3)));
  const trimester = clampedWeek <= 13 ? 1 : clampedWeek <= 27 ? 2 : 3;
  return {
    clampedWeek,
    month,
    trimester,
    stageLabel: `Tuần ${clampedWeek} · Tháng thứ ${month} (Tam cá nguyệt ${trimester})`,
  };
}

export function getFetalMetricBoundsByWeek(
  key: 'bpd' | 'hc' | 'ac' | 'fl' | 'efw',
  week: number,
  unit: string
) {
  const { clampedWeek } = getPregnancyStageInfo(week);
  const std = FETAL_GROWTH_BY_WEEK[clampedWeek] || FETAL_GROWTH_BY_WEEK[24];
  const [minNormal, maxNormal] = std[key];
  const span = Math.max(4, maxNormal - minNormal);
  const margin = key === 'efw' ? Math.round(span * 0.55) : Math.max(3, Math.round(span * 0.5));
  const dangerLow = Math.max(1, minNormal - margin);
  const dangerHigh = maxNormal + margin;

  return {
    clampedWeek,
    minNormal,
    maxNormal,
    dangerLow,
    dangerHigh,
    refRange: `${minNormal} – ${maxNormal} ${unit} (Chuẩn tuần ${clampedWeek})`,
  };
}

export async function resolveAccountStorageKey(): Promise<string> {
  if (currentUserProfile?.email) {
    return `precare_uploaded_records_${currentUserProfile.email.trim().toLowerCase()}`;
  }
  const restored = await restoreSession();
  if (restored?.email) {
    return `precare_uploaded_records_${restored.email.trim().toLowerCase()}`;
  }
  return 'precare_uploaded_records_guest_account';
}

export function evaluateMetricByWeek(
  key: string,
  rawValue: string,
  gestationalWeek: number = 24
): {
  severity: SeverityLevel;
  clinicalNote: string;
  refRange?: string;
} {
  const clean = rawValue.trim();
  const lower = clean.toLowerCase();
  const { clampedWeek, month, trimester } = getPregnancyStageInfo(gestationalWeek);

  if (key === 'bpd' || key === 'hc' || key === 'ac' || key === 'fl' || key === 'efw') {
    const unit = key === 'efw' ? 'g' : 'mm';
    const bounds = getFetalMetricBoundsByWeek(key, clampedWeek, unit);
    const numMatch = clean.replace(',', '.').match(/\d+(\.\d+)?/);
    const num = numMatch ? parseFloat(numMatch[0]) : NaN;

    if (isNaN(num) || num <= 0) {
      return {
        severity: 'danger',
        clinicalNote: 'Giá trị không hợp lệ',
        refRange: bounds.refRange,
      };
    }

    if (num < bounds.dangerLow) {
      return {
        severity: 'danger',
        clinicalNote: `Mức Đỏ (< 3rd): Thấp hơn nhiều so với chuẩn Tuần ${clampedWeek} - Tháng ${month} (${bounds.minNormal}–${bounds.maxNormal} ${unit}). Mẹ nên đi khám để bác sĩ kiểm tra kỹ hơn cho bé nhé.`,
        refRange: bounds.refRange,
      };
    }

    if (num > bounds.dangerHigh) {
      return {
        severity: 'danger',
        clinicalNote: `Mức Đỏ (> 97th): Cao hơn nhiều so với chuẩn Tuần ${clampedWeek} - Tháng ${month} (${bounds.minNormal}–${bounds.maxNormal} ${unit}). Mẹ nên trao đổi trực tiếp với bác sĩ nhé.`,
        refRange: bounds.refRange,
      };
    }

    if (num < bounds.minNormal) {
      return {
        severity: 'warning',
        clinicalNote: `Mức Vàng (3rd–10th): Hơi thấp nhẹ so với chuẩn Tuần ${clampedWeek} (${bounds.minNormal}–${bounds.maxNormal} ${unit}). Mẹ chú ý dinh dưỡng và theo dõi kỳ khám tới nhé.`,
        refRange: bounds.refRange,
      };
    }

    if (num > bounds.maxNormal) {
      return {
        severity: 'warning',
        clinicalNote: `Mức Vàng (90th–97th): Nhỉnh hơn chuẩn Tuần ${clampedWeek} (${bounds.minNormal}–${bounds.maxNormal} ${unit}). Mẹ lưu ý theo dõi thêm cùng bác sĩ nhé.`,
        refRange: bounds.refRange,
      };
    }

    return {
      severity: 'normal',
      clinicalNote: `Mức Xanh (10th–90th): Đạt chuẩn Tuần ${clampedWeek} · Tháng thứ ${month} (${bounds.minNormal}–${bounds.maxNormal} ${unit}). Thai phát triển tương xứng tuổi thai.`,
      refRange: bounds.refRange,
    };
  }

  if (key === 'hgb') {
    const minHgb = trimester === 2 ? 10.5 : 11.0;
    const refText = `${minHgb.toFixed(1)} – 14.5 g/dL (Tam cá nguyệt ${trimester})`;
    const numMatch = clean.replace(',', '.').match(/\d+(\.\d+)?/);
    const num = numMatch ? parseFloat(numMatch[0]) : NaN;

    if (!isNaN(num)) {
      if (num < 9.5) {
        return {
          severity: 'danger',
          clinicalNote: `Mức Đỏ: Huyết sắc tố ở tháng thứ ${month} thấp (${num} < 9.5 g/dL). Mẹ nên đến gặp bác sĩ để được tư vấn chăm sóc phù hợp nhé.`,
          refRange: refText,
        };
      }
      if (num < minHgb) {
        return {
          severity: 'warning',
          clinicalNote: `Mức Vàng: Huyết sắc tố hơi thấp nhẹ so với chuẩn Tam cá nguyệt ${trimester} (< ${minHgb} g/dL). Mẹ hãy tham khảo ý kiến bác sĩ nhé.`,
          refRange: refText,
        };
      }
      return {
        severity: 'normal',
        clinicalNote: `Đủ huyết sắc tố chuẩn Tam cá nguyệt ${trimester} (≥ ${minHgb} g/dL).`,
        refRange: refText,
      };
    }
  }

  if (key === 'pro') {
    const numMatch = clean.replace(',', '.').match(/\d+(\.\d+)?/);
    const num = numMatch ? parseFloat(numMatch[0]) : NaN;
    if (!isNaN(num)) {
      if (num >= 0.3) {
        return {
          severity: 'danger',
          clinicalNote: `Mức Đỏ: Đạm niệu cao (${num} g/L ≥ 0.3) ở tuần ${clampedWeek} — Mẹ nên đi khám sớm để bác sĩ kiểm tra kết hợp cùng huyết áp nhé.`,
        };
      }
      if (num >= 0.15) {
        return {
          severity: 'warning',
          clinicalNote: `Mức Vàng: Có vết Protein niệu (${num} g/L) ở tuần ${clampedWeek} — Mẹ nhớ uống đủ nước và theo dõi huyết áp nhé.`,
        };
      }
      return {
        severity: 'normal',
        clinicalNote: 'Âm tính (< 0.15 g/L) — Chỉ số nước tiểu bình thường.',
      };
    }
    if (lower.includes('positive') || lower.includes('dương tính') || lower.includes('++') || lower.includes('+++')) {
      return { severity: 'danger', clinicalNote: 'Mức Đỏ: Đạm niệu cao — Mẹ nên đi khám sớm nhé.' };
    }
    if (lower.includes('vết') || lower.includes('trace') || lower.includes('+')) {
      return { severity: 'warning', clinicalNote: 'Mức Vàng: Có vết Protein niệu — Cần theo dõi và kiểm tra lại.' };
    }
    return { severity: 'normal', clinicalNote: 'Âm tính (Negative) — Bình thường' };
  }

  if (key === 'glu') {
    const numMatch = clean.replace(',', '.').match(/\d+(\.\d+)?/);
    const num = numMatch ? parseFloat(numMatch[0]) : NaN;
    if (!isNaN(num)) {
      const refRange = '3.9–5.5 mmol/L (theo khoảng tham chiếu trên phiếu)';
      if (num < 3.9) {
        return {
          severity: 'warning',
          clinicalNote: `GLU ${num} mmol/L thấp hơn khoảng tham chiếu trên phiếu (3.9–5.5). Bác sĩ cần đối chiếu với loại xét nghiệm.`,
          refRange,
        };
      }
      if (num > 5.5) {
        return {
          severity: 'warning',
          clinicalNote: `GLU ${num} mmol/L cao hơn khoảng tham chiếu trên phiếu (3.9–5.5). Điều này không tự xác định tiểu đường thai kỳ; hãy trao đổi với bác sĩ về loại xét nghiệm.`,
          refRange,
        };
      }
      return {
        severity: 'normal',
        clinicalNote: `GLU ${num} mmol/L nằm trong khoảng tham chiếu trên phiếu (3.9–5.5).`,
        refRange,
      };
    }
  }

  if (key === 'bp') {
    const parts = clean.split('/');
    const sys = parseFloat(parts[0]);
    const dia = parseFloat(parts[1] || '0');
    if (!isNaN(sys) && !isNaN(dia)) {
      if (sys >= 140 || dia >= 90 || sys < 90) {
        return {
          severity: 'danger',
          clinicalNote: `Mức Đỏ: Huyết áp (${clean} mmHg) nằm ngoài khoảng ổn định — Mẹ hãy nghỉ ngơi và sớm đến gặp bác sĩ nhé.`,
        };
      }
      if (sys >= 130 || dia >= 85) {
        return {
          severity: 'warning',
          clinicalNote: `Mức Vàng: Huyết áp chớm cao (${clean} mmHg) — Mẹ nên nghỉ ngơi, ăn nhạt và đo lại hàng ngày nhé.`,
        };
      }
    }
    return { severity: 'normal', clinicalNote: 'Huyết áp ổn định (< 130/85 mmHg).' };
  }

  if (key === 'leu') {
    if (lower.includes('positive') || lower.includes('dương') || lower.includes('+') || (parseFloat(clean) || 0) > 25) {
      return { severity: 'warning', clinicalNote: 'Bạch cầu niệu dương tính — Cần trao đổi thêm với bác sĩ' };
    }
    return { severity: 'normal', clinicalNote: 'Âm tính — Bình thường' };
  }

  const numMatch = clean.replace(',', '.').match(/\d+(\.\d+)?/);
  const num = numMatch ? parseFloat(numMatch[0]) : NaN;
  if (isNaN(num)) return { severity: 'normal', clinicalNote: 'Trong giới hạn sinh lý' };

  switch (key) {
    case 'fhr':
      if (num < 110 || num > 170) {
        return { severity: 'danger', clinicalNote: 'Mức Đỏ: Nhịp tim thai ngoài ngưỡng 110–170 bpm, mẹ nên đi khám ngay nhé' };
      }
      if (num < 120 || num > 160) {
        return { severity: 'warning', clinicalNote: 'Mức Vàng: Nhịp tim thai lệch nhẹ ngưỡng 120–160 bpm, cần theo dõi thêm' };
      }
      return { severity: 'normal', clinicalNote: 'Nhịp tim thai đều rõ, đáp ứng tốt (120–160 bpm)' };

    case 'afi':
      if (num < 5 || num > 24) {
        return { severity: 'danger', clinicalNote: 'AFI ngoài khoảng tham khảo 5–24 cm; hãy trao đổi với bác sĩ để đối chiếu trên phiếu.', refRange: '5–24 cm' };
      }
      if (num < 8 || num > 18) {
        return { severity: 'warning', clinicalNote: 'AFI gần ngoài khoảng tham khảo thường dùng 8–18 cm; hãy trao đổi với bác sĩ.', refRange: '5–24 cm' };
      }
      return { severity: 'normal', clinicalNote: 'AFI nằm trong khoảng tham khảo thường dùng 8–18 cm.', refRange: '5–24 cm' };

    case 'wbc':
      if (num > 15.0 || num < 3.5) {
        return { severity: 'danger', clinicalNote: 'Mức Đỏ: Bạch cầu lệch nhiều so với chuẩn, mẹ nên nhờ bác sĩ kiểm tra nhé' };
      }
      if (num > 11.0 || num < 4.5) {
        return { severity: 'warning', clinicalNote: 'Mức Vàng: Bạch cầu thay đổi nhẹ sinh lý thai kỳ' };
      }
      return { severity: 'normal', clinicalNote: 'Số lượng bạch cầu bình thường (4.5–11.0 G/L)' };

    case 'ph':
      if (num < 4.5 || num > 8.0) {
        return { severity: 'warning', clinicalNote: 'Độ pH nước tiểu lệch ngưỡng 5.0–7.5' };
      }
      return { severity: 'normal', clinicalNote: 'Độ pH nước tiểu bình thường (5.0–7.5)' };

    default:
      return { severity: 'normal', clinicalNote: 'Ổn định theo tuổi thai' };
  }
}

export function summarizeAnalysisState(
  metrics: MedicalMetric[],
  fileName: string,
  gestationalWeek: number = 24
) {
  const { stageLabel } = getPregnancyStageInfo(gestationalWeek);
  const dangerList = metrics.filter((m) => m.severity === 'danger');
  const warningList = metrics.filter((m) => m.severity === 'warning');

  if (dangerList.length > 0) {
    const details = dangerList.map((m) => `${m.label}: ${m.value} ${m.unit}`).join('; ');
    return {
      overallSeverity: 'danger' as SeverityLevel,
      doctorConclusion: `[Đối chiếu chuẩn ${stageLabel}] — MỨC ĐỎ: Phát hiện ${dangerList.length} chỉ số nằm ngoài ngưỡng an toàn [${details}]${
        warningList.length > 0 ? ` và ${warningList.length} chỉ số cần theo dõi` : ''
      }. Mẹ nên sớm đến cơ sở y tế để bác sĩ chuyên khoa trực tiếp kiểm tra và tư vấn nhé.`,
    };
  }

  if (warningList.length > 0) {
    const details = warningList.map((m) => `${m.label}: ${m.value} ${m.unit}`).join('; ');
    return {
      overallSeverity: 'warning' as SeverityLevel,
      doctorConclusion: `[Đối chiếu chuẩn ${stageLabel}] — MỨC VÀNG: Có ${warningList.length} chỉ số cần lưu ý theo dõi thêm [${details}]. Mẹ hãy giữ tinh thần thoải mái, ăn uống nghỉ ngơi điều độ và trao đổi với bác sĩ trong kỳ khám tới nhé.`,
    };
  }

  return {
    overallSeverity: 'normal' as SeverityLevel,
    doctorConclusion: `[Đối chiếu chuẩn ${stageLabel}] — MỨC XANH: Tất cả ${metrics.length} chỉ số từ "${fileName}" đều nằm trong khoảng chuẩn của tuần thai hiện tại. Mẹ và bé đang phát triển rất tốt!`,
  };
}

function buildMetricByWeek(
  key: string,
  label: string,
  value: string,
  unit: string,
  defaultRefRange: string,
  gestationalWeek: number
): MedicalMetric {
  const normalized = normalizeMetricValueAndUnit(key, value, unit);
  const evalResult = evaluateMetricByWeek(key, normalized.value, gestationalWeek);
  return {
    key,
    label,
    value: normalized.value,
    unit: normalized.unit,
    refRange: evalResult.refRange || defaultRefRange,
    severity: evalResult.severity,
    clinicalNote: evalResult.clinicalNote,
  };
}

function normalizeMetricValueAndUnit(
  key: string,
  value: string,
  unit: string
): { value: string; unit: string } {
  if (key !== 'afi') return { value, unit };

  const numericMatch = value.replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (!numericMatch) return { value, unit: 'cm' };

  const numericValue = Number(numericMatch[0]);
  const sourceUnit = `${value} ${unit}`.toLowerCase();
  const valueInCm = sourceUnit.includes('mm') || (!sourceUnit.includes('cm') && numericValue > 40)
    ? numericValue / 10
    : numericValue;

  return { value: String(Number(valueInCm.toFixed(2))), unit: 'cm' };
}

function detectWeekFromFileName(fileName: string): number {
  const lower = fileName.toLowerCase();
  const match =
    lower.match(/(?:tuan|tuần|week|w)[_\-\s]*(\d{2})/i) ||
    lower.match(/(\d{2})[_\-\s]*(?:tuan|tuần|week|w)/i);
  if (match) {
    const w = parseInt(match[1], 10);
    if (w >= 12 && w <= 41) return w;
  }
  return 24;
}

const RAW_TEXT_METRIC_DETAILS: Record<string, { label: string; unit: string; ref: string }> = {
  bpd: { label: 'Đường kính lưỡng đỉnh (BPD)', unit: 'mm', ref: '' },
  hc: { label: 'Chu vi đầu (HC)', unit: 'mm', ref: '' },
  ac: { label: 'Chu vi vòng bụng (AC)', unit: 'mm', ref: '' },
  fl: { label: 'Chiều dài xương đùi (FL)', unit: 'mm', ref: '' },
  efw: { label: 'Cân nặng thai ước tính (EFW)', unit: 'g', ref: '' },
  crl: { label: 'Chiều dài đầu mông (CRL)', unit: 'mm', ref: '' },
  nt: { label: 'Độ mờ da gáy (NT)', unit: 'mm', ref: '' },
  afi: { label: 'Chỉ số nước ối (AFI)', unit: 'cm', ref: '' },
  fhr: { label: 'Nhịp tim thai (FHR)', unit: 'bpm', ref: '' },
  weight: { label: 'Cân nặng mẹ', unit: 'kg', ref: '' },
  bp: { label: 'Huyết áp mẹ', unit: 'mmHg', ref: '< 130/85 mmHg' },
  hgb: { label: 'Hemoglobin máu (HGB)', unit: 'g/dL', ref: '' },
  wbc: { label: 'Bạch cầu máu (WBC)', unit: 'G/L', ref: '4.5–11.0 G/L' },
  glu: { label: 'Đường huyết (GLU)', unit: 'mmol/L', ref: '3.9–5.5 mmol/L theo phiếu' },
  pro: { label: 'Protein niệu (PRO)', unit: 'g/L', ref: '' },
  ph: { label: 'Độ pH nước tiểu', unit: '', ref: '5.0–7.5' },
  leu: { label: 'Bạch cầu niệu (LEU)', unit: '', ref: '' },
};

function normalizeOcrTextForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function parseRawTextMetricValues(rawText: string): Record<string, string> {
  if (!rawText.trim()) return {};

  const normalizedText = normalizeOcrTextForSearch(rawText);
  const rules: Array<{
    key: string;
    labelPattern: string;
    min: number;
    max: number;
    unit: string;
  }> = [
    { key: 'bpd', labelPattern: 'duong\\s*kinh\\s*(?:luong\\s*)?dinh|dk\\s*luong\\s*dinh|dkld|\\bb\\s*\\.?\\s*p\\s*\\.?\\s*d\\.?\\b', min: 10, max: 120, unit: 'mm' },
    { key: 'hc', labelPattern: 'chu\\s*vi\\s*(?:vong\\s*)?dau|cv\\s*dau|\\bh\\s*\\.?\\s*c\\.?\\b', min: 50, max: 400, unit: 'mm' },
    { key: 'ac', labelPattern: 'chu\\s*vi\\s*(?:vong\\s*)?bung|cv\\s*bung|\\ba\\s*\\.?\\s*c\\.?\\b', min: 50, max: 450, unit: 'mm' },
    { key: 'fl', labelPattern: 'chieu\\s*dai\\s*xuong\\s*dui|cd\\s*xuong\\s*dui|cdxd|\\bf\\s*\\.?\\s*l\\.?\\b', min: 5, max: 95, unit: 'mm' },
    { key: 'efw', labelPattern: 'can\\s*nang\\s*(?:thai\\s*)?uoc\\s*tinh|trong\\s*luong\\s*thai|\\be\\s*\\.?\\s*f\\s*\\.?\\s*w\\.?\\b', min: 50, max: 6000, unit: 'g' },
    { key: 'crl', labelPattern: 'chieu\\s*dai\\s*dau\\s*mong|cd\\s*dau\\s*mong|\\bc\\s*\\.?\\s*r\\s*\\.?\\s*l\\.?\\b', min: 5, max: 120, unit: 'mm' },
    { key: 'nt', labelPattern: 'do\\s*mo\\s*da\\s*gay|khoang\\s*sang\\s*sau\\s*gay|dmdg|\\bn\\s*\\.?\\s*t\\.?\\b', min: 0.5, max: 10, unit: 'mm' },
    { key: 'afi', labelPattern: 'chi\\s*so\\s*(?:nuoc\\s*)?oi|\\ba\\s*\\.?\\s*f\\s*\\.?\\s*i\\.?\\b', min: 2, max: 35, unit: 'cm' },
    { key: 'fhr', labelPattern: 'nhip\\s*tim(?:\\s*thai)?|tim\\s*thai|\\bf\\s*\\.?\\s*h\\s*\\.?\\s*r\\.?\\b', min: 80, max: 220, unit: 'bpm' },
    { key: 'weight', labelPattern: 'can\\s*nang\\s*(?:me|thai\\s*phu)|\\bweight\\b|\\bwt\\b', min: 30, max: 200, unit: 'kg' },
    { key: 'hgb', labelPattern: '\\bhgb\\b|\\bhemoglobin\\b|\\bhb\\b', min: 3, max: 25, unit: 'g/dL' },
    { key: 'wbc', labelPattern: '\\bwbc\\b|bach\\s*cau', min: 0.1, max: 100, unit: 'G/L' },
    { key: 'glu', labelPattern: '\\bglu\\b|\\bglucose\\b|duong\\s*huyet', min: 1, max: 40, unit: 'mmol/L' },
    { key: 'pro', labelPattern: '\\bprotein\\b|\\bpro\\b', min: 0, max: 20, unit: 'g/L' },
    { key: 'ph', labelPattern: '\\bp\\s*h\\b|do\\s*p\\s*h', min: 0, max: 14, unit: '' },
    { key: 'leu', labelPattern: '\\bleu\\b|\\bleukocytes\\b|bach\\s*cau\\s*nieu', min: 0, max: 1000, unit: '' },
  ];

  const normalizeNumber = (value: string, key: string): number => {
    let normalized = value.replace(/\s/g, '');
    if (normalized.includes('.') && normalized.includes(',')) {
      const decimalSeparator = normalized.lastIndexOf('.') > normalized.lastIndexOf(',') ? '.' : ',';
      const thousandsSeparator = decimalSeparator === '.' ? ',' : '.';
      normalized = normalized.split(thousandsSeparator).join('');
      if (decimalSeparator === ',') normalized = normalized.replace(',', '.');
    } else if (key === 'efw' && /^[0-9]{1,2}[.,][0-9]{3}$/.test(normalized)) {
      normalized = normalized.replace(/[.,]/, '');
    } else {
      normalized = normalized.replace(',', '.');
    }
    return Number(normalized);
  };

  const values: Record<string, string> = {};
  const bpMatch = normalizedText.match(
    /(?:huyet\s*ap|blood\s*pressure|\bbp\b|\bta\b)[^0-9]{0,35}(\d{2,3})\s*\/\s*(\d{2,3})/i
  );
  if (bpMatch) values.bp = `${bpMatch[1]}/${bpMatch[2]}`;

  const unitPattern = '(mmol\\/?l|mg\\/?dl|g\\/?dl|g\\/?l|mm|cm|gr|gram|kg|bpm|cells\\/?ul)?';
  for (const rule of rules) {
    const pattern = new RegExp(
      `(?:${rule.labelPattern})[^0-9\\r\\n]{0,35}([0-9]+(?:[.,][0-9]+)?)\\s*${unitPattern}`,
      'gi'
    );
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(normalizedText)) !== null) {
      let value = normalizeNumber(match[1], rule.key);
      const sourceUnit = (match[2] || '').toLowerCase();
      if (!Number.isFinite(value)) continue;

      if (rule.key === 'efw') {
        if (sourceUnit === 'kg') value *= 1000;
      } else if (rule.key === 'afi') {
        if (sourceUnit === 'mm' || value > 40) value /= 10;
      } else if (rule.unit === 'mm' && sourceUnit === 'cm') {
        value *= 10;
      } else if (rule.key === 'hgb' && sourceUnit === 'g/l') {
        value /= 10;
      } else if (rule.key === 'glu' && sourceUnit === 'mg/dl') {
        value /= 18;
      }

      if (value < rule.min || value > rule.max) continue;
      values[rule.key] = String(Number(value.toFixed(2)));
      break;
    }
  }

  const qualitativeRules: Array<{ key: string; labelPattern: string }> = [
    { key: 'pro', labelPattern: '\\bprotein\\b|\\bpro\\b' },
    { key: 'leu', labelPattern: '\\bleu\\b|\\bleukocytes\\b|bach\\s*cau\\s*nieu' },
  ];
  for (const rule of qualitativeRules) {
    if (values[rule.key]) continue;
    const qualitativePattern = new RegExp(
      `(?:${rule.labelPattern})[^0-9\\r\\n]{0,35}(negative|neg\\b|am\\s*tinh|trace|positive|pos\\b|duong\\s*tinh|\\+{1,3})`,
      'i'
    );
    const qualitativeMatch = normalizedText.match(qualitativePattern);
    if (!qualitativeMatch) continue;
    const result = qualitativeMatch[1];
    values[rule.key] = /negative|neg\b|am\s*tinh/i.test(result)
      ? 'negative'
      : /trace/i.test(result)
        ? 'trace'
        : 'positive';
  }

  return values;
}

function normalizeDateToIso(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const dmyMatch = text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  const match = isoMatch
    ? { year: Number(isoMatch[1]), month: Number(isoMatch[2]), day: Number(isoMatch[3]) }
    : dmyMatch
      ? { year: Number(dmyMatch[3]), month: Number(dmyMatch[2]), day: Number(dmyMatch[1]) }
      : null;
  if (!match) return undefined;

  const parsed = new Date(Date.UTC(match.year, match.month - 1, match.day));
  if (
    parsed.getUTCFullYear() !== match.year ||
    parsed.getUTCMonth() !== match.month - 1 ||
    parsed.getUTCDate() !== match.day
  ) return undefined;
  return `${match.year}-${String(match.month).padStart(2, '0')}-${String(match.day).padStart(2, '0')}`;
}

function formatIsoDateAsDmy(value?: string): string {
  const isoDate = normalizeDateToIso(value);
  if (!isoDate) return '';
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

function parseCheckupDateFromRawText(rawText: string): string | undefined {
  const normalizedText = normalizeOcrTextForSearch(rawText);
  const datePattern = /(?:ngay\s*(?:thuc\s*hien|kham|sieu\s*am|lay\s*mau)|exam(?:ination)?\s*date|procedure\s*date)[^0-9]{0,32}(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4})/gi;
  let match: RegExpExecArray | null;
  while ((match = datePattern.exec(normalizedText)) !== null) {
    const date = normalizeDateToIso(match[1]);
    if (date) return date;
  }
  return undefined;
}

function isMetricEstimatedFromRawText(rawText: string, key: string): boolean {
  if (key !== 'hc' || !rawText) return false;
  const normalizedText = normalizeOcrTextForSearch(rawText);
  const hcPattern = /(?:chu\s*vi\s*(?:vong\s*)?dau|cv\s*dau|\bh\s*\.?\s*c\.?\b)[^0-9\r\n]{0,35}\d+(?:[.,]\d+)?/gi;
  let match: RegExpExecArray | null;
  while ((match = hcPattern.exec(normalizedText)) !== null) {
    const context = normalizedText.slice(match.index, match.index + match[0].length + 120);
    if (/noi\s*suy|uoc\s*tinh|estimated|interpolat|chua\s*do|khong\s*do/.test(context)) {
      return true;
    }
  }
  return false;
}

function markEstimatedMetrics(metrics: MedicalMetric[], rawText: string): MedicalMetric[] {
  return metrics.map((metric) => {
    if (!metric.isEstimated && !isMetricEstimatedFromRawText(rawText, metric.key)) return metric;
    return {
      ...metric,
      isEstimated: true,
      severity: 'warning',
      clinicalNote: 'Phiếu ghi đây là giá trị ước tính/nội suy, chưa được đo xác nhận; không dùng giá trị này như số đo thật.',
    };
  });
}

function buildConfirmedCheckupNotes(fileName: string, metrics: MedicalMetric[]): string {
  const structuredKeys = new Set(['bpd', 'hc', 'ac', 'fl', 'efw', 'weight', 'bp']);
  const additionalValues = metrics
    .filter((metric) => metric.value.trim() && (!structuredKeys.has(metric.key) || metric.isEstimated))
    .map((metric) => {
      const unit = metric.unit ? ` ${metric.unit}` : '';
      const estimate = metric.isEstimated ? ' (ước tính/nội suy, chưa đo xác nhận)' : '';
      return `${metric.label}: ${metric.value}${unit}${estimate}`;
    });

  const notes = [`Phiếu khám cận lâm sàng: ${fileName}`];
  if (additionalValues.length > 0) {
    notes.push(
      `Chỉ số đã xác nhận từ phiếu (API hiện chưa có trường dữ liệu riêng): ${additionalValues.join('; ')}`
    );
  }
  return notes.join('\n').slice(0, 4000);
}

function addRawTextMetrics(
  metrics: MedicalMetric[],
  rawTextValues: Record<string, string>,
  gestationalWeek: number
): MedicalMetric[] {
  const merged = [...metrics];
  for (const [key, value] of Object.entries(rawTextValues)) {
    const existingIndex = merged.findIndex((metric) => metric.key === key);
    const details = RAW_TEXT_METRIC_DETAILS[key];
    if (!details) continue;

    const parsedMetric = buildMetricByWeek(
      key,
      details.label,
      value,
      details.unit,
      details.ref,
      gestationalWeek
    );
    if (existingIndex === -1) {
      merged.push(parsedMetric);
    } else if (!merged[existingIndex].value.trim()) {
      merged[existingIndex] = parsedMetric;
    }
  }
  return merged;
}

function parseBackendIngestResult(
  payload: any,
  fileName: string,
  fallbackWeek: number = 24,
  includeEmpty = false
): MedicalAnalysisResult | null {
  if (!payload || typeof payload !== 'object') return null;
  const rawAnalysis =
    payload.ocr_raw_payload ||
    payload.analysis ||
    payload.extracted_data ||
    payload.biometric_data ||
    payload.result ||
    payload.data ||
    payload;
  const detectedGaDays = Number(
    rawAnalysis?.gestational_age_days ?? rawAnalysis?.extracted_fields?.gestational_age_days ?? 0
  );
  const weekFromDays = detectedGaDays >= 14 && detectedGaDays <= 310
    ? Math.floor(detectedGaDays / 7)
    : 0;

  const week =
    weekFromDays ||
    Number(
      rawAnalysis?.gestational_week ||
        rawAnalysis?.gestationalWeek ||
        payload?.gestational_week ||
        fallbackWeek
    ) ||
    detectWeekFromFileName(fileName);
  const { clampedWeek, stageLabel } = getPregnancyStageInfo(week);
  const rawText = String(
    rawAnalysis?.raw_text ??
      rawAnalysis?.ocr_raw_payload?.raw_text ??
      rawAnalysis?.payload?.raw_text ??
      payload?.raw_text ??
      ''
  );
  const rawTextValues = parseRawTextMetricValues(rawText);
  const checkupDate =
    normalizeDateToIso(
      rawAnalysis?.checkup_date ??
        rawAnalysis?.exam_date ??
        rawAnalysis?.examination_date ??
        rawAnalysis?.clinical_sections?.administrative_info?.visit_date ??
        rawAnalysis?.performed_at ??
        rawAnalysis?.extracted_fields?.exam_date ??
        rawAnalysis?.ocr_raw_payload?.extracted_fields?.exam_date
    ) || parseCheckupDateFromRawText(rawText);

  if (Array.isArray(rawAnalysis?.metrics) && rawAnalysis.metrics.length > 0) {
    const parsedMetrics: MedicalMetric[] = rawAnalysis.metrics.map((m: any) => ({
      ...buildMetricByWeek(
        String(m.key || m.code || 'metric').toLowerCase(),
        String(m.label || m.name || m.key || 'Chỉ số'),
        String(m.value ?? ''),
        String(m.unit ?? ''),
        String(m.refRange || m.ref_range || ''),
        clampedWeek
      ),
      isEstimated: Boolean(m.isEstimated ?? m.is_estimated ?? m.estimated),
    }));
    const metrics = markEstimatedMetrics(
      addRawTextMetrics(parsedMetrics, rawTextValues, clampedWeek),
      rawText
    );
    const evalState = summarizeAnalysisState(metrics, fileName, clampedWeek);
    return {
      recordType:
        rawAnalysis.recordType ||
        rawAnalysis.record_type ||
        'Phiếu Khám Thai & Xét Nghiệm Cận Lâm Sàng',
      checkupDate,
      gestationalWeek: clampedWeek,
      gestationalDays: Number(rawAnalysis.gestationalDays ?? rawAnalysis.gestational_days ?? detectedGaDays % 7),
      gestationalAge: stageLabel,
      summary: rawAnalysis.summary || `Đã trích xuất từ hệ thống Ingest (${stageLabel}).`,
      doctorConclusion:
        rawAnalysis.explanation_patient ||
        rawAnalysis.app_explanation ||
        rawAnalysis.doctorConclusion ||
        evalState.doctorConclusion,
      rule_version: rawAnalysis.rule_version || DEFAULT_RULE_VERSION,
      model_version: rawAnalysis.model_version || DEFAULT_MODEL_VERSION,
      overallSeverity: evalState.overallSeverity,
      savedToProfile: Boolean(rawAnalysis.savedToProfile ?? rawAnalysis.saved_to_profile ?? false),
      metrics,
    };
  }

  const knownKeys: { key: string; label: string; unit: string; ref: string }[] = [
    { key: 'crl', label: 'CRL - Crown-rump length', unit: 'mm', ref: '' },
    { key: 'nt', label: 'NT - Nuchal translucency', unit: 'mm', ref: '' },
    { key: 'bp', label: 'Huyết áp mẹ (BP)', unit: 'mmHg', ref: '< 130/85 mmHg' },
    { key: 'weight', label: 'Cân nặng mẹ', unit: 'kg', ref: 'Theo BMI thai kỳ' },
    { key: 'fhr', label: 'Nhịp tim thai (FHR)', unit: 'bpm', ref: '120 – 160 bpm' },
    { key: 'bpd', label: 'Đường kính lưỡng đỉnh (BPD)', unit: 'mm', ref: '' },
    { key: 'hc', label: 'Chu vi đầu (HC)', unit: 'mm', ref: '' },
    { key: 'fl', label: 'Chiều dài xương đùi (FL)', unit: 'mm', ref: '' },
    { key: 'ac', label: 'Chu vi vòng bụng (AC)', unit: 'mm', ref: '' },
    { key: 'efw', label: 'Cân nặng thai ước tính (EFW)', unit: 'g', ref: '' },
    { key: 'afi', label: 'Chỉ số nước ối (AFI)', unit: 'cm', ref: '' },
    { key: 'hgb', label: 'Hemoglobin máu (HGB)', unit: 'g/dL', ref: '' },
    { key: 'wbc', label: 'Bạch cầu máu (WBC)', unit: 'G/L', ref: '4.5 – 11.0 G/L' },
    { key: 'glu', label: 'Đường huyết (GLU)', unit: 'mmol/L', ref: '3.9–5.5 mmol/L theo phiếu' },
    { key: 'pro', label: 'Protein niệu (Urine Protein)', unit: 'g/L', ref: '< 0.15 g/L' },
    { key: 'ph', label: 'Độ pH nước tiểu', unit: '', ref: '5.0 – 7.5' },
    { key: 'leu', label: 'Bạch cầu niệu (LEU)', unit: '', ref: '' },
  ];

  const fields =
    rawAnalysis?.extracted_fields ||
    rawAnalysis?.ocr_raw_payload?.extracted_fields ||
    rawAnalysis?.ocr_raw_payload ||
    rawAnalysis?.payload?.extracted_fields ||
    rawAnalysis?.payload ||
    rawAnalysis;

  const extractedMetrics: MedicalMetric[] = [];
  for (const item of knownKeys) {
    const rawVal =
      fields?.[item.key] ??
      fields?.[`${item.key}_mm`] ??
      fields?.[`${item.key}_g`] ??
      fields?.[`${item.key}_bpm`] ??
      fields?.[`${item.key}_cm`] ??
      fields?.[item.key.toUpperCase()] ??
      rawAnalysis?.[item.key] ??
      rawAnalysis?.[`${item.key}_mm`] ??
      rawAnalysis?.[`${item.key}_g`] ??
      rawAnalysis?.[item.key.toUpperCase()] ??
      rawTextValues[item.key];
    if (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '') {
      extractedMetrics.push(
        buildMetricByWeek(item.key, item.label, String(rawVal), item.unit, item.ref, clampedWeek)
      );
    }
  }

  if (extractedMetrics.length > 0 || includeEmpty) {
    const markedMetrics = markEstimatedMetrics(extractedMetrics, rawText);
    const evalState = summarizeAnalysisState(markedMetrics, fileName, clampedWeek);
    return {
      recordType: rawAnalysis.record_type || 'Phiếu Khám Thai & Xét Nghiệm Cận Lâm Sàng',
      checkupDate,
      gestationalWeek: clampedWeek,
      gestationalDays: detectedGaDays % 7,
      gestationalAge: stageLabel,
      summary: extractedMetrics.length ? `Đã trích xuất ${extractedMetrics.length} chỉ số cận lâm sàng.` : 'Chưa đọc được chỉ số từ phiếu.',
      doctorConclusion: evalState.doctorConclusion,
      rule_version: rawAnalysis.rule_version || DEFAULT_RULE_VERSION,
      model_version: rawAnalysis.model_version || DEFAULT_MODEL_VERSION,
      overallSeverity: evalState.overallSeverity,
      savedToProfile: false,
      metrics: markedMetrics,
    };
  }

  return null;
}

function getUploadStatus(status: string, checkupId?: string | null): Status {
  if (status === 'verified') return 'done';
  if (status === 'extracted') return checkupId ? 'submitted' : 'pending';
  if (status === 'failed') return 'failed';
  return 'processing';
}

function applyFileDetail(item: UploadItem, detail: IngestFileDetailData, profileWeek: number): UploadItem {
  const checkupId = detail.checkup_id ?? item.checkupId;
  const status = getUploadStatus(detail.status, checkupId);
  return {
    ...item,
    checkupId,
    presignedUrl: detail.presigned_view_url,
    status,
    canRetry: status === 'failed',
    progressPercentage: 100,
    analysis: parseBackendIngestResult(detail, item.name, profileWeek, status !== 'processing' && status !== 'failed') || undefined,
    errorMessage: undefined,
    isTimedOut: false,
  };
}

const submissionKey = (fileId: string) => `precare_ocr_submission_${fileId}`;

const pad = (n: number) => String(n).padStart(2, '0');
const nowLabel = () => {
  const d = new Date();
  return `Hôm nay, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function decodeFileName(name?: string): string {
  if (!name) return 'Tài liệu phiếu khám';
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function isImageItem(item: UploadItem): boolean {
  const lowerName = item.name.toLowerCase();
  const lowerMime = (item.mimeType || '').toLowerCase();
  return (
    lowerMime.startsWith('image/') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.webp')
  );
}

export default function UploadScreen({ navigation }: Props) {
  const { preferences, theme, fontStyle } = useAppSettings();
  const isEn = preferences.language === 'en';
  const [items, setItems] = useState<UploadItem[]>([]);
  const [loadingStorage, setLoadingStorage] = useState(true);
  const [savingToDb, setSavingToDb] = useState(false);
  const [openingFileId, setOpeningFileId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string>('');
  const [profileWeek, setProfileWeek] = useState<number>(24);
  const [profileEdd, setProfileEdd] = useState<string | null>(null);
  const [batchProgressText, setBatchProgressText] = useState<string | null>(null);

  const [verifyModalItem, setVerifyModalItem] = useState<UploadItem | null>(null);
  const [isModalEditing, setIsModalEditing] = useState<boolean>(false);
  const [draftWeek, setDraftWeek] = useState<string>('24');
  const [draftExamDate, setDraftExamDate] = useState<string>('');
  const [draftMetrics, setDraftMetrics] = useState<Record<string, string>>({});
  const [zoomSlipImage, setZoomSlipImage] = useState(false);

  const isPickingFileRef = useRef(false);
  const isMountedRef = useRef(true);
  const savingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  /* =========================================================================
     API 7: GET /api/v1/ingest/profiles/{profile_id}/files
     ========================================================================= */
  const loadAccountData = useCallback(async () => {
    if (isPickingFileRef.current) return;
    try {
      await restoreSession();
      const storageKey = await resolveAccountStorageKey();
      await AsyncStorage.removeItem(storageKey).catch(() => {});

      const dbProfile = await fetchPregnancyProfileFromDB();
      const realProfileId = dbProfile?.id
        ? String(dbProfile.id)
        : await requireActivePregnancyProfileId();
      const eddValue = dbProfile?.edd || dbProfile?.estimated_due_date;
      const eddMillis = typeof eddValue === 'string' ? Date.parse(`${eddValue.slice(0, 10)}T00:00:00Z`) : Number.NaN;
      const gaDaysFromEdd = Number.isFinite(eddMillis)
        ? 280 - Math.round((eddMillis - Date.now()) / (24 * 60 * 60 * 1000))
        : 0;
      const dbWeek = gaDaysFromEdd >= 84 && gaDaysFromEdd <= 293
        ? Math.floor(gaDaysFromEdd / 7)
        : Number(dbProfile?.gestational_weeks || dbProfile?.q1_gestational_weeks || 24);
      const safeWeek = dbWeek >= 12 && dbWeek <= 41 ? dbWeek : 24;

      if (isMountedRef.current) {
        setProfileId(realProfileId);
        setProfileWeek(safeWeek);
        setProfileEdd(typeof eddValue === 'string' ? eddValue : null);
      }

      const { data: { items: remoteItems } } = await getProfileIngestFiles(realProfileId, {
        page: 1,
        page_size: 50,
      });
      const submissions = new Map(await Promise.all(remoteItems.map(async (file) => [
        file.id,
        !file.checkup_id && isUuid(file.id)
          ? await SecureStore.getItemAsync(submissionKey(file.id)).catch(() => null)
          : null,
      ] as const)));

      if (isMountedRef.current) {
        setItems((previous) => [
          ...previous.filter((item) => !item.fileId),
          ...remoteItems.map((file): UploadItem => {
            const existing = previous.find((item) => item.fileId === file.id);
            const checkupId = file.checkup_id ?? existing?.checkupId ?? submissions.get(file.id);
            const status = getUploadStatus(file.status, checkupId);
            return {
              ...existing,
              id: existing?.id ?? file.id,
              fileId: file.id,
              profileId: realProfileId,
              checkupId,
              name: decodeFileName(file.file_name || undefined),
              time: new Date(file.created_at).toLocaleDateString('vi-VN'),
              status,
              mimeType: file.file_type,
              canRetry: status === 'failed',
            };
          }),
        ]);
      }
    } catch {
      // Keep the on-screen records when the server cannot be reached.
    } finally {
      if (isMountedRef.current) {
        setLoadingStorage(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAccountData();
    }, [loadAccountData])
  );

  /* =========================================================================
     MỞ MÀN HÌNH ĐỐI CHIẾU & XÁC NHẬN DỮ LIỆU (MẶC ĐỊNH CHỈ XEM)
     ========================================================================= */
  const openVerificationModal = useCallback(
    async (item: UploadItem, shouldFetchDetail = true) => {
      const fId = item.fileId || item.id;
      let updatedItem = item;
      if (shouldFetchDetail && item.fileId) {
        setOpeningFileId(item.id);
        try {
          const { data } = await getIngestFileDetail(fId);
          updatedItem = applyFileDetail(item, data, profileWeek);
          if (updatedItem.checkupId && updatedItem.analysis) {
            const history = await fetchCheckupHistoryFromDB(data.pregnancy_profile_id);
            const checkup = history.find((record) => record.id === updatedItem.checkupId);
            if (!checkup) throw new Error('Không tìm thấy lần khám của phiếu này.');
            const vitals = checkup.vitals;
            const values: Record<string, number | string | null | undefined> = {
              bpd: checkup.biometric_data?.bpd,
              hc: checkup.biometric_data?.hc,
              ac: checkup.biometric_data?.ac,
              fl: checkup.biometric_data?.fl,
              efw: checkup.biometric_data?.efw,
              weight: vitals.weight_kg,
              bp: vitals.blood_pressure_systolic && vitals.blood_pressure_diastolic
                ? `${vitals.blood_pressure_systolic}/${vitals.blood_pressure_diastolic}` : null,
            };
            const { weeks, remaining_days: days } = checkup.gestational_age;
            const sourceMetrics = new Map(updatedItem.analysis.metrics.map((metric) => [metric.key, metric]));
            const metricLabels: Record<string, [string, string]> = {
              bpd: ['Đường kính lưỡng đỉnh (BPD)', 'mm'],
              hc: ['Chu vi vòng đầu (HC)', 'mm'],
              ac: ['Chu vi vòng bụng (AC)', 'mm'],
              fl: ['Chiều dài xương đùi (FL)', 'mm'],
              efw: ['Cân nặng thai ước tính (EFW)', 'g'],
              weight: ['Cân nặng mẹ', 'kg'],
              bp: ['Huyết áp mẹ', 'mmHg'],
            };
            const metrics = Object.entries(values).flatMap(([key, value]) => {
              if (value == null) return [];
              const [label, unit] = metricLabels[key];
              return [buildMetricByWeek(key, label, String(value), unit, sourceMetrics.get(key)?.refRange || '', weeks)];
            });
            updatedItem = {
              ...updatedItem,
              analysis: {
                ...updatedItem.analysis,
                ...summarizeAnalysisState(metrics, item.name, weeks),
                checkupDate: checkup.checkup_date,
                gestationalWeek: weeks,
                gestationalDays: days,
                gestationalAge: `${weeks} tuần ${days} ngày`,
                metrics,
                savedToProfile: true,
              },
            };
          }
          setItems((prev) => prev.map((it) => (it.id === item.id ? updatedItem : it)));
        } catch {
          Alert.alert('Chưa mở được phiếu', 'Hãy kiểm tra kết nối và mở lại phiếu khám.');
          return;
        } finally {
          setOpeningFileId(null);
        }
      }

      if (!updatedItem.analysis) {
        Alert.alert('Chưa đọc được chỉ số', 'Hãy kiểm tra phiếu gốc hoặc nhập kết quả thủ công.');
        return;
      }
      const initialDraft: Record<string, string> = {};
      const reviewMetrics = [...updatedItem.analysis!.metrics];
      const reviewFields: Array<{ key: string; label: string; unit: string }> = [
        { key: 'bpd', label: 'Đường kính lưỡng đỉnh (BPD)', unit: 'mm' },
        { key: 'hc', label: 'Chu vi vòng đầu (HC)', unit: 'mm' },
        { key: 'ac', label: 'Chu vi vòng bụng (AC)', unit: 'mm' },
        { key: 'fl', label: 'Chiều dài xương đùi (FL)', unit: 'mm' },
        { key: 'efw', label: 'Cân nặng thai ước tính (EFW)', unit: 'g' },
        { key: 'crl', label: 'Chiều dài đầu mông (CRL)', unit: 'mm' },
        { key: 'nt', label: 'Độ mờ da gáy (NT)', unit: 'mm' },
        { key: 'afi', label: 'Chỉ số nước ối (AFI)', unit: 'cm' },
        { key: 'fhr', label: 'Nhịp tim thai (FHR)', unit: 'bpm' },
        { key: 'weight', label: 'Cân nặng mẹ', unit: 'kg' },
        { key: 'bp', label: 'Huyết áp mẹ', unit: 'mmHg' },
        { key: 'hgb', label: 'Hemoglobin máu (HGB)', unit: 'g/dL' },
        { key: 'wbc', label: 'Bạch cầu máu (WBC)', unit: 'G/L' },
        { key: 'glu', label: 'Đường huyết (GLU)', unit: 'mmol/L' },
        { key: 'pro', label: 'Protein niệu (PRO)', unit: 'g/L' },
        { key: 'ph', label: 'Độ pH nước tiểu', unit: '' },
        { key: 'leu', label: 'Bạch cầu niệu (LEU)', unit: '' },
      ];
      const existingMetricKeys = new Set(reviewMetrics.map((metric) => metric.key));
      for (const field of reviewFields) {
        if (existingMetricKeys.has(field.key)) continue;
        reviewMetrics.push({
          key: field.key,
          label: field.label,
          value: '',
          unit: field.unit,
          refRange: '',
          severity: 'normal',
          clinicalNote: 'OCR chưa nhận diện được. Hãy đối chiếu phiếu gốc; không tự ước tính giá trị.',
          missingFromOcr: true,
        });
      }
      updatedItem = {
        ...updatedItem,
        analysis: { ...updatedItem.analysis!, metrics: reviewMetrics },
      };
      updatedItem.analysis!.metrics.forEach((m) => {
        initialDraft[m.key] = m.value;
      });
      setDraftWeek(String(updatedItem.analysis!.gestationalWeek || profileWeek || 24));
      setDraftExamDate(formatIsoDateAsDmy(updatedItem.analysis!.checkupDate));
      setDraftMetrics(initialDraft);
      setIsModalEditing(false);
      setZoomSlipImage(false);
      setVerifyModalItem(updatedItem);
    },
    [profileWeek]
  );

  /* =========================================================================
     API 3 & 5: POLLING TASK CELERY & LẤY PRESIGNED_VIEW_URL
     ========================================================================= */
  const pollCeleryTaskStatus = useCallback(
    async (item: UploadItem, taskId: string) => {
      for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        if (!isMountedRef.current) return;

        try {
          const { data: task } = await getIngestTaskStatus(taskId);
          if (!isMountedRef.current) return;
          const fileId = task.file_id || item.fileId;
          const progress = {
            fileId,
            taskId,
            progressPercentage: task.progress_percentage,
            stageMessage: task.stage_message,
          };

          if (task.state === 'SUCCESS' && fileId) {
            const { data: detail } = await getIngestFileDetail(fileId);
            if (detail.status === 'pending' || detail.status === 'processing') continue;
            const updatedItem = applyFileDetail({ ...item, ...progress }, detail, profileWeek);
            if (!isMountedRef.current) return;
            setItems((prev) => prev.map((entry) => entry.id === item.id ? updatedItem : entry));
            if (updatedItem.status === 'pending') await openVerificationModal(updatedItem, false);
            return;
          }

          if (task.state === 'FAILURE' || task.state === 'REVOKED') {
            setItems((prev) => prev.map((entry) => entry.id === item.id ? {
              ...entry,
              ...progress,
              status: 'failed',
              canRetry: Boolean(fileId && task.can_retry),
              errorMessage: 'Chưa đọc được tài liệu. Bạn có thể thử xử lý lại hoặc nhập kết quả thủ công.',
            } : entry));
            return;
          }

          setItems((prev) => prev.map((entry) => entry.id === item.id ? { ...entry, ...progress } : entry));
        } catch {
          // Retry after a transient request failure.
        }
      }
      setItems((prev) => prev.map((entry) => entry.id === item.id ? {
        ...entry,
        status: 'processing',
        stageMessage: 'Phiếu vẫn đang được xử lý. Mở lại mục Tải lên để cập nhật.',
      } : entry));
    },
    [openVerificationModal, profileWeek]
  );

  /* =========================================================================
     API 1: POST /api/v1/ingest/upload
     ========================================================================= */
  const uploadAndAnalyzeFile = async (
    uri: string,
    name: string,
    size?: number | null,
    mimeType: string = 'application/pdf'
  ) => {
    if (size && size > MAX_SIZE) {
      Alert.alert('File quá lớn', 'Vui lòng chọn file tối đa 20 MB.');
      return;
    }

    const newItemId = String(Date.now());
    const newItem: UploadItem = {
      id: newItemId,
      profileId: profileId || undefined,
      name,
      time: nowLabel(),
      status: 'processing',
      uri,
      mimeType,
    };

    setItems((prev) => [newItem, ...prev]);

    try {
      const validPid = profileId || (await requireActivePregnancyProfileId());
      setProfileId(validPid);

      const uploadRes: any = await ingestUploadSingle(
        { uri, name, type: mimeType },
        validPid
      );

      const resData: any = uploadRes?.data || uploadRes;
      const fileId = resData?.file_id ? String(resData.file_id) : undefined;
      const taskId = resData?.task_id ? String(resData.task_id) : undefined;
      const checkupId = resData?.checkup_id ?? null;

      setItems((prev) =>
        prev.map((it) =>
          it.id === newItemId
            ? { ...it, fileId, taskId, checkupId, profileId: validPid }
            : it
        )
      );

      if (taskId) {
        await pollCeleryTaskStatus({ ...newItem, fileId, taskId, profileId: validPid }, taskId);
        return;
      }

      let fileDetail: any = null;
      if (fileId) {
        const detailRes: any = await getIngestFileDetail(fileId).catch(() => null);
        fileDetail = detailRes?.data || detailRes;
      }

      const analysis = parseBackendIngestResult(fileDetail || resData, name, profileWeek);
      if (!analysis) {
        setItems((prev) =>
          prev.map((item) =>
            item.id === newItemId
              ? {
                  ...item,
                  fileId,
                  taskId,
                  checkupId,
                  profileId: validPid,
                  status: 'failed',
                  canRetry: false,
                  errorMessage: 'Máy chủ chưa trả dữ liệu trích xuất từ tài liệu. Không có chỉ số nào được tự điền.',
                }
              : item
          )
        );
        return;
      }

      const analyzedItem: UploadItem = {
        ...newItem,
        fileId,
        taskId,
        checkupId,
        profileId: validPid,
        presignedUrl: fileDetail?.presigned_view_url,
        status: 'pending',
        analysis,
      };

      setItems((prev) =>
        prev.map((it) => (it.id === newItemId ? analyzedItem : it))
      );
      openVerificationModal(analyzedItem, false);
    } catch (err: any) {
      setItems((prev) =>
        prev.map((item) =>
          item.id === newItemId
            ? {
                ...item,
                status: 'failed',
                canRetry: true,
                errorMessage: err?.message || 'Không thể tải tài liệu lên máy chủ.',
              }
            : item
        )
      );
      Alert.alert('Lỗi tải lên', err?.message || 'Không thể tải tài liệu lên máy chủ.');
    }
  };

  /* =========================================================================
     API 2 & 4: POST /api/v1/ingest/upload-batch & GET /batches/{batch_id}/status
     ========================================================================= */
  const pickAndUploadBatch = async () => {
    try {
      isPickingFileRef.current = true;
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const batchNow = Date.now();
      const newBatchItems: UploadItem[] = result.assets.map((asset, idx) => ({
        id: `${batchNow}_${idx}`,
        name: asset.name,
        time: nowLabel(),
        status: 'processing',
        uri: asset.uri,
        mimeType: resolveFileMimeType(asset.name, asset.mimeType),
      }));

      setItems((prev) => [...newBatchItems, ...prev]);
      setBatchProgressText(
        `Đang tải lên hàng loạt ${newBatchItems.length} phiếu khám...`
      );

      try {
        const validPid = profileId || (await requireActivePregnancyProfileId());
        setProfileId(validPid);

        const batchRes = await ingestUploadBatch(
          result.assets.map((a) => ({
            uri: a.uri,
            name: a.name,
            type: resolveFileMimeType(a.name, a.mimeType),
          })),
          validPid
        );

        const { batch_id: batchId, items: enqueuedItems } = batchRes.data;
        const enqueuedByIndex = new Map(
          enqueuedItems.flatMap((item, index) => {
            if (enqueuedItems.length === newBatchItems.length) return [[index, item] as const];
            const matches = result.assets.flatMap((asset, assetIndex) =>
              asset.name === item.file_name && (asset.size == null || asset.size === item.file_size_bytes)
                ? [assetIndex] : []
            );
            const inputIndex = matches.length === 1 ? matches[0] : -1;
            return inputIndex >= 0 ? [[inputIndex, item] as const] : [];
          })
        );
        const acceptedFiles = new Map(
          newBatchItems.flatMap((item, index) => {
            const enqueued = enqueuedByIndex.get(index);
            return enqueued ? [[item.id, enqueued] as const] : [];
          })
        );

        setItems((prev) =>
          prev.map((item) => {
            const idx = newBatchItems.findIndex((b) => b.id === item.id);
            if (idx === -1) return item;
            const eq = acceptedFiles.get(item.id);
            if (!eq) return {
              ...item,
              status: 'failed',
              errorMessage: 'Máy chủ không tiếp nhận file này. Hãy kiểm tra định dạng và dung lượng.',
            };
            return {
              ...item,
              batchId,
              profileId: validPid,
              fileId: eq?.file_id ? String(eq.file_id) : item.fileId,
              taskId: eq?.task_id ? String(eq.task_id) : item.taskId,
            };
          })
        );

        let finalBatchStatus: Awaited<ReturnType<typeof getIngestBatchStatus>>['data'] | null = null;
        for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
          if (!isMountedRef.current) break;
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

          try {
            const { data: stData } = await getIngestBatchStatus(batchId);
            finalBatchStatus = stData;
            const completed = Number(stData?.completed_files ?? 0);
            const failed = Number(stData?.failed_files ?? 0);
            const total = Number(stData?.total_files ?? newBatchItems.length);
            const pct = Number(stData?.overall_progress_percentage ?? 0);

            if (isMountedRef.current) {
              setBatchProgressText(
                `Đang xử lý lô phiếu khám: ${completed}/${total} hoàn tất (${pct}%)...`
              );
            }

            if (stData?.is_all_finished || (total > 0 && completed + failed >= total)) {
              break;
            }
          } catch {
            // The next poll can recover from a transient connection failure.
          }
        }

        const resultsByFileId = new Map(finalBatchStatus?.files.map((file) => [file.file_id, file]));
        const detailsByFileId = new Map(await Promise.all(
          [...resultsByFileId.values()]
            .filter((file) => file.state === 'SUCCESS')
            .map(async (file) => {
              const response = await getIngestFileDetail(file.file_id).catch(() => null);
              return [file.file_id, response?.data] as const;
            })
        ));
        if (!isMountedRef.current) return;

        setItems((prev) =>
          prev.map((item) => {
            const accepted = acceptedFiles.get(item.id);
            if (!accepted) return item;
            const result = resultsByFileId.get(accepted.file_id);
            const detail = detailsByFileId.get(accepted.file_id);
            if (detail) return applyFileDetail(item, detail, profileWeek);
            if (result?.state === 'SUCCESS') return { ...item, status: 'pending', progressPercentage: 100 };
            if (result?.state === 'FAILURE' || result?.state === 'REVOKED' || result?.status === 'failed') {
              return { ...item, status: 'failed', canRetry: true, errorMessage: 'Chưa đọc được tài liệu này.' };
            }
            return { ...item, status: 'processing', stageMessage: 'Phiếu vẫn đang được xử lý. Mở lại mục Tải lên để cập nhật.' };
          })
        );

        setBatchProgressText(null);
        Alert.alert(
          'Đã tải phiếu lên',
          'Hãy mở các phiếu đã xử lý xong để đối chiếu từng kết quả.'
        );
      } catch (err: any) {
        setBatchProgressText(null);
        const attemptedIds = new Set(newBatchItems.map((item) => item.id));
        setItems((prev) => prev.map((item) => attemptedIds.has(item.id) && !item.fileId
          ? { ...item, status: 'failed', errorMessage: 'Chưa tải được tài liệu lên máy chủ.' }
          : item));
        Alert.alert('Lỗi tải hàng loạt', err?.message || 'Không thể tải hàng loạt lên máy chủ.');
      }
    } finally {
      isPickingFileRef.current = false;
    }
  };

  /* =========================================================================
     API 8: POST /api/v1/ingest/files/{file_id}/retry
     ========================================================================= */
  const retryFailedFile = async (item: UploadItem) => {
    const fId = item.fileId;

    if (!fId || !isUuid(fId)) {
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                status: 'failed',
                canRetry: false,
                errorMessage: 'Không tìm thấy mã file hợp lệ trên máy chủ. Hãy xóa mục này và tải file lên lại.',
              }
            : it
        )
      );
      return;
    }

    setItems((prev) =>
      prev.map((it) =>
        it.id === item.id ? { ...it, status: 'processing', errorMessage: undefined, isTimedOut: false } : it
      )
    );

    try {
      const retryRes: any = await retryIngestFile(fId);
      const retryData: any = retryRes?.data;
      const newTaskId =
        typeof retryData === 'string' && retryData.length > 0
          ? retryData
          : retryData?.task_id || item.taskId;

      if (newTaskId) {
        await pollCeleryTaskStatus(item, String(newTaskId));
        return;
      }

      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                status: 'failed',
                canRetry: false,
                errorMessage: 'Yêu cầu thử lại không trả dữ liệu trích xuất. Không có chỉ số nào được tự điền.',
              }
            : it
        )
      );
    } catch (e: any) {
      const errorMessage = String(e?.message || 'Thử lại trích xuất thất bại.');
      const fileWasNotFound = errorMessage.toLowerCase().includes('không tìm thấy file');
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                status: 'failed',
                canRetry: !fileWasNotFound,
                errorMessage: fileWasNotFound
                  ? 'Bản ghi file không còn trên máy chủ. Hãy xóa mục này và tải file lên lại.'
                  : errorMessage,
              }
            : it
        )
      );
    }
  };

  /* =========================================================================
     API 6: DELETE /api/v1/ingest/files/{file_id} — Xoá tài liệu khỏi Database & Storage
     ========================================================================= */
  const deleteItem = (item: UploadItem) => {
    const displayName = decodeFileName(item.name);
    Alert.alert(
      'Xoá tài liệu',
      `Bạn có chắc chắn muốn xoá vĩnh viễn tài liệu "${displayName}" khỏi hệ thống và Database không?`,
      [
        { text: 'Huỷ', style: 'cancel' },
        {
          text: 'Xoá vĩnh viễn',
          style: 'destructive',
          onPress: async () => {
            if (verifyModalItem?.id === item.id) setVerifyModalItem(null);

            const targetFileId = item.fileId && isUuid(item.fileId) ? item.fileId : null;

            // 2. Nếu có file trên Database, gọi API DELETE
            if (targetFileId) {
              setDeletingFileId(item.id);
              try {
                console.log(`[API 6/8] Bắt đầu xoá file ${targetFileId} trong Database...`);
                await deleteIngestFile(targetFileId);
                console.log(`[API 6/8] Xoá file ${targetFileId} trong Database thành công!`);
              } catch (e: any) {
                setDeletingFileId(null);
                console.error('Lỗi khi xoá tài liệu trên Database:', e);
                Alert.alert(
                  'Không thể xoá tài liệu',
                  e?.message || 'Máy chủ không cho phép xoá tài liệu này hoặc gặp lỗi kết nối. Vui lòng thử lại.'
                );
                return; // QUAN TRỌNG: Không xoá local nếu DB xoá thất bại, tránh lỗi reload bị hiện lại!
              } finally {
                setDeletingFileId(null);
              }
            } else {
              console.log('[Xoá Local] Tài liệu chỉ tồn tại cục bộ, chưa lưu lên Database.');
            }

            setItems((prev) => prev.filter((entry) => entry.id !== item.id));

            Alert.alert('Thành công', 'Đã xoá tài liệu khỏi hệ thống và cơ sở dữ liệu.');
          },
        },
      ]
    );
  };

  const applyEditedMetricsToItem = (item: UploadItem, markConfirmed: boolean = false): UploadItem => {
    if (!item.analysis) return item;
    const parsedWeek = parseInt(draftWeek, 10);
    const weekToUse = !isNaN(parsedWeek)
      ? Math.max(12, Math.min(41, parsedWeek))
      : item.analysis.gestationalWeek || 24;
    const { stageLabel } = getPregnancyStageInfo(weekToUse);

    const updatedMetrics = item.analysis.metrics.map((m) => {
      const newVal = draftMetrics[m.key] !== undefined ? draftMetrics[m.key].trim() : m.value;
      if (!newVal && m.missingFromOcr) {
        return {
          ...m,
          value: '',
          severity: 'normal' as SeverityLevel,
          clinicalNote: 'OCR chưa nhận diện được. Hãy đối chiếu phiếu gốc; không tự ước tính giá trị.',
        };
      }
      if (m.isEstimated) {
        return {
          ...m,
          value: newVal,
          severity: 'warning' as SeverityLevel,
          clinicalNote: 'Phiếu ghi đây là giá trị ước tính/nội suy, chưa được đo xác nhận; không dùng giá trị này như số đo thật.',
        };
      }
      const reEval = evaluateMetricByWeek(m.key, newVal, weekToUse);
      return {
        ...m,
        value: newVal,
        refRange: reEval.refRange || m.refRange,
        severity: reEval.severity,
        clinicalNote: reEval.clinicalNote,
      };
    });

    const measuredMetrics = updatedMetrics.filter((metric) => metric.value.trim() !== '');
    const summaryState = summarizeAnalysisState(measuredMetrics, item.name, weekToUse);

    return {
      ...item,
      status: markConfirmed ? 'done' : item.status,
      analysis: {
        ...item.analysis,
        gestationalWeek: weekToUse,
        gestationalAge: stageLabel,
        metrics: updatedMetrics,
        overallSeverity: summaryState.overallSeverity,
        doctorConclusion: summaryState.doctorConclusion,
        savedToProfile: markConfirmed ? true : item.analysis.savedToProfile,
      },
    };
  };

  // Bệnh nhân xác nhận các số OCR; gửi lên Backend để Bác sĩ duyệt
  const confirmFromVerificationModal = async (bypassMismatchCheck: boolean | unknown = false) => {
    if (!verifyModalItem || savingRef.current || verifyModalItem.checkupId) return;
    if (bypassMismatchCheck !== true && verifyModalItem.analysis) {
      const parsedDraftW = Number.parseInt(draftWeek, 10);
      const docWeek =
        Number.isFinite(parsedDraftW) && parsedDraftW > 0
          ? parsedDraftW
          : verifyModalItem.analysis.gestationalWeek;
      const docGaDays = docWeek * 7 + (verifyModalItem.analysis.gestationalDays || 0);
      const expectedGaDays =
        computeExpectedGaDays(profileEdd, draftExamDate) ?? profileWeek * 7;
      const mismatch = evaluateGaMismatch(docGaDays, expectedGaDays);
      if (mismatch) {
        Alert.alert('Cảnh báo lệch tuổi thai', mismatch.message, [
          { text: 'Kiểm tra lại', style: 'cancel' },
          {
            text: 'Vẫn gửi',
            style: 'destructive',
            onPress: () => {
              void confirmFromVerificationModal(true);
            },
          },
        ]);
        return;
      }
    }
    savingRef.current = true;
    setSavingToDb(true);

    try {
      const { fileId } = verifyModalItem;
      if (!fileId || !isUuid(fileId)) throw new Error('Chưa tìm thấy tài liệu gốc trên máy chủ.');
      const targetId = verifyModalItem.id;
      const updatedItem = applyEditedMetricsToItem(verifyModalItem, false);
      const confirmedAnalysis = updatedItem.analysis;
      if (!confirmedAnalysis) throw new Error('Không có dữ liệu OCR để xác nhận.');
      if (!confirmedAnalysis.metrics.some((metric) => metric.value.trim() !== '')) {
        throw new Error('Hãy xác nhận hoặc nhập ít nhất một chỉ số từ phiếu gốc trước khi lưu.');
      }
      const checkupDate = normalizeDateToIso(draftExamDate);
      if (!checkupDate) {
        throw new Error('Chưa có ngày khám hợp lệ. Hãy nhập ngày trên phiếu theo định dạng DD/MM/YYYY.');
      }

      const metricsMap: Record<string, string> = {};
      const metricByKey = new Map(confirmedAnalysis.metrics.map((metric) => [metric.key, metric]));
      for (const m of confirmedAnalysis.metrics) {
        if (m.key && m.value) {
          metricsMap[m.key] = m.value;
        }
      }
      const databaseMetricsMap: Record<string, string> = {};
      for (const [key, value] of Object.entries(metricsMap)) {
        const metric = metricByKey.get(key);
        if (
          DATABASE_CHECKUP_METRIC_KEYS.has(key) &&
          !(key === 'hc' && metric?.isEstimated)
        ) {
          databaseMetricsMap[key] = value;
        }
      }
      const savedCheckup = await submitConfirmedOcrCheckup({
        uploadedFileId: fileId,
        pregnancyProfileId: updatedItem.profileId || profileId || undefined,
        checkupDate,
        metrics: databaseMetricsMap,
        notes: buildConfirmedCheckupNotes(updatedItem.name, confirmedAnalysis.metrics),
      });
      if (savedCheckup?.success === false) {
        throw new Error(savedCheckup.message || 'Máy chủ chưa xác nhận lưu kết quả.');
      }
      const finalItem: UploadItem = {
        ...updatedItem,
        checkupId: savedCheckup.data.id,
        status: savedCheckup.data.biometric_data?.status === 'verified' ? 'done' : 'submitted',
        analysis: {
          ...confirmedAnalysis,
          checkupDate,
          savedToProfile: true,
        },
      };

      setItems((prev) =>
        prev.map((item) => (item.id === targetId ? finalItem : item))
      );

      setVerifyModalItem(null);
      setIsModalEditing(false);
      setDraftMetrics({});

      Alert.alert(
        'Đã gửi Bác sĩ duyệt',
        'Kết quả đã được lưu và đang chờ bác sĩ xác nhận.'
      );
    } catch (e: any) {
      Alert.alert(
        'Chưa lưu được lên máy chủ',
        e?.message || 'Vui lòng kiểm tra kết nối máy chủ và thử lại. Các ô đã nhập vẫn còn trên màn hình đối chiếu.'
      );
    } finally {
      savingRef.current = false;
      setSavingToDb(false);
    }
  };

  const takePhoto = async () => {
    try {
      isPickingFileRef.current = true;
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Chưa cấp quyền', 'Hãy cho phép ứng dụng dùng camera trong Cài đặt.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      await uploadAndAnalyzeFile(
        asset.uri,
        asset.fileName ?? `Anh_phieu_kham_${Date.now()}.jpg`,
        asset.fileSize,
        asset.mimeType ?? 'image/jpeg'
      );
    } finally {
      isPickingFileRef.current = false;
    }
  };

  const pickImage = async () => {
    try {
      isPickingFileRef.current = true;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      await uploadAndAnalyzeFile(
        asset.uri,
        asset.fileName ?? `Anh_phieu_kham_${Date.now()}.jpg`,
        asset.fileSize,
        asset.mimeType ?? 'image/jpeg'
      );
    } finally {
      isPickingFileRef.current = false;
    }
  };

  const pickPdf = async () => {
    try {
      isPickingFileRef.current = true;
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];

      const mime = resolveFileMimeType(asset.name, asset.mimeType);

      await uploadAndAnalyzeFile(
        asset.uri,
        asset.name,
        asset.size,
        mime
      );
    } finally {
      isPickingFileRef.current = false;
    }
  };

  const openChooser = () => {
    Alert.alert('Tải lên phiếu khám cận lâm sàng', 'Chọn phương thức tải lên:', [
      { text: 'Chụp ảnh phiếu khám (Đơn lẻ)', onPress: takePhoto },
      { text: 'Chọn 1 ảnh từ thư viện', onPress: pickImage },
      { text: 'Chọn 1 file PDF / Ảnh', onPress: pickPdf },
      { text: 'Tải lên hàng loạt (Batch Upload)', onPress: pickAndUploadBatch },
      { text: 'Huỷ', style: 'cancel' },
    ]);
  };

  const activeModalWeek =
    parseInt(draftWeek, 10) || verifyModalItem?.analysis?.gestationalWeek || 24;
  const activeModalMetrics: MedicalMetric[] = verifyModalItem?.analysis
    ? verifyModalItem.analysis.metrics.map((m) => {
        const val = draftMetrics[m.key] ?? m.value;
        if (!val.trim() && m.missingFromOcr) {
          return {
            ...m,
            value: '',
            severity: 'normal' as SeverityLevel,
            clinicalNote: 'OCR chưa nhận diện được. Hãy đối chiếu phiếu gốc; không tự ước tính giá trị.',
          };
        }
        const ev = m.isEstimated
          ? {
              severity: 'warning' as SeverityLevel,
              clinicalNote: 'Phiếu ghi đây là giá trị ước tính/nội suy, chưa được đo xác nhận; không dùng giá trị này như số đo thật.',
              refRange: m.refRange,
            }
          : evaluateMetricByWeek(m.key, val, activeModalWeek);
        return {
          ...m,
          value: val,
          refRange: ev.refRange || m.refRange,
          severity: ev.severity,
          clinicalNote: ev.clinicalNote,
        };
      })
    : [];

  const activeModalSummary = verifyModalItem?.analysis
    ? activeModalMetrics.some((metric) => metric.value.trim() !== '')
      ? summarizeAnalysisState(
          activeModalMetrics.filter((metric) => metric.value.trim() !== ''),
          verifyModalItem.name,
          activeModalWeek
        )
      : null
    : null;
  const activeModalTheme = activeModalSummary
    ? SEVERITY_THEME[activeModalSummary.overallSeverity]
    : SEVERITY_THEME.normal;

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: theme.surface }]} edges={['top']}>
      <StatusBar style={preferences.darkMode ? 'light' : 'dark'} />

      <ScreenHeader
        title={isEn ? 'Upload & Review Scans' : 'Tải lên & Đối chiếu phiếu khám'}
        onBack={() => navigation.navigate('Home')}
        rightIcon="add"
        onRightPress={openChooser}
        rightAccessibilityLabel={isEn ? 'Upload document' : 'Tải tài liệu lên'}
      />

      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          style={[styles.dropZone, { backgroundColor: theme.surface, borderColor: colors.primary }]}
          onPress={openChooser}
        >
          <View style={[styles.cameraCircle, { backgroundColor: theme.tealSoft }]}>
            <Ionicons name="cloud-upload-outline" size={28} color={colors.primary} />
          </View>

          <Text style={[styles.dropTitle, fontStyle(15.5, { lineHeight: 22, min: 14, max: 18.5 }), { color: theme.text }]}>
            {isEn ? 'Take a photo or upload scan (PDF/Image)' : 'Chụp ảnh hoặc tải lên phiếu khám (PDF/Ảnh)'}
          </Text>
          <Text style={[styles.dropSub, fontStyle(13, { lineHeight: 19, min: 12, max: 15.5 }), { color: theme.muted }]}>
            {isEn
              ? 'Supports single or batch upload • Synced directly to Database'
              : 'Hỗ trợ tải đơn lẻ hoặc tải hàng loạt (Batch Upload) • Đồng bộ trực tiếp vào Database'}
          </Text>

          <View style={styles.uploadBtnRow}>
            <Pressable style={styles.chooseButton} onPress={openChooser}>
              <Ionicons name="document-attach-outline" size={16} color={colors.white} />
              <Text style={[styles.chooseText, fontStyle(13.5, { min: 12.5, max: 16 })]}>
                {isEn ? 'Single upload' : 'Tải lên đơn lẻ'}
              </Text>
            </Pressable>

            <Pressable
              style={[styles.batchButton, { backgroundColor: theme.tealSoft, borderColor: colors.primary }]}
              onPress={pickAndUploadBatch}
            >
              <Ionicons name="documents-outline" size={16} color={theme.tealText} />
              <Text style={[styles.batchButtonText, fontStyle(13.5, { min: 12.5, max: 16 }), { color: theme.tealText }]}>
                {isEn ? 'Batch upload' : 'Tải hàng loạt (Batch)'}
              </Text>
            </Pressable>
          </View>
        </Pressable>

        {!!batchProgressText && (
          <View style={[styles.batchBanner, { backgroundColor: theme.tealSoft, borderColor: theme.tealBorder }]}>
            <ActivityIndicator size="small" color={theme.tealText} />
            <Text style={[styles.batchBannerText, fontStyle(13.5, { lineHeight: 19, min: 12.5, max: 16 }), { color: theme.tealText }]}>
              {batchProgressText}
            </Text>
          </View>
        )}

        <Text style={[styles.sectionTitle, fontStyle(16, { min: 14.5, max: 19 }), { color: theme.text }]}>
          {isEn ? `Documents & Saved Results (${items.length})` : `Tài liệu & Kết quả đã lưu (${items.length})`}
        </Text>

        {loadingStorage ? (
          <View style={[styles.emptyBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.emptyText, fontStyle(14, { lineHeight: 20, min: 13, max: 16.5 }), { color: theme.muted }]}>
              {isEn ? 'Syncing documents from Database...' : 'Đang đồng bộ danh sách tài liệu từ Database...'}
            </Text>
          </View>
        ) : items.length === 0 ? (
          <View style={[styles.emptyBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Ionicons name="document-outline" size={32} color={theme.muted} />
            <Text style={[styles.emptyText, fontStyle(14, { lineHeight: 20, min: 13, max: 16.5 }), { color: theme.muted }]}>
              {isEn
                ? 'No scan documents yet. Capture a photo, upload a PDF, or tap "Manual result entry".'
                : 'Chưa có phiếu khám nào. Hãy chụp ảnh phiếu khám, tải file PDF hoặc bấm "Nhập kết quả thủ công".'}
            </Text>
          </View>
        ) : (
          items.map((item) => {
            const s = STATUS_STYLE[item.status];
            const isPdf = item.name.toLowerCase().endsWith('.pdf');
            const previewSourceUri = item.presignedUrl || item.uri;
            const hasImagePreview = Boolean(previewSourceUri) && isImageItem(item);

            return (
              <View key={item.id} style={[styles.itemCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.itemHeaderRow}>
                  <View style={[styles.fileIcon, { backgroundColor: isPdf ? theme.dangerBackground : theme.tealSoft }]}>
                    <Ionicons
                      name={
                        hasImagePreview
                          ? 'image-outline'
                          : isPdf
                          ? 'document-attach-outline'
                          : 'document-text-outline'
                      }
                      size={18}
                      color={isPdf ? theme.danger : colors.primary}
                    />
                  </View>

                  <View style={styles.itemInfo}>
                    <Text style={[styles.itemName, fontStyle(14.5, { min: 13.5, max: 17 }), { color: theme.text }]} numberOfLines={1}>
                      {decodeFileName(item.name)}
                    </Text>
                    <Text style={[styles.itemTime, fontStyle(12.5, { min: 11.5, max: 15 }), { color: theme.muted }]}>
                      {item.time}
                      {item.taskId ? ` • Task: #${item.taskId.slice(-6)}` : ''}
                    </Text>
                  </View>

                  <View style={[styles.badge, { backgroundColor: s.bg }]}>
                    <Text style={[styles.badgeText, fontStyle(11.5, { min: 10.5, max: 14 }), { color: s.color }]}>{s.label}</Text>
                  </View>

                  {item.checkupId || item.status === 'done' ? null : deletingFileId === item.id ? (
                    <ActivityIndicator size="small" color={theme.danger} style={{ marginLeft: 8 }} />
                  ) : (
                    <Pressable
                      onPress={() => deleteItem(item)}
                      hitSlop={8}
                      style={({ pressed }) => [styles.deleteButton, pressed && { opacity: 0.6 }]}
                    >
                      <Ionicons name="trash-outline" size={18} color={theme.danger} />
                    </Pressable>
                  )}
                </View>

                {item.status === 'processing' && (
                  <View style={[styles.processingBox, { backgroundColor: theme.surfaceAlt }]}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.processingText, fontStyle(13, { lineHeight: 19, min: 12, max: 15.5 }), { color: theme.textSecondary }]}>
                      {item.stageMessage
                        ? `${item.stageMessage} (${item.progressPercentage ?? 0}%)`
                        : 'Đang phân tích trên Celery Queue...'}
                    </Text>
                  </View>
                )}

                {item.status === 'failed' && (
                  <View style={[styles.failedBox, item.isTimedOut && styles.timeoutBox]}>
                    <View style={styles.failedHeader}>
                      <Ionicons
                        name={item.isTimedOut ? 'time-outline' : 'alert-circle'}
                        size={18}
                        color={item.isTimedOut ? '#D97706' : '#DC2626'}
                      />
                      <Text style={[styles.failedTitle, fontStyle(13.5, { lineHeight: 19, min: 12.5, max: 16 }), item.isTimedOut && styles.timeoutTitle]}>
                        {item.errorMessage || 'Quá trình trích xuất Celery bị gián đoạn.'}
                      </Text>
                    </View>
                    <View style={styles.failedActionRow}>
                      <Pressable
                        style={styles.manualEntryBtn}
                        onPress={() => navigation.navigate('ManualResultEntry')}
                      >
                        <Ionicons name="create-outline" size={15} color={colors.primary} />
                        <Text style={[styles.manualEntryBtnText, fontStyle(13, { min: 12, max: 15.5 })]}>Nhập tay (M6)</Text>
                      </Pressable>

                      {item.canRetry !== false && (
                        <Pressable
                          style={styles.retryBtn}
                          onPress={() => retryFailedFile(item)}
                        >
                          <Ionicons name="refresh" size={15} color={colors.white} />
                          <Text style={[styles.retryBtnText, fontStyle(13, { min: 12, max: 15.5 })]}>Thử lại</Text>
                        </Pressable>
                      )}

                      {deletingFileId === item.id ? (
                        <ActivityIndicator size="small" color="#EF4444" style={{ marginHorizontal: 10 }} />
                      ) : (
                        <Pressable
                          style={styles.removeFailedBtn}
                          onPress={() => deleteItem(item)}
                        >
                          <Text style={[styles.removeFailedBtnText, fontStyle(13, { min: 12, max: 15.5 })]}>Xoá</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                )}

                {/* CHỈ HIỂN THỊ KHUNG MỞ MÀN HÌNH ĐỐI CHIẾU, KHÔNG HIỂN THỊ CÁC CHỈ SỐ Ở NGOÀI */}
                {(item.analysis || (item.fileId && ['pending', 'submitted', 'done'].includes(item.status))) && (
                  <View style={[styles.compactVerifyBox, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                    <View style={styles.slipPreviewHeader}>
                      <View style={styles.slipPreviewTitleRow}>
                        <Ionicons name="eye-outline" size={15} color={theme.tealText} />
                        <Text style={[styles.slipPreviewTitle, fontStyle(13.5, { min: 12.5, max: 16 }), { color: theme.tealText }]}>
                          {hasImagePreview ? 'Ảnh chụp phiếu khám gốc' : 'Tài liệu phiếu khám gốc'}
                        </Text>
                      </View>
                      <Pressable
                        style={styles.compareSplitBtn}
                        disabled={openingFileId !== null}
                        onPress={() => openVerificationModal(item)}
                      >
                        <Ionicons name="git-compare-outline" size={14} color={colors.white} />
                        <Text style={[styles.compareSplitBtnText, fontStyle(12.5, { min: 11.5, max: 15 })]}>
                          {openingFileId === item.id ? 'Đang mở...' : 'Mở màn hình đối chiếu'}
                        </Text>
                      </Pressable>
                    </View>

                    {hasImagePreview ? (
                      <Pressable onPress={() => openVerificationModal(item)}>
                        <Image
                          source={{ uri: previewSourceUri }}
                          style={styles.slipThumbnail}
                          resizeMode="cover"
                        />
                        <View style={styles.slipOverlayHint}>
                          <Ionicons name="expand-outline" size={14} color={colors.white} />
                          <Text style={[styles.slipOverlayHintText, fontStyle(12, { min: 11, max: 14.5 })]}>
                            Nhấn để xem cảnh báo, đối chiếu & xác nhận dữ liệu
                          </Text>
                        </View>
                      </Pressable>
                    ) : (
                      <Pressable
                        style={[styles.pdfSlipPreviewBox, { backgroundColor: theme.surface, borderColor: theme.border }]}
                        onPress={() => openVerificationModal(item)}
                      >
                        <Ionicons name="document-text" size={24} color={theme.danger} />
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.pdfSlipName, fontStyle(14, { min: 13, max: 16.5 }), { color: theme.text }]} numberOfLines={1}>
                            {decodeFileName(item.name)}
                          </Text>
                          <Text style={[styles.pdfSlipSub, fontStyle(12.5, { lineHeight: 18, min: 11.5, max: 15 }), { color: theme.muted }]}>
                            Nhấn vào để xem chỉ số đã phân tích, đối chiếu & xác nhận lưu Database
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={theme.muted} />
                      </Pressable>
                    )}

                    {item.analysis?.savedToProfile && (
                      <View style={styles.savedRow}>
                        <View style={[styles.savedTag, { backgroundColor: theme.tealSoft }]}>
                          <Ionicons name="checkmark-done" size={14} color={theme.tealText} />
                          <Text style={[styles.savedTagText, fontStyle(12.5, { min: 11.5, max: 15 }), { color: theme.tealText }]}>
                            Đã đối chiếu & lưu vào Database ({item.analysis.gestationalAge})
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}

        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('ManualResultEntry')}
          style={({ pressed }) => [
            styles.manualButton,
            { backgroundColor: theme.surface, borderColor: theme.border },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons name="create-outline" size={18} color={colors.primary} />
          <Text style={[styles.manualButtonText, fontStyle(15, { min: 14, max: 18 }), { color: theme.tealText }]}>
            {isEn ? 'Manual result entry' : 'Nhập kết quả thủ công'}
          </Text>
        </Pressable>
      </ScrollView>

      {/* MODAL MÀN HÌNH ĐỐI CHIẾU & XÁC NHẬN DỮ LIỆU */}
      <Modal
        visible={verifyModalItem !== null}
        animationType="slide"
        onRequestClose={() => {
          setVerifyModalItem(null);
          setIsModalEditing(false);
        }}
      >
        <SafeAreaView style={[styles.modalScreen, { backgroundColor: theme.surface }]} edges={['top', 'bottom']}>
          <ScreenHeader
            title={isEn ? 'Review & Confirm Data' : 'Đối chiếu & Xác nhận dữ liệu'}
            onBack={() => {
              setVerifyModalItem(null);
              setIsModalEditing(false);
            }}
          />

          {verifyModalItem && verifyModalItem.analysis && (
            <KeyboardAvoidingView
              style={styles.flex}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <View style={[styles.splitTopPane, zoomSlipImage && styles.splitTopPaneExpanded]}>
                <View style={styles.splitTopBar}>
                  <View style={styles.slipPreviewTitleRow}>
                    <Ionicons name="document-text-outline" size={15} color={colors.white} />
                    <Text style={styles.splitTopBarTitle} numberOfLines={1}>
                      Bản gốc: {decodeFileName(verifyModalItem.name)}
                    </Text>
                  </View>
                  {isImageItem(verifyModalItem) && (
                    <Pressable
                      style={styles.zoomToggleBtn}
                      onPress={() => setZoomSlipImage((z) => !z)}
                    >
                      <Ionicons
                        name={zoomSlipImage ? 'contract-outline' : 'expand-outline'}
                        size={14}
                        color={colors.white}
                      />
                      <Text style={styles.zoomToggleText}>
                        {zoomSlipImage ? 'Thu nhỏ ảnh' : 'Phóng to ảnh'}
                      </Text>
                    </Pressable>
                  )}
                </View>

                {(verifyModalItem.uri || verifyModalItem.presignedUrl) &&
                isImageItem(verifyModalItem) ? (
                  <ScrollView
                    maximumZoomScale={3}
                    minimumZoomScale={1}
                    contentContainerStyle={styles.slipImageScroll}
                  >
                    <Image
                      source={{ uri: verifyModalItem.uri || verifyModalItem.presignedUrl }}
                      style={[
                        styles.modalSlipImage,
                        zoomSlipImage && { height: 320 },
                      ]}
                      resizeMode="contain"
                    />
                  </ScrollView>
                ) : (
                  <View style={styles.modalPdfSummaryPane}>
                    <Ionicons name="document-attach" size={28} color="#F87171" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.modalPdfTitle} numberOfLines={1}>
                        {decodeFileName(verifyModalItem.name)}
                      </Text>
                      <Text style={styles.modalPdfHint}>
                        {isModalEditing
                          ? 'Bạn đang bật chế độ Chỉnh sửa. Chạm vào ô chỉ số bất kỳ bên dưới để sửa lại.'
                          : 'Dưới đây là các chỉ số đã phân tích từ phiếu khám. Nếu có sai lệch, hãy bấm nút "Chỉnh sửa" ở góc dưới.'}
                      </Text>
                      {verifyModalItem.presignedUrl && (
                        <Pressable onPress={() => {
                          const url = verifyModalItem.presignedUrl;
                          if (url) void Linking.openURL(url).catch(() =>
                            Alert.alert('Chưa mở được tài liệu gốc', 'Hãy đóng và mở lại phiếu để lấy liên kết mới.')
                          );
                        }}>
                          <Text style={styles.pdfSlipName}>Xem tài liệu gốc</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                )}
              </View>

              <ScrollView
                style={styles.flex}
                contentContainerStyle={styles.modalScrollContent}
                keyboardShouldPersistTaps="handled"
              >
                {/* CẢNH BÁO LỆCH TUỔI THAI GIỮA HỒ SƠ VÀ PHIẾU SIÊU ÂM */}
                {(() => {
                  const parsedDraftW = Number.parseInt(draftWeek, 10);
                  const docWeek =
                    Number.isFinite(parsedDraftW) && parsedDraftW > 0
                      ? parsedDraftW
                      : verifyModalItem.analysis.gestationalWeek;
                  const docGaDays =
                    docWeek * 7 + (verifyModalItem.analysis.gestationalDays || 0);
                  const expectedGaDays =
                    computeExpectedGaDays(profileEdd, draftExamDate) ?? profileWeek * 7;
                  const mismatch = evaluateGaMismatch(docGaDays, expectedGaDays);
                  if (!mismatch) return null;
                  const isHigh = mismatch.severity === 'high';
                  return (
                    <View
                      style={[
                        styles.doctorBanner,
                        {
                          backgroundColor: isHigh ? '#FFF1F2' : '#FFFBEB',
                          borderColor: isHigh ? '#FDA4AF' : '#FCD34D',
                        },
                      ]}
                    >
                      <Ionicons
                        name="warning-outline"
                        size={18}
                        color={isHigh ? '#BE123C' : '#B45309'}
                      />
                      <Text
                        style={[
                          styles.doctorBannerText,
                          { color: isHigh ? '#9F1239' : '#92400E' },
                        ]}
                      >
                        {mismatch.message}
                      </Text>
                    </View>
                  );
                })()}

                {/* HỘP CẢNH BÁO HIỂN THỊ NGAY BÊN TRONG MÀN HÌNH ĐỐI CHIẾU */}
                {activeModalSummary && (
                  <View
                    style={[
                      styles.doctorBanner,
                      {
                        backgroundColor:
                          activeModalSummary.overallSeverity === 'normal'
                            ? '#ECFDF5'
                            : activeModalTheme.cardBg,
                        borderColor:
                          activeModalSummary.overallSeverity === 'normal'
                            ? '#10B981'
                            : activeModalTheme.border,
                      },
                    ]}
                  >
                    <Ionicons
                      name={activeModalTheme.icon}
                      size={18}
                      color={
                        activeModalSummary.overallSeverity === 'normal'
                          ? '#059669'
                          : activeModalTheme.valueColor
                      }
                    />
                    <Text
                      style={[
                        styles.doctorBannerText,
                        {
                          color:
                            activeModalSummary.overallSeverity === 'normal'
                              ? '#065F46'
                              : activeModalTheme.valueColor,
                        },
                      ]}
                    >
                      {activeModalSummary.doctorConclusion}
                    </Text>
                  </View>
                )}

                <View style={styles.fixedDisclaimerBox}>
                  <Ionicons name="shield-checkmark-outline" size={14} color="#475569" />
                  <Text style={styles.fixedDisclaimerText}>
                    Tuyên bố giới hạn: Thông tin đối chiếu chỉ mang tính chất tham khảo, không thay thế chẩn đoán của bác sĩ chuyên khoa.
                  </Text>
                </View>

                <View style={styles.dateEditorRow}>
                  <Text style={styles.weekEditorLabel}>Ngày thực hiện trên phiếu</Text>
                  {isModalEditing ? (
                    <TextInput
                      style={styles.examDateInput}
                      value={draftExamDate}
                      onChangeText={setDraftExamDate}
                      placeholder="DD/MM/YYYY"
                      placeholderTextColor="#94A3B8"
                      keyboardType="numbers-and-punctuation"
                      maxLength={10}
                    />
                  ) : (
                    <Text style={styles.examDateValue}>
                      {draftExamDate || 'Chưa nhận diện — bấm Chỉnh sửa để nhập'}
                    </Text>
                  )}
                </View>

                <View style={styles.weekEditorRow}>
                  <Text style={styles.weekEditorLabel}>
                    Mốc đối chiếu: {getPregnancyStageInfo(activeModalWeek).stageLabel}
                  </Text>
                  {isModalEditing && (
                    <View style={styles.weekStepper}>
                      <Pressable
                        style={styles.weekStepBtn}
                        onPress={() =>
                          setDraftWeek((w) => String(Math.max(12, (parseInt(w, 10) || 24) - 1)))
                        }
                      >
                        <Ionicons name="remove" size={16} color={colors.navy} />
                      </Pressable>
                      <TextInput
                        style={styles.weekInput}
                        value={draftWeek}
                        onChangeText={setDraftWeek}
                        keyboardType="number-pad"
                        maxLength={2}
                      />
                      <Pressable
                        style={styles.weekStepBtn}
                        onPress={() =>
                          setDraftWeek((w) => String(Math.min(41, (parseInt(w, 10) || 24) + 1)))
                        }
                      >
                        <Ionicons name="add" size={16} color={colors.navy} />
                      </Pressable>
                    </View>
                  )}
                </View>

                <Text style={styles.modalSectionLabel}>
                  Chỉ số nhận diện được: {verifyModalItem.analysis.metrics.filter((metric) => !metric.missingFromOcr).length}. Các ô còn trống chưa được OCR đọc:
                </Text>

                {verifyModalItem.analysis.metrics.map((m) => {
                  const currentVal = draftMetrics[m.key] ?? m.value;
                  const isMissing = m.missingFromOcr && !currentVal.trim();
                  const liveEval = isMissing
                    ? {
                        severity: 'normal' as SeverityLevel,
                        clinicalNote: 'OCR chưa nhận diện được. Hãy đối chiếu phiếu gốc; không tự ước tính giá trị.',
                        refRange: m.refRange,
                      }
                    : m.isEstimated
                      ? {
                          severity: 'warning' as SeverityLevel,
                          clinicalNote: 'Phiếu ghi đây là giá trị ước tính/nội suy, chưa được đo xác nhận; không dùng giá trị này như số đo thật.',
                          refRange: m.refRange,
                        }
                      : evaluateMetricByWeek(m.key, currentVal, activeModalWeek);
                  const mTheme = SEVERITY_THEME[liveEval.severity];

                  return (
                    <View
                      key={m.key}
                      style={[
                        styles.verifyMetricCard,
                        {
                          backgroundColor: mTheme.cardBg,
                          borderColor: isModalEditing ? colors.primary : mTheme.border,
                        },
                      ]}
                    >
                      <View style={styles.metricTopRow}>
                        <Text style={styles.verifyMetricLabel}>
                          {m.label}{m.isEstimated ? ' · ƯỚC TÍNH' : ''}
                        </Text>
                        <View style={[styles.severityPill, { backgroundColor: mTheme.badgeBg }]}>
                          <Text style={[styles.severityPillText, { color: mTheme.badgeColor }]}>
                            {isMissing ? 'Chưa nhận diện' : mTheme.badgeLabel}
                          </Text>
                        </View>
                      </View>

                      {isModalEditing ? (
                        <View style={styles.verifyInputRow}>
                          <TextInput
                            style={[styles.verifyInput, { color: mTheme.valueColor }]}
                            value={currentVal}
                            onChangeText={(text) =>
                              setDraftMetrics((prev) => ({ ...prev, [m.key]: text }))
                            }
                            placeholder={m.missingFromOcr ? 'OCR chưa đọc được; nhập nếu có' : 'Nhập giá trị...'}
                            placeholderTextColor="#94A3B8"
                          />
                          {!!m.unit && <Text style={styles.verifyUnitText}>{m.unit}</Text>}
                        </View>
                      ) : (
                        <View style={styles.readOnlyValueBox}>
                          <Text style={[styles.readOnlyValueText, { color: mTheme.valueColor }]}>
                            {isMissing ? `Chưa nhận diện (${m.unit})` : `${currentVal} ${m.unit}`}
                          </Text>
                        </View>
                      )}

                      <Text style={styles.refRangeText}>
                        Ngưỡng chuẩn: {liveEval.refRange || m.refRange}
                      </Text>
                      <Text
                        style={[
                          styles.clinicalNoteText,
                          liveEval.severity !== 'normal' && {
                            color: mTheme.valueColor,
                            fontWeight: '700',
                          },
                        ]}
                      >
                        {liveEval.clinicalNote}
                      </Text>
                    </View>
                  );
                })}
              </ScrollView>

              {verifyModalItem.status === 'pending' && <View style={styles.modalFooter}>
                <Pressable
                  style={[
                    styles.toggleEditModalBtn,
                    isModalEditing && styles.toggleEditModalBtnActive,
                  ]}
                  onPress={() => setIsModalEditing((prev) => !prev)}
                >
                  <Ionicons
                    name={isModalEditing ? 'checkmark-outline' : 'create-outline'}
                    size={18}
                    color={isModalEditing ? colors.white : colors.primaryDark}
                  />
                  <Text
                    style={[
                      styles.toggleEditModalBtnText,
                      isModalEditing && { color: colors.white },
                    ]}
                  >
                    {isModalEditing ? 'Xong chỉnh sửa' : 'Chỉnh sửa'}
                  </Text>
                </Pressable>

                <Pressable
                  style={[styles.confirmModalBtn, savingToDb && { opacity: 0.7 }]}
                  disabled={savingToDb}
                  onPress={confirmFromVerificationModal}
                >
                  {savingToDb ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <Ionicons name="checkmark-done-circle" size={20} color={colors.white} />
                  )}
                  <Text style={styles.confirmModalBtnText}>
                    {savingToDb ? 'Đang lưu...' : 'Xác nhận & gửi Bác sĩ'}
                  </Text>
                </Pressable>
              </View>}
            </KeyboardAvoidingView>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#F5F8FA' },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 15, fontWeight: '800', color: colors.navy },
  scrollContent: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 28 },
  dropZone: {
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    paddingVertical: 22,
    paddingHorizontal: 18,
  },
  cameraCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  dropTitle: { fontSize: 14, fontWeight: '800', color: colors.navy, textAlign: 'center' },
  dropSub: {
    fontSize: 11.5,
    color: colors.textLight,
    marginTop: 5,
    textAlign: 'center',
    lineHeight: 16,
  },
  uploadBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
  },
  chooseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: colors.primary,
    justifyContent: 'center',
  },
  chooseText: { fontSize: 12.5, fontWeight: '700', color: colors.white },
  batchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: colors.primary,
    justifyContent: 'center',
  },
  batchButtonText: { fontSize: 12.5, fontWeight: '700', color: colors.primaryDark },
  batchBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#CCFBF1',
    borderWidth: 1,
    borderColor: '#14B8A6',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    marginTop: 12,
  },
  batchBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0F766E',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
    marginTop: 18,
    marginBottom: 10,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyText: { fontSize: 12.5, color: '#64748B', marginTop: 8, textAlign: 'center' },
  itemCard: {
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 14,
  },
  itemHeaderRow: { flexDirection: 'row', alignItems: 'center' },
  fileIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemInfo: { flex: 1, marginLeft: 12, marginRight: 8 },
  itemName: { fontSize: 13.5, fontWeight: '700', color: colors.navy },
  itemTime: { fontSize: 11, color: colors.textLight, marginTop: 3 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 10.5, fontWeight: '700' },
  deleteButton: { marginLeft: 8, padding: 6, borderRadius: 8, backgroundColor: '#FEF2F2' },
  processingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  processingText: { fontSize: 12, color: '#A16207', fontWeight: '600', flex: 1 },
  failedBox: {
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  timeoutBox: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  failedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  failedTitle: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  timeoutTitle: {
    color: '#B45309',
  },
  failedActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  manualEntryBtn: {
    flex: 1.1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: colors.primary,
    paddingVertical: 8,
    borderRadius: 8,
  },
  manualEntryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  retryBtn: {
    flex: 0.9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#DC2626',
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.white,
  },
  removeFailedBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  removeFailedBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  compactVerifyBox: {
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  slipPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  slipPreviewTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  slipPreviewTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.navy,
  },
  compareSplitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  compareSplitBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.white,
  },
  slipThumbnail: {
    width: '100%',
    height: 140,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  slipOverlayHint: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    left: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  slipOverlayHintText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.white,
  },
  pdfSlipPreviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.white,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pdfSlipName: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.navy,
  },
  pdfSlipSub: {
    fontSize: 10.5,
    color: '#0F766E',
    fontWeight: '600',
    marginTop: 2,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  savedTag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  savedTagText: { fontSize: 11.5, fontWeight: '700', color: colors.primaryDark },
  manualButton: {
    marginTop: 18,
    minHeight: 42,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
  },
  manualButtonText: { fontSize: 13, fontWeight: '700', color: colors.primary },

  modalScreen: { flex: 1, backgroundColor: '#F5F8FA' },
  modalHeader: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalHeaderTitle: { fontSize: 15, fontWeight: '800', color: colors.navy },
  modalHeaderSub: { fontSize: 10.5, color: '#64748B', marginTop: 2 },
  splitTopPane: {
    backgroundColor: '#0F172A',
    borderBottomWidth: 2,
    borderBottomColor: colors.primary,
  },
  splitTopPaneExpanded: { maxHeight: 360 },
  splitTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#1E293B',
  },
  splitTopBarTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.white,
    flex: 1,
  },
  zoomToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  zoomToggleText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.white,
  },
  slipImageScroll: { alignItems: 'center', justifyContent: 'center', padding: 8 },
  modalSlipImage: { width: '100%', height: 175, borderRadius: 8 },
  modalPdfSummaryPane: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    backgroundColor: '#1E293B',
  },
  modalPdfTitle: { fontSize: 13, fontWeight: '800', color: colors.white },
  modalPdfHint: { fontSize: 11, color: '#CBD5E1', marginTop: 4, lineHeight: 15 },
  modalScrollContent: { padding: 16, paddingBottom: 24 },
  doctorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    marginBottom: 10,
  },
  doctorBannerText: { flex: 1, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  fixedDisclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#F1F5F9',
    padding: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    marginBottom: 12,
  },
  fixedDisclaimerText: {
    flex: 1,
    fontSize: 10.5,
    lineHeight: 15,
    color: '#334155',
    fontWeight: '600',
  },
  weekEditorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#CCFBF1',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#14B8A6',
    marginBottom: 12,
  },
  dateEditorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    marginBottom: 10,
  },
  examDateInput: {
    minWidth: 112,
    height: 32,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '800',
    color: colors.navy,
    backgroundColor: colors.white,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 0,
  },
  examDateValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
    color: colors.navy,
  },
  weekEditorLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0F766E',
    flex: 1,
    marginRight: 8,
  },
  weekStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  weekStepBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  weekInput: {
    width: 42,
    height: 28,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '800',
    color: colors.navy,
    backgroundColor: colors.white,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#0F766E',
    paddingVertical: 0,
  },
  modalSectionLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#334155',
    marginBottom: 10,
  },
  verifyMetricCard: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    marginBottom: 10,
  },
  metricTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  verifyMetricLabel: { fontSize: 12, fontWeight: '800', color: colors.navy, flex: 1 },
  severityPill: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 },
  severityPillText: { fontSize: 9.5, fontWeight: '800' },
  readOnlyValueBox: {
    marginTop: 6,
    marginBottom: 4,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  readOnlyValueText: {
    fontSize: 15,
    fontWeight: '800',
  },
  verifyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 4,
  },
  verifyInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  verifyUnitText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginLeft: 8,
  },
  refRangeText: { fontSize: 10.5, color: '#0F766E', fontWeight: '700', marginTop: 3 },
  clinicalNoteText: { fontSize: 11, color: '#475569', marginTop: 3, lineHeight: 15 },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  toggleEditModalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  toggleEditModalBtnActive: {
    backgroundColor: '#0F766E',
    borderColor: '#0F766E',
  },
  toggleEditModalBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  confirmModalBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: 10,
  },
  confirmModalBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.white,
  },
});
