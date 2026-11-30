import type {
  CheckupRecordFromDB,
  ClinicalRuleResult,
  ClinicalWarningLevel,
  GrowthMetric,
  GrowthReferenceCurve,
  GrowthReferencePoint,
  PregnancyTrajectory,
  TrajectoryPoint,
} from '../services/api';

export type GrowthMeasurement = {
  id: string;
  biometricDataId: string;
  gaDays: number;
  trimester: number;
  date: string;
  value: number;
};

const DAYS_PER_WEEK = 7;

export function getGrowthMeasurements(
  checkups: readonly CheckupRecordFromDB[],
  metric: GrowthMetric,
): GrowthMeasurement[] {
  return [...checkups]
    .sort((a, b) => a.checkup_date.localeCompare(b.checkup_date) || a.created_at.localeCompare(b.created_at))
    .flatMap((checkup) => {
      const biometric = checkup.biometric_data;
      const value = biometric?.[metric];
      const gaDays = checkup.gestational_age.days;
      if (
        biometric?.status !== 'verified' ||
        typeof value !== 'number' || !Number.isFinite(value) || value <= 0 ||
        !Number.isInteger(gaDays) || gaDays < 0
      ) {
        return [];
      }
      return [{
        id: checkup.id,
        biometricDataId: biometric.id,
        date: checkup.checkup_date,
        gaDays,
        trimester: checkup.gestational_age.trimester,
        value,
      }];
    });
}

function indexGrowthReference(metric: GrowthMetric, curve: GrowthReferenceCurve | null) {
  const references = new Map<number, GrowthReferencePoint>();
  const unit = metric === 'efw' ? 'g' : 'mm';
  if (!curve || curve.metric !== metric || curve.unit !== unit) return references;

  for (const point of curve.points) {
    if (
      point?.metric === metric &&
      point.unit === unit &&
      point.standard === curve.standard &&
      point.version === curve.version &&
      Number.isInteger(point.ga_days) && point.ga_days >= 14 && point.ga_days <= 310 &&
      Number.isFinite(point.p10) && Number.isFinite(point.p90) &&
      point.p10 > 0 && point.p90 >= point.p10
    ) {
      references.set(point.ga_days, point);
    }
  }
  return references;
}

export function selectGrowthReferences(
  metric: GrowthMetric,
  measurements: readonly GrowthMeasurement[],
  preferred: GrowthReferenceCurve | null,
  fallback: GrowthReferenceCurve | null,
): ReadonlyMap<number, GrowthReferencePoint> {
  const preferredReferences = indexGrowthReference(metric, preferred);
  const fallbackReferences = indexGrowthReference(metric, fallback);
  if (!preferredReferences.size) return fallbackReferences;
  if (!fallbackReferences.size) return preferredReferences;

  const measuredDays = new Set(measurements.map(({ gaDays }) => gaDays));
  const coverage = (references: ReadonlyMap<number, GrowthReferencePoint>) =>
    [...measuredDays].filter((day) => references.has(day)).length;
  // Use one table throughout the chart so a change in standard cannot look like a change in growth.
  return coverage(fallbackReferences) > coverage(preferredReferences)
    ? fallbackReferences
    : preferredReferences;
}

export function splitGrowthReferences(
  references: ReadonlyMap<number, GrowthReferencePoint>,
  throughGaDays = Number.POSITIVE_INFINITY,
): GrowthReferencePoint[][] {
  const segments: GrowthReferencePoint[][] = [];
  let previous: GrowthReferencePoint | undefined;
  for (const point of [...references.values()].sort((a, b) => a.ga_days - b.ga_days)) {
    if (point.ga_days > throughGaDays) break;
    if (
      !previous ||
      point.ga_days !== previous.ga_days + 1 ||
      point.standard !== previous.standard ||
      point.version !== previous.version
    ) {
      segments.push([]);
    }
    segments[segments.length - 1].push(point);
    previous = point;
  }
  return segments;
}

export function getGrowthPosition(value: number, band: GrowthReferencePoint) {
  if (value < band.p10) return 'below';
  if (value > band.p90) return 'above';
  return 'within';
}

