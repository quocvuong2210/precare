import api from './api';
import {
  ChangePasswordPayload,
  UserPreferenceBackendResponse,
  UserPreferenceUpdatePayload,
} from '../types/settings.types';

export async function fetchUserPreferences(): Promise<UserPreferenceBackendResponse> {
  const response = await api.get<UserPreferenceBackendResponse>('/preferences');
  return response.data;
}

export async function updateUserPreferences(
  payload: UserPreferenceUpdatePayload
): Promise<UserPreferenceBackendResponse> {
  const response = await api.put<UserPreferenceBackendResponse>(
    '/preferences',
    payload
  );
  return response.data;
}

export async function changeDoctorPassword(
  payload: ChangePasswordPayload
): Promise<{ success: boolean; message: string }> {
  const response = await api.post<{ success: boolean; message: string }>(
    '/auth/change-password',
    payload
  );
  return response.data;
}
