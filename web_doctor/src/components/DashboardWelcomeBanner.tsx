import React from 'react';
import { Calendar } from 'lucide-react';

export interface DashboardWelcomeBannerProps {
  doctorName?: string | null;
  pendingOcrCount: number;
  redAlertsCount: number;
  isEn: boolean;
  isLoading?: boolean;
  now?: Date;
}

const VI_WEEKDAYS = [
  'CHỦ NHẬT',
  'THỨ HAI',
  'THỨ BA',
  'THỨ TƯ',
  'THỨ NĂM',
  'THỨ SÁU',
  'THỨ BẢY',
] as const;

const EN_WEEKDAYS = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;

const EN_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function getTimeOfDayGreeting(hour: number, isEn: boolean): string {
  if (hour >= 5 && hour < 12) {
    return isEn ? 'GOOD MORNING' : 'CHÀO BUỔI SÁNG';
  }
  if (hour >= 12 && hour < 18) {
    return isEn ? 'GOOD AFTERNOON' : 'CHÀO BUỔI CHIỀU';
  }
  return isEn ? 'GOOD EVENING' : 'CHÀO BUỔI TỐI';
}

function formatDoctorGreetingName(
  rawName: string | null | undefined,
  isEn: boolean
): string {
  const trimmed = (rawName ?? '').trim();
  if (!trimmed) {
    return isEn ? 'DOCTOR' : 'BÁC SĨ';
  }
  const stripped = trimmed
    .replace(/^(bs\.?|bác\s*sĩ|dr\.?)\s+/i, '')
    .trim();
  if (!stripped) {
    return isEn ? 'DOCTOR' : 'BÁC SĨ';
  }
  const prefix = isEn ? 'DR.' : 'BS.';
  return `${prefix} ${stripped.toLocaleUpperCase(isEn ? 'en-US' : 'vi-VN')}`;
}

function formatBannerDate(
  date: Date,
  isEn: boolean
): { weekday: string; dateText: string } {
  const dayOfWeek = date.getDay();
  const day = date.getDate();
  const month = date.getMonth();
  const year = date.getFullYear();

  if (isEn) {
    return {
      weekday: EN_WEEKDAYS[dayOfWeek],
      dateText: `${EN_MONTHS[month]} ${day}, ${year}`,
    };
  }

  return {
    weekday: VI_WEEKDAYS[dayOfWeek],
    dateText: `${day} tháng ${month + 1}, ${year}`,
  };
}

export const DashboardWelcomeBanner: React.FC<DashboardWelcomeBannerProps> = ({
  doctorName,
  pendingOcrCount,
  redAlertsCount,
  isEn,
  isLoading = false,
  now,
}) => {
  const currentDate = now ?? new Date();
  const greeting = getTimeOfDayGreeting(currentDate.getHours(), isEn);
  const formattedName = formatDoctorGreetingName(doctorName, isEn);
  const { weekday, dateText } = formatBannerDate(currentDate, isEn);

  const subtitle = isLoading
    ? isEn
      ? 'Loading clinic overview...'
      : 'Đang tải tổng quan phòng khám...'
    : isEn
      ? `${pendingOcrCount} OCR pending review • ${redAlertsCount} red alerts`
      : `${pendingOcrCount} phiếu OCR chờ duyệt • ${redAlertsCount} ca đỏ`;

  return (
    <section
      aria-label={isEn ? 'Clinic overview banner' : 'Tổng quan phòng khám'}
      className="rounded-2xl bg-[#1D675B] px-6 py-5 sm:px-8 sm:py-6 text-white shadow-sm"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-teal-100/80">
            {isEn ? 'CLINIC OVERVIEW' : 'TỔNG QUAN PHÒNG KHÁM'}
          </p>
          <h2 className="text-xl sm:text-2xl font-extrabold uppercase tracking-tight text-white truncate">
            {greeting}, {formattedName}!
          </h2>
          <p className="text-xs sm:text-sm font-medium text-teal-50/90">
            {subtitle}
          </p>
        </div>

        <div className="flex items-start sm:items-center sm:border-l sm:border-white/15 sm:pl-7 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-teal-100/85">
              <Calendar className="w-3.5 h-3.5 text-teal-100/90 shrink-0" />
              <span>{weekday}</span>
            </div>
            <p className="text-base sm:text-lg font-bold tracking-tight text-white">
              {dateText}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
