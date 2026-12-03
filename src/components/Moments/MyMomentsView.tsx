import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Plus,
  Pin,
  PinOff,
  Trash2,
  Heart,
  MessageCircle,
  Video,
  Image as ImageIcon,
  Camera,
  Upload,
  RefreshCw,
  Square,
  Circle,
  X,
  FolderOpen,
  Music2,
  Globe,
  Users,
  Lock,
  Save,
  Send,
  Keyboard,
  Scissors,
  Sparkles,
  Type,
  Sliders,
  Play,
  Pause,
  Sticker,
  Volume2,
  VolumeX,
  AlertTriangle,
} from 'lucide-react';
import MusicPickerSheet, { MusicTrack } from './MusicPickerSheet';
import { supabase, uploadWithProgress } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { useFlowKeyboard } from '../../context/KeyboardContext';
import {
  compressImage,
  compressVideoForNetwork,
  formatDuration,
  formatEta,
  getVideoMetadata,
  MediaOverlayText,
  renderEditedImageFile,
  trimVideoSegment,
} from '../../utils/mediaUtils';
import { parseAudioTrimBounds, playTrack, stopTrack } from '../../lib/audiusPlayer';
import { extractChronicleImages, getUsernameHandle } from '../../utils/appCache';
import { VerifiedNameBadge } from '../Common/VerifiedBadge';
import { MomentDraft, MomentItem, MomentVisibility } from '../../types';
import {
  createOriginalSound,
  deriveFallbackAudioUrl,
  detectVideoHasAudio,
  useOriginalSound,
} from '../../utils/originalSoundService';
import {
  analyzeExternalAppVideo,
  detectExternalAppByFilename,
  getSupportedVideoMimeType,
  mimeTypeToExtension,
} from '../../utils/videoBranding';

function isValidUuid(val?: string | null): boolean {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

interface EditorFilterPreset {
  id: string;
  label: string;
  css: string;
  swatch: string;
}

const EDITOR_FILTERS: EditorFilterPreset[] = [
  { id: 'normal', label: 'Normal', css: 'none', swatch: 'from-zinc-600 to-zinc-800' },
  {
    id: 'golden',
    label: 'Golden',
    css: 'sepia(0.28) saturate(1.38) contrast(1.06) brightness(1.05)',
    swatch: 'from-amber-300 to-amber-600',
  },
  {
    id: 'vivid',
    label: 'Vivid',
    css: 'saturate(1.48) contrast(1.12) brightness(1.02)',
    swatch: 'from-pink-500 to-cyan-400',
  },
  {
    id: 'cool',
    label: 'Cool',
    css: 'hue-rotate(15deg) saturate(1.15) contrast(1.06)',
    swatch: 'from-cyan-400 to-blue-600',
  },
  {
    id: 'cinema',
    label: 'Cinema',
    css: 'contrast(1.22) saturate(0.86) brightness(0.95)',
    swatch: 'from-indigo-500 to-slate-900',
  },
  {
    id: 'mono',
    label: 'B&W',
    css: 'grayscale(1) contrast(1.16)',
    swatch: 'from-zinc-200 to-zinc-700',
  },
];

const OVERLAY_COLORS = ['#FFFFFF', '#FDE047', '#00E5FF', '#FE2C55', '#C084FC'];
const EDITOR_STICKERS = ['🔥', '❤️', '😂', '🇬🇭', '✨', '👑', '💯', '🎶', '⚡', '🎉'];
const AUDIO_WAVE_BARS = [35, 68, 48, 88, 56, 94, 42, 76, 62, 90, 50, 82, 40, 72, 95, 58, 84, 46, 74, 60, 86, 52, 66, 44];

const MAX_VIDEO_SECONDS = 900; // 15 minutes
const RECORD_PRESETS = [
  { label: '15s', sec: 15 },
  { label: '60s', sec: 60 },
  { label: '3m', sec: 180 },
  { label: '10m', sec: 600 },
  { label: '15m', sec: 900 },
];

export function getMomentDraftsKey(userId: string): string {
  return `letchat_moment_drafts_${userId}`;
}

export function loadMomentDrafts(userId: string): MomentDraft[] {
  try {
    const raw = localStorage.getItem(getMomentDraftsKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as MomentDraft[]) : [];
  } catch {
    return [];
  }
}

export function saveMomentDrafts(userId: string, drafts: MomentDraft[]): void {
  localStorage.setItem(getMomentDraftsKey(userId), JSON.stringify(drafts));
}

function parseHashtags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,]+/)
        .map((t) => t.replace(/^#+/, '').trim().toLowerCase())
        .filter((t) => t.length > 0 && t.length <= 32)
    )
  ).slice(0, 12);
}

function dataUrlToFile(dataUrl: string, fileName: string): File {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const bin = atob(base64 || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mime });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read media'));
    reader.readAsDataURL(blob);
  });
}

interface CreateMomentModalProps {
  initialDraft?: MomentDraft | null;
  initialSound?: MusicTrack | null;
  initialMode?: 'camera' | 'upload';
  onClose: () => void;
  onPublished: (moment: MomentItem) => void;
  onDraftSaved: () => void;
}

