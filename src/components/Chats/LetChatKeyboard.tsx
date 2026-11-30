import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowBigUp,
  ArrowBigUpDash,
  Camera,
  ChevronDown,
  Delete,
  Film,
  LayoutGrid,
  Languages,
  MapPin,
  Mic,
  Send,
  Settings,
  Smile,
  Sticker,
  Volume2,
  X,
} from 'lucide-react';
import { KeyboardSize, KeyboardTheme, useSettings } from '../../context/SettingsContext';
import { useTheme } from '../../context/ThemeContext';
import { playKeypressSound } from '../../utils/messageSounds';
import {
  AUTOCORRECT_MAP,
  getDictionarySuggestions,
  learnDictionaryWord,
  learnWordsFromMessage,
} from '../../utils/keyboardDictionary';

type KeyboardMode = 'abc' | '123' | 'emoji' | 'gif' | 'settings';
type ShiftMode = 'off' | 'once' | 'caps';
type EmojiCategoryId = 'smileys' | 'love' | 'fire' | 'ghana' | 'party';

const TWI_CHARS = ['ɛ', 'ɔ', 'Ɛ', 'Ɔ'];
const TWI_PHRASES = [
  'Akwaaba',
  'Ɛte sɛn?',
  'Me ho yɛ',
  'Medaase',
  'Mepa wo kyɛw',
  'Nante yie',
];

const LETTER_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const SYMBOL_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['@', '#', '$', '&', '_', '-', '+', '(', ')', '/'],
  ['*', '"', "'", ':', ';', '!', '?', ',', '%'],
];

const KEY_LONG_PRESS_VARIANTS: Record<string, string[]> = {
  q: ['1', 'q'],
  w: ['2', 'w'],
  e: ['ɛ', '3', 'è', 'é', 'ê', 'ë', 'e'],
  r: ['4', 'r'],
  t: ['5', 't'],
  y: ['6', 'ÿ', 'y'],
  u: ['7', 'ù', 'ú', 'û', 'ü', 'u'],
  i: ['8', 'ì', 'í', 'î', 'ï', 'i'],
  o: ['ɔ', '9', 'ò', 'ó', 'ô', 'ö', 'ø', 'o'],
  p: ['0', 'p'],
  a: ['à', 'á', 'â', 'ä', 'ã', 'å', '@', 'a'],
  s: ['ß', 'ś', 'š', '$', 's'],
  c: ['ç', 'ć', 'č', 'c'],
  n: ['ñ', 'ń', 'n'],
  z: ['ž', 'ź', 'ż', 'z'],
  '.': ['?', '!', ',', "'", '"', ':', ';', '.'],
};

const EMOJI_CATEGORIES: { id: EmojiCategoryId; icon: string; label: string; items: string[] }[] = [
  {
    id: 'smileys',
    icon: '😊',
    label: 'Smileys',
    items: [
      '😀', '😃', '😄', '😁', '😆', '🥹', '😅', '😂',
      '🤣', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍',
      '🥰', '😘', '😜', '🤪', '😎', '🤩', '🥳', '🤔',
      '🤗', '🤭', '😴', '😭', '😤', '🤯', '🙌', '👏',
    ],
  },
  {
    id: 'love',
    icon: '❤️',
    label: 'Love',
    items: [
      '❤️', '🩷', '🧡', '💛', '💚', '💙', '💜', '🖤',
      '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗',
      '💖', '💘', '💝', '💟', '💌', '💋', '🫂', '🌹',
      '🌷', '💐', '🫶', '🤝', '🙏', '✨', '🌟', '💫',
    ],
  },
  {
    id: 'fire',
    icon: '🔥',
    label: 'Hype',
    items: [
      '🔥', '⚡', '💥', '💯', '🚀', '💎', '👑', '🏆',
      '🥇', '⚽', '🎯', '💪', '👍', '👎', '👌', '✌️',
      '🤞', '🤟', '🤘', '🤙', '👀', '🗣️', '📣', '🚨',
      '💸', '📈', '🎧', '🎤', '🎬', '📸', '🎮', '🛸',
    ],
  },
  {
    id: 'ghana',
    icon: '🇬🇭',
    label: 'Ghana',
    items: [
      '🇬🇭', '⭐', '🖤', '💛', '❤️', '💚', '🥁', '💃',
      '🕺', '🎶', '🎷', '🎺', '🌴', '☀️', '🌊', '🍲',
      '🍛', '🍗', '🥥', '🍍', '🥭', '🍌', '👑', '🦁',
      '🙏', '🤝', '🗣️', '⚽', '🏟️', '🌍', '🕊️', '✨',
    ],
  },
  {
    id: 'party',
    icon: '🎉',
    label: 'Party',
    items: [
      '🎉', '🎊', '🎈', '🎂', '🍰', '🧁', '🥂', '🍾',
      '🍻', '🍹', '🎁', '🎀', '🎆', '🎇', '🧨', '🪩',
      '🪄', '🪅', '🎭', '🎨', '🎤', '🎵', '💃', '🕺',
      '🥳', '🤩', '😎', '🌟', '💫', '🙌', '👏', '❤️‍🔥',
    ],
  },
];

