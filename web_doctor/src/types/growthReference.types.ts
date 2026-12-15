export type GrowthStandard = 'intergrowth_21st' | 'hadlock';

export type GrowthBiometricMetric = 'crl' | 'bpd' | 'hc' | 'ac' | 'fl' | 'efw';

export type BiometricUnit = 'mm' | 'g';

export type PercentileClassification =
  | 'below_p3'
  | 'p3_to_p10'
  | 'normal'
  | 'above_p90'
  | 'above_p97';

export interface BatchGrowthEvaluateRequest {
  ga_days: number;
  standard?: GrowthStandard;
  metrics: Partial<Record<GrowthBiometricMetric, number | null>>;
}

export interface BatchMetricEvaluateResult {
  available: boolean;
  unit: BiometricUnit | null;
  p3: number | null;
  p10: number | null;
  p50: number | null;
  p90: number | null;
  p97: number | null;
  z_score: number | null;
  percentile: number | null;
  classification: PercentileClassification | null;
}

export interface BatchGrowthEvaluateResponse {
  ga_days: number;
  standard: GrowthStandard;
  results: Partial<Record<GrowthBiometricMetric, BatchMetricEvaluateResult>>;
}
