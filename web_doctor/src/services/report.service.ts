import api from './api';
import {
  ReportExportRequest,
  ReportExportResponse,
  ReportHistoryListResponse,
} from '../types/report.types';
import { GrowthStandard } from '../types/trajectory.types';

export async function exportRecordPdf(
  recordId: string,
  payload: ReportExportRequest
): Promise<ReportExportResponse> {
  const response = await api.post<ReportExportResponse>(
    `/records/${recordId}/export-pdf`,
    payload
  );
  return response.data;
}

export async function downloadRecordPdfBlob(
  recordId: string,
  standard: GrowthStandard = 'intergrowth_21st',
  version = 'v1.0'
): Promise<Blob> {
  const response = await api.get<Blob>(`/records/${recordId}/export-pdf/download`, {
    params: { standard, version },
    responseType: 'blob',
  });
  return response.data;
}

export async function listRecordReports(
  recordId: string,
  expiresInSeconds = 1800
): Promise<ReportHistoryListResponse> {
  const response = await api.get<ReportHistoryListResponse>(
    `/records/${recordId}/reports`,
    {
      params: { expires_in_seconds: expiresInSeconds },
    }
  );
  return response.data;
}
