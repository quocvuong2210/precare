import type { GrowthReferencePoint, TrajectoryPoint } from '../types/trajectory.types';

type ReferenceBounds = Pick<GrowthReferencePoint, 'p3' | 'p10' | 'p90' | 'p97'>;
type MeasurementZone = 'below_p3' | 'p3_to_p10' | 'normal' | 'above_p90' | 'above_p97' | 'unclassified';
export type FlagSeverity = 'red' | 'yellow' | 'green' | 'unclassified';

const zoneDetails = {
  below_p3: { severity: 'red', label: '< P3' },
  p3_to_p10: { severity: 'yellow', label: 'P3–P10' },
  normal: { severity: 'green', label: 'P10–P90' },
  above_p90: { severity: 'yellow', label: 'P90–P97' },
  above_p97: { severity: 'red', label: '> P97' },
  unclassified: { severity: 'unclassified', label: '' },
} as const satisfies Record<MeasurementZone, { severity: FlagSeverity; label: string }>;

export function getMeasurementStatus(value: number, reference?: ReferenceBounds) {
  if (!reference) return zoneDetails.unclassified;
  if (value < reference.p3) return zoneDetails.below_p3;
  if (value < reference.p10) return zoneDetails.p3_to_p10;
  if (value > reference.p97) return zoneDetails.above_p97;
  if (value > reference.p90) return zoneDetails.above_p90;
  return zoneDetails.normal;
}

export function getVisitAlertSeverity(point: TrajectoryPoint): 'red' | 'yellow' | undefined {
  if (point.is_trajectory_drop_alert || point.warning_level === 'red') return 'red';
  if (point.warning_level === 'yellow') return 'yellow';
}

export function getPointFlagSeverity(point: TrajectoryPoint, measurementSeverity: FlagSeverity): FlagSeverity {
  const visitSeverity = getVisitAlertSeverity(point);
  if (visitSeverity === 'red' || measurementSeverity === 'red') return 'red';
  if (visitSeverity === 'yellow' || measurementSeverity === 'yellow') return 'yellow';
  return measurementSeverity;
}
