import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../supabaseClient';
import { UserSettings } from '../../types';
import {
  getDefaultUserSettings,
  loadUserSettings,
  saveUserSettingsPatch,
} from '../../utils/userSettingsService';
import SettingsSubPages, { SettingsSectionId } from './SettingsSubPages';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  initialSection?: SettingsSectionId;
  externalSettings?: UserSettings;
  onExternalUpdateSettings?: (patch: Partial<Omit<UserSettings, 'user_id'>>) => Promise<void>;
  onOpenFriends?: () => void;
  onOpenShareApp?: () => void;
  onOpenRules?: () => void;
  onOpenPrivacyPolicy?: () => void;
  onOpenSetupSql?: () => void;
  onOpenAdmin?: () => void;
  onDeleteAccountRequest?: () => void;
  onLogOut?: () => void;
}

export default function SettingsModal({
  open,
  onClose,
  initialSection = 'account',
  externalSettings,
  onExternalUpdateSettings,
  onOpenFriends,
  onOpenShareApp,
  onOpenRules,
  onOpenPrivacyPolicy,
  onOpenSetupSql,
  onOpenAdmin,
  onDeleteAccountRequest,
  onLogOut,
}: SettingsModalProps) {
  const { session, profile } = useAuth();
  const { themeMode } = useTheme();
  const userId = session?.user?.id || profile?.id || '';

  const [section, setSection] = useState<SettingsSectionId>(initialSection);
  const [localSettings, setLocalSettings] = useState<UserSettings>(() =>
    getDefaultUserSettings(userId, themeMode)
  );
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
    }
  }, [open, initialSection]);

  useEffect(() => {
    if (!open || !userId || externalSettings) return;
    let cancelled = false;
    loadUserSettings(supabase, userId, themeMode).then(({ settings }) => {
      if (!cancelled) {
        setLocalSettings(settings);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, userId, externalSettings, themeMode]);

  if (!open) return null;

  const activeSettings = externalSettings || localSettings;

  const handleUpdate = async (patch: Partial<Omit<UserSettings, 'user_id'>>) => {
    if (onExternalUpdateSettings) {
      await onExternalUpdateSettings(patch);
      return;
    }
    setSyncing(true);
    const { settings: next } = await saveUserSettingsPatch(supabase, activeSettings, patch);
    setLocalSettings(next);
    setSyncing(false);
  };

  return (
    <SettingsSubPages
      section={section}
      settings={activeSettings}
      syncing={syncing}
      onUpdateSettings={handleUpdate}
      onNavigateSection={setSection}
      onBack={onClose}
      onOpenFriends={onOpenFriends}
      onOpenShareApp={onOpenShareApp}
      onOpenRules={onOpenRules}
      onOpenPrivacyPolicy={onOpenPrivacyPolicy}
      onOpenSetupSql={onOpenSetupSql}
      onOpenAdmin={onOpenAdmin}
      onDeleteAccountRequest={onDeleteAccountRequest}
      onLogOut={onLogOut}
    />
  );
}