const P95_Z = 1.6448536269514722;
export const GROWTH_PERCENTILE_KEYS = ['p5', 'p50', 'p95'] as const;
export type GrowthPercentileKey = (typeof GROWTH_PERCENTILE_KEYS)[number];
export const GROWTH_PERCENTILE_LABELS = {
  p5: { vi: 'Mốc thấp (P5)', en: 'Lower (P5)' },
  p50: { vi: 'Trung bình (P50)', en: 'Median (P50)' },
  p95: { vi: 'Mốc cao (P95)', en: 'Upper (P95)' },
};
export const GROWTH_PERCENTILE_SHORT_LABELS = {
  p5: { vi: 'Mốc thấp', en: 'Lower' },
  p50: { vi: 'Trung bình', en: 'Median' },
  p95: { vi: 'Mốc cao', en: 'Upper' },
};
export const GROWTH_PERCENTILE_NOTES = {
  p5: {
    vi: 'Mốc thấp (P5): ngưỡng dưới để bác sĩ theo dõi nếu số đo nhỏ hơn mức này.',
    en: 'Lower (P5): lower boundary doctors watch if measurements fall below.',
  },
  p50: {
    vi: 'Mức trung bình (P50): mức phổ biến nhất của các bé ở cùng tuần tuổi thai.',
    en: 'Median (P50): the typical middle value for babies at this gestational age.',
  },
  p95: {
    vi: 'Mốc cao (P95): ngưỡng trên để bác sĩ theo dõi nếu số đo lớn hơn mức này.',
    en: 'Upper (P95): upper boundary doctors watch if measurements rise above.',
  },
};
export const MAX_GROWTH_ZOOM = 32;
export const MIN_GROWTH_VIEW_DAYS = 3;

export function pickPercentileAtVerticalPosition(
  touchY: number,
  percentileYs: Record<GrowthPercentileKey, number>,
): GrowthPercentileKey | undefined {
  if (!Number.isFinite(touchY)) return undefined;
  let closestKey: GrowthPercentileKey | undefined;
  let closestDistance = Number.POSITIVE_INFINITY;
  for (const key of GROWTH_PERCENTILE_KEYS) {
    const y = percentileYs[key];
    if (!Number.isFinite(y)) continue;
    const distance = Math.abs(touchY - y);
    if (distance < closestDistance) {
      closestDistance = distance;
      closestKey = key;
    }
  }
  return closestKey;
}

function valueFromLms(point: GrowthReferencePoint, z: number) {
  const { l_value: l, m_value: m, s_value: s } = point;
  if (!Number.isFinite(l) || !Number.isFinite(m) || !Number.isFinite(s) || m <= 0 || s <= 0) return;
  if (Math.abs(l) < 1e-9) return m * Math.exp(s * z);
  const base = 1 + l * s * z;
  if (base > 0) return m * base ** (1 / l);
}

export function getGrowthPercentiles(point: GrowthReferencePoint) {
  const p5 = valueFromLms(point, -P95_Z);
  const p95 = valueFromLms(point, P95_Z);
  if (
    p5 === undefined || p95 === undefined ||
    !Number.isFinite(p5) || !Number.isFinite(p95) ||
    p5 <= 0 || p5 > point.p10 || p95 < point.p90 ||
    !Number.isFinite(point.p50) || point.p50 < point.p10 || point.p50 > point.p90
  ) return;
  return { p5, p50: point.p50, p95 };
}

export function getGrowthHorizon(currentGaDays: number | undefined, measurements: readonly GrowthMeasurement[]) {
  const latestMeasurementDays = measurements.reduce((latest, point) => Math.max(latest, point.gaDays), 0);
  const startDays = currentGaDays !== undefined && Number.isInteger(currentGaDays) && currentGaDays >= 0
    ? currentGaDays
    : latestMeasurementDays;
  return startDays + 2 * DAYS_PER_WEEK;
}

export function getGrowthViewport(firstDay: number, lastDay: number, focusDay: number, zoom: number) {
  const fullSpan = lastDay - firstDay;
  const span = Math.max(Math.min(fullSpan, MIN_GROWTH_VIEW_DAYS), Math.ceil(fullSpan / zoom));
  const startDay = Math.max(firstDay, Math.min(lastDay - span, Math.round(focusDay - span / 2)));
  return { startDay, endDay: startDay + span };
}

export function getGrowthDayAtPosition(offset: number, width: number, startDay: number, endDay: number) {
  if (!Number.isFinite(offset) || width <= 0) return undefined;
  const fraction = Math.max(0, Math.min(1, offset / width));
  return Math.round(startDay + fraction * (endDay - startDay));
}

