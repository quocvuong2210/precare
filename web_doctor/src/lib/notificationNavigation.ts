import { NotificationItem } from '../types/notification.types';

export type NotificationTargetTab =
  | 'overview'
  | 'records'
  | 'results'
  | 'deletions'
  | 'reports'
  | 'settings'
  | 'notifications';

export interface NotificationTarget {
  tab: NotificationTargetTab;
  patientId: string | null;
  actionLabelVi: string;
  actionLabelEn: string;
}

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function localizeNotificationText(
  value: string,
  isEnglish: boolean
): string {
  if (!isEnglish) return value;

  const translations: Record<string, string> = {
    'Tin nhắn tư vấn mới': 'New consultation message',
    'Thai phụ vừa gửi một tin nhắn tư vấn mới.':
      'A patient sent a new consultation message.',
    'Ca tư vấn mới đang chờ': 'New consultation waiting',
    'Có tin nhắn tư vấn mới trong hàng đợi chung.':
      'A new consultation message is waiting in the shared queue.',
    'Hồ sơ thai kỳ mới': 'New pregnancy record',
    'Một hồ sơ thai kỳ mới đã được thêm vào danh sách bạn phụ trách.':
      'A new pregnancy record was added to your assigned patients.',
    'Cập nhật hồ sơ thai kỳ': 'Pregnancy record updated',
    'Yêu cầu xóa hồ sơ mới': 'New record deletion request',
    'Có yêu cầu xóa hồ sơ trong danh sách bạn phụ trách đang chờ thẩm định.':
      'A record deletion request for one of your assigned patients is awaiting review.',
  };
  const exact = translations[value];
  if (exact) return exact;

  if (/^(Đã khởi tạo hồ sơ thai kỳ|Đã cập nhật thông tin hồ sơ thai kỳ)\b/i.test(value)) {
    return value.startsWith('Đã khởi tạo')
      ? 'A pregnancy record was created.'
      : 'A pregnancy record was updated.';
  }
  if (value.startsWith('Cảnh báo lâm sàng mức ')) {
    return value.replace('Cảnh báo lâm sàng mức ', 'Clinical alert: ');
  }
  if (value.startsWith('Phân tích tầng L5 phát hiện cảnh báo mức ')) {
    return 'An L5 analysis raised a clinical alert for one of your assigned patients.';
  }

  return value;
}

export function resolveNotificationTarget(
  item: NotificationItem
): NotificationTarget {
  const text = `${item.title} ${item.content}`.toLowerCase();
  const uuidMatch = item.content.match(UUID_REGEX);
  const extractedId = uuidMatch ? uuidMatch[0] : null;

  if (text.includes('xóa hồ sơ') || text.includes('deletion')) {
    return {
      tab: 'deletions',
      patientId: null,
      actionLabelVi: 'Tới xét duyệt xóa',
      actionLabelEn: 'Review Deletion',
    };
  }

  if (
    text.includes('ocr') ||
    text.includes('cận lâm sàng') ||
    text.includes('tài liệu')
  ) {
    return {
      tab: 'results',
      patientId: null,
      actionLabelVi: 'Mở đối chiếu OCR',
      actionLabelEn: 'Open OCR Queue',
    };
  }

  if (item.type === 'new_analysis') {
    const isProfileContext =
      text.includes('hồ sơ') || text.includes('thai kỳ') || text.includes('thai nhi');
    return {
      tab: 'records',
      patientId: isProfileContext ? extractedId : null,
      actionLabelVi: 'Xem hồ sơ thai kỳ',
      actionLabelEn: 'View Pregnancy Record',
    };
  }

  if (item.type === 'checkup_reminder') {
    const isProfileContext = text.includes('hồ sơ');
    return {
      tab: 'records',
      patientId: isProfileContext ? extractedId : null,
      actionLabelVi: 'Xem lịch sử khám',
      actionLabelEn: 'View Checkups',
    };
  }

  if (text.includes('hồ sơ thai kỳ')) {
    return {
      tab: 'records',
      patientId: extractedId,
      actionLabelVi: 'Mở hồ sơ thai kỳ',
      actionLabelEn: 'Open Profile',
    };
  }

  return {
    tab: 'overview',
    patientId: null,
    actionLabelVi: 'Xem tổng quan',
    actionLabelEn: 'Go to Overview',
  };
}
