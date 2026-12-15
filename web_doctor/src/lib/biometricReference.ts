export type NonLmsMetricCode = 'FHR' | 'AFI' | 'NT';

export interface NonLmsEvaluationResult {
  standardRange: string;
  badge: string;
  alertMessage: string | null;
}

/**
 * Parse a gestational age string (e.g., "32 tuần 2 ngày", "12w 0d", "32w2d", "32+2", "32 tuần")
 * into total integer gestational days. Returns null if the input cannot be parsed.
 */
export function parseGestationalAgeDays(gaText: string): number | null {
  const normalized = gaText.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  // Match weeks + optional days: "32 tuần 2 ngày", "32 tuan 2 ngay", "32w 2d", "32w2d", "32 tuần"
  const weekDayMatch = normalized.match(
    /(\d+)\s*(?:tuần|tuan|w|weeks?)(?:\s*\+?\s*(\d+)\s*(?:ngày|ngay|d|days?)?)?/,
  );
  if (weekDayMatch) {
    const weeks = Number.parseInt(weekDayMatch[1], 10);
    const days = weekDayMatch[2] ? Number.parseInt(weekDayMatch[2], 10) : 0;
    const totalDays = weeks * 7 + days;
    return totalDays > 0 ? totalDays : null;
  }

  // Match shorthand "32+2"
  const plusMatch = normalized.match(/^(\d+)\s*\+\s*(\d+)$/);
  if (plusMatch) {
    const weeks = Number.parseInt(plusMatch[1], 10);
    const days = Number.parseInt(plusMatch[2], 10);
    const totalDays = weeks * 7 + days;
    return totalDays > 0 ? totalDays : null;
  }

  // Match days only: "226 ngày" or "226d"
  const daysOnlyMatch = normalized.match(/^(\d+)\s*(?:ngày|ngay|d|days?)$/);
  if (daysOnlyMatch) {
    const totalDays = Number.parseInt(daysOnlyMatch[1], 10);
    return totalDays > 0 ? totalDays : null;
  }

  return null;
}

function evaluateFhr(gaDays: number, value: number): NonLmsEvaluationResult {
  const isMeasured = Number.isFinite(value) && value > 0;

  if (gaDays < 42) {
    return {
      standardRange: 'Chưa ổn định (< 6 tuần)',
      badge: isMeasured ? 'Bình thường' : '--',
      alertMessage: null,
    };
  }

  if (gaDays < 70) {
    const standardRange = '90 - 180 bpm';
    if (!isMeasured) {
      return { standardRange, badge: '--', alertMessage: null };
    }
    const isAbnormal = value < 90 || value > 180;
    return {
      standardRange,
      badge: isAbnormal ? 'Cảnh báo' : 'Bình thường',
      alertMessage: isAbnormal
        ? `Nhịp tim thai (${value} bpm) ngoài khoảng chuẩn ${standardRange} (tuần 6–9).`
        : null,
    };
  }

  const standardRange = '110 - 160 bpm';
  if (!isMeasured) {
    return { standardRange, badge: '--', alertMessage: null };
  }
  const isAbnormal = value < 110 || value > 160;
  return {
    standardRange,
    badge: isAbnormal ? 'Cảnh báo' : 'Bình thường',
    alertMessage: isAbnormal
      ? `Nhịp tim thai (${value} bpm) ngoài khoảng chuẩn ${standardRange}.`
      : null,
  };
}

function evaluateAfi(gaDays: number, value: number): NonLmsEvaluationResult {
  const isMeasured = Number.isFinite(value) && value > 0;

  if (gaDays < 98) {
    return {
      standardRange: 'Không áp dụng (Quý 1)',
      badge: isMeasured ? 'Bình thường' : '--',
      alertMessage: null,
    };
  }

  const standardRange = '5.0 - 24.0 cm';
  if (!isMeasured) {
    return { standardRange, badge: '--', alertMessage: null };
  }

  if (value < 5.0) {
    return {
      standardRange,
      badge: 'Cảnh báo',
      alertMessage: `Chỉ số ối AFI (${value} cm) < 5.0 cm — nghi ngờ thiểu ối.`,
    };
  }
  if (value > 24.0) {
    return {
      standardRange,
      badge: 'Cảnh báo',
      alertMessage: `Chỉ số ối AFI (${value} cm) > 24.0 cm — nghi ngờ đa ối.`,
    };
  }
  return {
    standardRange,
    badge: 'Bình thường',
    alertMessage: null,
  };
}

function evaluateNt(gaDays: number, value: number): NonLmsEvaluationResult {
  const isMeasured = Number.isFinite(value) && value > 0;
  const inWindow = gaDays >= 77 && gaDays <= 97;
  const standardRange = inWindow ? '< 3.0 mm' : 'Ngoài cửa sổ đo (11–13w6d)';

  if (!isMeasured) {
    return { standardRange, badge: '--', alertMessage: null };
  }

  const isAbnormal = value >= 3.0;
  return {
    standardRange,
    badge: isAbnormal ? 'Cảnh báo' : 'Bình thường',
    alertMessage: isAbnormal
      ? `Độ mờ da gáy NT (${value} mm) >= 3.0 mm — cần đánh giá sàng lọc chuyên sâu.`
      : null,
  };
}

/**
 * Evaluate non-LMS clinical metrics (FHR, AFI, NT) deterministically by gestational age (days).
 */
export function evaluateNonLmsMetric(
  code: NonLmsMetricCode,
  gaDays: number | null,
  value: number,
): NonLmsEvaluationResult {
  if (gaDays === null || !Number.isFinite(gaDays) || gaDays < 0) {
    return {
      standardRange: 'Cần tuổi thai',
      badge: '--',
      alertMessage: null,
    };
  }

  switch (code) {
    case 'FHR':
      return evaluateFhr(gaDays, value);
    case 'AFI':
      return evaluateAfi(gaDays, value);
    case 'NT':
      return evaluateNt(gaDays, value);
  }
}

/**
 * Format P10–P90 reference range for LMS biometric metrics (e.g., "74.5 - 85.9 mm", "1,750 - 2,250 g").
 */
export function formatStandardRange(p10: number, p90: number, unit: string): string {
  const formatBound = (bound: number): string => {
    if (unit === 'g') {
      return Math.round(bound).toLocaleString('en-US');
    }
    return Number(bound.toFixed(1)).toString();
  };

  return `${formatBound(p10)} - ${formatBound(p90)} ${unit}`.trim();
}

/**
 * Format percentile badge label for LMS biometric metrics.
 */
export function formatPercentileLabel(
  percentile: number | null | undefined,
  value: number,
): string {
  if (!Number.isFinite(value) || value <= 0 || percentile == null || !Number.isFinite(percentile)) {
    return '--';
  }
  return `${Math.round(percentile)}th percentile`;
}
