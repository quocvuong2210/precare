import { GrowthStandard } from './trajectory.types';

export type ReportType = 'doctor' | 'patient';

export interface ReportExportRequest {
  standard: GrowthStandard;
  version?: string;
  expires_in_seconds?: number;
  report_type?: ReportType;
}

export interface ReportExportResponse {
  report_id: string;
  pregnancy_profile_id: string;
  patient_id: string;
  storage_key: string;
  download_url: string;
  expires_in_seconds: number;
  file_size_bytes: number;
  generated_at: string;
  standard: GrowthStandard;
  lms_version: string;
  report_type?: ReportType;
}

export interface ReportHistoryItem {
  report_id: string;
  storage_key: string;
  download_url: string;
  file_size_bytes: number;
  created_at: string;
}

export interface ReportHistoryListResponse {
  pregnancy_profile_id: string;
  items: ReportHistoryItem[];
  total: number;
}
