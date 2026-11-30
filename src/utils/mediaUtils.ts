import {
  createOfflineAudioStreamForMedia,
  getSupportedVideoMimeType,
  mimeTypeToExtension,
  OfflineAudioStreamHandle,
  renderBrandedImageDownload,
  renderBrandedVideoDownload,
} from './videoBranding';

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes === 0) return '0 KB';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export function formatDuration(seconds?: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatEta(seconds?: number | null): string {
  if (seconds === undefined || seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return '';
  }
  const s = Math.ceil(seconds);
  if (s < 60) return `${s}s left`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s left` : `${m}m left`;
}

export function isUserOnline(lastSeen?: string | null): boolean {
  if (!lastSeen) return false;
  const ms = new Date(lastSeen).getTime();
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms < 5 * 60 * 1000;
}

export function formatLastSeen(lastSeen?: string | null, fallbackCreatedAt?: string | null): string {
  const raw = lastSeen || fallbackCreatedAt;
  if (!raw) return 'Offline';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return 'Offline';

  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - date.getTime());
  if (diffMs < 5 * 60 * 1000) {
    return 'Online';
  }

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));

  if (dayDiff === 0) {
    return `Last seen today at ${timeStr}`;
  }
  if (dayDiff === 1) {
    return `Last seen yesterday at ${timeStr}`;
  }
  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `Last seen ${dateStr} at ${timeStr}`;
}

export function formatLastSeenShort(lastSeen?: string | null): string {
  if (!lastSeen) return '';
  const date = new Date(lastSeen);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (now.getTime() - date.getTime() < 5 * 60 * 1000) return 'Online';

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));
  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (dayDiff === 0) return `Last seen ${timeStr}`;
  if (dayDiff === 1) return 'Last seen yesterday';
  return `Last seen ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

export function isSafeHttpUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function compressImage(
  file: File,
  lowDataOrOpts: boolean | { lowDataMode?: boolean; isSlowNetwork?: boolean } = false
): Promise<File> {
  const opts =
    typeof lowDataOrOpts === 'boolean' ? { lowDataMode: lowDataOrOpts } : lowDataOrOpts;
  const lowOrSlow = Boolean(opts.lowDataMode || opts.isSlowNetwork);
  const maxDim = lowOrSlow ? 720 : 1280;
  const maxBytes = lowOrSlow ? 90 * 1024 : 900 * 1024;

  // Skip re-encoding already tiny JPEGs on slow networks
  if (lowOrSlow && file.type === 'image/jpeg' && file.size <= maxBytes) {
    return file;
  }

  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource | null = null;
  let revokeUrl: string | null = null;
  let closeBitmap: (() => void) | null = null;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
      closeBitmap = () => bitmap.close?.();
    } catch {
      drawSource = null;
    }
  }

  if (!drawSource) {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      const objUrl = URL.createObjectURL(file);
      revokeUrl = objUrl;
      i.onload = () => resolve(i);
      i.onerror = (err) => {
        URL.revokeObjectURL(objUrl);
        reject(err);
      };
      i.src = objUrl;
    });
    width = img.width;
    height = img.height;
    drawSource = img;
  }

  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    closeBitmap?.();
    return file;
  }
  ctx.drawImage(drawSource, 0, 0, width, height);
  if (revokeUrl) URL.revokeObjectURL(revokeUrl);
  closeBitmap?.();

  let quality = lowOrSlow ? 0.7 : 0.84;
  let blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  while (blob && blob.size > maxBytes && quality > 0.28) {
    quality -= 0.1;
    blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  }

  if (!blob) return file;
  return new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' });
}

const FAST_MEDIA_CACHE_NAME = 'letchat-fast-media-v1';

export interface FastSaveOptions {
  brandVideo?: boolean;
  brandImage?: boolean;
  creatorHandle?: string;
  externalAudioUrl?: string | null;
  onProgress?: (pct: number) => void;
}

