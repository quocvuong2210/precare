import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  TRANSLATIONS,
  TranslationKey,
} from '../i18n/translations';
import {
  fetchUserPreferences,
  updateUserPreferences,
} from '../services/preferences.service';
import {
  TextSizeMode,
  UserPreferences,
  UserPreferenceUpdatePayload,
} from '../types/settings.types';

const STORAGE_KEY = 'precare_doctor_settings';

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  language: 'vi',
  text_size: 'default',
  sidebar_collapsed: false,
  default_growth_standard: 'intergrowth_21st',
  auto_open_delta_table: true,
  popup_alerts_enabled: true,
  notification_poll_seconds: 15,
};

const TEXT_SIZE_PX: Record<TextSizeMode, string> = {
  small: '14px',
  default: '16px',
  large: '18px',
};

function readLocalPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_USER_PREFERENCES;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_USER_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      language: parsed.language === 'en' ? 'en' : 'vi',
      text_size:
        parsed.text_size === 'small' ||
        parsed.text_size === 'large' ||
        parsed.text_size === 'default'
          ? parsed.text_size
          : 'default',
      sidebar_collapsed: Boolean(parsed.sidebar_collapsed),
      default_growth_standard:
        parsed.default_growth_standard === 'hadlock'
          ? 'hadlock'
          : 'intergrowth_21st',
      auto_open_delta_table:
        typeof parsed.auto_open_delta_table === 'boolean'
          ? parsed.auto_open_delta_table
          : true,
      popup_alerts_enabled:
        typeof parsed.popup_alerts_enabled === 'boolean'
          ? parsed.popup_alerts_enabled
          : true,
      notification_poll_seconds:
        parsed.notification_poll_seconds === 30 ||
        parsed.notification_poll_seconds === 60
          ? parsed.notification_poll_seconds
          : 15,
    };
  } catch {
    return DEFAULT_USER_PREFERENCES;
  }
}

interface SettingsContextValue {
  preferences: UserPreferences;
  isSyncing: boolean;
  updatePreferences: (patch: UserPreferenceUpdatePayload) => Promise<void>;
  resetPreferences: () => Promise<void>;
  syncFromServer: () => Promise<void>;
  t: (key: TranslationKey) => string;
}

const SettingsContext = createContext<SettingsContextValue | undefined>(undefined);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [preferences, setPreferences] = useState<UserPreferences>(readLocalPreferences);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Apply root font-size & html lang attribute immediately
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.fontSize = TEXT_SIZE_PX[preferences.text_size];
      document.documentElement.lang = preferences.language;
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [preferences]);

  const syncFromServer = useCallback(async () => {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('precare_token')
        : null;
    if (!token || token.startsWith('mock')) return;

    setIsSyncing(true);
    try {
      const serverPrefs = await fetchUserPreferences();
      setPreferences({
        language: serverPrefs.language,
        text_size: serverPrefs.text_size,
        sidebar_collapsed: serverPrefs.sidebar_collapsed,
        default_growth_standard: serverPrefs.default_growth_standard,
        auto_open_delta_table: serverPrefs.auto_open_delta_table,
        popup_alerts_enabled: serverPrefs.popup_alerts_enabled,
        notification_poll_seconds:
          serverPrefs.notification_poll_seconds === 30 ||
          serverPrefs.notification_poll_seconds === 60
            ? serverPrefs.notification_poll_seconds
            : 15,
      });
    } catch {
      // Fallback gracefully to localStorage preferences
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    void syncFromServer();
  }, [syncFromServer]);

  const updatePreferences = useCallback(
    async (patch: UserPreferenceUpdatePayload) => {
      setPreferences((prev) => ({ ...prev, ...patch }));
      const token =
        typeof window !== 'undefined'
          ? localStorage.getItem('precare_token')
          : null;
      if (!token || token.startsWith('mock')) return;

      try {
        await updateUserPreferences(patch);
      } catch {
        // Local state already updated; keep UI responsive
      }
    },
    []
  );

  const resetPreferences = useCallback(async () => {
    await updatePreferences(DEFAULT_USER_PREFERENCES);
  }, [updatePreferences]);

  const t = useCallback(
    (key: TranslationKey): string => {
      return TRANSLATIONS[preferences.language][key] ?? key;
    },
    [preferences.language]
  );

  const value = useMemo<SettingsContextValue>(
    () => ({
      preferences,
      isSyncing,
      updatePreferences,
      resetPreferences,
      syncFromServer,
      t,
    }),
    [
      preferences,
      isSyncing,
      updatePreferences,
      resetPreferences,
      syncFromServer,
      t,
    ]
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
};

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return ctx;
}
