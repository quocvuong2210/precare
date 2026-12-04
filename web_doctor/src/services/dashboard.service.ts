import api from './api';
import {
  DashboardSummaryData,
  DashboardSummaryResponse,
} from '../types/dashboard.types';

export interface FetchDashboardSummaryParams {
  alerts_limit?: number;
  queue_limit?: number;
}

export async function fetchDashboardSummary(
  params: FetchDashboardSummaryParams = {}
): Promise<DashboardSummaryData> {
  const response = await api.get<DashboardSummaryResponse>(
    '/dashboard/summary',
    {
      params: {
        alerts_limit: params.alerts_limit ?? 8,
        queue_limit: params.queue_limit ?? 8,
      },
    }
  );
  return response.data.data;
}