export async function fastSaveMedia(
  url: string,
  filename = 'letchat_media',
  options?: FastSaveOptions
): Promise<void> {
  if (!url) throw new Error('Missing media URL');

  let blob: Blob | null = null;
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(FAST_MEDIA_CACHE_NAME);
      const cachedRes = await cache.match(url);
      if (cachedRes) {
        blob = await cachedRes.blob();
      }
    } catch {
      // CacheStorage unavailable; proceed with network fetch
    }
  }

  if (!blob) {
    try {
      const res = await fetch(url, { mode: 'cors', cache: 'force-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const resClone = res.clone();
      blob = await res.blob();
      if (typeof caches !== 'undefined' && blob.size > 0 && blob.size <= 25 * 1024 * 1024) {
        caches
          .open(FAST_MEDIA_CACHE_NAME)
          .then((cache) => cache.put(url, resClone))
          .catch(() => {});
      }
    } catch {
      // Try same-origin stream proxy for Supabase/external media before falling back to direct anchor
      if (/^https?:\/\//i.test(url)) {
        try {
          const proxyRes = await fetch(`/api/stream?url=${encodeURIComponent(url)}`);
          if (proxyRes.ok) {
            blob = await proxyRes.blob();
          }
        } catch {
          // ignore proxy error
        }
      }
      if (!blob) {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.rel = 'noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
    }
  }

  const isVideoBlob =
    blob.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(filename) || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
  const isImageBlob =
    !isVideoBlob && (blob.type.startsWith('image/') || /\.(jpe?g|png|webp)(\?|$)/i.test(filename));

  let outputBlob = blob;
  let brandedExt: string | null = null;

  if (isVideoBlob && options?.brandVideo !== false) {
    try {
      const branded = await renderBrandedVideoDownload(blob, {
        creatorHandle: options?.creatorHandle,
        externalAudioUrl: options?.externalAudioUrl,
        onProgress: options?.onProgress,
      });
      if (branded) {
        outputBlob = branded.blob;
        brandedExt = `.${branded.ext}`;
      }
    } catch {
      // Fallback to raw video blob if canvas capture is unavailable
    }
  } else if (isImageBlob && options?.brandImage) {
    try {
      const brandedImg = await renderBrandedImageDownload(blob, options.creatorHandle);
      if (brandedImg) {
        outputBlob = brandedImg;
        brandedExt = '.jpg';
      }
    } catch {
      // Fallback to raw image blob
    }
  }

  const hasExt = /\.[a-z0-9]{2,5}$/i.test(filename);
  const inferredExt =
    brandedExt ||
    (outputBlob.type.includes('video/')
      ? outputBlob.type.includes('mp4')
        ? '.mp4'
        : '.webm'
      : outputBlob.type.includes('audio/')
        ? '.webm'
        : outputBlob.type.includes('png')
          ? '.png'
          : '.jpg');
  const finalName = brandedExt
    ? `${filename.replace(/\.[^.]+$/, '')}${brandedExt}`
    : hasExt
      ? filename
      : `${filename}${inferredExt}`;

  const blobUrl = URL.createObjectURL(outputBlob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = finalName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}

export function getVideoMetadata(
  file: File
): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const objUrl = URL.createObjectURL(file);
    let settled = false;
    const finish = (meta: { duration: number; width: number; height: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(objUrl);
      resolve(meta);
    };
    const timer = setTimeout(() => finish({ duration: 0, width: 0, height: 0 }), 2500);
    video.src = objUrl;
    video.onloadedmetadata = () => {
      finish({
        duration: Math.round(video.duration || 0),
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      });
    };
    video.onerror = () => {
      finish({ duration: 0, width: 0, height: 0 });
    };
  });
}

export interface MediaOverlayText {
  text: string;
  color: string;
  position: 'top' | 'center' | 'bottom';
}

export interface EditedImageOptions {
  filterCss?: string;
  overlayText?: MediaOverlayText | null;
  stickers?: string[];
  lowDataMode?: boolean;
  isSlowNetwork?: boolean;
}

export async function renderEditedImageFile(
  file: File,
  opts: EditedImageOptions = {}
): Promise<File> {
  const {
    filterCss = 'none',
    overlayText = null,
    stickers = [],
    lowDataMode = false,
    isSlowNetwork = false,
  } = opts;

  const hasFilter = filterCss && filterCss !== 'none';
  const hasText = Boolean(overlayText?.text?.trim());
  const hasStickers = stickers.length > 0;
  if (!hasFilter && !hasText && !hasStickers) {
    return compressImage(file, { lowDataMode, isSlowNetwork });
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    const objUrl = URL.createObjectURL(file);
    i.onload = () => {
      URL.revokeObjectURL(objUrl);
      resolve(i);
    };
    i.onerror = (err) => {
      URL.revokeObjectURL(objUrl);
      reject(err);
    };
    i.src = objUrl;
  }).catch(() => null);

  if (!img) return compressImage(file, { lowDataMode, isSlowNetwork });

  const maxDim = lowDataMode || isSlowNetwork ? 720 : 1280;
  let w = img.naturalWidth || img.width || 720;
  let h = img.naturalHeight || img.height || 1080;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return compressImage(file, { lowDataMode, isSlowNetwork });

  if (hasFilter && 'filter' in ctx) {
    ctx.filter = filterCss;
  }
  ctx.drawImage(img, 0, 0, w, h);
  ctx.filter = 'none';

  if (hasStickers) {
    const stickerSize = Math.max(28, Math.round(w * 0.1));
    ctx.font = `${stickerSize}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startX = w * 0.5 - ((Math.min(stickers.length, 4) - 1) * stickerSize * 1.1) / 2;
    stickers.slice(0, 4).forEach((emoji, idx) => {
      ctx.fillText(emoji, startX + idx * stickerSize * 1.1, h * 0.18);
    });
  }

  if (hasText && overlayText) {
    const fontSize = Math.max(22, Math.round(w * 0.055));
    ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const yPos =
      overlayText.position === 'top'
        ? h * 0.16
        : overlayText.position === 'bottom'
          ? h * 0.82
          : h * 0.5;
    const label = overlayText.text.trim().slice(0, 80);
    const metrics = ctx.measureText(label);
    const padX = Math.round(fontSize * 0.55);
    const padY = Math.round(fontSize * 0.32);
    const boxW = Math.min(w * 0.9, metrics.width + padX * 2);
    const boxH = fontSize + padY * 2;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.roundRect?.(w / 2 - boxW / 2, yPos - boxH / 2, boxW, boxH, 12);
    ctx.fill();
    ctx.fillStyle = overlayText.color || '#FFFFFF';
    ctx.fillText(label, w / 2, yPos, w * 0.84);
  }

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.86));
  if (!blob) return compressImage(file, { lowDataMode, isSlowNetwork });
  const editedFile = new File([blob], file.name.replace(/\.[^.]+$/, '_edited.jpg'), {
    type: 'image/jpeg',
  });
  return compressImage(editedFile, { lowDataMode, isSlowNetwork });
}

async function transcodeVideoWithRange(
  file: File,
  options: {
    startSec?: number;
    endSec?: number;
    maxHeight?: number;
    targetMaxBytes?: number;
    onProgress?: (pct: number) => void;
    forceProcess?: boolean;
    filterCss?: string;
    overlayText?: MediaOverlayText | null;
    stickers?: string[];
  }
): Promise<File> {
  const {
    startSec = 0,
    endSec,
    maxHeight = 720,
    targetMaxBytes = 5 * 1024 * 1024,
    onProgress,
    forceProcess = false,
    filterCss = 'none',
    overlayText = null,
    stickers = [],
  } = options;

  const hasFilter = Boolean(filterCss && filterCss !== 'none');
  const hasOverlay = Boolean(overlayText?.text?.trim()) || stickers.length > 0;
  const hasTrim = startSec > 0 || (typeof endSec === 'number' && endSec > 0);
  if (!forceProcess && !hasTrim && !hasFilter && !hasOverlay && file.size <= targetMaxBytes) {
    return file;
  }
  if (typeof MediaRecorder === 'undefined') {
    return file;
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const objUrl = URL.createObjectURL(file);
    video.src = objUrl;
    video.muted = true;
    video.playsInline = true;

    let audioHelper: OfflineAudioStreamHandle | null = null;
    const cleanup = () => {
      audioHelper?.dispose();
      URL.revokeObjectURL(objUrl);
    };

    video.onloadedmetadata = async () => {
      const totalDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const safeStart = Math.max(0, Math.min(startSec, Math.max(0, totalDuration - 0.5)));
      const rawEnd =
        typeof endSec === 'number' && endSec > safeStart
          ? Math.min(endSec, totalDuration || endSec)
          : totalDuration;
      const clampedEnd = Math.min(rawEnd, safeStart + 900); // max 15 minutes
      const segDuration = Math.max(0.5, clampedEnd - safeStart);

      const srcH = video.videoHeight || 720;
      const srcW = video.videoWidth || 1280;
      const targetHeight = Math.min(maxHeight, srcH);
      const scale = targetHeight / srcH;
      const targetWidth = Math.max(2, Math.round((srcW * scale) / 2) * 2);
      const evenHeight = Math.max(2, Math.round(targetHeight / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = evenHeight;
      if (typeof canvas.captureStream !== 'function') {
        cleanup();
        resolve(file);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        cleanup();
        resolve(file);
        return;
      }

      // Compute bitrate so output aims <= targetMaxBytes (4.8MB budget minus audio)
      const audioBps = 48_000;
      const budgetBits = Math.max(1_200_000, Math.floor(targetMaxBytes * 0.92 * 8));
      const dynamicBps = Math.floor(budgetBits / Math.max(1, segDuration)) - audioBps;
      const videoBitsPerSecond = Math.max(180_000, Math.min(1_200_000, dynamicBps));

      audioHelper = await createOfflineAudioStreamForMedia(file, {
        startOffsetSec: safeStart,
      });

      const stream = canvas.captureStream(24);
      if (audioHelper.hasDecodedAudio) {
        audioHelper.audioTracks.forEach((t) => stream.addTrack(t));
        video.muted = true;
      } else {
        try {
          const capVideo = video as HTMLVideoElement & {
            captureStream?: () => MediaStream;
            mozCaptureStream?: () => MediaStream;
          };
          const videoStream = capVideo.captureStream?.() || capVideo.mozCaptureStream?.();
          if (videoStream) {
            const capAudioTracks = videoStream.getAudioTracks();
            capAudioTracks.forEach((t) => stream.addTrack(t));
            video.muted = capAudioTracks.length === 0;
          }
        } catch {
          // continue without audio track if blocked
        }
      }

      const mimeType = getSupportedVideoMimeType();

      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, {
              mimeType,
              videoBitsPerSecond,
              audioBitsPerSecond: audioBps,
            })
          : new MediaRecorder(stream);
      } catch {
        cleanup();
        resolve(file);
        return;
      }

      const chunks: Blob[] = [];
      let stopped = false;
      let resolved = false;
      let animId = 0;

      const safeResolve = (resultFile: File) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(watchdogTimer);
        cleanup();
        resolve(resultFile);
      };

      const finishStop = () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(animId);
        audioHelper?.stop();
        video.pause();
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            safeResolve(file);
          }
        }
      };

      const watchdogTimer = setTimeout(() => {
        finishStop();
        setTimeout(() => safeResolve(file), 600);
      }, Math.min(25_000, Math.max(8_000, segDuration * 1500 + 5_000)));

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        const outType = recorder.mimeType || mimeType || 'video/webm';
        const outExt = mimeTypeToExtension(outType);
        const blob = new Blob(chunks, { type: outType });
        if (
          blob.size > 0 &&
          (hasTrim || hasFilter || hasOverlay || blob.size < file.size || file.size > targetMaxBytes)
        ) {
          safeResolve(
            new File([blob], file.name.replace(/\.[^.]+$/, `.${outExt}`), { type: outType })
          );
        } else {
          safeResolve(file);
        }
      };

      const draw = () => {
        if (stopped || video.paused || video.ended) return;
        if (hasFilter && 'filter' in ctx) {
          ctx.filter = filterCss;
        }
        ctx.drawImage(video, 0, 0, targetWidth, evenHeight);
        ctx.filter = 'none';

        if (stickers.length > 0) {
          const stickerSize = Math.max(24, Math.round(targetWidth * 0.09));
          ctx.font = `${stickerSize}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const startX =
            targetWidth * 0.5 - ((Math.min(stickers.length, 4) - 1) * stickerSize * 1.1) / 2;
          stickers.slice(0, 4).forEach((emoji, idx) => {
            ctx.fillText(emoji, startX + idx * stickerSize * 1.1, evenHeight * 0.16);
          });
        }

        if (overlayText?.text?.trim()) {
          const fontSize = Math.max(18, Math.round(targetWidth * 0.055));
          ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const yPos =
            overlayText.position === 'top'
              ? evenHeight * 0.16
              : overlayText.position === 'bottom'
                ? evenHeight * 0.82
                : evenHeight * 0.5;
          const label = overlayText.text.trim().slice(0, 80);
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          const metrics = ctx.measureText(label);
          const boxW = Math.min(targetWidth * 0.9, metrics.width + fontSize);
          const boxH = fontSize * 1.65;
          ctx.fillRect(targetWidth / 2 - boxW / 2, yPos - boxH / 2, boxW, boxH);
          ctx.fillStyle = overlayText.color || '#FFFFFF';
          ctx.fillText(label, targetWidth / 2, yPos, targetWidth * 0.84);
        }

        if (onProgress) {
          const elapsed = Math.max(0, video.currentTime - safeStart);
          onProgress(Math.min(99, Math.round((elapsed / segDuration) * 100)));
        }
        if (video.currentTime >= clampedEnd) {
          finishStop();
          return;
        }
        animId = requestAnimationFrame(draw);
      };

      const startPlayback = () => {
        video.onplay = () => {
          audioHelper?.start(0);
          recorder.start(250);
          draw();
        };
        video.onended = () => finishStop();
        video.play().catch(() => {
          if (!video.muted) {
            video.muted = true;
            video.play().catch(() => safeResolve(file));
          } else {
            safeResolve(file);
          }
        });
      };

      if (safeStart > 0.05) {
        video.onseeked = () => {
          video.onseeked = null;
          startPlayback();
        };
        video.currentTime = safeStart;
      } else {
        startPlayback();
      }
    };

    video.onerror = () => {
      cleanup();
      resolve(file);
    };
  });
}

