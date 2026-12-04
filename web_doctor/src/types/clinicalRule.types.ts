/**
 * Strict TypeScript Interfaces cho Clinical Rule Engine (3-Level Red-Flag Evaluation)
 * Đồng bộ 100% với Pydantic v2 schemas tại `backend/app/schemas/clinical_rule.py`
 */

import type { GrowthStandard } from './trajectory.types';

export type RuleWarningLevel = 'green' | 'yellow' | 'red';

export interface ClinicalRuleEvaluateRequest {
  biometric_data_id: string;
  standard?: GrowthStandard;
  nt_mm?: number | null;
  afi_cm?: number | null;
  previous_efw_percentile?: number | null;
}

export interface ClinicalRuleEvaluateResponse {
  id: string;
  pregnancy_profile_id: string;
  checkup_id: string;
  biometric_data_id: string;
  model_version: string;
  rules_version: string;
  bpd_zscore: number | null;
  bpd_percentile: number | null;
  hc_zscore: number | null;
  hc_percentile: number | null;
  ac_zscore: number | null;
  ac_percentile: number | null;
  fl_zscore: number | null;
  fl_percentile: number | null;
  efw_zscore: number | null;
  efw_percentile: number | null;
  anomaly_probability: number;
  warning_level: RuleWarningLevel;
  explanation_doctor: string;
  explanation_patient: string;
  disclaimer_text: string;
  /** ISO-8601 timestamp */
  analyzed_at: string;
  flags: string[];
}
