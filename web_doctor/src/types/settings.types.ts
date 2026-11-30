import { GrowthStandard } from './trajectory.types';

export type LanguageCode = 'vi' | 'en';
export type TextSizeMode = 'small' | 'default' | 'large';
export type PollIntervalSeconds = 15 | 30 | 60;

export interface UserPreferences {
  language: LanguageCode;
  text_size: TextSizeMode;
  sidebar_collapsed: boolean;
  default_growth_standard: GrowthStandard;
  auto_open_delta_table: boolean;
  popup_alerts_enabled: boolean;
  notification_poll_seconds: PollIntervalSeconds;
}

export interface UserPreferenceBackendResponse extends UserPreferences {
  id: string;
  user_id: string;
  updated_at: string;
}

export type UserPreferenceUpdatePayload = Partial<UserPreferences>;

export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
}
