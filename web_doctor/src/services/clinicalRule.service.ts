import api from './api';
import type {
  ClinicalRuleEvaluateRequest,
  ClinicalRuleEvaluateResponse,
} from '../types/clinicalRule.types';

export async function fetchProfileRuleEvaluations(
  pregnancyProfileId: string
): Promise<ClinicalRuleEvaluateResponse[]> {
  const response = await api.get<ClinicalRuleEvaluateResponse[]>(
    `/clinical-rules/pregnancy-profile/${pregnancyProfileId}`
  );
  return response.data;
}

export async function evaluateBiometricRules(
  payload: ClinicalRuleEvaluateRequest
): Promise<ClinicalRuleEvaluateResponse> {
  const response = await api.post<ClinicalRuleEvaluateResponse>(
    '/clinical-rules/evaluate',
    payload
  );
  return response.data;
}