export async function compressVideoForNetwork(
  file: File,
  options: {
    lowDataMode?: boolean;
    isSlowNetwork?: boolean;
    filterCss?: string;
    overlayText?: MediaOverlayText | null;
    stickers?: string[];
  } = {},
  onProgress?: (pct: number) => void
): Promise<File> {
  const lowOrSlow = Boolean(options.lowDataMode || options.isSlowNetwork);
  const maxHeight = lowOrSlow ? 480 : 720;
  const targetMaxBytes = lowOrSlow ? 1.8 * 1024 * 1024 : 5 * 1024 * 1024;
  const hasEdits =
    Boolean(options.filterCss && options.filterCss !== 'none') ||
    Boolean(options.overlayText?.text?.trim()) ||
    Boolean(options.stickers && options.stickers.length > 0);
  if (file.size <= targetMaxBytes && !hasEdits) {
    return file;
  }
  return transcodeVideoWithRange(file, {
    maxHeight,
    targetMaxBytes,
    onProgress,
    forceProcess: hasEdits,
    filterCss: options.filterCss,
    overlayText: options.overlayText,
    stickers: options.stickers,
  });
}

export async function compressVideoTo720p(
  file: File,
  onProgress?: (pct: number) => void
): Promise<File> {
  return compressVideoForNetwork(file, {}, onProgress);
}