export function CreateMomentModal({
  initialDraft = null,
  initialSound = null,
  initialMode = 'camera',
  onClose,
  onPublished,
  onDraftSaved,
}: CreateMomentModalProps) {
  const { session, profile } = useAuth();
  const activeUserId = profile?.id || session?.user?.id || '';
  const { lowDataMode, isSlowNetwork } = useSettings();
  const { showToast } = useToast();
  const { openKeyboard } = useFlowKeyboard();

  const [mode, setMode] = useState<'camera' | 'upload'>(
    initialDraft?.mediaDataUrl ? 'upload' : initialMode
  );
  const [cameraCaptureType, setCameraCaptureType] = useState<'video' | 'photo'>('video');
  const [caption, setCaption] = useState(initialDraft?.caption || '');
  const [hashtagsText, setHashtagsText] = useState(initialDraft?.hashtagsText || '');
  const [musicName, setMusicName] = useState(
    initialSound
      ? (initialSound.isOriginalSound
          ? initialSound.title
          : `${initialSound.title} — ${initialSound.artist}`
        ).slice(0, 80)
      : initialDraft?.musicName || 'Original Sound'
  );
  const [visibility, setVisibility] = useState<MomentVisibility>(
    initialDraft?.visibility || 'everyone'
  );
  const [category, setCategory] = useState(initialDraft?.category || 'General');
  const [showMusicSheet, setShowMusicSheet] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<MusicTrack | null>(() => {
    if (initialSound) return initialSound;
    if (initialDraft?.audioUrl) {
      return {
        id: initialDraft.soundId || `draft_sound_${initialDraft.id}`,
        soundId: initialDraft.soundId || undefined,
        artist: 'Sound',
        title: initialDraft.musicName || 'Original Sound',
        category: 'Saved Sound',
        cover: '',
        previewUrl: initialDraft.audioUrl,
        duration: 30,
      };
    }
    return null;
  });

  // TikTok-style Photo & Video Editor state
  const [editorTool, setEditorTool] = useState<'none' | 'filters' | 'text' | 'stickers'>('filters');
  const [selectedFilterId, setSelectedFilterId] = useState<string>('normal');
  const [brightnessPct, setBrightnessPct] = useState<number>(100);
  const [overlayTextValue, setOverlayTextValue] = useState<string>('');
  const [overlayTextColor, setOverlayTextColor] = useState<string>('#FFFFFF');
  const [overlayTextPos, setOverlayTextPos] = useState<'top' | 'center' | 'bottom'>('center');
  const [editorStickers, setEditorStickers] = useState<string[]>([]);

  // Audio Trimming Studio state
  const initTrim = initialSound?.previewUrl
    ? parseAudioTrimBounds(initialSound.previewUrl)
    : { baseUrl: '', startSec: 0, endSec: null };
  const initialTotalAudioSec = Math.max(15, Math.round(initialSound?.duration || 30));
  const [audioTotalDuration, setAudioTotalDuration] = useState<number>(initialTotalAudioSec);
  const [audioTrimStart, setAudioTrimStart] = useState<number>(initTrim.startSec || 0);
  const [audioTrimEnd, setAudioTrimEnd] = useState<number>(
    initTrim.endSec !== null ? Math.min(initialTotalAudioSec, initTrim.endSec) : initialTotalAudioSec
  );
  const [audioTrimPlaying, setAudioTrimPlaying] = useState<boolean>(false);
  const [showAudioTrimmer, setShowAudioTrimmer] = useState<boolean>(Boolean(initialSound));
  const [photoAudioPlaying, setPhotoAudioPlaying] = useState<boolean>(false);
  const [mixVideoOriginalAudio, setMixVideoOriginalAudio] = useState<boolean>(false);
  const audioPreviewReqRef = useRef(0);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const attachedAudioRef = useRef<HTMLAudioElement | null>(null);

  const [mediaFile, setMediaFile] = useState<File | null>(() => {
    if (initialDraft?.mediaDataUrl && initialDraft.fileName) {
      try {
        return dataUrlToFile(initialDraft.mediaDataUrl, initialDraft.fileName);
      } catch {
        return null;
      }
    }
    return null;
  });
  const [imageFiles, setImageFiles] = useState<File[]>(() => {
    if (initialDraft?.mediaItems && initialDraft.mediaItems.length > 0) {
      return initialDraft.mediaItems
        .map((d, i) => {
          try {
            return dataUrlToFile(d, `chronicle_photo_${i}.jpg`);
          } catch {
            return null;
          }
        })
        .filter((f): f is File => Boolean(f));
    }
    if (initialDraft?.mediaType === 'image' && initialDraft?.mediaDataUrl && initialDraft.fileName) {
      try {
        return [dataUrlToFile(initialDraft.mediaDataUrl, initialDraft.fileName)];
      } catch {
        return [];
      }
    }
    return [];
  });
  const [imagePreviews, setImagePreviews] = useState<string[]>(() => {
    if (initialDraft?.mediaItems && initialDraft.mediaItems.length > 0) {
      return initialDraft.mediaItems;
    }
    if (initialDraft?.mediaType === 'image' && initialDraft?.mediaDataUrl) {
      return [initialDraft.mediaDataUrl];
    }
    return [];
  });
  const [mediaType, setMediaType] = useState<'image' | 'video' | null>(
    initialDraft?.mediaType || null
  );
  const [mediaDuration, setMediaDuration] = useState<number>(initialDraft?.duration || 0);
  const [previewUrl, setPreviewUrl] = useState<string>(initialDraft?.mediaDataUrl || '');

  // Live Camera Recorder state (up to 15 min)
  const [selectedPresetSec, setSelectedPresetSec] = useState<number>(60);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [cameraReady, setCameraReady] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [compressPct, setCompressPct] = useState<number | null>(null);
  const [compressStageText, setCompressStageText] = useState<string>('Preparing media...');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadEtaText, setUploadEtaText] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  // Auto-save draft & external app video protection state
  const activeDraftIdRef = useRef<string>(initialDraft?.id || `autosave_${Date.now()}`);
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved'>(
    initialDraft ? 'saved' : 'idle'
  );
  const wasPublishedRef = useRef(false);
  const mediaOriginRef = useRef<'camera' | 'upload'>(initialDraft?.mediaDataUrl ? 'upload' : 'camera');
  const [externalWarning, setExternalWarning] = useState<string | null>(null);

  // Built-in Video Trimmer state
  const [trimTarget, setTrimTarget] = useState<{
    file: File;
    url: string;
    duration: number;
  } | null>(null);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(900);
  const [trimming, setTrimming] = useState(false);
  const trimVideoRef = useRef<HTMLVideoElement | null>(null);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const recordDurationRef = useRef(0);

  const activeFilterCss = useMemo(() => {
    const preset = EDITOR_FILTERS.find((f) => f.id === selectedFilterId);
    const parts: string[] = [];
    if (preset && preset.css !== 'none') parts.push(preset.css);
    if (brightnessPct !== 100) parts.push(`brightness(${(brightnessPct / 100).toFixed(2)})`);
    return parts.length > 0 ? parts.join(' ') : 'none';
  }, [selectedFilterId, brightnessPct]);

  const activeOverlayPayload: MediaOverlayText | null = useMemo(
    () =>
      overlayTextValue.trim()
        ? { text: overlayTextValue.trim(), color: overlayTextColor, position: overlayTextPos }
        : null,
    [overlayTextValue, overlayTextColor, overlayTextPos]
  );

  const attachedAudioBaseUrl = useMemo(() => {
    const raw = selectedTrack?.previewUrl || '';
    if (!raw) return '';
    return parseAudioTrimBounds(raw).baseUrl || raw;
  }, [selectedTrack?.previewUrl]);

  const stopAttachedAudio = () => {
    const el = attachedAudioRef.current;
    if (el) {
      el.pause();
    }
    setPhotoAudioPlaying(false);
  };

  const syncAttachedAudioToTime = (offsetSec = 0) => {
    const el = attachedAudioRef.current;
    if (!el || !attachedAudioBaseUrl) return;
    const span = Math.max(1, audioTrimEnd - audioTrimStart);
    const target = audioTrimStart + (Math.max(0, offsetSec) % span);
    try {
      if (Math.abs(el.currentTime - target) > 0.35) {
        el.currentTime = target;
      }
    } catch {
      // ignore seek before metadata loads
    }
  };

  const stopAudioTrimPreview = () => {
    audioPreviewReqRef.current += 1;
    stopTrack();
    setAudioTrimPlaying(false);
    stopAttachedAudio();
  };

  const stopCameraStream = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try {
        mediaRecRef.current.stop();
      } catch {
        // ignore
      }
    }
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setCameraReady(false);
    setIsRecording(false);
  };

  useEffect(() => {
    if (mode !== 'camera' || previewUrl) {
      stopCameraStream();
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: cameraCaptureType === 'video',
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.muted = true;
          liveVideoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch {
        showToast('Camera unavailable or permission denied. Choose a file to edit.', 'info');
        setMode('upload');
      }
    })();

    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [mode, facingMode, previewUrl, cameraCaptureType, showToast]);

  useEffect(() => {
    return () => {
      stopCameraStream();
      stopAudioTrimPreview();
    };
  }, []);

  const captureCameraPhoto = () => {
    const vid = liveVideoRef.current;
    if (!vid || !cameraReady) return;
    const w = vid.videoWidth || 720;
    const h = vid.videoHeight || 1280;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (activeFilterCss !== 'none' && 'filter' in ctx) {
      ctx.filter = activeFilterCss;
    }
    ctx.drawImage(vid, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `moment_photo_${Date.now()}.jpg`, { type: 'image/jpeg' });
        const objUrl = URL.createObjectURL(blob);
        mediaOriginRef.current = 'camera';
        setExternalWarning(null);
        setMediaFile(file);
        setImageFiles([file]);
        setImagePreviews([objUrl]);
        setMediaType('image');
        setMediaDuration(0);
        setPreviewUrl(objUrl);
        stopCameraStream();
      },
      'image/jpeg',
      0.92
    );
  };

  const startRecording = () => {
    const stream = cameraStreamRef.current;
    if (!stream || isRecording) return;

    const mimeType = getSupportedVideoMimeType();

    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 900_000 })
      : new MediaRecorder(stream);

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setIsRecording(false);
      const outMime = recorder.mimeType || mimeType || 'video/webm';
      const outExt = mimeTypeToExtension(outMime);
      const blob = new Blob(chunks, { type: outMime });
      if (blob.size > 0) {
        const file = new File([blob], `chronicle_${Date.now()}.${outExt}`, {
          type: outMime,
        });
        const objUrl = URL.createObjectURL(blob);
        mediaOriginRef.current = 'camera';
        setExternalWarning(null);
        setImageFiles([]);
        setImagePreviews([]);
        setMediaFile(file);
        setMediaType('video');
        setMediaDuration(Math.max(1, recordDurationRef.current));
        setPreviewUrl(objUrl);
      }
      stopCameraStream();
    };

    mediaRecRef.current = recorder;
    recordDurationRef.current = 0;
    setRecordSeconds(0);
    setIsRecording(true);
    recorder.start(250);

    const startedAt = Date.now();
    recordTimerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      recordDurationRef.current = elapsed;
      setRecordSeconds(elapsed);
      if (elapsed >= Math.min(MAX_VIDEO_SECONDS, selectedPresetSec)) {
        if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
          mediaRecRef.current.stop();
        }
      }
    }, 250);
  };

  const stopRecording = () => {
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop();
    }
  };

  const clearBlockedExternalVideo = (sourceLabel: string, objectUrlToRevoke?: string) => {
    if (objectUrlToRevoke && objectUrlToRevoke.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(objectUrlToRevoke);
      } catch {
        // ignore revoke error
      }
    }
    stopAudioTrimPreview();
    setMediaFile(null);
    setImageFiles([]);
    setImagePreviews([]);
    setMediaType(null);
    setMediaDuration(0);
    setPreviewUrl('');
    setExternalWarning(
      `${sourceLabel} video detected and automatically deleted. Chronicles only accepts original camera recordings or clean unwatermarked videos.`
    );
    showToast(`${sourceLabel} video removed automatically`, 'error');
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const pickedList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (pickedList.length === 0) return;

    const firstFile = pickedList[0];
    const lowerName = firstFile.name.toLowerCase();
    const isVideoFile =
      firstFile.type.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v|3gp|mkv|avi)$/i.test(lowerName);
    const imageCandidates = pickedList.filter(
      (f) =>
        f.type.startsWith('image/') ||
        /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/i.test(f.name.toLowerCase())
    );

    if (isVideoFile) {
      setExternalWarning(null);
      mediaOriginRef.current = 'upload';
      const nameSource = detectExternalAppByFilename(firstFile.name);
      if (nameSource) {
        clearBlockedExternalVideo(nameSource);
        return;
      }

      const meta = await getVideoMetadata(firstFile);
      if (meta.duration > MAX_VIDEO_SECONDS) {
        showToast('Video too long - max is 15 minutes. Please trim it.', 'info');
        const trimUrl = URL.createObjectURL(firstFile);
        setTrimTarget({ file: firstFile, url: trimUrl, duration: meta.duration });
        setTrimStart(0);
        setTrimEnd(Math.min(meta.duration, MAX_VIDEO_SECONDS));
        return;
      }

      const vidObjUrl = URL.createObjectURL(firstFile);
      setImageFiles([]);
      setImagePreviews([]);
      setMediaFile(firstFile);
      setMediaType('video');
      setMediaDuration(meta.duration || 0);
      setPreviewUrl(vidObjUrl);

      // Scan for external app watermarks (TikTok, Reels, CapCut, Shorts, etc.) — auto-delete if detected
      analyzeExternalAppVideo(firstFile)
        .then((analysis) => {
          if (analysis.hasExternalWatermark || analysis.matchedSourceName) {
            clearBlockedExternalVideo(
              analysis.matchedSourceName || 'External Social App',
              vidObjUrl
            );
          }
        })
        .catch(() => {});
    } else if (imageCandidates.length > 0) {
      setExternalWarning(null);
      mediaOriginRef.current = 'upload';
      const remainingSlots = Math.max(0, 9 - (mediaType === 'image' ? imageFiles.length : 0));
      const slice = imageCandidates.slice(0, remainingSlots || 9);
      const compressedList = await Promise.all(
        slice.map(async (imgFile) => {
          try {
            return await compressImage(imgFile, { lowDataMode, isSlowNetwork });
          } catch {
            return imgFile;
          }
        })
      );
      const nextUrls = compressedList.map((f) => URL.createObjectURL(f));
      const baseFiles = mediaType === 'image' && imageFiles.length < 9 ? imageFiles : [];
      const baseUrls = mediaType === 'image' && imagePreviews.length < 9 ? imagePreviews : [];
      const mergedFiles = [...baseFiles, ...compressedList].slice(0, 9);
      const mergedUrls = [...baseUrls, ...nextUrls].slice(0, 9);
      setImageFiles(mergedFiles);
      setImagePreviews(mergedUrls);
      setMediaFile(mergedFiles[0] || null);
      setMediaType('image');
      setMediaDuration(0);
      setPreviewUrl(mergedUrls[0] || '');
    } else {
      showToast('Please select photo or video files', 'error');
    }
  };

  const handleApplyTrim = async () => {
    if (!trimTarget || trimming) return;
    const clampedEnd = Math.min(trimTarget.duration, Math.max(trimStart + 1, trimEnd));
    const finalEnd = Math.min(trimStart + MAX_VIDEO_SECONDS, clampedEnd);
    setTrimming(true);
    setCompressPct(1);
    try {
      const trimmedFile = await trimVideoSegment(
        trimTarget.file,
        trimStart,
        finalEnd,
        (p) => setCompressPct(p),
        {
          filterCss: activeFilterCss,
          overlayText: activeOverlayPayload,
          stickers: editorStickers,
        }
      );
      URL.revokeObjectURL(trimTarget.url);
      setTrimTarget(null);
      setMediaFile(trimmedFile);
      setMediaType('video');
      setMediaDuration(Math.max(1, Math.round(finalEnd - trimStart)));
      setPreviewUrl(URL.createObjectURL(trimmedFile));
      showToast('Video clip trimmed!', 'success');
    } catch {
      showToast('Could not trim video clip.', 'error');
    } finally {
      setTrimming(false);
      setCompressPct(null);
    }
  };

  const toggleAudioTrimPreview = () => {
    if (audioTrimPlaying) {
      stopAudioTrimPreview();
      return;
    }
    const sourceTrack = selectedTrack;
    const videoAudioSrc = mediaType === 'video' && previewUrl ? previewUrl : '';
    const candidateUrl = sourceTrack?.previewUrl || videoAudioSrc;
    if (!candidateUrl) {
      showToast('Pick a sound or record a video first to preview trim.', 'info');
      return;
    }

    stopAttachedAudio();
    audioPreviewReqRef.current += 1;
    const reqId = audioPreviewReqRef.current;
    const resolvedUrl = parseAudioTrimBounds(candidateUrl).baseUrl || candidateUrl;

    setAudioTrimPlaying(true);
    const audio = playTrack(
      resolvedUrl,
      () => {
        if (audioPreviewReqRef.current === reqId) setAudioTrimPlaying(false);
      },
      {
        startSec: audioTrimStart,
        endSec: audioTrimEnd,
        loopSegment: true,
      }
    );
    audio.onloadedmetadata = () => {
      if (audioPreviewReqRef.current !== reqId) return;
      if (Number.isFinite(audio.duration) && audio.duration > 3) {
        const total = Math.round(audio.duration);
        setAudioTotalDuration(total);
        setAudioTrimEnd((prev) => Math.min(total, Math.max(audioTrimStart + 2, prev)));
      }
    };
  };

  const buildAndPersistDraft = async (
    notifyParent = false,
    allowEmpty = false
  ): Promise<MomentDraft | null> => {
    if (!activeUserId) return null;
    const hasContent = Boolean(
      caption.trim() ||
        hashtagsText.trim() ||
        mediaFile ||
        previewUrl ||
        selectedTrack ||
        overlayTextValue.trim()
    );
    if (!hasContent && !allowEmpty) return null;

    let mediaDataUrl: string | null = null;
    if (mediaFile) {
      if (mediaFile.size <= 3.5 * 1024 * 1024) {
        try {
          mediaDataUrl = await blobToDataUrl(mediaFile);
        } catch {
          mediaDataUrl = null;
        }
      }
    } else if (previewUrl.startsWith('data:')) {
      mediaDataUrl = previewUrl;
    }

    let mediaItems: string[] | undefined;
    if (mediaType === 'image' && imageFiles.length > 1) {
      const encoded: string[] = [];
      for (const f of imageFiles.slice(0, 9)) {
        if (f.size <= 1.2 * 1024 * 1024) {
          try {
            encoded.push(await blobToDataUrl(f));
          } catch {
            // skip oversized draft item
          }
        }
      }
      if (encoded.length > 0) mediaItems = encoded;
    }

    const existing = loadMomentDrafts(activeUserId);
    const nextDraft: MomentDraft = {
      id: activeDraftIdRef.current,
      caption: caption.trim(),
      hashtagsText,
      musicName: musicName.trim() || 'Original Sound',
      soundId: selectedTrack?.soundId || null,
      audioUrl: selectedTrack?.previewUrl || null,
      visibility,
      category,
      mediaType,
      mediaDataUrl,
      mediaItems,
      fileName: mediaFile?.name || initialDraft?.fileName || null,
      duration: mediaDuration || undefined,
      updatedAt: new Date().toISOString(),
    };

    const merged = [nextDraft, ...existing.filter((d) => d.id !== nextDraft.id)].slice(0, 12);
    try {
      saveMomentDrafts(activeUserId, merged);
    } catch {
      nextDraft.mediaDataUrl = null;
      nextDraft.mediaItems = undefined;
      try {
        saveMomentDrafts(
          activeUserId,
          [nextDraft, ...existing.filter((d) => d.id !== nextDraft.id)].slice(0, 12)
        );
      } catch {
        return null;
      }
    }
    if (notifyParent) onDraftSaved();
    return nextDraft;
  };

  // Quiet background auto-save draft while editing (localStorage only, never posts empty rows to moments table)
  useEffect(() => {
    if (!activeUserId || submitting || wasPublishedRef.current) return;
    const hasContent = Boolean(
      caption.trim() ||
        hashtagsText.trim() ||
        mediaFile ||
        previewUrl ||
        selectedTrack ||
        overlayTextValue.trim()
    );
    if (!hasContent) {
      setAutoSaveStatus('idle');
      return;
    }

    setAutoSaveStatus('saving');
    const timer = setTimeout(async () => {
      if (wasPublishedRef.current || submitting) return;
      const saved = await buildAndPersistDraft(true, false);
      if (saved) setAutoSaveStatus('saved');
    }, 1100);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeUserId,
    caption,
    hashtagsText,
    musicName,
    selectedTrack,
    visibility,
    category,
    mediaFile,
    mediaType,
    mediaDuration,
    previewUrl,
    overlayTextValue,
    submitting,
  ]);

  const handleSaveDraft = async () => {
    if (!activeUserId) {
      onClose();
      return;
    }
    // Allow saving drafts quietly in the background even when empty (TikTok style)
    const saved = await buildAndPersistDraft(true, true);
    if (saved) {
      wasPublishedRef.current = true;
      showToast('Saved to Drafts', 'info');
    }
    onClose();
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUserId) {
      showToast('Please sign in before posting a Chronicle.', 'info');
      return;
    }
    const preTags = parseHashtags(hashtagsText);
    const hasPublishableInput = Boolean(
      mediaFile ||
        imageFiles.length > 0 ||
        previewUrl ||
        caption.trim() ||
        overlayTextValue.trim() ||
        preTags.length > 0
    );
    if (!hasPublishableInput) {
      await buildAndPersistDraft(true, true);
      wasPublishedRef.current = true;
      showToast('Saved quietly to Drafts — add media or a caption to post', 'info');
      onClose();
      return;
    }

    stopAudioTrimPreview();
    setSubmitting(true);
    try {
      let uploadedUrl: string | null = null;
      let uploadedMediaField: string | null = null;
      let fileToUpload = mediaFile;

      // Recover File from previewUrl if resuming a draft or blob preview where File wasn't hydrated
      if (!fileToUpload && previewUrl && imageFiles.length === 0) {
        try {
          if (previewUrl.startsWith('data:')) {
            fileToUpload = dataUrlToFile(
              previewUrl,
              initialDraft?.fileName ||
                (mediaType === 'video' ? `chronicle_${Date.now()}.webm` : `chronicle_${Date.now()}.jpg`)
            );
          } else {
            const resp = await fetch(previewUrl);
            const recoveredBlob = await resp.blob();
            if (recoveredBlob.size > 0) {
              const fallbackExt = mediaType === 'video' ? 'mp4' : 'jpg';
              fileToUpload = new File(
                [recoveredBlob],
                initialDraft?.fileName || `chronicle_${Date.now()}.${fallbackExt}`,
                { type: recoveredBlob.type || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg') }
              );
            }
          }
        } catch {
          fileToUpload = null;
        }
      }

      // Enforce external video block right before upload — auto-delete if external app video detected
      if (fileToUpload && mediaType === 'video' && mediaOriginRef.current === 'upload') {
        const nameSource = detectExternalAppByFilename(fileToUpload.name);
        if (nameSource) {
          clearBlockedExternalVideo(nameSource, previewUrl);
          return;
        }
        const check = await analyzeExternalAppVideo(fileToUpload).catch(() => null);
        if (check?.hasExternalWatermark || check?.matchedSourceName) {
          clearBlockedExternalVideo(check.matchedSourceName || 'External Social App', previewUrl);
          return;
        }
      }

      const videoHasAudio =
        fileToUpload && mediaType === 'video' && !selectedTrack
          ? await detectVideoHasAudio(fileToUpload).catch(() => true)
          : true;

      const hasVideoEdits =
        activeFilterCss !== 'none' || Boolean(activeOverlayPayload) || editorStickers.length > 0;

      if (mediaType === 'image' && imageFiles.length > 1) {
        // Multi-photo WeChat-style Chronicle upload (up to 9 images concurrently)
        setUploadPct(5);
        setUploadEtaText('');
        const batchUrls = await Promise.all(
          imageFiles.slice(0, 9).map(async (img, idx) => {
            const ext = (img.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
            const storagePath = `moments/${activeUserId}/${Date.now()}_${idx}.${ext}`;
            return uploadWithProgress('letchat-media', storagePath, img, (pct) => {
              if (idx === 0) setUploadPct(pct);
            });
          })
        );
        uploadedUrl = batchUrls[0] || null;
        uploadedMediaField = JSON.stringify(batchUrls);
        setUploadPct(null);
        setUploadEtaText('');
      } else {
        // Bake photo edits only for single picture
        if (fileToUpload && mediaType === 'image') {
          try {
            fileToUpload = await renderEditedImageFile(fileToUpload, {
              filterCss: activeFilterCss,
              overlayText: activeOverlayPayload,
              stickers: editorStickers,
              lowDataMode,
              isSlowNetwork,
            });
          } catch {
            // Upload original image file if canvas decode fails on a device codec
          }
        }

        // Fast direct upload for videos: skip slow foreground canvas re-encoding unless user edited or file > 35MB
        const hugeThreshold = 35 * 1024 * 1024;
        if (
          fileToUpload &&
          mediaType === 'video' &&
          (hasVideoEdits || (fileToUpload.size > hugeThreshold && mediaDuration <= 90))
        ) {
          try {
            setCompressStageText('Applying edits...');
            setCompressPct(1);
            fileToUpload = await compressVideoForNetwork(
              fileToUpload,
              {
                lowDataMode,
                isSlowNetwork,
                filterCss: activeFilterCss,
                overlayText: activeOverlayPayload,
                stickers: editorStickers,
              },
              (pct) => setCompressPct(pct)
            );
          } catch {
            // Fall back gracefully to original video
          } finally {
            setCompressPct(null);
          }
        }

        if (fileToUpload) {
          const rawExt = (fileToUpload.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const safeExt =
            mediaType === 'video'
              ? ['mp4', 'webm', 'mov', 'm4v'].includes(rawExt)
                ? rawExt
                : fileToUpload.type.includes('mp4')
                  ? 'mp4'
                  : 'webm'
              : ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(rawExt)
                ? rawExt
                : 'jpg';
          const storagePath = `moments/${activeUserId}/${Date.now()}.${safeExt}`;
          setUploadPct(1);
          setUploadEtaText('');
          uploadedUrl = await uploadWithProgress('letchat-media', storagePath, fileToUpload, (pct, meta) => {
            setUploadPct(pct);
            setUploadEtaText(formatEta(meta?.etaSeconds));
          });
          uploadedMediaField = uploadedUrl;
          setUploadPct(null);
          setUploadEtaText('');
        }
      }

      const isTrimmedAudio =
        audioTrimStart > 0 || (audioTrimEnd > audioTrimStart && audioTrimEnd < audioTotalDuration);
      const trimmedAudioUrl = selectedTrack?.previewUrl
        ? isTrimmedAudio
          ? `${parseAudioTrimBounds(selectedTrack.previewUrl).baseUrl}#t=${Math.floor(audioTrimStart)},${Math.ceil(audioTrimEnd)}`
          : selectedTrack.previewUrl
        : uploadedUrl && mediaType === 'video' && isTrimmedAudio
          ? `${uploadedUrl}#t=${Math.floor(audioTrimStart)},${Math.ceil(audioTrimEnd)}`
          : null;
      const fallbackOriginalAudioUrl =
        mediaType === 'video' && uploadedUrl
          ? deriveFallbackAudioUrl(uploadedUrl) || uploadedUrl
          : null;
      const resolvedInitialAudioUrl =
        trimmedAudioUrl || selectedTrack?.previewUrl || fallbackOriginalAudioUrl || null;

      const tags = parseHashtags(hashtagsText);
      const cleanCaption = caption.trim();
      const effectiveText =
        cleanCaption ||
        activeOverlayPayload?.text ||
        (tags.length > 0 ? tags.map((t) => `#${t}`).join(' ') : '');

      if (!uploadedUrl && !effectiveText) {
        await buildAndPersistDraft(true, true);
        wasPublishedRef.current = true;
        showToast('Saved quietly to Drafts — add media or a caption to post', 'info');
        onClose();
        return;
      }

      const resolvedMusicName =
        musicName.trim() ||
        (profile?.username ? `Original Sound - @${profile.username}` : 'Original Sound');
      const validSoundUuid = isValidUuid(selectedTrack?.soundId) ? selectedTrack!.soundId! : null;
      const safeDuration = Math.max(0, Math.round(mediaDuration || 0));

      const fullPayload = {
        user_id: activeUserId,
        caption: effectiveText,
        text: effectiveText,
        media_url: uploadedMediaField || uploadedUrl,
        video_url: mediaType === 'video' ? uploadedUrl : null,
        image_url: mediaType === 'image' ? uploadedUrl : null,
        category,
        hashtags: tags,
        music_name: resolvedMusicName,
        sound_id: validSoundUuid,
        audio_url: resolvedInitialAudioUrl,
        visibility,
        duration: safeDuration,
        likes_count: 0,
        views_count: 0,
      };

      let { data, error } = await supabase
        .from('moments')
        .insert(fullPayload)
        .select('*, author:profiles(*)')
        .single();

      if (error && error.code === '23503' && error.message?.includes('user_id')) {
        await supabase
          .from('profiles')
          .upsert(
            {
              id: activeUserId,
              username: profile?.username || `user_${activeUserId.slice(0, 6)}`,
              name: profile?.name || profile?.full_name || 'LetChat User',
              full_name: profile?.full_name || profile?.name || 'LetChat User',
            },
            { onConflict: 'id' }
          )
          .then(() => {});
        const afterProf = await supabase
          .from('moments')
          .insert(fullPayload)
          .select('*')
          .single();
        data = afterProf.data;
        error = afterProf.error;
      }

      if (error) {
        const compatiblePayload = {
          user_id: activeUserId,
          caption: effectiveText,
          text: effectiveText,
          media_url: uploadedMediaField || uploadedUrl,
          video_url: mediaType === 'video' ? uploadedUrl : null,
          image_url: mediaType === 'image' ? uploadedUrl : null,
          category,
          music_name: resolvedMusicName,
          audio_url: resolvedInitialAudioUrl,
          visibility,
          duration: safeDuration,
          likes_count: 0,
        };

        const retryCompat = await supabase
          .from('moments')
          .insert(compatiblePayload)
          .select('*')
          .single();
        if (!retryCompat.error && retryCompat.data) {
          data = retryCompat.data;
          error = null;
        } else {
          const minimalPayload = {
            user_id: activeUserId,
            caption: effectiveText,
            text: effectiveText,
            media_url: uploadedMediaField || uploadedUrl,
            video_url: mediaType === 'video' ? uploadedUrl : null,
            image_url: mediaType === 'image' ? uploadedUrl : null,
            category,
            likes_count: 0,
          };
          const retryMinimal = await supabase
            .from('moments')
            .insert(minimalPayload)
            .select('*')
            .single();
          data = retryMinimal.data;
          error = retryMinimal.error;
        }
      }

      if (error || !data) {
        const errMsg = String(error?.message || '').toLowerCase();
        if (errMsg.includes('moments_content_present')) {
          await buildAndPersistDraft(true, true);
          wasPublishedRef.current = true;
          showToast('Saved quietly to Drafts — add media or a caption to post', 'info');
          onClose();
          return;
        }
        showToast(error?.message || 'Failed to publish Chronicle', 'error');
        return;
      }

      const publishedRow = data as unknown as MomentItem;
      const hydratedMoment: MomentItem = {
        ...publishedRow,
        sound_id: publishedRow.sound_id || validSoundUuid || null,
        audio_url: publishedRow.audio_url || resolvedInitialAudioUrl,
        music_name: publishedRow.music_name || resolvedMusicName,
        author: publishedRow.author || profile || undefined,
      };

      // Clean up auto-saved or resumed draft on publish
      wasPublishedRef.current = true;
      const remaining = loadMomentDrafts(activeUserId).filter(
        (d) => d.id !== activeDraftIdRef.current && d.id !== initialDraft?.id
      );
      saveMomentDrafts(activeUserId, remaining);
      onDraftSaved();

      // Run sound extraction/attribution asynchronously in the background so posting is instant
      if (validSoundUuid) {
        void useOriginalSound(supabase, validSoundUuid, publishedRow.id, {
          id: activeUserId,
          username: profile?.username || 'user',
        }).catch(() => {});
      } else if (mediaType === 'video' && uploadedUrl && !selectedTrack) {
        void createOriginalSound(supabase, {
          videoUrl: uploadedUrl,
          userId: activeUserId,
          username: profile?.username || 'creator',
          momentId: publishedRow.id,
          coverUrl: profile?.avatar_url || null,
          isMuted: !videoHasAudio,
          customTitle:
            resolvedMusicName !== 'Original Sound' ? resolvedMusicName : undefined,
        })
          .then((extracted) => {
            if (!extracted) return;
            const patchFields: Record<string, unknown> = {
              audio_url: trimmedAudioUrl || extracted.audio_url,
              music_name: extracted.title || resolvedMusicName,
            };
            if (isValidUuid(extracted.id)) patchFields.sound_id = extracted.id;
            supabase
              .from('moments')
              .update(patchFields)
              .eq('id', publishedRow.id)
              .then(() => {});
          })
          .catch(() => {});
      }

      showToast('Chronicle posted!', 'success');
      onPublished(hydratedMoment);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setSubmitting(false);
      setCompressPct(null);
      setUploadPct(null);
      setUploadEtaText('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 liquid-glass-backdrop-dark flex flex-col text-white">
      <div className="letchat-glass-capsule mx-3 mt-2 mb-1 h-12 px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <h3 className="font-extrabold text-base truncate">
            {initialDraft ? 'Edit Draft Chronicle' : 'Create Chronicle'}
          </h3>
          {autoSaveStatus !== 'idle' && (
            <span className="text-[11px] font-semibold text-emerald-400 whitespace-nowrap shrink-0">
              {autoSaveStatus === 'saving' ? 'Saving draft...' : 'Draft auto-saved'}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={async () => {
            stopCameraStream();
            if (!wasPublishedRef.current) {
              await buildAndPersistDraft(true);
            }
            onClose();
          }}
          className="w-9 h-9 rounded-full liquid-glass-control flex items-center justify-center shrink-0 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          aria-label="Close Create Chronicle"
        >
          <X size={17} />
        </button>
      </div>

      <form onSubmit={handlePublish} className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="max-w-lg mx-auto space-y-4 pb-8">
          {/* External App Video Warning Sign */}
          {externalWarning && (
            <div
              role="alert"
              className="p-4 rounded-2xl bg-red-950/75 border-2 border-amber-400/80 text-white flex items-start gap-3 shadow-xl"
            >
              <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-400/60 flex items-center justify-center text-amber-300 shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-sm font-extrabold text-amber-300">
                  Warning: External Source Video Blocked
                </p>
                <p className="text-xs text-zinc-100 leading-relaxed">{externalWarning}</p>
              </div>
              <button
                type="button"
                onClick={() => setExternalWarning(null)}
                className="min-w-[36px] min-h-[36px] rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-200 shrink-0"
                aria-label="Dismiss warning"
              >
                <X size={15} />
              </button>
            </div>
          )}
          {/* Upload 9 Photos & Video Bar inside Post Page */}
          {!previewUrl && (
            <section
              aria-label="Upload 9 photos and video bar"
              className="liquid-glass-card overflow-hidden p-3 sm:p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('upload');
                    imageInputRef.current?.click();
                  }}
                  className="flex-1 min-w-[140px] min-h-[46px] px-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 text-left text-xs font-semibold text-white liquid-glass-title flex items-center justify-center gap-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <ImageIcon size={17} className="text-emerald-400 shrink-0" />
                  <span>Share Photos (up to 9)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('upload');
                    videoInputRef.current?.click();
                  }}
                  className="flex-1 min-w-[140px] min-h-[46px] px-3.5 rounded-2xl bg-gradient-to-b from-emerald-500/25 to-emerald-800/35 hover:from-emerald-500/35 hover:to-emerald-800/45 border border-emerald-400/40 text-xs font-bold text-white flex items-center justify-center gap-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <Video size={17} className="text-emerald-400 shrink-0" />
                  <span>Upload Video</span>
                </button>
              </div>
            </section>
          )}

          {/* Mode Switcher */}
          {!previewUrl && (
            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white/[0.05] border border-white/10">
              <button
                type="button"
                onClick={() => setMode('camera')}
                className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  mode === 'camera'
                    ? 'bg-gradient-to-r from-[#FDE047] via-[#F59E0B] to-[#D97706] text-[#1C1003]'
                    : 'text-zinc-300'
                }`}
              >
                <Camera size={15} />
                Camera (Photo &amp; Video)
              </button>
              <button
                type="button"
                onClick={() => setMode('upload')}
                className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  mode === 'upload'
                    ? 'bg-gradient-to-r from-[#34D399] via-[#10B981] to-[#059669] text-white'
                    : 'text-zinc-300'
                }`}
              >
                <Upload size={15} />
                Upload Video / Photo
              </button>
            </div>
          )}

          {/* TikTok-Style Camera + Video & Pictures Editing Studio */}
          {previewUrl ? (
            <div className="space-y-3">
              <div className="relative rounded-3xl overflow-hidden border border-white/15 bg-black aspect-[9/13] max-h-[400px] mx-auto">
                {attachedAudioBaseUrl && (
                  <audio
                    ref={attachedAudioRef}
                    src={attachedAudioBaseUrl}
                    preload="auto"
                    loop
                    onLoadedMetadata={(e) => {
                      const el = e.currentTarget;
                      if (Number.isFinite(el.duration) && el.duration > 3) {
                        const total = Math.round(el.duration);
                        setAudioTotalDuration(total);
                        setAudioTrimEnd((prev) => Math.min(total, Math.max(audioTrimStart + 2, prev)));
                      }
                    }}
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      if (el.currentTime >= audioTrimEnd) {
                        el.currentTime = audioTrimStart;
                      }
                    }}
                    onPause={() => {
                      if (mediaType === 'image') setPhotoAudioPlaying(false);
                    }}
                  />
                )}
                {mediaType === 'video' ? (
                  <video
                    ref={previewVideoRef}
                    src={previewUrl}
                    controls
                    playsInline
                    muted={Boolean(selectedTrack) && !mixVideoOriginalAudio}
                    onPlay={(e) => {
                      if (!attachedAudioBaseUrl || !attachedAudioRef.current) return;
                      stopTrack();
                      setAudioTrimPlaying(false);
                      syncAttachedAudioToTime(e.currentTarget.currentTime);
                      attachedAudioRef.current.play().catch(() => {});
                    }}
                    onSeeked={(e) => {
                      if (!attachedAudioBaseUrl) return;
                      syncAttachedAudioToTime(e.currentTarget.currentTime);
                    }}
                    onPause={() => {
                      attachedAudioRef.current?.pause();
                    }}
                    onEnded={() => {
                      attachedAudioRef.current?.pause();
                    }}
                    style={{ filter: activeFilterCss }}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <img
                    src={previewUrl}
                    alt="Edited preview"
                    style={{ filter: activeFilterCss }}
                    className="w-full h-full object-contain"
                  />
                )}

                {/* Live Sticker Preview */}
                {editorStickers.length > 0 && (
                  <div className="absolute top-[15%] inset-x-4 flex items-center justify-center gap-2 pointer-events-none">
                    {editorStickers.slice(0, 4).map((st, idx) => (
                      <span key={`${st}-${idx}`} className="text-3xl drop-shadow-lg">
                        {st}
                      </span>
                    ))}
                  </div>
                )}

                {/* Live Text Overlay Preview */}
                {overlayTextValue.trim() && (
                  <div
                    className={`absolute inset-x-4 flex justify-center pointer-events-none ${
                      overlayTextPos === 'top'
                        ? 'top-10'
                        : overlayTextPos === 'bottom'
                          ? 'bottom-12'
                          : 'top-1/2 -translate-y-1/2'
                    }`}
                  >
                    <span
                      className="px-3 py-1.5 rounded-xl bg-black/55 font-extrabold text-base text-center shadow-lg max-w-[90%] break-words"
                      style={{ color: overlayTextColor }}
                    >
                      {overlayTextValue}
                    </span>
                  </div>
                )}

                {mediaType === 'video' && mediaDuration > 0 && (
                  <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/75 border border-white/15 text-[11px] font-bold text-[#00E5FF] tabular-nums">
                    {formatDuration(mediaDuration)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    stopAudioTrimPreview();
                    setMediaFile(null);
                    setImageFiles([]);
                    setImagePreviews([]);
                    setMediaType(null);
                    setMediaDuration(0);
                    setPreviewUrl('');
                    setSelectedFilterId('normal');
                    setBrightnessPct(100);
                    setOverlayTextValue('');
                    setEditorStickers([]);
                  }}
                  className="absolute top-3 right-3 px-3 min-h-[36px] rounded-xl bg-black/75 border border-white/20 text-xs font-bold text-white flex items-center gap-1"
                >
                  <X size={13} /> Retake / Clear
                </button>

                {selectedTrack && (
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                    <div className="px-2.5 py-1 rounded-full bg-black/80 border border-[#FE2C55]/50 text-[11px] font-bold text-white flex items-center gap-1.5 max-w-[70%] pointer-events-auto">
                      <Music2 size={12} className="text-[#FE2C55] shrink-0" />
                      <span className="truncate">{selectedTrack.title}</span>
                    </div>
                    {mediaType === 'image' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const el = attachedAudioRef.current;
                          if (!el) return;
                          if (photoAudioPlaying) {
                            el.pause();
                            setPhotoAudioPlaying(false);
                          } else {
                            stopTrack();
                            setAudioTrimPlaying(false);
                            syncAttachedAudioToTime(0);
                            el.play()
                              .then(() => setPhotoAudioPlaying(true))
                              .catch(() => {});
                          }
                        }}
                        className="px-2.5 py-1 rounded-full bg-[#FE2C55] text-white text-[11px] font-bold flex items-center gap-1 pointer-events-auto shadow"
                      >
                        {photoAudioPlaying ? <Pause size={12} /> : <Play size={12} />}
                        {photoAudioPlaying ? 'Pause' : 'Play'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setMixVideoOriginalAudio((v) => !v)}
                        className="px-2.5 py-1 rounded-full bg-black/80 border border-white/20 text-[11px] font-bold text-white flex items-center gap-1 pointer-events-auto"
                        title="Toggle original video audio"
                      >
                        {mixVideoOriginalAudio ? (
                          <>
                            <Volume2 size={12} className="text-[#00E5FF]" /> Orig Audio On
                          </>
                        ) : (
                          <>
                            <VolumeX size={12} className="text-zinc-400" /> Music Only
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Editor Tool Tabs */}
              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setEditorTool((t) => (t === 'filters' ? 'none' : 'filters'))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 ${
                      editorTool === 'filters'
                        ? 'bg-gradient-to-r from-[#FDE047] to-[#F59E0B] text-black'
                        : 'bg-white/[0.07] text-zinc-200'
                    }`}
                  >
                    <Sparkles size={13} /> Filters
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorTool((t) => (t === 'text' ? 'none' : 'text'))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 ${
                      editorTool === 'text'
                        ? 'bg-[#00E5FF] text-black'
                        : 'bg-white/[0.07] text-zinc-200'
                    }`}
                  >
                    <Type size={13} /> Text
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorTool((t) => (t === 'stickers' ? 'none' : 'stickers'))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 ${
                      editorTool === 'stickers'
                        ? 'bg-[#7C3AED] text-white'
                        : 'bg-white/[0.07] text-zinc-200'
                    }`}
                  >
                    <Sticker size={13} /> Stickers
                  </button>
                  {mediaType === 'video' && mediaFile && (
                    <button
                      type="button"
                      onClick={() => {
                        const trimUrl = URL.createObjectURL(mediaFile);
                        const dur = Math.max(2, mediaDuration || 30);
                        setTrimTarget({ file: mediaFile, url: trimUrl, duration: dur });
                        setTrimStart(0);
                        setTrimEnd(Math.min(dur, MAX_VIDEO_SECONDS));
                      }}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 bg-white/[0.07] hover:bg-white/15 text-[#00E5FF]"
                    >
                      <Scissors size={13} /> Trim Video
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMusicSheet(true)}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 bg-[#FE2C55]/25 text-[#FE2C55] border border-[#FE2C55]/40"
                  >
                    <Music2 size={13} /> Sound
                  </button>
                </div>

                {/* Filter Presets & Brightness */}
                {editorTool === 'filters' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                      {EDITOR_FILTERS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setSelectedFilterId(f.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 border transition ${
                            selectedFilterId === f.id
                              ? 'border-[#FDE047] bg-[#FDE047]/15 text-[#FDE047]'
                              : 'border-white/10 bg-white/[0.04] text-zinc-300'
                          }`}
                        >
                          <span className={`w-3 h-3 rounded-full bg-gradient-to-br ${f.swatch}`} />
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-zinc-300">
                      <Sliders size={13} className="text-[#00E5FF] shrink-0" />
                      <span className="shrink-0 font-semibold">Brightness</span>
                      <input
                        type="range"
                        min={65}
                        max={145}
                        value={brightnessPct}
                        onChange={(e) => setBrightnessPct(Number(e.target.value))}
                        className="flex-1 accent-[#F59E0B]"
                      />
                      <span className="w-9 text-right tabular-nums">{brightnessPct}%</span>
                    </div>
                  </div>
                )}

                {/* Text Overlay Tool */}
                {editorTool === 'text' && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={overlayTextValue}
                      onChange={(e) => setOverlayTextValue(e.target.value)}
                      placeholder="Add text onto your video or photo..."
                      className="w-full px-3 min-h-[38px] rounded-xl bg-black/50 border border-white/15 text-xs text-white outline-none focus:border-[#00E5FF]"
                    />
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        {OVERLAY_COLORS.map((col) => (
                          <button
                            key={col}
                            type="button"
                            onClick={() => setOverlayTextColor(col)}
                            className={`w-6 h-6 rounded-full border-2 ${
                              overlayTextColor === col ? 'border-[#00E5FF] scale-110' : 'border-white/25'
                            }`}
                            style={{ backgroundColor: col }}
                            aria-label={`Text color ${col}`}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-1">
                        {(['top', 'center', 'bottom'] as const).map((pos) => (
                          <button
                            key={pos}
                            type="button"
                            onClick={() => setOverlayTextPos(pos)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize ${
                              overlayTextPos === pos
                                ? 'bg-[#00E5FF] text-black'
                                : 'bg-white/10 text-zinc-300'
                            }`}
                          >
                            {pos}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick Stickers Tool */}
                {editorTool === 'stickers' && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {EDITOR_STICKERS.map((st) => {
                      const active = editorStickers.includes(st);
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() =>
                            setEditorStickers((prev) =>
                              prev.includes(st)
                                ? prev.filter((item) => item !== st)
                                : [...prev.slice(-3), st]
                            )
                          }
                          className={`w-9 h-9 rounded-xl text-lg flex items-center justify-center border transition ${
                            active
                              ? 'bg-[#7C3AED]/35 border-[#00E5FF] scale-105'
                              : 'bg-white/[0.05] border-white/10'
                          }`}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : mode === 'camera' ? (
            <div className="space-y-2.5">
              {/* Photo / Video Switch + Recording Duration Presets */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.06] border border-white/10">
                  {(['video', 'photo'] as const).map((ct) => (
                    <button
                      key={ct}
                      type="button"
                      disabled={isRecording}
                      onClick={() => setCameraCaptureType(ct)}
                      className={`px-3 py-1 rounded-full text-xs font-extrabold capitalize transition disabled:opacity-50 ${
                        cameraCaptureType === ct
                          ? 'bg-gradient-to-r from-[#FDE047] to-[#F59E0B] text-black'
                          : 'text-zinc-300'
                      }`}
                    >
                      {ct}
                    </button>
                  ))}
                </div>

                {cameraCaptureType === 'video' && (
                  <div className="flex items-center gap-1">
                    {RECORD_PRESETS.map((p) => (
                      <button
                        key={p.sec}
                        type="button"
                        disabled={isRecording}
                        onClick={() => setSelectedPresetSec(p.sec)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold transition disabled:opacity-50 ${
                          selectedPresetSec === p.sec
                            ? 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white'
                            : 'bg-white/[0.06] text-zinc-300 border border-white/10'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Filter Ribbon inside Live Camera */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {EDITOR_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedFilterId(f.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border ${
                      selectedFilterId === f.id
                        ? 'border-[#FDE047] bg-[#FDE047]/15 text-[#FDE047]'
                        : 'border-white/10 bg-white/[0.05] text-zinc-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative rounded-3xl overflow-hidden border border-white/15 bg-black aspect-[9/12] max-h-[380px] mx-auto">
                <video
                  ref={liveVideoRef}
                  autoPlay
                  muted
                  playsInline
                  style={{ filter: activeFilterCss }}
                  className="w-full h-full object-cover"
                />
                {/* Recording Progress Bar */}
                {isRecording && (
                  <div className="absolute top-0 inset-x-0 h-1.5 bg-white/15">
                    <div
                      className="h-full bg-gradient-to-r from-[#FDE047] via-[#7C3AED] to-[#00E5FF] transition-all"
                      style={{
                        width: `${Math.min(100, (recordSeconds / Math.max(1, selectedPresetSec)) * 100)}%`,
                      }}
                    />
                  </div>
                )}

                <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
                  <span className="px-3 py-1 rounded-full bg-black/75 text-xs font-bold text-white tabular-nums flex items-center gap-1.5">
                    {isRecording && <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />}
                    {cameraCaptureType === 'photo'
                      ? 'Photo Ready'
                      : `${formatDuration(recordSeconds)} / ${formatDuration(selectedPresetSec)}`}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))
                    }
                    disabled={isRecording}
                    className="w-9 h-9 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white disabled:opacity-40"
                    aria-label="Flip camera"
                  >
                    <RefreshCw size={15} />
                  </button>
                </div>

                <div className="absolute bottom-4 inset-x-0 px-6 flex items-center justify-between">
                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-2 rounded-2xl bg-black/70 border border-white/20 text-xs font-bold text-white flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Upload size={14} className="text-[#00E5FF]" /> Gallery
                  </button>

                  {cameraCaptureType === 'photo' ? (
                    <button
                      type="button"
                      disabled={!cameraReady}
                      onClick={captureCameraPhoto}
                      className="w-16 h-16 rounded-full bg-gradient-to-br from-[#FEF08A] via-[#F59E0B] to-[#D97706] border-4 border-white flex items-center justify-center shadow-xl disabled:opacity-40"
                      aria-label="Snap Photo"
                    >
                      <Camera size={24} className="text-[#1C1003]" />
                    </button>
                  ) : isRecording ? (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="w-16 h-16 rounded-full bg-red-600 border-4 border-white flex items-center justify-center shadow-xl animate-pulse"
                      aria-label="Stop Recording"
                    >
                      <Square size={22} fill="white" className="text-white" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!cameraReady}
                      onClick={startRecording}
                      className="w-16 h-16 rounded-full bg-gradient-to-br from-[#FDE047] via-[#F59E0B] to-[#FE2C55] border-4 border-white flex items-center justify-center shadow-xl disabled:opacity-40"
                      aria-label="Start Recording"
                    >
                      <Circle size={24} fill="white" className="text-white" />
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={() => setShowMusicSheet(true)}
                    className="px-3 py-2 rounded-2xl bg-black/70 border border-white/20 text-xs font-bold text-white flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Music2 size={14} className="text-[#FE2C55]" /> Sound
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="liquid-glass-card w-full py-8 px-4 flex flex-col items-center justify-center gap-2 text-center hover:border-emerald-400/50 transition"
            >
              <p className="font-bold text-sm text-white">Or tap here to browse photos &amp; videos</p>
              <p className="text-xs text-zinc-400">Up to 9 Pictures or Original Videos (up to 15 min)</p>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*"
            multiple
            className="hidden"
            onChange={handleFilePick}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={handleFilePick}
          />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFilePick}
          />

          {/* Multi-Picture WeChat-Style Strip when uploading images */}
          {mediaType === 'image' && imagePreviews.length > 0 && (
            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-zinc-200">
                  Selected Pictures ({imagePreviews.length}/9)
                </span>
                {imagePreviews.length < 9 && (
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="text-xs font-bold text-[#00E5FF] hover:underline"
                  >
                    + Add More Photos
                  </button>
                )}
              </div>
              <div className="grid grid-cols-5 gap-2">
                {imagePreviews.map((imgUrl, idx) => (
                  <div
                    key={`${imgUrl}-${idx}`}
                    className="relative aspect-square rounded-xl overflow-hidden border border-white/15 bg-black"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(imgUrl)}
                      className="w-full h-full block"
                    >
                      <img src={imgUrl} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextFiles = imageFiles.filter((_, i) => i !== idx);
                        const nextUrls = imagePreviews.filter((_, i) => i !== idx);
                        setImageFiles(nextFiles);
                        setImagePreviews(nextUrls);
                        if (nextUrls.length === 0) {
                          setMediaFile(null);
                          setMediaType(null);
                          setPreviewUrl('');
                        } else {
                          setMediaFile(nextFiles[0] || null);
                          setPreviewUrl(nextUrls[0]);
                        }
                      }}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/80 text-white flex items-center justify-center"
                      aria-label={`Remove photo ${idx + 1}`}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(compressPct !== null || uploadPct !== null) && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-bold text-[#00E5FF] tabular-nums">
                <span>
                  {compressPct !== null
                    ? compressStageText
                    : `Uploading Chronicle...${uploadEtaText ? ` (${uploadEtaText})` : ''}`}
                </span>
                <span>{compressPct !== null ? compressPct : uploadPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] transition-all"
                  style={{ width: `${compressPct !== null ? compressPct : uploadPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Caption + Music + FLOW Keyboard */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-zinc-300">Caption</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowMusicSheet(true)}
                  className="px-2.5 py-1 rounded-lg bg-[#FE2C55]/20 hover:bg-[#FE2C55]/35 border border-[#FE2C55]/45 text-[11px] font-bold text-white flex items-center gap-1"
                >
                  <Music2 size={12} className="text-[#FE2C55]" /> Add music
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openKeyboard({
                      id: 'moment-caption',
                      label: 'Chronicle Caption',
                      placeholder: 'Write a caption...',
                      text: caption,
                      onChange: (next) => setCaption(next.slice(0, 300)),
                    })
                  }
                  className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 text-[11px] font-semibold text-zinc-300 flex items-center gap-1"
                  title="Type with FLOW Keyboard"
                >
                  <Keyboard size={12} className="text-[#00E5FF]" /> Keyboard
                </button>
              </div>
            </div>
            <textarea
              rows={2}
              maxLength={300}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Share what's on your mind for your Chronicle..."
              className="w-full px-3.5 py-2.5 rounded-2xl bg-white/[0.06] border border-white/10 text-sm text-white outline-none focus:border-[#00E5FF] resize-none"
            />
          </div>

          {/* Hashtags & Music + Audio Trimmer */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-zinc-300">Hashtags</label>
                <button
                  type="button"
                  onClick={() =>
                    openKeyboard({
                      id: 'moment-hashtags',
                      label: 'Moment Hashtags',
                      placeholder: '#ghana #flow',
                      text: hashtagsText,
                      onChange: setHashtagsText,
                    })
                  }
                  className="text-[11px] text-[#00E5FF] flex items-center gap-1"
                  title="FLOW Keyboard"
                >
                  <Keyboard size={12} />
                </button>
              </div>
              <input
                type="text"
                value={hashtagsText}
                onChange={(e) => setHashtagsText(e.target.value)}
                placeholder="#ghana #flow #vibes"
                className="w-full px-3.5 min-h-[42px] rounded-2xl bg-white/[0.06] border border-white/10 text-sm text-white outline-none focus:border-[#00E5FF]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-zinc-300 flex items-center gap-1">
                  <Music2 size={12} className="text-[#00E5FF]" /> Music / Sound Name
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAudioTrimmer((v) => !v)}
                    className="text-[11px] font-bold text-[#FDE047] flex items-center gap-0.5 hover:underline"
                  >
                    <Scissors size={11} /> Trim Audio
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMusicSheet(true)}
                    className="text-[11px] font-bold text-[#FE2C55] hover:underline"
                  >
                    + Add music
                  </button>
                </div>
              </div>

              {selectedTrack ? (
                <div className="flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-[#FE2C55]/15 border border-[#FE2C55]/45">
                  {selectedTrack.cover ? (
                    <img
                      src={selectedTrack.cover}
                      alt={selectedTrack.title}
                      className="w-9 h-9 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#7C3AED] to-[#00E5FF] flex items-center justify-center shrink-0">
                      <Music2 size={16} className="text-white" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-white truncate">
                      {selectedTrack.isOriginalSound
                        ? selectedTrack.title
                        : `${selectedTrack.title} — ${selectedTrack.artist}`}
                    </p>
                    <p className="text-[10px] text-zinc-300 truncate tabular-nums">
                      {selectedTrack.category} · {formatDuration(audioTrimStart)}–{formatDuration(audioTrimEnd)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMusicSheet(true)}
                    className="px-2 py-1 rounded-lg bg-white/10 text-[10px] font-bold text-white"
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopAudioTrimPreview();
                      setSelectedTrack(null);
                      setMusicName('Original Sound');
                    }}
                    className="p-1 text-zinc-300 hover:text-white"
                    aria-label="Remove music"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <input
                  type="text"
                  maxLength={80}
                  value={musicName}
                  onChange={(e) => setMusicName(e.target.value)}
                  placeholder="Original Sound (auto-syncs from video)"
                  className="w-full px-3.5 min-h-[42px] rounded-2xl bg-white/[0.06] border border-white/10 text-sm text-white outline-none focus:border-[#00E5FF]"
                />
              )}
            </div>
          </div>

          {/* Audio Trimmer Studio (always available for selected music or video sound) */}
          {(showAudioTrimmer || Boolean(selectedTrack)) && (
            <div className="p-3.5 rounded-2xl bg-[#141420] border border-[#FDE047]/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Scissors size={15} className="text-[#FDE047] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-white truncate">
                      Trim Audio Clip ({Math.max(1, audioTrimEnd - audioTrimStart)}s selected)
                    </p>
                    <p className="text-[10px] text-zinc-400 tabular-nums">
                      {formatDuration(audioTrimStart)} to {formatDuration(audioTrimEnd)} · Total{' '}
                      {formatDuration(audioTotalDuration)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={toggleAudioTrimPreview}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 ${
                    audioTrimPlaying
                      ? 'bg-[#FE2C55] text-white'
                      : 'bg-gradient-to-r from-[#FDE047] to-[#F59E0B] text-black'
                  }`}
                >
                  {audioTrimPlaying ? <Pause size={13} /> : <Play size={13} />}
                  {audioTrimPlaying ? 'Stop' : 'Preview Trim'}
                </button>
              </div>

              {/* Waveform visual showing trimmed selection */}
              <div className="h-9 rounded-xl bg-black/45 px-2 flex items-center gap-1 overflow-hidden">
                {AUDIO_WAVE_BARS.map((h, i) => {
                  const pct = (i / (AUDIO_WAVE_BARS.length - 1)) * audioTotalDuration;
                  const inRange = pct >= audioTrimStart && pct <= audioTrimEnd;
                  return (
                    <div
                      key={i}
                      className={`flex-1 rounded-full transition-colors ${
                        inRange ? 'bg-gradient-to-t from-[#F59E0B] to-[#FDE047]' : 'bg-white/15'
                      }`}
                      style={{ height: `${h}%` }}
                    />
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 text-[11px]">
                <div>
                  <div className="flex justify-between font-bold text-zinc-300 mb-1 tabular-nums">
                    <span>Start</span>
                    <span className="text-[#FDE047]">{formatDuration(audioTrimStart)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, audioTotalDuration - 2)}
                    value={audioTrimStart}
                    onChange={(e) => {
                      const nextStart = Number(e.target.value);
                      setAudioTrimStart(nextStart);
                      if (audioTrimEnd <= nextStart + 1) {
                        setAudioTrimEnd(Math.min(audioTotalDuration, nextStart + 10));
                      }
                    }}
                    className="w-full accent-[#F59E0B]"
                  />
                </div>
                <div>
                  <div className="flex justify-between font-bold text-zinc-300 mb-1 tabular-nums">
                    <span>End</span>
                    <span className="text-[#00E5FF]">{formatDuration(audioTrimEnd)}</span>
                  </div>
                  <input
                    type="range"
                    min={Math.min(audioTotalDuration, audioTrimStart + 2)}
                    max={audioTotalDuration}
                    value={audioTrimEnd}
                    onChange={(e) => setAudioTrimEnd(Number(e.target.value))}
                    className="w-full accent-[#00E5FF]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Category */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-zinc-300">Category</label>
            <div className="flex flex-wrap gap-2">
              {['General', 'Entertainment', 'Football', 'Music', 'Tech', 'Lifestyle'].map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition ${
                      category === cat
                        ? 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white'
                        : 'bg-white/[0.06] text-zinc-300 border border-white/10'
                    }`}
                  >
                    {cat}
                  </button>
                )
              )}
            </div>
          </div>

          {/* Visibility: Everyone / Friends / Only Me */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-zinc-300">Who can see</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'everyone' as MomentVisibility, label: 'Everyone', icon: Globe },
                { id: 'friends' as MomentVisibility, label: 'Friends', icon: Users },
                { id: 'only_me' as MomentVisibility, label: 'Only Me', icon: Lock },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = visibility === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setVisibility(opt.id)}
                    className={`py-2.5 px-2 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                      active
                        ? 'bg-[#7C3AED]/25 border-[#00E5FF] text-white'
                        : 'bg-white/[0.04] border-white/10 text-zinc-400'
                    }`}
                  >
                    <Icon size={14} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Save Draft & Publish */}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={handleSaveDraft}
              className="min-h-[46px] rounded-2xl bg-white/[0.08] hover:bg-white/[0.12] border border-white/15 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Save size={16} />
              Save Draft
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[46px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#7C3AED]/25 disabled:opacity-50"
            >
              <Send size={16} />
              {submitting ? 'Posting...' : 'Post Chronicle'}
            </button>
          </div>
        </div>
      </form>

      {/* Built-in Video Trimmer Modal when uploaded clip > 15 minutes */}
      {trimTarget && (
        <div className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#12121A] border border-white/15 p-4 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scissors size={18} className="text-[#00E5FF]" />
                <h4 className="font-extrabold text-sm">Trim Video (Max 15:00)</h4>
              </div>
              <button
                type="button"
                disabled={trimming}
                onClick={() => {
                  URL.revokeObjectURL(trimTarget.url);
                  setTrimTarget(null);
                }}
                className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center"
              >
                <X size={16} />
              </button>
            </div>

            <video
              ref={trimVideoRef}
              src={trimTarget.url}
              controls
              playsInline
              className="w-full max-h-56 rounded-2xl bg-black object-contain"
            />

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex justify-between font-bold text-zinc-300 mb-1 tabular-nums">
                  <span>Start: {formatDuration(trimStart)}</span>
                  <span>Selected: {formatDuration(Math.max(1, trimEnd - trimStart))} / 15:00</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, trimTarget.duration - 2)}
                  value={trimStart}
                  onChange={(e) => {
                    const nextStart = Number(e.target.value);
                    setTrimStart(nextStart);
                    if (trimEnd <= nextStart + 1) {
                      setTrimEnd(Math.min(trimTarget.duration, nextStart + 10));
                    } else if (trimEnd - nextStart > MAX_VIDEO_SECONDS) {
                      setTrimEnd(nextStart + MAX_VIDEO_SECONDS);
                    }
                    if (trimVideoRef.current) trimVideoRef.current.currentTime = nextStart;
                  }}
                  className="w-full accent-[#7C3AED]"
                />
              </div>
              <div>
                <div className="flex justify-between font-bold text-zinc-300 mb-1 tabular-nums">
                  <span>End: {formatDuration(trimEnd)}</span>
                  <span>Total: {formatDuration(trimTarget.duration)}</span>
                </div>
                <input
                  type="range"
                  min={Math.min(trimTarget.duration, trimStart + 2)}
                  max={Math.min(trimTarget.duration, trimStart + MAX_VIDEO_SECONDS)}
                  value={trimEnd}
                  onChange={(e) => setTrimEnd(Number(e.target.value))}
                  className="w-full accent-[#00E5FF]"
                />
              </div>
            </div>

            {compressPct !== null && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-bold text-[#00E5FF] tabular-nums">
                  <span>Trimming clip...</span>
                  <span>{compressPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF]"
                    style={{ width: `${compressPct}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={trimming}
              onClick={handleApplyTrim}
              className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Scissors size={15} />
              {trimming ? 'Trimming Clip...' : 'Trim & Use Clip'}
            </button>
          </div>
        </div>
      )}

      <MusicPickerSheet
        open={showMusicSheet}
        selectedTrackId={selectedTrack?.id}
        onClose={() => setShowMusicSheet(false)}
        onUseTrack={(track) => {
          stopAudioTrimPreview();
          const parsed = parseAudioTrimBounds(track.previewUrl || '');
          const totalDur = Math.max(15, Math.round(track.duration || 30));
          setSelectedTrack(track);
          setMixVideoOriginalAudio(false);
          setAudioTotalDuration(totalDur);
          setAudioTrimStart(parsed.startSec || 0);
          setAudioTrimEnd(
            parsed.endSec !== null ? Math.min(totalDur, parsed.endSec) : totalDur
          );
          setShowAudioTrimmer(true);
          setMusicName(
            (track.isOriginalSound
              ? track.title
              : `${track.title} — ${track.artist}`
            ).slice(0, 80)
          );
          if (mediaType === 'video' && previewVideoRef.current) {
            previewVideoRef.current.currentTime = 0;
            previewVideoRef.current.play().catch(() => {});
          }
          showToast(`Added "${track.title}" to your Chronicle`, 'success');
        }}
      />
    </div>
  );
}

interface MyMomentsViewProps {
  myMoments: MomentItem[];
  commentCounts: Record<string, number>;
  onBack: () => void;
  onOpenCreate: (draft?: MomentDraft | null) => void;
  onDeleted: (momentId: string) => void;
  onPinnedToggled: (momentId: string, nextPinned: boolean) => void;
  onDraftsChanged?: () => void;
}

export default function MyMomentsView({
  myMoments,
  commentCounts,
  onBack,
  onOpenCreate,
  onDeleted,
  onPinnedToggled,
  onDraftsChanged,
}: MyMomentsViewProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<'posted' | 'drafts'>('posted');
  const [drafts, setDrafts] = useState<MomentDraft[]>([]);
  const [selectedMoment, setSelectedMoment] = useState<MomentItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.id) {
      setDrafts(loadMomentDrafts(profile.id));
    }
  }, [profile?.id, myMoments]);

  const sortedMoments = useMemo(() => {
    return [...myMoments].sort((a, b) => {
      if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) {
        return a.is_pinned ? -1 : 1;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [myMoments]);

  const handleTogglePin = async (m: MomentItem) => {
    const nextPinned = !m.is_pinned;
    const { error } = await supabase
      .from('moments')
      .update({ is_pinned: nextPinned })
      .eq('id', m.id);
    if (error) {
      showToast(error.message || 'Could not update pin status', 'error');
      return;
    }
    onPinnedToggled(m.id, nextPinned);
    setSelectedMoment((prev) => (prev?.id === m.id ? { ...prev, is_pinned: nextPinned } : prev));
    showToast(nextPinned ? 'Pinned to top' : 'Unpinned', 'success');
  };

  const handleDeleteMoment = async (id: string) => {
    const { error } = await supabase.from('moments').delete().eq('id', id);
    if (error) {
      showToast(error.message || 'Delete failed', 'error');
      return;
    }
    setConfirmDeleteId(null);
    setSelectedMoment(null);
    onDeleted(id);
    showToast('Chronicle deleted', 'success');
  };

  const handleDeleteDraft = (draftId: string) => {
    if (!profile?.id) return;
    const next = drafts.filter((d) => d.id !== draftId);
    saveMomentDrafts(profile.id, next);
    setDrafts(next);
    onDraftsChanged?.();
    showToast('Draft deleted', 'info');
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#0A0A0A] text-white flex flex-col">
      {/* Header */}
      <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between bg-[#0A0A0A]/95 shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] hover:bg-white/10 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
            aria-label="Back to Chronicles"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h2 className="font-extrabold text-base leading-tight">My Chronicles</h2>
            <p className="text-[11px] text-zinc-400 flex items-center gap-1">
              <span>{getUsernameHandle(profile)}</span>
              <VerifiedNameBadge isVerified={profile?.is_verified} username={profile?.username} size={12} />
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenCreate(null)}
          className="px-3.5 min-h-[44px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-xs flex items-center gap-1.5"
        >
          <Plus size={15} />
          New Chronicle
        </button>
      </div>

      {/* Sub-tabs: Posted / Drafts */}
      <div className="px-4 py-2.5 border-b border-white/10 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setSubTab('posted')}
          className={`px-4 min-h-[38px] rounded-xl text-xs font-bold transition ${
            subTab === 'posted'
              ? 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white'
              : 'bg-white/[0.06] text-zinc-300'
          }`}
        >
          Posted ({sortedMoments.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('drafts')}
          className={`px-4 min-h-[38px] rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
            subTab === 'drafts'
              ? 'bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white'
              : 'bg-white/[0.06] text-zinc-300'
          }`}
        >
          <FolderOpen size={13} />
          Drafts ({drafts.length})
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3">
        {subTab === 'posted' ? (
          sortedMoments.length === 0 ? (
            <div className="max-w-sm mx-auto mt-12 rounded-3xl border border-white/10 bg-[#121218] p-7 text-center space-y-3">
              <Video size={28} className="mx-auto text-[#00E5FF]" />
              <p className="font-bold text-sm">You haven&apos;t posted any Chronicles yet</p>
              <p className="text-xs text-zinc-400">
                Share photos (up to 9) or record original videos up to 15 minutes.
              </p>
              <button
                type="button"
                onClick={() => onOpenCreate(null)}
                className="px-4 min-h-[44px] rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white font-bold text-xs inline-flex items-center gap-1.5"
              >
                <Plus size={15} /> Create First Chronicle
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 max-w-3xl mx-auto">
              {sortedMoments.map((m) => {
                const imgs = extractChronicleImages(m);
                const mediaSrc = m.video_url || imgs[0] || m.image_url;
                const isVid = Boolean(m.video_url);
                const cCount = commentCounts[m.id] || 0;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMoment(m)}
                    className="relative aspect-[4/5] rounded-2xl overflow-hidden bg-[#121218] border border-white/10 text-left group"
                  >
                    {isVid && mediaSrc ? (
                      <video
                        src={mediaSrc}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover"
                      />
                    ) : mediaSrc ? (
                      <img
                        src={mediaSrc}
                        alt={m.caption || 'Chronicle'}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full p-2 flex items-center justify-center bg-gradient-to-br from-[#7C3AED]/30 to-[#00E5FF]/20 text-[11px] font-semibold text-center">
                        {m.caption || m.text}
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/25" />

                    {m.is_pinned && (
                      <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-[#7C3AED] text-white text-[9px] font-extrabold flex items-center gap-0.5">
                        <Pin size={9} /> Pinned
                      </span>
                    )}
                    {isVid && (m.duration || 0) > 0 && (
                      <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/75 text-white text-[9px] font-bold tabular-nums">
                        {formatDuration(m.duration)}
                      </span>
                    )}

                    <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-end text-[10px] font-bold text-white">
                      <span className="flex items-center gap-1.5">
                        <span className="flex items-center gap-0.5">
                          <Heart size={10} /> {m.likes_count || 0}
                        </span>
                        <span className="flex items-center gap-0.5">
                          <MessageCircle size={10} /> {cCount}
                        </span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : drafts.length === 0 ? (
          <div className="max-w-sm mx-auto mt-12 rounded-3xl border border-white/10 bg-[#121218] p-7 text-center space-y-2">
            <FolderOpen size={28} className="mx-auto text-[#7C3AED]" />
            <p className="font-bold text-sm">Drafts Folder is Empty</p>
            <p className="text-xs text-zinc-400">
              Save unfinished videos or captions as drafts while creating a Moment.
            </p>
          </div>
        ) : (
          <div className="max-w-2xl mx-auto space-y-2.5">
            {drafts.map((d) => (
              <div
                key={d.id}
                className="p-3.5 rounded-3xl bg-[#121218] border border-white/10 flex items-center gap-3"
              >
                <div className="w-14 h-20 rounded-2xl bg-black border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                  {d.mediaDataUrl && d.mediaType === 'image' ? (
                    <img
                      src={d.mediaDataUrl}
                      alt="Draft"
                      className="w-full h-full object-cover"
                    />
                  ) : d.mediaDataUrl && d.mediaType === 'video' ? (
                    <video
                      src={d.mediaDataUrl}
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FolderOpen size={18} className="text-zinc-500" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold truncate">
                    {d.caption || '(No caption)'}
                  </p>
                  <p className="text-[11px] text-[#00E5FF] truncate mt-0.5">
                    {d.musicName || 'Original Sound'} · {d.visibility}
                  </p>
                  <p className="text-[10px] text-zinc-500 mt-1">
                    Updated {new Date(d.updatedAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenCreate(d)}
                    className="px-3 min-h-[34px] rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white text-xs font-bold"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDraft(d.id)}
                    className="w-9 h-9 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-400 flex items-center justify-center"
                    aria-label="Delete draft"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Selected Moment Detail / Pin / Delete Modal */}
      {selectedMoment && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => {
            setConfirmDeleteId(null);
            setSelectedMoment(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#12121A] border border-white/15 overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-3 text-xs font-bold text-zinc-300">
                <span className="flex items-center gap-1">
                  <Heart size={14} className="text-pink-400" /> {selectedMoment.likes_count || 0}
                </span>
                <span className="flex items-center gap-1">
                  <MessageCircle size={14} className="text-[#7C3AED]" />{' '}
                  {commentCounts[selectedMoment.id] || 0}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMoment(null)}
                className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-black max-h-[400px] flex items-center justify-center">
              {selectedMoment.video_url ? (
                <video
                  src={selectedMoment.video_url}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-[400px] object-contain"
                />
              ) : extractChronicleImages(selectedMoment).length > 0 ? (
                <img
                  src={extractChronicleImages(selectedMoment)[0]}
                  alt={selectedMoment.caption || 'Chronicle'}
                  className="w-full max-h-[400px] object-contain"
                />
              ) : (
                <p className="p-6 text-center text-sm font-semibold">
                  {selectedMoment.caption || selectedMoment.text}
                </p>
              )}
            </div>

            <div className="p-4 space-y-3">
              {(selectedMoment.caption || selectedMoment.text) && (
                <p className="text-sm text-zinc-200">
                  {selectedMoment.caption || selectedMoment.text}
                </p>
              )}

              {confirmDeleteId === selectedMoment.id ? (
                <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-red-300">Delete this Chronicle?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-3 min-h-[36px] rounded-xl bg-white/10 text-xs font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMoment(selectedMoment.id)}
                      className="px-3 min-h-[36px] rounded-xl bg-red-600 text-white text-xs font-bold"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleTogglePin(selectedMoment)}
                    className="min-h-[44px] rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    {selectedMoment.is_pinned ? (
                      <>
                        <PinOff size={15} className="text-[#00E5FF]" /> Unpin Post
                      </>
                    ) : (
                      <>
                        <Pin size={15} className="text-[#00E5FF]" /> Pin Post
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selectedMoment.id)}
                    className="min-h-[44px] rounded-2xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Trash2 size={15} /> Delete Post
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
