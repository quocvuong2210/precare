/**
 * Strict TypeScript Interfaces cho Doctor Dashboard Summary
 * Đồng bộ 100% với Pydantic v2 schemas tại `backend/app/schemas/dashboard.py`
 */

export type AlertSeverity = 'red' | 'yellow';
export type AlertSource = 'analysis' | 'trajectory' | 'vitals';

export interface DashboardKpiSummary {
  active_pregnancies_count: number;
  total_pregnancies_count: number;
  red_alerts_count: number;
  yellow_alerts_count: number;
  total_alerts_count: number;
  pending_ocr_count: number;
  verified_ocr_count: number;
}

export interface DashboardAbnormalAlertItem {
  pregnancy_profile_id: string;
  patient_name: string;
  ga_days: number;
  gestational_age_formatted: string;
  severity: AlertSeverity;
  source: AlertSource;
  detail: string;
  detail_en: string;
  alert_date: string | null;
}

export interface DashboardPendingOcrItem {
  id: string;
  pregnancy_profile_id: string;
  checkup_id: string | null;
  patient_name: string;
  gestational_age_formatted: string | null;
  document_type: string;
  file_name: string | null;
  file_type: string;
  file_size_bytes: number | null;
  status: string;
  extraction_method: string | null;
  ocr_confidence: number | null;
  uploaded_by_name: string | null;
  /** ISO-8601 timestamp */
  created_at: string;
}

export interface DashboardSummaryData {
  kpis: DashboardKpiSummary;
  abnormal_alerts: DashboardAbnormalAlertItem[];
  pending_ocr_queue: DashboardPendingOcrItem[];
}

export interface DashboardSummaryResponse {
  success: boolean;
  data: DashboardSummaryData;
}
