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

export interface LmsClassificationResult {
  assessment: string;
  isAbnormal: boolean;
  alertMessage: string | null;
}

/**
 * Evaluate clinical assessment & Rule Engine flag from an LMS percentile.
 */
export function evaluateLmsClassification(
  label: string,
  percentile: number | null | undefined,
  value: number,
): LmsClassificationResult {
  if (!Number.isFinite(value) || value <= 0) {
    return { assessment: 'Chưa có trên phiếu', isAbnormal: false, alertMessage: null };
  }
  if (percentile == null || !Number.isFinite(percentile)) {
    return { assessment: 'Ngoài cửa sổ đo', isAbnormal: false, alertMessage: null };
  }
  const rounded = Math.round(percentile);
  if (percentile < 3) {
    return {
      assessment: 'Cảnh báo (< P3)',
      isAbnormal: true,
      alertMessage: `${label} (${rounded}th percentile < P3): Thấp hơn ngưỡng chuẩn dưới rất nhiều, cần đánh giá FGR/bất thường tăng trưởng.`,
    };
  }
  if (percentile < 10) {
    return {
      assessment: 'Nhỏ (< P10)',
      isAbnormal: true,
      alertMessage: `${label} (${rounded}th percentile < P10): Nằm dưới khoảng chuẩn bình thường (P10–P90).`,
    };
  }
  if (percentile > 97) {
    return {
      assessment: 'Cảnh báo (> P97)',
      isAbnormal: true,
      alertMessage: `${label} (${rounded}th percentile > P97): Vượt ngưỡng chuẩn trên rất cao, cần theo dõi sát.`,
    };
  }
  if (percentile > 90) {
    return {
      assessment: 'Lớn (> P90)',
      isAbnormal: true,
      alertMessage: `${label} (${rounded}th percentile > P90): Vượt khoảng chuẩn bình thường (P10–P90).`,
    };
  }
  return { assessment: 'Bình thường', isAbnormal: false, alertMessage: null };
}

export interface BiometricRuleInput {
  code: string;
  label: string;
  value: number;
  unit: string;
  percentile: string;
}

const LMS_CODES = new Set(['BPD', 'HC', 'AC', 'FL', 'EFW', 'CRL']);

function parsePercentileNumber(label: string): number | null {
  const match = label.match(/(\d+(?:\.\d+)?)\s*(?:st|nd|rd|th)?\s*percentile/i);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Compute all deterministic Rule Engine clinical flags across both non-LMS (NT, AFI, FHR)
 * and LMS (BPD, HC, AC, FL, EFW, CRL) biometric indicators.
 */
export function computeRuleEngineFlags(
  biometrics: readonly BiometricRuleInput[],
  gaDays: number | null,
): string[] {
  const flags: string[] = [];

  for (const b of biometrics) {
    if (!Number.isFinite(b.value) || b.value <= 0) continue;

    if (b.code === 'NT' || b.code === 'FHR' || b.code === 'AFI') {
      const normalizedVal = b.code === 'AFI' && b.unit === 'mm' ? b.value / 10 : b.value;
      const res = evaluateNonLmsMetric(b.code, gaDays, normalizedVal);
      if (res.alertMessage) {
        flags.push(res.alertMessage);
      }
    } else if (LMS_CODES.has(b.code)) {
      const pct = parsePercentileNumber(b.percentile);
      const res = evaluateLmsClassification(b.label, pct, b.value);
      if (res.alertMessage) {
        flags.push(res.alertMessage);
      }
    }
  }

  return flags;
}

export interface GaMismatchResult {
  severity: 'moderate' | 'high';
  diffDays: number;
  diffWeeks: number;
  docGaDays: number;
  expectedGaDays: number;
  docTrimester: 1 | 2 | 3;
  expectedTrimester: 1 | 2 | 3;
  message: string;
}

const DAY_IN_MS = 24 * 60 * 60 * 1000;

function parseDateToUtcMidnight(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const ms = Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    return Number.isFinite(ms) ? ms : null;
  }
  const dmyMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmyMatch) {
    const ms = Date.UTC(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function getTrimesterFromGaDays(gaDays: number): 1 | 2 | 3 {
  if (gaDays < 98) return 1;
  if (gaDays < 196) return 2;
  return 3;
}

export function formatGaWeeksDays(gaDays: number): string {
  const safe = Math.max(0, Math.round(gaDays));
  const w = Math.floor(safe / 7);
  const d = safe % 7;
  return `${w}w${d}d`;
}

/**
 * Compute expected gestational age (in days) at `visitDateStr` (or today) from EDD.
 */
export function computeExpectedGaDays(
  eddIso: string | null | undefined,
  visitDateStr?: string | null,
): number | null {
  const eddMs = parseDateToUtcMidnight(eddIso);
  if (eddMs === null) return null;

  const refMs =
    parseDateToUtcMidnight(visitDateStr) ??
    (() => {
      const now = new Date();
      return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    })();

  const expected = 280 - Math.round((eddMs - refMs) / DAY_IN_MS);
  if (expected < 14 || expected > 310) return null;
  return expected;
}

/**
 * Detect gestational age mismatch between an OCR document and the patient's pregnancy profile.
 * Flags discrepancies > 14 days (2 weeks), escalating to 'high' when >= 28 days or trimester differs.
 */
export function evaluateGaMismatch(
  docGaDays: number | null,
  expectedGaDays: number | null,
): GaMismatchResult | null {
  if (
    docGaDays === null ||
    expectedGaDays === null ||
    !Number.isFinite(docGaDays) ||
    !Number.isFinite(expectedGaDays) ||
    docGaDays <= 0 ||
    expectedGaDays <= 0
  ) {
    return null;
  }

  const diffDays = Math.abs(Math.round(docGaDays) - Math.round(expectedGaDays));
  if (diffDays <= 14) return null;

  const docTrimester = getTrimesterFromGaDays(docGaDays);
  const expectedTrimester = getTrimesterFromGaDays(expectedGaDays);
  const severity: 'moderate' | 'high' =
    diffDays >= 28 || docTrimester !== expectedTrimester ? 'high' : 'moderate';
  const diffWeeks = Math.round((diffDays / 7) * 10) / 10;

  return {
    severity,
    diffDays,
    diffWeeks,
    docGaDays: Math.round(docGaDays),
    expectedGaDays: Math.round(expectedGaDays),
    docTrimester,
    expectedTrimester,
    message: `Hồ sơ thai phụ dự kiến ${formatGaWeeksDays(expectedGaDays)} (Quý ${expectedTrimester}), nhưng phiếu siêu âm ghi nhận ${formatGaWeeksDays(docGaDays)} (Quý ${docTrimester}) — chênh lệch ${diffWeeks} tuần (${diffDays} ngày). Vui lòng kiểm tra lại đúng bệnh nhân/đúng phiếu trước khi lưu.`,
  };
}
