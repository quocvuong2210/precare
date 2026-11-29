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
