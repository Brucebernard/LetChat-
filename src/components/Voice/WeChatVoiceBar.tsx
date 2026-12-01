import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play, Trash2, X } from 'lucide-react';
import { formatDuration } from '../../utils/mediaUtils';
import { useToast } from '../../context/ToastContext';

const MAX_VOICE_SECONDS = 60;
const BAR_COUNT = 22;

export function WeChatHoldToRecordButton({
  disabled = false,
  onSendVoice,
  onRecordingChange,
  iconColor,
  activeBg = '#7C3AED',
  activeText = '#FFFFFF',
  compact = false,
}: {
  disabled?: boolean;
  onSendVoice: (file: File, durationSeconds: number) => Promise<void> | void;
  onRecordingChange?: (recording: boolean) => void;
  iconColor?: string;
  activeBg?: string;
  activeText?: string;
  compact?: boolean;
}) {
  const { showToast } = useToast();
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [gestureState, setGestureState] = useState<'normal' | 'cancel' | 'delete'>('normal');
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.25));

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const animRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const secondsRef = useRef(0);
  const actionRef = useRef<'send' | 'cancel' | 'delete'>('send');
  const isPressedRef = useRef(false);

  const stopResources = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (animRef.current) {
      cancelAnimationFrame(animRef.current);
      animRef.current = 0;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopResources();
    };
  }, []);

  const finishRecording = (mode: 'send' | 'cancel' | 'delete') => {
    isPressedRef.current = false;
    actionRef.current = mode;
    setRecording(false);
    setGestureState('normal');
    onRecordingChange?.(false);

    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try {
        mediaRecRef.current.stop();
      } catch {
        stopResources();
      }
    } else {
      stopResources();
    }
  };

  const startRecording = async (startX: number, startY: number) => {
    if (disabled || recording) return;
    isPressedRef.current = true;
    actionRef.current = 'send';
    startPointRef.current = { x: startX, y: startY };
    secondsRef.current = 0;
    setSeconds(0);
    setGestureState('normal');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!isPressedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      // Live WebAudio waveform analyser
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (!streamRef.current) return;
            analyser.getByteFrequencyData(dataArray);
            const nextBars: number[] = [];
            for (let i = 0; i < BAR_COUNT; i++) {
              const v = dataArray[i % dataArray.length] || 0;
              nextBars.push(Math.max(0.18, Math.min(1, v / 210)));
            }
            setLevels(nextBars);
            animRef.current = requestAnimationFrame(tick);
          };
          tick();
        }
      } catch {
        // fallback waveform stays animated via timer
      }

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      // 24 kbps mono Opus => ~30 KB per 10 seconds (well under 100 KB)
      let rec: MediaRecorder;
      try {
        rec = mimeType
          ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24_000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 24_000 });
      } catch {
        rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }
      mediaRecRef.current = rec;
      chunksRef.current = [];

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      rec.onstop = async () => {
        const finalAction = actionRef.current;
        const dur = Math.max(1, secondsRef.current);
        const blob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' });
        stopResources();

        if (finalAction === 'cancel') {
          showToast('Voice recording cancelled', 'info');
          return;
        }
        if (finalAction === 'delete') {
          showToast('Voice recording deleted', 'info');
          return;
        }
        if (blob.size < 300 || secondsRef.current < 1) {
          showToast('Hold mic longer to record voice note', 'info');
          return;
        }

        const file = new File([blob], `voice_${Date.now()}.webm`, {
          type: mimeType || 'audio/webm',
        });
        await onSendVoice(file, dur);
      };

      rec.start(100);
      setRecording(true);
      onRecordingChange?.(true);

      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
        if (secondsRef.current >= MAX_VOICE_SECONDS) {
          finishRecording('send');
        }
      }, 1000);
    } catch {
      isPressedRef.current = false;
      setRecording(false);
      onRecordingChange?.(false);
      showToast('Microphone permission denied.', 'error');
    }
  };

  const handlePointerMove = (clientX: number, clientY: number) => {
    if (!recording || !startPointRef.current) return;
    const dy = startPointRef.current.y - clientY; // positive = slid up
    const dx = startPointRef.current.x - clientX; // positive = slid left
    if (dx >= 65) {
      actionRef.current = 'delete';
      setGestureState('delete');
    } else if (dy >= 55) {
      actionRef.current = 'cancel';
      setGestureState('cancel');
    } else {
      actionRef.current = 'send';
      setGestureState('normal');
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          startRecording(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (isPressedRef.current) handlePointerMove(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          if (isPressedRef.current) finishRecording(actionRef.current);
        }}
        onPointerCancel={() => {
          if (isPressedRef.current) finishRecording('cancel');
        }}
        style={{
          backgroundColor: recording ? activeBg : 'transparent',
          color: recording ? activeText : iconColor,
        }}
        className={`${
          compact ? 'min-h-[36px] min-w-[36px]' : 'min-h-[40px] min-w-[40px]'
        } flex items-center justify-center rounded-full select-none touch-none shrink-0 transition ${
          recording ? 'scale-110 shadow-lg shadow-[#7C3AED]/40' : 'hover:opacity-80'
        }`}
        title="Hold to record voice (Slide up to cancel · Slide left to delete)"
        aria-label="Hold to record voice"
      >
        <Mic size={compact ? 18 : 21} />
      </button>

      {/* Centered WeChat-style Floating Voice Recorder Bubble */}
      {recording && (
        <div className="flow-immersive-dark fixed inset-0 z-[80] flex items-center justify-center pointer-events-none px-6 bg-black/25">
          <div
            className={`w-60 rounded-3xl px-5 py-5 shadow-2xl border backdrop-blur-[10px] flex flex-col items-center gap-3 text-center transition-colors duration-150 ${
              gestureState === 'delete' || gestureState === 'cancel'
                ? 'bg-red-600/95 border-red-300 text-white'
                : 'bg-[#0F151C]/92 border-emerald-400/50 text-white'
            }`}
          >
            {/* Center Icon: Green Mic when recording, Trash when cancelling */}
            <div
              className={`w-14 h-14 rounded-full flex items-center justify-center shadow-inner ${
                gestureState === 'delete' || gestureState === 'cancel'
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-500/20 text-emerald-400 border border-emerald-400/40'
              }`}
            >
              {gestureState === 'delete' || gestureState === 'cancel' ? (
                <Trash2 size={26} />
              ) : (
                <Mic size={26} />
              )}
            </div>

            {/* Red dot + Timer */}
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
              <span className="tabular-nums tracking-wider">
                {formatDuration(seconds)} / {formatDuration(MAX_VOICE_SECONDS)}
              </span>
            </div>

            {/* Live Loudness Waveform */}
            <div className="h-10 w-full flex items-center justify-center gap-1 px-1">
              {levels.map((lv, idx) => (
                <span
                  key={idx}
                  className={`w-1 rounded-full transition-all duration-75 ${
                    gestureState === 'normal' ? 'bg-emerald-400' : 'bg-white/90'
                  }`}
                  style={{ height: `${Math.max(20, Math.round(lv * 100))}%` }}
                />
              ))}
            </div>

            <p className="text-xs font-bold">
              {gestureState === 'delete'
                ? 'Release to delete'
                : gestureState === 'cancel'
                  ? 'Release to cancel'
                  : 'Release to send'}
            </p>

            <div className="w-full flex items-center justify-between text-[10px] font-semibold text-white/80 pt-1 border-t border-white/15">
              <span className="flex items-center gap-1">
                <X size={11} /> Slide up to cancel
              </span>
              <span className="flex items-center gap-1">
                <Trash2 size={11} /> Left: Delete
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const WAVE_PATTERN = [0.35, 0.72, 0.48, 0.92, 0.62, 0.4, 0.85, 0.65, 0.45, 0.95, 0.55, 0.78, 0.42, 0.7];

export function VoiceNotePlayer({
  url,
  duration,
  isMine = false,
  compact = false,
}: {
  url: string;
  duration?: number | null;
  isMine?: boolean;
  compact?: boolean;
}) {
  const { showToast } = useToast();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [streamPreload, setStreamPreload] = useState<'none' | 'auto'>('none');
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState(duration || 0);

  useEffect(() => {
    if (duration && duration > 0) setTotalSec(duration);
  }, [duration]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.playbackRate = speed;
    }
  }, [speed]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      setBuffering(false);
    } else {
      // Progressive streaming playback: switch to preload="auto" and start immediately without waiting for full download
      if (streamPreload !== 'auto') {
        setStreamPreload('auto');
        audio.preload = 'auto';
      }
      audio.playbackRate = speed;
      setBuffering(audio.readyState < 3);
      setPlaying(true);
      audio
        .play()
        .then(() => {
          setPlaying(true);
        })
        .catch(() => {
          setPlaying(false);
          setBuffering(false);
        });
    }
  };

  const cycleSpeed = () => {
    setSpeed((prev) => {
      const next = prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1;
      showToast(`Voice speed ${next}x`, 'info');
      return next;
    });
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={() => {
        longPressedRef.current = false;
        clearLongPress();
        longPressTimerRef.current = setTimeout(() => {
          longPressedRef.current = true;
          cycleSpeed();
        }, 450);
      }}
      onPointerUp={() => clearLongPress()}
      onPointerCancel={() => clearLongPress()}
      onPointerLeave={() => clearLongPress()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        cycleSpeed();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (longPressedRef.current) {
          longPressedRef.current = false;
          return;
        }
        togglePlay();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          togglePlay();
        }
      }}
      title="Tap to play · Hold to change speed (1x / 1.5x / 2x)"
      aria-label={`${playing ? 'Pause' : 'Play'} voice message (${formatDuration(totalSec)})`}
      className={`inline-flex items-center gap-2 select-none cursor-pointer transition active:scale-[0.98] ${
        compact
          ? 'px-2.5 py-1.5 min-w-[148px]'
          : 'px-3 py-2 min-w-[164px] max-w-[240px]'
      } ${
        isMine ? 'letchat-bubble-mine' : 'letchat-bubble-theirs'
      }`}
    >
      <audio
        ref={audioRef}
        src={url}
        preload={streamPreload}
        onWaiting={() => {
          if (playing) setBuffering(true);
        }}
        onPlaying={() => {
          setBuffering(false);
          setPlaying(true);
        }}
        onCanPlay={() => setBuffering(false)}
        onPause={() => {
          setBuffering(false);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0 && (!duration || duration <= 0)) {
            setTotalSec(Math.round(d));
          }
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setCurrentSec(Math.floor(el.currentTime));
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setProgress(Math.min(1, el.currentTime / el.duration));
          }
        }}
        onEnded={() => {
          setPlaying(false);
          setBuffering(false);
          setProgress(0);
          setCurrentSec(0);
        }}
        onError={() => {
          setPlaying(false);
          setBuffering(false);
        }}
      />

      {/* Left: Play triangle / Pause / Streaming spinner */}
      <span
        className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center ${
          isMine
            ? 'bg-white/20 text-white'
            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
        }`}
      >
        {buffering && playing ? (
          <Loader2 size={13} className="animate-spin" />
        ) : playing ? (
          <Pause size={13} fill="currentColor" />
        ) : (
          <Play size={13} fill="currentColor" className="ml-0.5" />
        )}
      </span>

      {/* Middle: Waveform bars */}
      <div className="flex-1 flex items-center gap-[2px] h-5 min-w-[68px]">
        {WAVE_PATTERN.map((h, i) => {
          const filled = progress > 0 && i / WAVE_PATTERN.length <= progress;
          return (
            <span
              key={i}
              className={`flex-1 rounded-full transition-all duration-150 ${
                playing ? 'animate-pulse' : ''
              } ${
                isMine
                  ? filled || playing
                    ? 'bg-white'
                    : 'bg-white/45'
                  : filled || playing
                    ? 'bg-emerald-400'
                    : 'bg-emerald-400/35'
              }`}
              style={{
                height: `${Math.round(h * 100)}%`,
                animationDelay: playing ? `${(i % 5) * 90}ms` : undefined,
              }}
            />
          );
        })}
      </div>

      {/* Right: Duration ("0:12") + optional active speed */}
      <span className="text-[11px] font-bold tabular-nums opacity-95 shrink-0 flex items-center gap-1">
        <span>{formatDuration(playing ? currentSec : totalSec)}</span>
        {speed !== 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              cycleSpeed();
            }}
            className="px-1 py-0.5 rounded bg-white/15 text-[9px] font-extrabold leading-none"
          >
            {speed}x
          </button>
        )}
      </span>
    </div>
  );
}