export function applyAutoCorrectAtCursor(
  value: string,
  cursorPos: number
): { nextValue: string; nextCursor: number } {
  const before = value.slice(0, cursorPos);
  const after = value.slice(cursorPos);
  const match = before.match(/([A-Za-z']+)$/);
  if (!match) return { nextValue: value, nextCursor: cursorPos };

  const word = match[1];
  const replacement = AUTOCORRECT_MAP[word.toLowerCase()];
  if (!replacement) return { nextValue: value, nextCursor: cursorPos };

  const adjusted =
    word[0] === word[0].toUpperCase() && replacement !== 'I' && !replacement.startsWith("I'")
      ? replacement[0].toUpperCase() + replacement.slice(1)
      : replacement;

  if (adjusted === word) return { nextValue: value, nextCursor: cursorPos };

  const prefix = before.slice(0, before.length - word.length);
  const nextValue = `${prefix}${adjusted}${after}`;
  const nextCursor = prefix.length + adjusted.length;
  return { nextValue, nextCursor };
}

function shouldAutoCapitalize(value: string, cursorPos: number): boolean {
  const before = value.slice(0, cursorPos);
  if (before.trim().length === 0) return true;
  return /[.!?\n]\s+$/.test(before);
}

// Pure CSS key-press preview class (0 React re-renders, 0ms tap feedback)
const INSTANT_KEY_POPUP_CLASS =
  'relative select-none touch-manipulation active:scale-95 active:before:content-[attr(data-key)] active:before:absolute active:before:-top-[44px] active:before:left-1/2 active:before:-translate-x-1/2 active:before:min-w-[38px] active:before:h-[40px] active:before:px-2 active:before:rounded-lg active:before:flex active:before:items-center active:before:justify-center active:before:text-[22px] active:before:font-medium active:before:z-40 active:before:pointer-events-none active:before:shadow-xl';

interface FastKeyProps {
  baseKey: string;
  char: string;
  className: string;
  onPress: (baseKey: string, char: string) => void;
  onRelease: () => void;
}

const FastLetterKey = memo(function FastLetterKey({
  baseKey,
  char,
  className,
  onPress,
  onRelease,
}: FastKeyProps) {
  return (
    <button
      type="button"
      data-key={char}
      onPointerDown={(e) => {
        e.preventDefault();
        onPress(baseKey, char);
      }}
      onPointerUp={onRelease}
      onPointerCancel={onRelease}
      onPointerLeave={onRelease}
      className={className}
    >
      {char}
    </button>
  );
});

interface GifItem {
  id: string;
  title: string;
  tags: string;
  url: string;
}

interface LetChatKeyboardProps {
  visible: boolean;
  text: string;
  cursorPos: number;
  theme: KeyboardTheme;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  recordingVoice: boolean;
  compactMode?: boolean;
  sendLabel?: string;
  allowEmptySend?: boolean;
  onChangeText: (nextText: string, nextCursor: number) => void;
  onMoveCursor: (delta: number) => void;
  onSend: (finalText: string) => void;
  onSelectGif: (url: string, title: string) => void;
  onOpenStickers: () => void;
  onToggleVoiceRecord: () => void;
  onOpenVoiceFile: () => void;
  onCamera: () => void;
  onShareLocation: () => void;
  onDismiss: () => void;
}

const LetChatKeyboard = memo(function LetChatKeyboard({
  visible,
  text,
  cursorPos,
  theme,
  soundEnabled,
  vibrateEnabled,
  recordingVoice,
  compactMode = false,
  sendLabel = 'Send',
  allowEmptySend = false,
  onChangeText,
  onMoveCursor,
  onSend,
  onSelectGif,
  onOpenStickers,
  onToggleVoiceRecord,
  onOpenVoiceFile,
  onCamera,
  onShareLocation,
  onDismiss,
}: LetChatKeyboardProps) {
  const { theme: appResolvedTheme } = useTheme();
  const [mode, setMode] = useState<KeyboardMode>('abc');
  const [showToolsStrip, setShowToolsStrip] = useState<boolean>(false);
  const [twiMode, setTwiMode] = useState<boolean>(false);
  const [dictating, setDictating] = useState<boolean>(false);
  const [shiftMode, setShiftMode] = useState<ShiftMode>('once');
  const [emojiCat, setEmojiCat] = useState<EmojiCategoryId>('smileys');
  const [accentPopup, setAccentPopup] = useState<{
    key: string;
    options: string[];
    replaceLen: number;
  } | null>(null);

  const [gifQuery, setGifQuery] = useState('');
  const [gifResults, setGifResults] = useState<GifItem[]>([]);
  const [loadingGifs, setLoadingGifs] = useState(false);

  const speechRecRef = useRef<{ stop?: () => void } | null>(null);
  const lastTapShiftRef = useRef(0);
  const longPressKeyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const backspaceHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backspaceRepeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const backspaceDidRepeatRef = useRef(false);

  const spaceDragStartXRef = useRef<number | null>(null);
  const spaceSwipeStepsAppliedRef = useRef(0);
  const [swipingSpace, setSwipingSpace] = useState(false);

  const {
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
  } = useSettings();

  const activeTheme: KeyboardTheme =
    theme || (appResolvedTheme === 'light' ? 'light' : keyboardTheme);
  const activeSound = soundEnabled ?? keyboardSoundEnabled;
  const activeVibrate = vibrateEnabled ?? keyboardVibrateEnabled;
  const isMini = keyboardSize === 'mini';

  const latestTextRef = useRef(text);
  const latestCursorRef = useRef(cursorPos);
  latestTextRef.current = text;
  latestCursorRef.current = cursorPos;

  const onChangeTextRef = useRef(onChangeText);
  onChangeTextRef.current = onChangeText;
  const shiftModeRef = useRef(shiftMode);
  shiftModeRef.current = shiftMode;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const prevVisibleRef = useRef(visible);
  useEffect(() => {
    if (visible && !prevVisibleRef.current) {
      if (!keyboardAutoCap) {
        setShiftMode((cur) => (cur === 'caps' ? 'caps' : 'off'));
      } else if (shouldAutoCapitalize(latestTextRef.current, latestCursorRef.current)) {
        setShiftMode((cur) => (cur === 'caps' ? 'caps' : 'once'));
      }
    }
    prevVisibleRef.current = visible;
  }, [visible, keyboardAutoCap]);

  useEffect(() => {
    if (mode !== 'gif') return;
    let active = true;
    setLoadingGifs(true);
    const controller = new AbortController();
    fetch(`/api/gifs/search?q=${encodeURIComponent(gifQuery.trim())}`, {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((data) => {
        if (active && Array.isArray(data?.items)) {
          setGifResults(data.items);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingGifs(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [mode, gifQuery]);

  useEffect(() => {
    return () => {
      if (longPressKeyTimerRef.current) clearTimeout(longPressKeyTimerRef.current);
      if (backspaceHoldTimerRef.current) clearTimeout(backspaceHoldTimerRef.current);
      if (backspaceRepeatRef.current) clearInterval(backspaceRepeatRef.current);
      speechRecRef.current?.stop?.();
    };
  }, []);

  const dictionaryResult = useMemo(
    () => (visible && mode === 'abc' ? getDictionarySuggestions(text, cursorPos, 3) : null),
    [visible, mode, text, cursorPos]
  );

  const triggerFeedback = useCallback(() => {
    if (activeSound) playKeypressSound(true);
    if (
      activeVibrate &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        navigator.vibrate(6);
      } catch {
        // ignore vibration failure
      }
    }
  }, [activeSound, activeVibrate]);

  const insertCharAtCursor = useCallback(
    (charToInsert: string, options?: { autoCorrectBefore?: boolean }) => {
      let baseText = latestTextRef.current;
      let baseCursor = Math.max(0, Math.min(latestCursorRef.current, baseText.length));

      if (options?.autoCorrectBefore && keyboardAutoCorrect) {
        const corrected = applyAutoCorrectAtCursor(baseText, baseCursor);
        baseText = corrected.nextValue;
        baseCursor = corrected.nextCursor;
      }

      if (charToInsert === ' ' || charToInsert === '.' || charToInsert === ',') {
        const lastWordMatch = baseText.slice(0, baseCursor).match(/([A-Za-zÀ-ÿ'ɛɔƐƆ]+)$/);
        if (lastWordMatch) learnDictionaryWord(lastWordMatch[1]);
      }

      const nextText = `${baseText.slice(0, baseCursor)}${charToInsert}${baseText.slice(baseCursor)}`;
      const nextCursor = baseCursor + charToInsert.length;
      latestTextRef.current = nextText;
      latestCursorRef.current = nextCursor;
      onChangeTextRef.current(nextText, nextCursor);

      if (modeRef.current === 'abc' && /^[a-zA-ZÀ-ÿ]$/.test(charToInsert)) {
        if (shiftModeRef.current === 'once') {
          setShiftMode('off');
        }
      } else if (keyboardAutoCap) {
        if (shouldAutoCapitalize(nextText, nextCursor)) {
          if (shiftModeRef.current === 'off') setShiftMode('once');
        } else if (shiftModeRef.current === 'once') {
          setShiftMode('off');
        }
      }
    },
    [keyboardAutoCap, keyboardAutoCorrect]
  );

  const handleLetterPointerDown = useCallback(
    (lowerKey: string, outputChar: string) => {
      setAccentPopup((prev) => (prev ? null : prev));
      triggerFeedback();
      insertCharAtCursor(outputChar);

      if (longPressKeyTimerRef.current) clearTimeout(longPressKeyTimerRef.current);
      const variants = KEY_LONG_PRESS_VARIANTS[lowerKey];
      if (!variants) return;

      longPressKeyTimerRef.current = setTimeout(() => {
        const isUpperNow = outputChar !== outputChar.toLowerCase();
        const displayOpts = variants.map((v) =>
          isUpperNow && v.length === 1 && /[a-zà-ÿ]/i.test(v) ? v.toUpperCase() : v
        );
        setAccentPopup({ key: lowerKey, options: displayOpts, replaceLen: outputChar.length });
      }, 320);
    },
    [triggerFeedback, insertCharAtCursor]
  );

  const cancelLetterLongPress = useCallback(() => {
    if (longPressKeyTimerRef.current) {
      clearTimeout(longPressKeyTimerRef.current);
      longPressKeyTimerRef.current = null;
    }
  }, []);

  const themeStyles = useMemo(() => {
    switch (activeTheme) {
      case 'light':
        return {
          shell: 'bg-[#D5D9E0] border-t border-slate-300/90 text-slate-900',
          stripBg: 'bg-[#E5E8EE] border-b border-slate-300/70',
          divider: 'divide-slate-300/80',
          key: 'bg-white active:bg-[#E2E6EC] text-slate-900 shadow-[0_1px_0_rgba(0,0,0,0.28)] active:before:bg-white active:before:text-slate-900 active:before:border active:before:border-slate-300',
          fnKey: 'bg-[#AEB6C2] active:bg-[#9CA5B3] text-slate-800 shadow-[0_1px_0_rgba(0,0,0,0.22)]',
          activeGlow: 'bg-[#00A884] text-white shadow-[0_1px_0_rgba(0,0,0,0.22)]',
          sendBtn: 'bg-[#00A884] active:bg-[#028E70] text-white shadow-[0_1px_0_rgba(0,0,0,0.25)]',
          stripIcon: 'text-slate-600 hover:bg-black/5 active:bg-black/10',
          stripIconActive: 'bg-[#00A884]/15 text-[#008069]',
          suggestText: 'text-slate-800 active:bg-black/5',
          suggestCorrect: 'text-[#008069] font-bold active:bg-[#00A884]/10',
          popup: 'bg-white border border-slate-300 text-slate-900 shadow-2xl',
          spaceText: 'text-slate-500',
        };
      case 'ghana':
        return {
          shell: 'bg-[#171104] border-t-2 border-[#FCD116] text-amber-50',
          stripBg: 'bg-[#1E1605] border-b border-amber-400/15',
          divider: 'divide-amber-400/20',
          key: 'bg-[#2E2209] active:bg-[#4A3810] text-amber-50 shadow-[0_1px_0_rgba(0,0,0,0.65)] active:before:bg-[#3C2C0C] active:before:text-amber-50 active:before:border active:before:border-[#FCD116]/40',
          fnKey: 'bg-[#183823] active:bg-[#235233] text-amber-100 shadow-[0_1px_0_rgba(0,0,0,0.6)]',
          activeGlow: 'bg-[#FCD116] text-black font-bold',
          sendBtn: 'bg-[#00A884] active:bg-[#028E70] text-white shadow-[0_1px_0_rgba(0,0,0,0.5)]',
          stripIcon: 'text-amber-200/80 hover:bg-white/10 active:bg-white/15',
          stripIconActive: 'bg-[#FCD116] text-black',
          suggestText: 'text-amber-100 active:bg-white/10',
          suggestCorrect: 'text-[#FCD116] font-bold active:bg-white/10',
          popup: 'bg-[#2A1D05] border border-[#FCD116]/60 text-amber-50 shadow-2xl',
          spaceText: 'text-amber-200/60',
        };
      case 'aurora':
        return {
          shell: 'bg-[#151021] border-t border-purple-400/20 text-white',
          stripBg: 'bg-[#1B152B] border-b border-white/10',
          divider: 'divide-white/10',
          key: 'bg-[#2D2542] active:bg-[#433763] text-white shadow-[0_1px_0_rgba(0,0,0,0.6)] active:before:bg-[#3B3057] active:before:text-white active:before:border active:before:border-purple-300/30',
          fnKey: 'bg-[#211A33] active:bg-[#32274D] text-purple-100 shadow-[0_1px_0_rgba(0,0,0,0.55)]',
          activeGlow: 'bg-[#7C3AED] text-white shadow-[0_1px_0_rgba(0,0,0,0.5)]',
          sendBtn: 'bg-[#00A884] active:bg-[#028E70] text-white shadow-[0_1px_0_rgba(0,0,0,0.5)]',
          stripIcon: 'text-purple-200/80 hover:bg-white/10 active:bg-white/15',
          stripIconActive: 'bg-[#7C3AED] text-white',
          suggestText: 'text-zinc-100 active:bg-white/10',
          suggestCorrect: 'text-[#00E5FF] font-bold active:bg-white/10',
          popup: 'bg-[#29064F] border border-purple-400/50 text-white shadow-2xl',
          spaceText: 'text-purple-200/50',
        };
      case 'dark':
      default:
        return {
          shell: 'bg-[#12191E] border-t border-white/[0.08] text-white',
          stripBg: 'bg-[#172026] border-b border-white/[0.06]',
          divider: 'divide-white/10',
          key: 'bg-[#2B353C] active:bg-[#414F58] text-[#F1F5F8] shadow-[0_1px_0_rgba(0,0,0,0.68)] active:before:bg-[#3A464F] active:before:text-white active:before:border active:before:border-white/15',
          fnKey: 'bg-[#1F282E] active:bg-[#2F3B44] text-[#CBD5DC] shadow-[0_1px_0_rgba(0,0,0,0.6)]',
          activeGlow: 'bg-[#00A884] text-white shadow-[0_1px_0_rgba(0,0,0,0.5)]',
          sendBtn: 'bg-[#00A884] active:bg-[#028E70] text-white shadow-[0_1px_0_rgba(0,0,0,0.5)]',
          stripIcon: 'text-[#AEB9C0] hover:bg-white/[0.07] active:bg-white/15',
          stripIconActive: 'bg-[#00A884]/25 text-[#00A884]',
          suggestText: 'text-[#E5ECEF] active:bg-white/10',
          suggestCorrect: 'text-[#00A884] font-bold active:bg-[#00A884]/10',
          popup: 'bg-[#2B3942] border border-white/20 text-white shadow-2xl',
          spaceText: 'text-[#93A1AA]',
        };
    }
  }, [activeTheme]);

  if (!visible) return null;

  const toggleVoiceToText = () => {
    if (dictating) {
      speechRecRef.current?.stop?.();
      setDictating(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) return;
    try {
      const rec = new SR();
      speechRecRef.current = rec;
      rec.lang = 'en-GH';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const lastIdx = event.results.length - 1;
        const transcript = event.results[lastIdx]?.[0]?.transcript?.trim();
        if (transcript) {
          const needsSpace =
            latestTextRef.current.length > 0 &&
            !/\s$/.test(latestTextRef.current.slice(0, latestCursorRef.current));
          insertCharAtCursor(`${needsSpace ? ' ' : ''}${transcript}`);
        }
      };
      rec.onerror = () => setDictating(false);
      rec.onend = () => setDictating(false);
      setDictating(true);
      rec.start();
    } catch {
      setDictating(false);
    }
  };

  const applyDictionaryWord = (word: string) => {
    if (!dictionaryResult) return;
    triggerFeedback();
    learnDictionaryWord(word);
    const curText = latestTextRef.current;
    const curPos = Math.max(0, Math.min(latestCursorRef.current, curText.length));
    const startIdx = dictionaryResult.wordStartIndex;
    const after = curText.slice(curPos);
    const trailingSpace = after.startsWith(' ') ? '' : ' ';
    const nextText = `${curText.slice(0, startIdx)}${word}${trailingSpace}${after}`;
    const nextCursor = startIdx + word.length + trailingSpace.length;
    latestTextRef.current = nextText;
    latestCursorRef.current = nextCursor;
    onChangeText(nextText, nextCursor);
    if (keyboardAutoCap && shouldAutoCapitalize(nextText, nextCursor)) {
      if (shiftModeRef.current === 'off') setShiftMode('once');
    } else if (shiftModeRef.current === 'once') {
      setShiftMode('off');
    }
  };

  const syncShiftAfterDelete = (nextText: string, nextCursor: number) => {
    if (!keyboardAutoCap) return;
    if (shouldAutoCapitalize(nextText, nextCursor)) {
      if (shiftModeRef.current === 'off') setShiftMode('once');
    } else if (shiftModeRef.current === 'once') {
      setShiftMode('off');
    }
  };

  const deleteSingleChar = () => {
    const curText = latestTextRef.current;
    const curPos = Math.max(0, Math.min(latestCursorRef.current, curText.length));
    if (curPos <= 0) return;

    const prefix = curText.slice(0, curPos);
    const chars = Array.from(prefix);
    chars.pop();
    const nextPrefix = chars.join('');
    const nextText = `${nextPrefix}${curText.slice(curPos)}`;
    latestTextRef.current = nextText;
    latestCursorRef.current = nextPrefix.length;
    onChangeText(nextText, nextPrefix.length);
    syncShiftAfterDelete(nextText, nextPrefix.length);
  };

  const deleteWholeWord = () => {
    const curText = latestTextRef.current;
    const curPos = Math.max(0, Math.min(latestCursorRef.current, curText.length));
    if (curPos <= 0) return;

    const before = curText.slice(0, curPos);
    const after = curText.slice(curPos);
    const stripped = before.replace(/\s*\S+\s*$/, '');
    const nextPrefix = stripped === before ? '' : stripped;
    const nextText = `${nextPrefix}${after}`;
    latestTextRef.current = nextText;
    latestCursorRef.current = nextPrefix.length;
    onChangeText(nextText, nextPrefix.length);
    syncShiftAfterDelete(nextText, nextPrefix.length);
  };

  const handleShiftPress = () => {
    triggerFeedback();
    const now = Date.now();
    if (now - lastTapShiftRef.current < 320) {
      setShiftMode((cur) => (cur === 'caps' ? 'off' : 'caps'));
      lastTapShiftRef.current = 0;
      return;
    }
    lastTapShiftRef.current = now;
    setShiftMode((cur) => (cur === 'off' ? 'once' : 'off'));
  };

  const handleSendClick = () => {
    triggerFeedback();
    const finalText = keyboardAutoCorrect
      ? applyAutoCorrectAtCursor(latestTextRef.current, latestCursorRef.current).nextValue
      : latestTextRef.current;
    learnWordsFromMessage(finalText);
    onSend(finalText);
  };

  const startBackspacePress = () => {
    backspaceDidRepeatRef.current = false;
    triggerFeedback();
    deleteSingleChar();
    if (backspaceHoldTimerRef.current) clearTimeout(backspaceHoldTimerRef.current);
    if (backspaceRepeatRef.current) clearInterval(backspaceRepeatRef.current);

    backspaceHoldTimerRef.current = setTimeout(() => {
      backspaceDidRepeatRef.current = true;
      deleteWholeWord();
      backspaceRepeatRef.current = setInterval(() => {
        triggerFeedback();
        deleteWholeWord();
      }, 110);
    }, 320);
  };

  const endBackspacePress = () => {
    if (backspaceHoldTimerRef.current) {
      clearTimeout(backspaceHoldTimerRef.current);
      backspaceHoldTimerRef.current = null;
    }
    if (backspaceRepeatRef.current) {
      clearInterval(backspaceRepeatRef.current);
      backspaceRepeatRef.current = null;
    }
    backspaceDidRepeatRef.current = false;
  };

  const utilityTools = [
    {
      id: 'emoji',
      label: 'Emoji',
      icon: Smile,
      onClick: () => setMode((m) => (m === 'emoji' ? 'abc' : 'emoji')),
      active: mode === 'emoji',
    },
    ...(compactMode
      ? []
      : [
          {
            id: 'gif',
            label: 'GIF',
            icon: Film,
            onClick: () => setMode((m) => (m === 'gif' ? 'abc' : 'gif')),
            active: mode === 'gif',
          },
          { id: 'sticker', label: 'Sticker', icon: Sticker, onClick: onOpenStickers, active: false },
          {
            id: 'mic',
            label: recordingVoice ? 'Stop Voice' : 'Voice Note',
            icon: Mic,
            onClick: onToggleVoiceRecord,
            active: recordingVoice,
          },
          { id: 'camera', label: 'Camera', icon: Camera, onClick: onCamera, active: false },
          { id: 'voice', label: 'Audio', icon: Volume2, onClick: onOpenVoiceFile, active: false },
          { id: 'location', label: 'Location', icon: MapPin, onClick: onShareLocation, active: false },
        ]),
    {
      id: 'twi',
      label: twiMode ? 'Twi On' : 'Twi',
      icon: Languages,
      onClick: () => setTwiMode((v) => !v),
      active: twiMode,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      onClick: () => setMode((m) => (m === 'settings' ? 'abc' : 'settings')),
      active: mode === 'settings',
    },
  ];

  const isUpper = shiftMode !== 'off';
  const hasText = allowEmptySend || text.trim().length > 0;
  const keyHeightClass = isMini
    ? 'h-[31px] sm:h-[33px] rounded-[5px] text-[15px]'
    : 'h-[38px] sm:h-[40px] rounded-[6px] text-[18px]';
  const letterKeyClass = `${INSTANT_KEY_POPUP_CLASS} ${keyHeightClass} font-normal flex items-center justify-center ${themeStyles.key}`;
  const isUtilityPanel = mode === 'emoji' || mode === 'gif' || mode === 'settings';

  return (
    <div
      className={`relative z-30 select-none w-full will-change-transform ${
        isUtilityPanel
          ? isMini
            ? 'h-[200px] sm:h-[214px]'
            : 'h-[228px] sm:h-[244px]'
          : 'h-auto'
      } flex flex-col justify-between overflow-visible rounded-none shrink-0 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_12px_rgba(0,0,0,0.24)] ${themeStyles.shell}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Kente Woven Accent Strip for Ghana theme */}
      {activeTheme === 'ghana' && (
        <div className="h-[3px] w-full shrink-0 overflow-hidden flex">
          <div className="flex-1 bg-[#CE1126]" />
          <div className="flex-1 bg-[#FCD116]" />
          <div className="flex-1 bg-[#006B3F]" />
        </div>
      )}

      <div className="w-full max-w-[560px] mx-auto flex-1 flex flex-col justify-between min-h-0">
        {/* WhatsApp / Gboard Single-Row Top Suggestion & Utility Bar */}
        <div
          className={`h-[36px] px-1.5 flex items-center gap-1 shrink-0 min-w-0 ${themeStyles.stripBg}`}
        >
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              triggerFeedback();
              setShowToolsStrip((v) => !v);
            }}
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 touch-manipulation ${
              showToolsStrip ? themeStyles.stripIconActive : themeStyles.stripIcon
            }`}
            title={showToolsStrip ? 'Show suggestions' : 'Keyboard tools'}
            aria-label="Toggle keyboard tools"
          >
            {showToolsStrip ? <X size={15} /> : <LayoutGrid size={15} />}
          </button>

          {!showToolsStrip && mode === 'abc' && dictionaryResult ? (
            <div className={`flex-1 min-w-0 grid grid-cols-3 divide-x ${themeStyles.divider}`}>
              {dictionaryResult.suggestions.map((sug, idx) => (
                <button
                  key={`${sug.word}-${idx}`}
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    applyDictionaryWord(sug.word);
                  }}
                  className={`h-[30px] px-1.5 text-[13.5px] font-medium truncate flex items-center justify-center touch-manipulation ${
                    sug.isCorrection ? themeStyles.suggestCorrect : themeStyles.suggestText
                  }`}
                >
                  {sug.word}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex-1 min-w-0 flex items-center justify-around gap-0.5 overflow-x-auto no-scrollbar">
              {utilityTools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      triggerFeedback();
                      tool.onClick();
                    }}
                    className={`w-8 h-7 rounded-full flex items-center justify-center shrink-0 touch-manipulation ${
                      tool.active ? themeStyles.stripIconActive : themeStyles.stripIcon
                    }`}
                    title={tool.label}
                    aria-label={tool.label}
                  >
                    <Icon size={15} />
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                triggerFeedback();
                toggleVoiceToText();
              }}
              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 touch-manipulation ${
                dictating
                  ? 'bg-red-500 text-white animate-pulse'
                  : themeStyles.stripIcon
              }`}
              title={dictating ? 'Stop voice typing' : 'Voice typing'}
              aria-label="Voice typing"
            >
              <Mic size={15} />
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 touch-manipulation ${themeStyles.stripIcon}`}
              title="Hide Keyboard"
              aria-label="Hide Keyboard"
            >
              <ChevronDown size={16} />
            </button>
          </div>
        </div>

        {/* Built-In Keyboard Settings Panel */}
        {mode === 'settings' && (
          <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2.5 text-[11.5px]">
            <div className="flex items-center justify-between">
              <span className="font-bold tracking-tight">WhatsApp Keyboard Settings</span>
              <button
                type="button"
                onClick={() => setMode('abc')}
                className={`px-3 min-h-[28px] rounded-full text-[11px] font-bold ${themeStyles.sendBtn}`}
              >
                Done
              </button>
            </div>

            <div className="space-y-1">
              <p className="text-[10.5px] opacity-75 font-semibold">Theme</p>
              <div className="grid grid-cols-4 gap-1.5">
                {(['dark', 'light', 'aurora', 'ghana'] as KeyboardTheme[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      triggerFeedback();
                      setKeyboardTheme(t);
                    }}
                    className={`min-h-[30px] rounded-[7px] capitalize font-bold ${
                      activeTheme === t ? themeStyles.sendBtn : themeStyles.key
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] opacity-75 font-semibold">Key Height</span>
              <div className="grid grid-cols-2 gap-1.5 w-44">
                {(['compact', 'mini'] as KeyboardSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => {
                      triggerFeedback();
                      setKeyboardSize(sz);
                    }}
                    className={`min-h-[28px] rounded-[7px] font-bold ${
                      keyboardSize === sz ? themeStyles.sendBtn : themeStyles.key
                    }`}
                  >
                    {sz === 'compact' ? 'Standard' : 'Compact'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setKeyboardSoundEnabled(!activeSound)}
                className={`min-h-[30px] px-2.5 rounded-[7px] flex items-center justify-between font-semibold ${themeStyles.key}`}
              >
                <span>Key Sound</span>
                <span className="font-bold text-[#00A884]">{activeSound ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setKeyboardVibrateEnabled(!activeVibrate)}
                className={`min-h-[30px] px-2.5 rounded-[7px] flex items-center justify-between font-semibold ${themeStyles.key}`}
              >
                <span>Vibration</span>
                <span className="font-bold text-[#00A884]">{activeVibrate ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setKeyboardAutoCap(!keyboardAutoCap)}
                className={`min-h-[30px] px-2.5 rounded-[7px] flex items-center justify-between font-semibold ${themeStyles.key}`}
              >
                <span>Auto-Caps</span>
                <span className="font-bold text-[#00A884]">{keyboardAutoCap ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setKeyboardAutoCorrect(!keyboardAutoCorrect)}
                className={`min-h-[30px] px-2.5 rounded-[7px] flex items-center justify-between font-semibold ${themeStyles.key}`}
              >
                <span>Auto-Correct</span>
                <span className="font-bold text-[#00A884]">
                  {keyboardAutoCorrect ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* GIF Search View */}
        {mode === 'gif' && (
          <div className="flex-1 overflow-y-auto px-2.5 py-1.5 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <input
                data-no-flow-keyboard="true"
                value={gifQuery}
                onChange={(e) => setGifQuery(e.target.value)}
                placeholder="Search GIFs..."
                className={`flex-1 px-3 min-h-[32px] rounded-full text-xs outline-none ${
                  activeTheme === 'light'
                    ? 'bg-white text-slate-900 border border-slate-300'
                    : 'bg-[#2B353C] text-white placeholder:text-white/50 border border-white/10'
                }`}
              />
              <button
                type="button"
                onClick={() => setMode('abc')}
                className={`px-3 min-h-[32px] rounded-full text-[11px] font-bold flex items-center gap-1 ${themeStyles.fnKey}`}
              >
                <X size={13} /> ABC
              </button>
            </div>
            <div className="flex gap-1 overflow-x-auto no-scrollbar">
              {['', 'love', 'funny', 'fire', 'ghana', 'football'].map((tag) => (
                <button
                  key={tag || 'all'}
                  type="button"
                  onClick={() => setGifQuery(tag)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize shrink-0 ${
                    gifQuery === tag ? themeStyles.sendBtn : themeStyles.fnKey
                  }`}
                >
                  {tag || 'Trending'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5 max-h-[112px] overflow-y-auto pr-0.5">
              {loadingGifs ? (
                <p className="col-span-3 text-center text-xs opacity-70 py-6">Loading GIFs...</p>
              ) : gifResults.length === 0 ? (
                <p className="col-span-3 text-center text-xs opacity-70 py-6">No GIFs matched.</p>
              ) : (
                gifResults.map((gif) => (
                  <button
                    key={gif.id}
                    type="button"
                    onClick={() => {
                      triggerFeedback();
                      onSelectGif(gif.url, gif.title);
                    }}
                    className="rounded-lg overflow-hidden border border-white/10 active:scale-95 bg-black/20"
                  >
                    <img
                      src={gif.url}
                      alt={gif.title}
                      className="w-full h-14 object-cover block"
                      loading="lazy"
                    />
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* Emoji View */}
        {mode === 'emoji' && (
          <div className="flex-1 flex flex-col justify-between px-2 py-1.5 space-y-1.5 min-h-0">
            <div className="flex items-center justify-between gap-1">
              {EMOJI_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    triggerFeedback();
                    setEmojiCat(cat.id);
                  }}
                  className={`flex-1 min-h-[30px] rounded-lg text-base flex items-center justify-center ${
                    emojiCat === cat.id ? themeStyles.stripIconActive : themeStyles.stripIcon
                  }`}
                  title={cat.label}
                >
                  {cat.icon}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-8 gap-1 flex-1 overflow-y-auto py-0.5">
              {(EMOJI_CATEGORIES.find((c) => c.id === emojiCat)?.items || []).map((em) => (
                <button
                  key={em}
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    triggerFeedback();
                    insertCharAtCursor(em);
                  }}
                  className="h-8 text-[22px] rounded-md flex items-center justify-center active:scale-125 touch-manipulation"
                >
                  {em}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  triggerFeedback();
                  setMode('abc');
                }}
                className={`px-4 h-9 rounded-[6px] text-xs font-semibold ${themeStyles.fnKey}`}
              >
                ABC
              </button>
              <div className="flex-1" />
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  startBackspacePress();
                }}
                onPointerUp={endBackspacePress}
                onPointerCancel={endBackspacePress}
                onPointerLeave={endBackspacePress}
                className={`px-4 h-9 rounded-[6px] flex items-center justify-center ${themeStyles.fnKey}`}
                aria-label="Backspace"
              >
                <Delete size={17} />
              </button>
              <button
                type="button"
                onClick={handleSendClick}
                disabled={!hasText}
                className={`px-5 h-9 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-45 ${themeStyles.sendBtn}`}
              >
                <Send size={15} />
              </button>
            </div>
          </div>
        )}

        {/* Main Zero-Latency QWERTY / Symbols Keyboard */}
        {(mode === 'abc' || mode === '123') && (
          <div className="flex flex-col justify-end px-[5px] pt-[6px] pb-[6px] space-y-[7px] relative">
            {accentPopup && (
              <div className="px-2 pb-1 flex justify-center">
                <div
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl ${themeStyles.popup}`}
                >
                  {accentPopup.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        triggerFeedback();
                        const cur = latestTextRef.current;
                        const pos = Math.max(0, Math.min(latestCursorRef.current, cur.length));
                        const delStart = Math.max(0, pos - accentPopup.replaceLen);
                        const nextText = `${cur.slice(0, delStart)}${opt}${cur.slice(pos)}`;
                        const nextCursor = delStart + opt.length;
                        latestTextRef.current = nextText;
                        latestCursorRef.current = nextCursor;
                        onChangeText(nextText, nextCursor);
                        setAccentPopup(null);
                      }}
                      className="min-w-[32px] min-h-[32px] px-1.5 rounded-lg text-base font-medium hover:bg-[#00A884]/30"
                    >
                      {opt}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setAccentPopup(null)}
                    className="ml-0.5 p-1 opacity-70 hover:opacity-100"
                    aria-label="Close accents"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            )}

            {twiMode && mode === 'abc' && (
              <div className="flex items-center gap-1 pb-0.5 overflow-x-auto no-scrollbar">
                {TWI_CHARS.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      triggerFeedback();
                      insertCharAtCursor(ch);
                    }}
                    className={`min-w-[32px] h-7 rounded-[6px] text-sm font-semibold shrink-0 touch-manipulation ${themeStyles.fnKey}`}
                  >
                    {ch}
                  </button>
                ))}
                <div className="w-[1px] h-4 bg-white/15 mx-0.5 shrink-0" />
                {TWI_PHRASES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      triggerFeedback();
                      const needSpace =
                        text.length > 0 && !/\s$/.test(text.slice(0, cursorPos));
                      insertCharAtCursor(`${needSpace ? ' ' : ''}${phrase}`);
                    }}
                    className={`px-2.5 h-7 rounded-[6px] text-[11px] font-medium shrink-0 whitespace-nowrap touch-manipulation ${themeStyles.fnKey}`}
                  >
                    {phrase}
                  </button>
                ))}
              </div>
            )}

            {mode === 'abc' ? (
              <>
                <div className="grid grid-cols-10 gap-[5px]">
                  {LETTER_ROWS[0].map((k) => (
                    <FastLetterKey
                      key={k}
                      baseKey={k}
                      char={isUpper ? k.toUpperCase() : k}
                      className={letterKeyClass}
                      onPress={handleLetterPointerDown}
                      onRelease={cancelLetterLongPress}
                    />
                  ))}
                </div>

                <div className="px-[18px] grid grid-cols-9 gap-[5px]">
                  {LETTER_ROWS[1].map((k) => (
                    <FastLetterKey
                      key={k}
                      baseKey={k}
                      char={isUpper ? k.toUpperCase() : k}
                      className={letterKeyClass}
                      onPress={handleLetterPointerDown}
                      onRelease={cancelLetterLongPress}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-[5px]">
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      handleShiftPress();
                    }}
                    className={`w-[13%] ${keyHeightClass} flex items-center justify-center touch-manipulation active:scale-95 ${
                      shiftMode === 'caps' || shiftMode === 'once'
                        ? themeStyles.activeGlow
                        : themeStyles.fnKey
                    }`}
                    aria-label="Shift"
                    title="Tap for Shift, double-tap for Caps Lock"
                  >
                    {shiftMode === 'caps' ? (
                      <ArrowBigUpDash size={19} strokeWidth={2.2} />
                    ) : (
                      <ArrowBigUp
                        size={19}
                        strokeWidth={2}
                        fill={shiftMode === 'once' ? 'currentColor' : 'none'}
                      />
                    )}
                  </button>
                  <div className="flex-1 grid grid-cols-7 gap-[5px]">
                    {LETTER_ROWS[2].map((k) => (
                      <FastLetterKey
                        key={k}
                        baseKey={k}
                        char={isUpper ? k.toUpperCase() : k}
                        className={letterKeyClass}
                        onPress={handleLetterPointerDown}
                        onRelease={cancelLetterLongPress}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      startBackspacePress();
                    }}
                    onPointerUp={endBackspacePress}
                    onPointerCancel={endBackspacePress}
                    onPointerLeave={endBackspacePress}
                    className={`w-[13%] ${keyHeightClass} flex items-center justify-center touch-manipulation active:scale-95 ${themeStyles.fnKey}`}
                    aria-label="Backspace"
                    title="Tap to delete, hold to delete words"
                  >
                    <Delete size={18} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-10 gap-[5px]">
                  {SYMBOL_ROWS[0].map((k) => (
                    <FastLetterKey
                      key={k}
                      baseKey={k}
                      char={k}
                      className={letterKeyClass}
                      onPress={handleLetterPointerDown}
                      onRelease={cancelLetterLongPress}
                    />
                  ))}
                </div>

                <div className="grid grid-cols-10 gap-[5px]">
                  {SYMBOL_ROWS[1].map((k) => (
                    <FastLetterKey
                      key={k}
                      baseKey={k}
                      char={k}
                      className={letterKeyClass}
                      onPress={handleLetterPointerDown}
                      onRelease={cancelLetterLongPress}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-[5px]">
                  <div className="flex-1 grid grid-cols-9 gap-[5px]">
                    {SYMBOL_ROWS[2].map((k) => (
                      <FastLetterKey
                        key={k}
                        baseKey={k}
                        char={k}
                        className={letterKeyClass}
                        onPress={handleLetterPointerDown}
                        onRelease={cancelLetterLongPress}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      startBackspacePress();
                    }}
                    onPointerUp={endBackspacePress}
                    onPointerCancel={endBackspacePress}
                    onPointerLeave={endBackspacePress}
                    className={`w-[13%] ${keyHeightClass} flex items-center justify-center touch-manipulation active:scale-95 ${themeStyles.fnKey}`}
                    aria-label="Backspace"
                  >
                    <Delete size={18} />
                  </button>
                </div>
              </>
            )}

            {/* Bottom Row: [?123] [😊] [ , ] [ Space ] [ . ] [ ➤ Send ] */}
            <div className="flex items-center gap-[5px]">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  triggerFeedback();
                  setMode((m) => (m === '123' ? 'abc' : '123'));
                }}
                className={`w-[13.5%] ${keyHeightClass} !text-[12.5px] font-medium flex items-center justify-center touch-manipulation active:scale-95 ${themeStyles.fnKey}`}
              >
                {mode === '123' ? 'ABC' : '?123'}
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  triggerFeedback();
                  setMode('emoji');
                }}
                className={`w-[10%] ${keyHeightClass} flex items-center justify-center touch-manipulation active:scale-95 ${themeStyles.fnKey}`}
                aria-label="Emoji Keyboard"
              >
                <Smile size={18} />
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  triggerFeedback();
                  insertCharAtCursor(',', { autoCorrectBefore: true });
                }}
                className={`w-[8.5%] ${keyHeightClass} font-normal flex items-center justify-center touch-manipulation active:scale-95 ${themeStyles.fnKey}`}
                aria-label="Comma"
              >
                ,
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  spaceDragStartXRef.current = e.clientX;
                  spaceSwipeStepsAppliedRef.current = 0;
                  setSwipingSpace(false);
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (spaceDragStartXRef.current === null) return;
                  const dx = e.clientX - spaceDragStartXRef.current;
                  const totalSteps = Math.trunc(dx / 14);
                  const diff = totalSteps - spaceSwipeStepsAppliedRef.current;
                  if (diff !== 0) {
                    setSwipingSpace(true);
                    spaceSwipeStepsAppliedRef.current = totalSteps;
                    onMoveCursor(diff);
                  }
                }}
                onPointerUp={() => {
                  const didSwipe = spaceSwipeStepsAppliedRef.current !== 0;
                  spaceDragStartXRef.current = null;
                  spaceSwipeStepsAppliedRef.current = 0;
                  setSwipingSpace(false);
                  if (!didSwipe) {
                    triggerFeedback();
                    insertCharAtCursor(' ', { autoCorrectBefore: true });
                  }
                }}
                onPointerCancel={() => {
                  spaceDragStartXRef.current = null;
                  spaceSwipeStepsAppliedRef.current = 0;
                  setSwipingSpace(false);
                }}
                className={`flex-1 ${keyHeightClass} !text-[12px] font-normal flex items-center justify-center touch-none ${
                  swipingSpace ? themeStyles.activeGlow : themeStyles.key
                }`}
                title="Tap for space, swipe left/right to move cursor"
              >
                <span className={swipingSpace ? 'text-white font-medium' : themeStyles.spaceText}>
                  {swipingSpace ? '‹ · · · ›' : twiMode ? 'English · Twi' : 'English'}
                </span>
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  triggerFeedback();
                  insertCharAtCursor('.', { autoCorrectBefore: true });

                  if (longPressKeyTimerRef.current) clearTimeout(longPressKeyTimerRef.current);
                  longPressKeyTimerRef.current = setTimeout(() => {
                    setAccentPopup({
                      key: '.',
                      options: KEY_LONG_PRESS_VARIANTS['.'],
                      replaceLen: 1,
                    });
                  }, 320);
                }}
                onPointerUp={cancelLetterLongPress}
                onPointerCancel={cancelLetterLongPress}
                onPointerLeave={cancelLetterLongPress}
                className={`w-[8.5%] ${keyHeightClass} font-semibold flex items-center justify-center touch-manipulation active:scale-95 ${themeStyles.fnKey}`}
                aria-label="Period"
              >
                .
              </button>

              <button
                type="button"
                onClick={handleSendClick}
                disabled={!hasText}
                className={`w-[14.5%] ${
                  isMini ? 'h-[31px] sm:h-[33px]' : 'h-[38px] sm:h-[40px]'
                } rounded-full font-bold flex items-center justify-center active:scale-95 disabled:opacity-45 touch-manipulation ${themeStyles.sendBtn}`}
                aria-label={sendLabel}
                title={sendLabel}
              >
                <Send size={16} className="translate-x-[0.5px]" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export default LetChatKeyboard;
