import React, { useState } from 'react';
import {
  Bell,
  Check,
  Globe,
  Keyboard,
  Monitor,
  Moon,
  Music,
  Palette,
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { KeyboardSize, KeyboardTheme, useSettings } from '../../context/SettingsContext';
import { useTheme } from '../../context/ThemeContext';
import { getChatThemeById, getChatWallpaperById } from '../../utils/chatThemes';
import { CALL_TONE_OPTIONS, CHAT_TONE_OPTIONS } from '../../utils/messageSounds';
import ChatAppearanceModal from './ChatAppearanceModal';
import TonePickerModal, { ToneTab } from './TonePickerModal';

interface ChatSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export default function ChatSettingsModal({ open, onClose }: ChatSettingsModalProps) {
  const { themeMode, setThemeMode } = useTheme();
  const {
    lowDataMode,
    setLowDataMode,
    notificationsEnabled,
    setNotificationsEnabled,
    messageSoundsEnabled,
    setMessageSoundsEnabled,
    keyboardTheme,
    setKeyboardTheme,
    keyboardSize,
    setKeyboardSize,
    keyboardSoundEnabled,
    setKeyboardSoundEnabled,
    keyboardVibrateEnabled,
    setKeyboardVibrateEnabled,
    keyboardAutoCap,
    setKeyboardAutoCap,
    keyboardAutoCorrect,
    setKeyboardAutoCorrect,
    chatTheme,
    chatWallpaper,
    chatTone,
    voiceCallTone,
    videoCallTone,
    privacyOnlineVisible,
    setPrivacyOnlineVisible,
    language,
    setLanguage,
    networkSpeedMbps,
    measureSpeed,
  } = useSettings();

  const [showAppearanceModal, setShowAppearanceModal] = useState(false);
  const [showToneModal, setShowToneModal] = useState(false);
  const [toneModalTab, setToneModalTab] = useState<ToneTab>('chat');
  const [testingSpeed, setTestingSpeed] = useState(false);

  if (!open) return null;

  const retestSpeed = async () => {
    setTestingSpeed(true);
    await measureSpeed();
    setTestingSpeed(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90vh] bg-[#12121A] text-white border border-white/15 rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between shrink-0 bg-[#141420]">
          <div>
            <h2 className="font-extrabold text-base">Chat &amp; App Settings</h2>
            <p className="text-[11px] text-zinc-400">
              Themes, wallpapers, tones, privacy, language &amp; keyboard
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/[0.07] hover:bg-white/15 flex items-center justify-center text-zinc-300"
            aria-label="Close settings"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Settings Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-white/10 text-sm">
          {/* 1 & 2. Chat Theme & Chat Wallpapers */}
          <button
            type="button"
            onClick={() => setShowAppearanceModal(true)}
            className="w-full p-4 flex items-center justify-between hover:bg-white/[0.04] text-left transition"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Palette size={18} className="text-[#7C3AED] shrink-0" />
              <div className="min-w-0">
                <p className="font-bold">Chat Theme &amp; Wallpapers</p>
                <p className="text-[11px] text-zinc-400 truncate">
                  {getChatThemeById(chatTheme).name} ·{' '}
                  {chatWallpaper === 'custom'
                    ? 'Custom Photo'
                    : getChatWallpaperById(chatWallpaper).name}
                </p>
              </div>
            </div>
            <span className="text-xs font-bold text-[#00E5FF] shrink-0">Customize →</span>
          </button>

          {/* 3. Tones (Message, Voice Call, Video Call + Sounds) */}
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <Music size={18} className="text-[#00E5FF]" />
                <div>
                  <p className="font-bold">Tones &amp; Message Sounds</p>
                  <p className="text-[11px] text-zinc-400">
                    Chat, voice call &amp; video call ringtones
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setToneModalTab('chat');
                  setShowToneModal(true);
                }}
                className="text-xs font-bold text-[#00E5FF] shrink-0"
              >
                Choose →
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5 pl-7">
              <button
                type="button"
                onClick={() => {
                  setToneModalTab('chat');
                  setShowToneModal(true);
                }}
                className="p-2.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-left"
              >
                <p className="text-[10px] text-zinc-400 font-bold uppercase">Chat</p>
                <p className="text-[11px] font-bold truncate text-white">
                  {CHAT_TONE_OPTIONS.find((t) => t.id === chatTone)?.name || 'LetChat Ding'}
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setToneModalTab('voice');
                  setShowToneModal(true);
                }}
                className="p-2.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-left"
              >
                <p className="text-[10px] text-zinc-400 font-bold uppercase">Voice Call</p>
                <p className="text-[11px] font-bold truncate text-white">
                  {CALL_TONE_OPTIONS.find((t) => t.id === voiceCallTone)?.name || 'Kalimba Breeze'}
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setToneModalTab('video');
                  setShowToneModal(true);
                }}
                className="p-2.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-left"
              >
                <p className="text-[10px] text-zinc-400 font-bold uppercase">Video Call</p>
                <p className="text-[11px] font-bold truncate text-white">
                  {CALL_TONE_OPTIONS.find((t) => t.id === videoCallTone)?.name || 'Horizon Uplift'}
                </p>
              </button>
            </div>
            <div className="flex items-center justify-between pl-7 pt-1">
              <span className="text-xs font-semibold text-zinc-300 flex items-center gap-2">
                {messageSoundsEnabled ? (
                  <Volume2 size={14} className="text-[#00E5FF]" />
                ) : (
                  <VolumeX size={14} className="text-zinc-500" />
                )}
                Message alert sounds
              </span>
              <button
                type="button"
                onClick={() => setMessageSoundsEnabled(!messageSoundsEnabled)}
                className={`w-11 h-6 rounded-full transition p-0.5 shrink-0 ${
                  messageSoundsEnabled ? 'bg-[#7C3AED]' : 'bg-zinc-700'
                }`}
                aria-label="Toggle Message Sounds"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    messageSoundsEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* 4. Appearance (Glassy Dark / Light Glassy / Dark / Light / System) */}
          <div className="p-4 space-y-2.5">
            <div className="flex items-center gap-3">
              {themeMode === 'glassy_light' ? (
                <Sparkles size={18} className="text-sky-400" />
              ) : themeMode === 'glassy_dark' ? (
                <Sparkles size={18} className="text-[#00E5FF]" />
              ) : themeMode === 'light' ? (
                <Sun size={18} className="text-amber-400" />
              ) : themeMode === 'system' ? (
                <Monitor size={18} className="text-[#00E5FF]" />
              ) : (
                <Moon size={18} className="text-[#7C3AED]" />
              )}
              <div>
                <p className="font-bold">Appearance</p>
                <p className="text-[11px] text-zinc-400">
                  Switch between Glassy Dark, Light Glassy, Dark, Light, or System
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pl-7">
              {(
                [
                  { id: 'glassy_dark', label: 'Glassy Dark', Icon: Sparkles },
                  { id: 'glassy_light', label: 'Light Glassy', Icon: Sun },
                  { id: 'dark', label: 'Dark Mode', Icon: Moon },
                  { id: 'light', label: 'Light Mode', Icon: Sun },
                  { id: 'system', label: 'System', Icon: Monitor },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = themeMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setThemeMode(id)}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                      active
                        ? 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] border-transparent text-white shadow-md shadow-[#7C3AED]/25'
                        : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    <Icon size={13} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Privacy & Low Data Mode */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Shield size={18} className="text-[#00E5FF]" />
                <div>
                  <p className="font-bold">Privacy</p>
                  <p className="text-[11px] text-zinc-400">Show Online Status &amp; Last Seen</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPrivacyOnlineVisible(!privacyOnlineVisible)}
                className={`w-12 h-7 rounded-full transition p-1 shrink-0 ${
                  privacyOnlineVisible ? 'bg-[#7C3AED]' : 'bg-zinc-700'
                }`}
                aria-label="Toggle Online Status Privacy"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    privacyOnlineVisible ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pl-7">
              <div className="flex items-center gap-2 min-w-0">
                <Wifi size={15} className="text-[#00E5FF] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold">Low Data Mode</p>
                  <p className="text-[10.5px] text-zinc-400 truncate">
                    Extra fast uploads on slow data (0.6 Mbps)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLowDataMode(!lowDataMode)}
                className={`w-11 h-6 rounded-full transition p-0.5 shrink-0 ${
                  lowDataMode ? 'bg-[#7C3AED]' : 'bg-zinc-700'
                }`}
                aria-label="Toggle Low Data Mode"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    lowDataMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between text-xs pl-7 text-zinc-400">
              <span className="tabular-nums">
                Network Speed:{' '}
                <strong className="text-white">
                  {networkSpeedMbps !== null ? `${networkSpeedMbps} Mbps` : 'Measuring...'}
                </strong>
              </span>
              <button
                type="button"
                onClick={retestSpeed}
                className="flex items-center gap-1 text-[#00E5FF] font-bold"
              >
                <RefreshCw size={12} className={testingSpeed ? 'animate-spin' : ''} /> Test Speed
              </button>
            </div>
          </div>

          {/* 6. Notification */}
          <div className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Bell size={18} className="text-zinc-300" />
              <div>
                <p className="font-bold">Notification</p>
                <p className="text-[11px] text-zinc-400">Incoming calls &amp; new messages</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !notificationsEnabled;
                setNotificationsEnabled(next);
                if (
                  next &&
                  typeof window !== 'undefined' &&
                  'Notification' in window &&
                  Notification.permission === 'default'
                ) {
                  Notification.requestPermission().catch(() => {});
                }
              }}
              className={`w-12 h-7 rounded-full transition p-1 shrink-0 ${
                notificationsEnabled ? 'bg-[#7C3AED]' : 'bg-zinc-700'
              }`}
              aria-label="Toggle Notifications"
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  notificationsEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* 7. Language */}
          <div className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Globe size={18} className="text-zinc-300" />
              <p className="font-bold">Language</p>
            </div>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="px-3 min-h-[36px] rounded-xl border border-white/10 bg-[#0A0A0A] text-white text-xs font-bold outline-none"
            >
              <option value="English">English</option>
              <option value="Twi">Twi</option>
              <option value="French">French</option>
              <option value="Pidgin">Pidgin</option>
            </select>
          </div>

          {/* 8. In-App Keyboard */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <Keyboard size={18} className="text-[#7C3AED]" />
                <div>
                  <p className="font-bold">In-App Keyboard</p>
                  <p className="text-[11px] text-zinc-400">
                    Theme, size, dictionary auto-correct &amp; feedback
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold text-[#00E5FF] capitalize">{keyboardTheme}</span>
            </div>

            <div className="grid grid-cols-4 gap-1.5 pl-7">
              {(
                [
                  { id: 'dark', label: 'WhatsApp Dark', swatch: 'from-[#1F2C34] to-[#121B22] text-white' },
                  { id: 'light', label: 'WhatsApp Light', swatch: 'from-slate-100 to-white text-slate-900' },
                  { id: 'aurora', label: 'Aurora', swatch: 'from-[#1A0033] via-[#7C3AED] to-[#00E5FF] text-white' },
                  { id: 'ghana', label: 'Ghana', swatch: 'from-[#CE1126] via-[#FCD116] to-[#006B3F] text-black' },
                ] as { id: KeyboardTheme; label: string; swatch: string }[]
              ).map((opt) => {
                const active = keyboardTheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setKeyboardTheme(opt.id)}
                    className={`min-h-[34px] px-2 rounded-xl text-[11px] font-bold bg-gradient-to-br ${opt.swatch} transition ${
                      active
                        ? 'ring-2 ring-[#00E5FF] ring-offset-1 ring-offset-[#12121A] scale-[1.02]'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pl-7">
              <span className="text-xs font-semibold text-zinc-300">Keyboard size</span>
              <div className="grid grid-cols-2 gap-1.5 w-36">
                {(['compact', 'mini'] as KeyboardSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setKeyboardSize(sz)}
                    className={`min-h-[30px] rounded-xl text-xs font-bold border ${
                      keyboardSize === sz
                        ? 'bg-[#7C3AED] border-[#00E5FF]/50 text-white'
                        : 'bg-white/[0.04] border-white/10 text-zinc-300'
                    }`}
                  >
                    {sz === 'compact' ? 'Standard' : 'Mini'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pl-7">
              <button
                type="button"
                onClick={() => setKeyboardSoundEnabled(!keyboardSoundEnabled)}
                className="min-h-[34px] px-2.5 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between text-xs font-semibold"
              >
                <span>Key Sound</span>
                <span className={keyboardSoundEnabled ? 'text-[#00E5FF] font-bold' : 'text-zinc-500'}>
                  {keyboardSoundEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setKeyboardVibrateEnabled(!keyboardVibrateEnabled)}
                className="min-h-[34px] px-2.5 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between text-xs font-semibold"
              >
                <span>Vibration</span>
                <span className={keyboardVibrateEnabled ? 'text-[#00E5FF] font-bold' : 'text-zinc-500'}>
                  {keyboardVibrateEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setKeyboardAutoCap(!keyboardAutoCap)}
                className="min-h-[34px] px-2.5 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between text-xs font-semibold"
              >
                <span>Auto-Caps</span>
                <span className={keyboardAutoCap ? 'text-[#00E5FF] font-bold' : 'text-zinc-500'}>
                  {keyboardAutoCap ? 'ON' : 'OFF'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setKeyboardAutoCorrect(!keyboardAutoCorrect)}
                className="min-h-[34px] px-2.5 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between text-xs font-semibold"
              >
                <span>Auto-Correct</span>
                <span className={keyboardAutoCorrect ? 'text-[#00E5FF] font-bold' : 'text-zinc-500'}>
                  {keyboardAutoCorrect ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#141420] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[42px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-sm flex items-center justify-center gap-1.5"
          >
            <Check size={16} /> Done
          </button>
        </div>
      </div>

      <ChatAppearanceModal
        open={showAppearanceModal}
        onClose={() => setShowAppearanceModal(false)}
      />
      <TonePickerModal
        open={showToneModal}
        initialTab={toneModalTab}
        onClose={() => setShowToneModal(false)}
      />
    </div>
  );
}
