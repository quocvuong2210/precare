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
