import api from './api';
import type {
  BatchGrowthEvaluateRequest,
  BatchGrowthEvaluateResponse,
} from '../types/growthReference.types';

export async function evaluateGrowthBatch(
  payload: BatchGrowthEvaluateRequest,
  signal?: AbortSignal,
): Promise<BatchGrowthEvaluateResponse> {
  const response = await api.post<BatchGrowthEvaluateResponse>(
    '/growth-references/evaluate-batch',
    payload,
    { signal },
  );
  return response.data;
}
