import React, { createContext, memo, useCallback, useContext, useEffect, useRef, useState } from 'react';
import LetChatKeyboard from '../components/Chats/LetChatKeyboard';
import { useSettings } from './SettingsContext';

export interface ActiveKeyboardField {
  id: string;
  label?: string;
  placeholder?: string;
  text: string;
  cursorPos?: number;
  sendLabel?: string;
  allowEmptySubmit?: boolean;
  isPassword?: boolean;
  targetEl?: HTMLInputElement | HTMLTextAreaElement | null;
  onChange: (nextText: string) => void;
  onSubmit?: (finalText: string) => void;
}

interface KeyboardContextValue {
  openKeyboard: (field: ActiveKeyboardField) => void;
  syncFieldText: (id: string, text: string) => void;
  closeKeyboard: (id?: string) => void;
}

const KeyboardContext = createContext<KeyboardContextValue>({
  openKeyboard: () => {},
  syncFieldText: () => {},
  closeKeyboard: () => {},
});

// External dock store so typing NEVER re-renders KeyboardProvider or <App /> children
interface DockState {
  activeField: ActiveKeyboardField | null;
  cursorPos: number;
}

let dockState: DockState = { activeField: null, cursorPos: 0 };
const dockListeners = new Set<() => void>();
let writingFromDock = false;

function notifyDockListeners() {
  for (const listener of dockListeners) listener();
}

function setDockState(updater: (prev: DockState) => DockState) {
  dockState = updater(dockState);
  notifyDockListeners();
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'tel', 'url', 'password', 'number', '']);