export function getGrowthLineValue(measurements: readonly GrowthMeasurement[], gaDays: number, selectedId?: string) {
  const atDay = measurements.filter((point) => point.gaDays === gaDays);
  const measured = atDay.find((point) => point.id === selectedId) ?? atDay.at(-1);
  if (measured) return { value: measured.value, isMeasured: true };

  // Interpolate the same straight segments drawn between the confirmed measurements.
  for (let index = measurements.length - 1; index > 0; index -= 1) {
    const previous = measurements[index - 1];
    const next = measurements[index];
    if (gaDays > Math.min(previous.gaDays, next.gaDays) && gaDays < Math.max(previous.gaDays, next.gaDays)) {
      const fraction = (gaDays - previous.gaDays) / (next.gaDays - previous.gaDays);
      return { value: previous.value + fraction * (next.value - previous.value), isMeasured: false };
    }
  }
}

export function formatGrowthDifference(value: number, reference: number, isEn: boolean, unit: string) {
  const difference = Math.round((value - reference) * 100) / 100;
  if (difference === 0) return isEn ? 'About the same' : 'Gần bằng mốc';
  const label = isEn ? (difference > 0 ? 'Higher by' : 'Lower by') : (difference > 0 ? 'Cao hơn' : 'Thấp hơn');
  return `${label} ${formatGrowthValue(Math.abs(difference), isEn)} ${unit}`;
}

export function getGrowthWarningLevel(
  position: ReturnType<typeof getGrowthPosition> | undefined,
  savedLevel?: ClinicalWarningLevel,
  trajectoryDrop = false,
): ClinicalWarningLevel | undefined {
  if (savedLevel === 'red') return 'red';
  if (savedLevel === 'yellow' || trajectoryDrop || position === 'below' || position === 'above') return 'yellow';
  if (position === 'within' || savedLevel === 'green') return 'green';
}
export function getClinicalResult(
  results: readonly ClinicalRuleResult[],
  measurement: GrowthMeasurement,
) {
  // The backend returns saved evaluations newest first.
  return results.find((result) =>
    result.checkup_id === measurement.id && result.biometric_data_id === measurement.biometricDataId,
  );
}

function matchesVerifiedMeasurement(point: TrajectoryPoint | undefined, measurement: GrowthMeasurement) {
  return point?.biometric_data_id === measurement.biometricDataId &&
    point.checkup_id === measurement.id &&
    point.ga_days === measurement.gaDays &&
    point.checkup_date === measurement.date &&
    point.value === measurement.value;
}

export function getVerifiedTrajectoryDetails(
  trajectory: PregnancyTrajectory,
  selected: GrowthMeasurement,
  measurements: readonly GrowthMeasurement[],
  curve: ReadonlyMap<number, GrowthReferencePoint>,
) {
  const band = curve.get(selected.gaDays);
  if (!band || band.standard !== trajectory.standard || band.version !== trajectory.lms_version) return;
  const index = trajectory.measurements.findIndex((point) => matchesVerifiedMeasurement(point, selected));
  const point = trajectory.measurements[index];
  if (!point || point.percentile == null || !Number.isFinite(point.percentile) || point.percentile < 0 || point.percentile > 100) return;

  // The API delta is based on its immediately previous row, which may be unverified.
  const previous = trajectory.measurements[index - 1];
  const previousBand = previous && curve.get(previous.ga_days);
  const comparable = previous && previousBand &&
    previous.ga_days < selected.gaDays &&
    previous.checkup_date != null && previous.checkup_date < selected.date &&
    previousBand.standard === band.standard && previousBand.version === band.version &&
    measurements.some((measurement) => matchesVerifiedMeasurement(previous, measurement));
  return {
    percentile: point.percentile,
    deltaPercentile: comparable ? point.delta_percentile_from_prev : null,
    deltaValue: comparable ? point.delta_value_from_prev : null,
    dropAlert: Boolean(
      comparable && (trajectory.metric === 'efw' || trajectory.metric === 'ac') &&
      point.is_trajectory_drop_alert && point.delta_percentile_from_prev != null &&
      point.delta_percentile_from_prev < -20,
    ),
  };
}

export function formatGrowthAge(gaDays: number, isEn: boolean) {
  const weeks = Math.floor(gaDays / DAYS_PER_WEEK);
  const days = gaDays % DAYS_PER_WEEK;
  return isEn
    ? `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ${days} ${days === 1 ? 'day' : 'days'}`
    : `${weeks} tuần ${days} ngày`;
}

export function formatGrowthValue(value: number, isEn: boolean) {
  return value.toLocaleString(isEn ? 'en-US' : 'vi-VN', { maximumFractionDigits: 2 });
}