// Backwards-compatible alias
export async function compressVideoTo480p(
  file: File,
  onProgress?: (pct: number) => void
): Promise<File> {
  return compressVideoForNetwork(file, { lowDataMode: true }, onProgress);
}

export async function trimVideoSegment(
  file: File,
  startSec: number,
  endSec: number,
  onProgress?: (pct: number) => void,
  edits?: {
    filterCss?: string;
    overlayText?: MediaOverlayText | null;
    stickers?: string[];
  }
): Promise<File> {
  return transcodeVideoWithRange(file, {
    startSec,
    endSec,
    maxHeight: 720,
    targetMaxBytes: 5 * 1024 * 1024,
    onProgress,
    forceProcess: true,
    filterCss: edits?.filterCss,
    overlayText: edits?.overlayText,
    stickers: edits?.stickers,
  });
}

const BAD_WORDS_AND_SCAMS = [
  'free money',
  'double your money',
  'send momo pin',
  'momo pin',
  'lottery winner',
  'claim your prize',
  'bit.ly/',
  'tinyurl.com/',
  'porn',
  'nude',
  'kill yourself',
  'idiot',
  'stupid',
  'scam',
  'fraud',
];

export function detectFlaggedContent(text = ''): boolean {
  const lower = text.toLowerCase();
  return BAD_WORDS_AND_SCAMS.some((term) => lower.includes(term));
}
