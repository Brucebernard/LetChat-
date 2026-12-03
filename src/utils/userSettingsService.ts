import { SupabaseClient } from '@supabase/supabase-js';
import { AppThemeMode, UserSettings } from '../types';

const SETTINGS_CACHE_PREFIX = 'letchat_user_settings_v1_';

export function getDefaultUserSettings(
  userId: string,
  currentTheme: AppThemeMode = 'glassy_dark'
): UserSettings {
  return {
    user_id: userId,
    theme: currentTheme,
    privacy: {
      lastSeen: 'friends',
      profilePhoto: 'everyone',
      aboutVisibility: 'everyone',
      readReceipts: true,
      onlineStatus: true,
      disappearTimer: 'off',
      appLockEnabled: false,
    },
    notifications: {
      messageAlerts: true,
      groupAlerts: true,
      callRingtone: true,
      chronicleAlerts: true,
      inAppSounds: true,
      vibrate: true,
      messagePreview: true,
      reactionAlerts: true,
    },
    chats_backup: {
      enterToSend: true,
      mediaVisibility: true,
      autoBackupFrequency: 'weekly',
      includeVideosInBackup: false,
      lastBackupAt: null,
      fontSize: 'medium',
      chatWallpaper: 'liquid_emerald',
    },
    storage: {
      autoDownloadWifi: true,
      autoDownloadMobile: false,
      autoDownloadVideos: true,
      highQualityUploads: true,
      lowDataCalls: false,
      cacheClearedAt: null,
    },
    language: 'English',
    accessibility: {
      highContrastGlass: false,
      reducedMotion: false,
      largeText: false,
      captionsEnabled: true,
      keyboardShortcuts: true,
    },
    extra: {
      subscriptionTier: 'flow_free',
      linkedDevices: [
        {
          id: 'current-browser',
          name:
            typeof navigator !== 'undefined' && /mobile|android|iphone/i.test(navigator.userAgent)
              ? 'This Mobile Browser'
              : 'This Web Session',
          platform: 'LetChat FLOW Web',
          lastActiveAt: new Date().toISOString(),
          isCurrent: true,
        },
      ],
      customLists: [
        {
          id: 'list-favorites',
          name: 'Favorites',
          description: 'Closest friends & VIP contacts',
          memberCount: 0,
        },
        {
          id: 'list-work',
          name: 'Work & Team',
          description: 'Collaborators and project groups',
          memberCount: 0,
        },
      ],
      broadcasts: [],
      events: [],
      parentalControls: {
        age18Lock: true,
        filterSensitiveChronicles: false,
        blockUnknownDms: false,
        dailyLimitMinutes: 0,
      },
      autoCheckUpdates: true,
      lastUpdateCheckAt: null,
    },
  };
}

function mergeWithDefaults(
  userId: string,
  raw?: Partial<UserSettings> | null,
  fallbackTheme: AppThemeMode = 'glassy_dark'
): UserSettings {
  const base = getDefaultUserSettings(userId, fallbackTheme);
  if (!raw) return base;

  const validThemes: AppThemeMode[] = ['dark', 'light', 'glassy_dark', 'glassy_light', 'system'];
  const theme =
    raw.theme && validThemes.includes(raw.theme) ? raw.theme : base.theme;

  return {
    user_id: userId,
    theme,
    privacy: { ...base.privacy, ...(raw.privacy || {}) },
    notifications: { ...base.notifications, ...(raw.notifications || {}) },
    chats_backup: { ...base.chats_backup, ...(raw.chats_backup || {}) },
    storage: { ...base.storage, ...(raw.storage || {}) },
    language: typeof raw.language === 'string' && raw.language.trim() ? raw.language : base.language,
    accessibility: { ...base.accessibility, ...(raw.accessibility || {}) },
    extra: {
      ...base.extra,
      ...(raw.extra || {}),
      parentalControls: {
        ...base.extra.parentalControls,
        ...(raw.extra?.parentalControls || {}),
      },
      linkedDevices: Array.isArray(raw.extra?.linkedDevices) && raw.extra.linkedDevices.length > 0
        ? raw.extra.linkedDevices
        : base.extra.linkedDevices,
      customLists: Array.isArray(raw.extra?.customLists)
        ? raw.extra.customLists
        : base.extra.customLists,
      broadcasts: Array.isArray(raw.extra?.broadcasts) ? raw.extra.broadcasts : base.extra.broadcasts,
      events: Array.isArray(raw.extra?.events) ? raw.extra.events : base.extra.events,
    },
    updated_at: raw.updated_at,
  };
}