function isSupportedTextElement(
  target: EventTarget | null
): target is HTMLInputElement | HTMLTextAreaElement {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  if (target.dataset.noFlowKeyboard === 'true') return false;

  if (target instanceof HTMLTextAreaElement) {
    return !target.readOnly && !target.disabled;
  }
  if (target instanceof HTMLInputElement) {
    if (target.readOnly || target.disabled) return false;
    const type = (target.type || 'text').toLowerCase();
    return TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function writeValueToReactElement(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
  nextCursor: number
) {
  writingFromDock = true;
  try {
    const proto =
      el instanceof HTMLTextAreaElement
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor?.set) {
      descriptor.set.call(el, nextValue);
    } else {
      el.value = nextValue;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    try {
      el.setSelectionRange(nextCursor, nextCursor);
    } catch {
      // number/email inputs may not support setSelectionRange in all browsers
    }
  } finally {
    writingFromDock = false;
  }
}

function getElementLabel(el: HTMLInputElement | HTMLTextAreaElement): string {
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  if (el.placeholder) {
    return el.placeholder.replace(/\.{3}$/, '').trim();
  }
  return 'Type here';
}

const NOOP = () => {};

export function KeyboardProvider({ children }: { children: React.ReactNode }) {
  const openKeyboard = useCallback((field: ActiveKeyboardField) => {
    setDockState(() => ({
      activeField: field,
      cursorPos:
        typeof field.cursorPos === 'number'
          ? Math.max(0, Math.min(field.text.length, field.cursorPos))
          : field.text.length,
    }));
  }, []);

  const syncFieldText = useCallback((id: string, text: string) => {
    if (writingFromDock) return;
    setDockState((prev) => {
      if (!prev.activeField || prev.activeField.id !== id) return prev;
      if (prev.activeField.text === text) return prev;
      return {
        activeField: { ...prev.activeField, text },
        cursorPos: Math.min(prev.cursorPos, text.length),
      };
    });
  }, []);

  const closeKeyboard = useCallback((id?: string) => {
    setDockState((prev) => {
      if (!prev.activeField) return prev;
      if (id && prev.activeField.id !== id) return prev;
      if (prev.activeField.targetEl) {
        try {
          prev.activeField.targetEl.inputMode = prev.activeField.targetEl.dataset.prevInputMode || '';
        } catch {
          // ignore
        }
      }
      return { activeField: null, cursorPos: 0 };
    });
  }, []);

  return (
    <KeyboardContext.Provider value={{ openKeyboard, syncFieldText, closeKeyboard }}>
      {children}
      <GlobalFlowKeyboardDock />
    </KeyboardContext.Provider>
  );
}

const DockPreviewBar = memo(function DockPreviewBar({
  label,
  placeholder,
  text,
  cursorPos,
  isPassword,
  sendLabel,
  isLightDock,
  onSend,
}: {
  label?: string;
  placeholder?: string;
  text: string;
  cursorPos: number;
  isPassword?: boolean;
  sendLabel: string;
  isLightDock: boolean;
  onSend: () => void;
}) {
  const displayValue = isPassword ? '•'.repeat(text.length) : text;

  return (
    <div
      className={`w-full max-w-[560px] mx-auto px-2.5 py-1 border-t flex items-center gap-2 shrink-0 ${
        isLightDock
          ? 'bg-[#ECEEF2] border-slate-300 text-slate-900'
          : 'bg-[#1B2329] border-white/10 text-white'
      }`}
    >
      <div className="flex-1 min-w-0">
        {label && (
          <p
            className={`text-[9px] font-bold uppercase tracking-wider mb-0.5 truncate ${
              isLightDock ? 'text-[#008069]' : 'text-[#00A884]'
            }`}
          >
            {label}
          </p>
        )}
        <div
          className={`px-3 py-1 rounded-full text-xs min-h-[28px] max-h-10 overflow-y-auto whitespace-pre-wrap break-words flex items-center border ${
            isLightDock
              ? 'bg-white border-slate-300 text-slate-900'
              : 'bg-[#2A3942] border-white/10 text-white'
          }`}
        >
          {displayValue.length === 0 ? (
            <span className={isLightDock ? 'text-slate-400' : 'text-zinc-400'}>
              <span className="inline-block w-[2px] h-3.5 bg-[#00A884] align-middle mr-1" />
              {placeholder || 'Type a message'}
            </span>
          ) : (
            <span>
              <span>{displayValue.slice(0, cursorPos)}</span>
              <span className="inline-block w-[2px] h-3.5 bg-[#00A884] align-middle mx-[0.5px]" />
              <span>{displayValue.slice(cursorPos)}</span>
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          onSend();
        }}
        className="px-3.5 min-h-[30px] rounded-full bg-[#00A884] hover:bg-[#029070] text-white text-xs font-bold shrink-0"
      >
        {sendLabel}
      </button>
    </div>
  );
});

function GlobalFlowKeyboardDock() {
  const { keyboardTheme, keyboardSoundEnabled, keyboardVibrateEnabled } = useSettings();
  const [snapshot, setSnapshot] = useState<DockState>(dockState);
  const textRef = useRef(dockState.activeField?.text || '');
  textRef.current = snapshot.activeField?.text || '';

  useEffect(() => {
    const sync = () => setSnapshot(dockState);
    dockListeners.add(sync);
    return () => {
      dockListeners.delete(sync);
    };
  }, []);

  useEffect(() => {
    const attachDomElement = (el: HTMLInputElement | HTMLTextAreaElement) => {
      if (el.inputMode !== 'none') {
        el.dataset.prevInputMode = el.inputMode || '';
        el.inputMode = 'none';
      }

      const rawVal = el.value || '';
      const selStart =
        typeof el.selectionStart === 'number' ? el.selectionStart : rawVal.length;
      const isPassword = el instanceof HTMLInputElement && el.type.toLowerCase() === 'password';
      const fieldId = el.id ? `dom-${el.id}` : `dom-${el.tagName}-${el.placeholder || 'field'}`;

      setDockState(() => ({
        activeField: {
          id: fieldId,
          label: getElementLabel(el),
          placeholder: el.placeholder || 'Type here...',
          text: rawVal,
          sendLabel: el.form ? 'Go' : 'Done',
          allowEmptySubmit: true,
          isPassword,
          targetEl: el,
          onChange: (nextText) => {
            const curPos = dockState.cursorPos;
            writeValueToReactElement(el, nextText, curPos);
          },
          onSubmit: () => {
            if (el.form) {
              try {
                el.form.requestSubmit();
              } catch {
                // ignore form submission errors
              }
            } else {
              el.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })
              );
            }
          },
        },
        cursorPos: Math.max(0, Math.min(rawVal.length, selStart)),
      }));

      // Only scroll instantaneously if input is obscured by the keyboard dock
      requestAnimationFrame(() => {
        try {
          const rect = el.getBoundingClientRect();
          if (rect.bottom > window.innerHeight - 250) {
            el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
          }
        } catch {
          // ignore
        }
      });
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isSupportedTextElement(e.target)) return;
      attachDomElement(e.target);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isSupportedTextElement(e.target)) return;
      if (document.activeElement === e.target && !dockState.activeField) {
        attachDomElement(e.target);
      }
    };

    const handleNativeSync = (e: Event) => {
      if (writingFromDock) return;
      const target = e.target;
      const current = dockState.activeField;
      if (!current?.targetEl || current.targetEl !== target) return;
      const val = current.targetEl.value || '';
      const pos =
        typeof current.targetEl.selectionStart === 'number'
          ? current.targetEl.selectionStart
          : val.length;
      if (current.text !== val || dockState.cursorPos !== pos) {
        setDockState((prev) =>
          prev.activeField
            ? { activeField: { ...prev.activeField, text: val }, cursorPos: pos }
            : prev
        );
      }
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('pointerup', handlePointerUp, true);
    document.addEventListener('input', handleNativeSync, true);
    document.addEventListener('keyup', handleNativeSync, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
      document.removeEventListener('input', handleNativeSync, true);
      document.removeEventListener('keyup', handleNativeSync, true);
    };
  }, []);

  const handleChangeText = useCallback((nextText: string, nextCursor: number) => {
    const active = dockState.activeField;
    if (!active) return;
    dockState = {
      activeField: { ...active, text: nextText },
      cursorPos: nextCursor,
    };
    notifyDockListeners();
    if (active.targetEl) {
      writeValueToReactElement(active.targetEl, nextText, nextCursor);
    } else {
      active.onChange(nextText);
    }
  }, []);

  const handleMoveCursor = useCallback((delta: number) => {
    setDockState((prev) => {
      if (!prev.activeField) return prev;
      const nextPos = Math.max(0, Math.min(prev.activeField.text.length, prev.cursorPos + delta));
      if (prev.activeField.targetEl) {
        try {
          prev.activeField.targetEl.setSelectionRange(nextPos, nextPos);
        } catch {
          // ignore
        }
      }
      return { ...prev, cursorPos: nextPos };
    });
  }, []);

  const handleDismiss = useCallback(() => {
    const targetEl = dockState.activeField?.targetEl;
    if (targetEl) {
      try {
        targetEl.inputMode = targetEl.dataset.prevInputMode || '';
      } catch {
        // ignore
      }
    }
    setDockState(() => ({ activeField: null, cursorPos: 0 }));
  }, []);

  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dockState.activeField) {
        handleDismiss();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [handleDismiss]);

  const handleSend = useCallback(
    (finalText: string) => {
      const active = dockState.activeField;
      if (!active) return;
      if (active.targetEl) {
        writeValueToReactElement(active.targetEl, finalText, finalText.length);
      } else {
        active.onChange(finalText);
      }
      active.onSubmit?.(finalText);
      handleDismiss();
    },
    [handleDismiss]
  );

  const handlePreviewSend = useCallback(() => {
    handleSend(textRef.current);
  }, [handleSend]);

  const { activeField, cursorPos } = snapshot;
  if (!activeField) return null;

  const isLightDock = keyboardTheme === 'light';

  return (
    <div
      onMouseDown={(e) => {
        if (e.target instanceof HTMLElement && e.target.closest('input,textarea')) return;
        e.preventDefault();
      }}
      style={{ contain: 'layout style paint', transform: 'translateZ(0)' }}
      className={`fixed inset-x-0 bottom-0 z-[80] w-full flex flex-col ${
        isLightDock ? 'bg-[#D6DAE0] text-slate-900' : 'bg-[#141A1E] text-white'
      }`}
    >
      <DockPreviewBar
        label={activeField.label}
        placeholder={activeField.placeholder}
        text={activeField.text}
        cursorPos={cursorPos}
        isPassword={activeField.isPassword}
        sendLabel={activeField.sendLabel || 'Done'}
        isLightDock={isLightDock}
        onSend={handlePreviewSend}
      />

      <LetChatKeyboard
        visible
        compactMode
        sendLabel={activeField.sendLabel || 'Done'}
        allowEmptySend={activeField.allowEmptySubmit ?? true}
        text={activeField.text}
        cursorPos={cursorPos}
        theme={keyboardTheme}
        soundEnabled={keyboardSoundEnabled}
        vibrateEnabled={keyboardVibrateEnabled}
        recordingVoice={false}
        onChangeText={handleChangeText}
        onMoveCursor={handleMoveCursor}
        onSend={handleSend}
        onSelectGif={NOOP}
        onOpenStickers={NOOP}
        onToggleVoiceRecord={NOOP}
        onOpenVoiceFile={NOOP}
        onCamera={NOOP}
        onShareLocation={NOOP}
        onDismiss={handleDismiss}
      />
    </div>
  );
}

export const useFlowKeyboard = () => useContext(KeyboardContext);
