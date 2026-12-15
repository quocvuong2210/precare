import { NotificationItem, NotificationType } from '../types/notification.types';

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
  isEnglish: boolean,
  type: NotificationType,
  field: 'title' | 'content'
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
    'Ghi nhận lần khám thai mới': 'New prenatal visit recorded',
    'Phê duyệt kết quả OCR': 'OCR results approved',
    'Thẩm định yêu cầu xóa hồ sơ': 'Record deletion request reviewed',
    'Thay đổi trạng thái hồ sơ': 'Pregnancy record status changed',
    'Phản hồi từ bác sĩ': 'Reply from your doctor',
    'Bác sĩ đã phản hồi tin nhắn tư vấn của bạn.':
      'Your doctor replied to your consultation message.',
  };
  const exact = translations[value];
  if (exact) return exact;

  if (/^Đã khởi tạo hồ sơ thai kỳ\b/i.test(value)) {
    return 'A pregnancy record was created.';
  }
  if (/^Đã cập nhật thông tin hồ sơ thai kỳ\b/i.test(value)) {
    return 'Pregnancy record details were updated.';
  }
  if (/^Đã lưu kết quả khám thai\b/i.test(value)) {
    return 'Prenatal visit results were saved.';
  }
  if (/^Đã đối chiếu và phê duyệt tài liệu cận lâm sàng\b/i.test(value)) {
    return 'A clinical document was reviewed and approved.';
  }
  if (/^Có yêu cầu xóa hồ sơ y tế mới\b/i.test(value)) {
    return 'A medical record deletion request is awaiting review.';
  }
  if (/^Yêu cầu xóa hồ sơ\b/i.test(value)) {
    const status = value.match(/trạng thái ['"]?([^'".]+)['"]?\.?$/i)?.[1]?.toLowerCase();
    const englishStatus: Record<string, string> = {
      pending: 'pending review',
      approved: 'approved',
      rejected: 'rejected',
      chờ_duyệt: 'pending review',
      đã_duyệt: 'approved',
      từ_chối: 'rejected',
    };
    return status
      ? `A record deletion request was ${englishStatus[status] ?? 'updated'}.`
      : 'A record deletion request was updated.';
  }
  if (/^Hồ sơ thai kỳ\b/i.test(value)) {
    const status = value.match(/trạng thái ['"]?([^'".]+)['"]?\.?$/i)?.[1]?.toLowerCase();
    const englishStatus: Record<string, string> = {
      active: 'active',
      completed: 'completed',
      terminated: 'terminated',
      đang_theo_dõi: 'active',
      hoàn_tất: 'completed',
      đã_chấm_dứt: 'terminated',
    };
    return status
      ? `Pregnancy record status changed to ${englishStatus[status] ?? 'updated'}.`
      : 'Pregnancy record status was updated.';
  }
  if (/^Cảnh báo lâm sàng mức\b/i.test(value)) {
    return value.replace(/^Cảnh báo lâm sàng mức\s*/i, 'Clinical alert: ');
  }
  const growthAlertTitle = value.match(/^Cảnh báo tăng trưởng thai:\s*(.+)$/i);
  if (growthAlertTitle) {
    return `Fetal growth alert: ${growthAlertTitle[1]}`;
  }
  const lowPercentileAlert = value.match(
    /^Hệ thống PreCare phát hiện chỉ số (.+?) của thai nhi bệnh nhân (.+?) dưới bách phân vị thứ\s*(\d+)(.*)$/i
  );
  if (lowPercentileAlert) {
    const [, measurements, patientName, percentile, trailingNote] = lowPercentileAlert;
    return `PreCare detected fetal ${measurements} measurements below the ${percentile}th percentile for patient ${patientName}${trailingNote}.`;
  }
  const highPercentileAlert = value.match(
    /^Hệ thống PreCare phát hiện chỉ số (.+?) của thai nhi bệnh nhân (.+?) trên bách phân vị thứ\s*(\d+)(.*)$/i
  );
  if (highPercentileAlert) {
    const [, measurements, patientName, percentile, trailingNote] = highPercentileAlert;
    return `PreCare detected fetal ${measurements} measurements above the ${percentile}th percentile for patient ${patientName}${trailingNote}.`;
  }
  if (/^Phân tích tầng L5 phát hiện cảnh báo mức\b/i.test(value)) {
    return 'An L5 analysis raised a clinical alert for an assigned patient.';
  }
  if (/[À-ỹ]/.test(value)) {
    if (field === 'title') {
      if (type === 'new_analysis') return 'Clinical alert';
      if (type === 'checkup_reminder') return 'Prenatal visit update';
      if (type === 'consultation_message') return 'Consultation update';
      return 'System notification';
    }
    if (type === 'new_analysis') return 'A clinical alert is available for an assigned patient.';
    if (type === 'checkup_reminder') return 'A prenatal visit record has been updated.';
    if (type === 'consultation_message') return 'There is an update to a consultation.';
    return 'There is an update to a record you can access.';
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