export function getCachedUserSettings(
  userId: string,
  fallbackTheme: AppThemeMode = 'glassy_dark'
): UserSettings {
  try {
    const raw = localStorage.getItem(`${SETTINGS_CACHE_PREFIX}${userId}`);
    if (raw) {
      return mergeWithDefaults(userId, JSON.parse(raw) as Partial<UserSettings>, fallbackTheme);
    }
  } catch {
    // ignore storage errors cleanly
  }
  return getDefaultUserSettings(userId, fallbackTheme);
}

function setCachedUserSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(`${SETTINGS_CACHE_PREFIX}${settings.user_id}`, JSON.stringify(settings));
  } catch {
    // ignore storage errors cleanly
  }
}

export async function loadUserSettings(
  supabase: SupabaseClient,
  userId: string,
  fallbackTheme: AppThemeMode = 'glassy_dark'
): Promise<{ settings: UserSettings; tableMissing: boolean }> {
  const local = getCachedUserSettings(userId, fallbackTheme);

  try {
    const { data, error } = await supabase
      .from('user_settings')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      const missing =
        error.code === '42P01' ||
        error.message?.includes('does not exist') ||
        error.message?.includes('schema cache');
      return { settings: local, tableMissing: Boolean(missing) };
    }

    if (data) {
      const merged = mergeWithDefaults(userId, data as Partial<UserSettings>, fallbackTheme);
      setCachedUserSettings(merged);
      return { settings: merged, tableMissing: false };
    }

    // Seed initial row in Supabase user_settings cleanly
    const seedPayload: UserSettings = {
      ...local,
      user_id: userId,
      updated_at: new Date().toISOString(),
    };
    const { data: inserted, error: upsertErr } = await supabase
      .from('user_settings')
      .upsert(seedPayload, { onConflict: 'user_id' })
      .select('*')
      .maybeSingle();

    if (!upsertErr && inserted) {
      const merged = mergeWithDefaults(userId, inserted as Partial<UserSettings>, fallbackTheme);
      setCachedUserSettings(merged);
      return { settings: merged, tableMissing: false };
    }
    setCachedUserSettings(seedPayload);
    return { settings: seedPayload, tableMissing: false };
  } catch {
    return { settings: local, tableMissing: false };
  }
}

export async function saveUserSettingsPatch(
  supabase: SupabaseClient,
  current: UserSettings,
  patch: Partial<Omit<UserSettings, 'user_id'>>
): Promise<{ settings: UserSettings; savedToDb: boolean; error: string | null }> {
  const next: UserSettings = mergeWithDefaults(
    current.user_id,
    {
      ...current,
      ...patch,
      privacy: patch.privacy ? { ...current.privacy, ...patch.privacy } : current.privacy,
      notifications: patch.notifications
        ? { ...current.notifications, ...patch.notifications }
        : current.notifications,
      chats_backup: patch.chats_backup
        ? { ...current.chats_backup, ...patch.chats_backup }
        : current.chats_backup,
      storage: patch.storage ? { ...current.storage, ...patch.storage } : current.storage,
      accessibility: patch.accessibility
        ? { ...current.accessibility, ...patch.accessibility }
        : current.accessibility,
      extra: patch.extra ? { ...current.extra, ...patch.extra } : current.extra,
      updated_at: new Date().toISOString(),
    },
    current.theme
  );

  setCachedUserSettings(next);

  try {
    const { error } = await supabase
      .from('user_settings')
      .upsert(next, { onConflict: 'user_id' });

    if (error) {
      return {
        settings: next,
        savedToDb: false,
        error: error.message || 'Unable to sync settings to Supabase.',
      };
    }
    return { settings: next, savedToDb: true, error: null };
  } catch (err) {
    return {
      settings: next,
      savedToDb: false,
      error: err instanceof Error ? err.message : 'Network error syncing settings.',
    };
  }
}
