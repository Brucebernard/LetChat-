import type { MediaOverlayText } from './mediaUtils';

export interface WatermarkCornerFlags {
  topLeft: boolean;
  topRight: boolean;
  bottomLeft: boolean;
  bottomRight: boolean;
}

export interface ExternalWatermarkAnalysis {
  matchedSourceName: string | null;
  hasExternalWatermark: boolean;
  corners: WatermarkCornerFlags;
  trimEndSec: number | null;
  duration: number;
}

const EXTERNAL_APP_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\b(tiktok|snaptik|ssstik|tikmate|musically|ttdown)\b/i, label: 'TikTok' },
  { pattern: /\b(reels|insta|igdown|instasave|instagram)\b/i, label: 'Instagram Reels' },
  { pattern: /\b(capcut|inshot|kinemaster|vivavideo|splice)\b/i, label: 'CapCut / Editor' },
  { pattern: /\b(shorts|ytshorts|ytdown|yt5s|savefrom)\b/i, label: 'YouTube Shorts' },
  { pattern: /\b(likee|kwai|moj|snapchat|fbdown|triller|vidmate)\b/i, label: 'Social Video' },
];

export function detectExternalAppByFilename(fileName = ''): string | null {
  for (const item of EXTERNAL_APP_PATTERNS) {
    if (item.pattern.test(fileName)) return item.label;
  }
  return null;
}

export function getSupportedVideoMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  return candidates.find((m) => {
    try {
      return MediaRecorder.isTypeSupported(m);
    } catch {
      return false;
    }
  });
}

export function mimeTypeToExtension(mimeType = ''): string {
  return mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
}

function createSilentVideoAudioStream(video: HTMLVideoElement): {
  audioTracks: MediaStreamTrack[];
  dispose: () => void;
} {
  let audioCtx: AudioContext | null = null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaElementSource(video);
      const dest = audioCtx.createMediaStreamDestination();
      source.connect(dest);
      // Intentionally do NOT connect to audioCtx.destination so speakers stay quiet during export
      audioCtx.resume().catch(() => {});
      const tracks = dest.stream.getAudioTracks();
      if (tracks.length > 0) {
        return {
          audioTracks: tracks,
          dispose: () => {
            try {
              source.disconnect();
            } catch {
              // ignore
            }
            audioCtx?.close().catch(() => {});
          },
        };
      }
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  } catch {
    audioCtx?.close().catch(() => {});
  }

  try {
    const capVideo = video as HTMLVideoElement & {
      captureStream?: () => MediaStream;
      mozCaptureStream?: () => MediaStream;
    };
    const fallbackStream = capVideo.captureStream?.() || capVideo.mozCaptureStream?.();
    if (fallbackStream) {
      return {
        audioTracks: fallbackStream.getAudioTracks(),
        dispose: () => {},
      };
    }
  } catch {
    // ignore
  }

  return { audioTracks: [], dispose: () => {} };
}

/**
 * Draws the official LetChat FLOW icon & sign badge (matching LetChatLogo.tsx)
 * cleanly onto a 2D canvas context, alternating corners like TikTok downloads.
 */
export function drawLetChatFlowSign(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedSec: number,
  options?: {
    creatorHandle?: string;
    bounceCorners?: boolean;
    scaleMultiplier?: number;
  }
): void {
  const minSide = Math.min(width, height);
  const scaleMult = options?.scaleMultiplier ?? 1;
  const iconBox = Math.max(24, Math.min(44, Math.round(minSide * 0.068 * scaleMult)));
  const titleSize = Math.max(11, Math.round(iconBox * 0.42));
  const handleSize = Math.max(9, Math.round(iconBox * 0.34));
  const cleanHandle = (options?.creatorHandle || '').trim();
  const formattedHandle = cleanHandle
    ? cleanHandle.startsWith('@')
      ? cleanHandle
      : `@${cleanHandle}`
    : '';

  ctx.save();
  ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  const titleW = ctx.measureText('LetChat FLOW').width;
  ctx.font = `700 ${handleSize}px "DM Sans", system-ui, -apple-system, sans-serif`;
  const handleW = formattedHandle ? ctx.measureText(formattedHandle).width : 0;

  const textW = Math.max(titleW, handleW);
  const padX = Math.round(iconBox * 0.28);
  const padY = Math.round(iconBox * 0.2);
  const gap = Math.round(iconBox * 0.28);
  const badgeW = padX * 2 + iconBox + gap + textW;
  const badgeH = Math.max(iconBox + padY * 2, titleSize + (formattedHandle ? handleSize + 4 : 0) + padY * 2);

  const marginX = Math.max(12, Math.round(width * 0.035));
  const marginY = Math.max(14, Math.round(height * 0.04));

  // Alternate between bottom-right and top-left every 3.5 seconds when bounceCorners is enabled (TikTok style)
  const useTopLeft = Boolean(options?.bounceCorners) && Math.floor(elapsedSec / 3.5) % 2 === 1;
  const x = useTopLeft ? marginX : Math.max(marginX, width - badgeW - marginX);
  const y = useTopLeft ? marginY : Math.max(marginY, height - badgeH - marginY);

  // Subtle translucent backdrop pill behind logo for guaranteed contrast
  ctx.fillStyle = 'rgba(10, 10, 14, 0.58)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, badgeW, badgeH, Math.round(iconBox * 0.32));
  } else {
    ctx.rect(x, y, badgeW, badgeH);
  }
  ctx.fill();
  ctx.stroke();

  // Icon square (#0A0A0A with gradient chat bubble & wave)
  const ix = x + padX;
  const iy = y + (badgeH - iconBox) / 2;
  ctx.fillStyle = '#0A0A0A';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(ix, iy, iconBox, iconBox, Math.round(iconBox * 0.26));
  } else {
    ctx.rect(ix, iy, iconBox, iconBox);
  }
  ctx.fill();

  const u = iconBox / 64;
  const grad = ctx.createLinearGradient(ix + 8 * u, iy + 8 * u, ix + 56 * u, iy + 56 * u);
  grad.addColorStop(0, '#7C3AED');
  grad.addColorStop(0.55, '#4F46E5');
  grad.addColorStop(1, '#00E5FF');

  // Outer chat bubble
  ctx.save();
  ctx.translate(ix, iy);
  ctx.beginPath();
  ctx.moveTo(14 * u, 14 * u);
  ctx.quadraticCurveTo(14 * u, 8 * u, 20 * u, 8 * u);
  ctx.lineTo(44 * u, 8 * u);
  ctx.quadraticCurveTo(56 * u, 8 * u, 56 * u, 20 * u);
  ctx.lineTo(56 * u, 34 * u);
  ctx.quadraticCurveTo(56 * u, 46 * u, 44 * u, 46 * u);
  ctx.lineTo(26 * u, 46 * u);
  ctx.lineTo(14 * u, 56 * u);
  ctx.closePath();
  ctx.fillStyle = 'rgba(124, 58, 237, 0.22)';
  ctx.fill();
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(1.5, 3.2 * u);
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Signature wave stroke
  ctx.beginPath();
  ctx.moveTo(22 * u, 27 * u);
  ctx.bezierCurveTo(25 * u, 22 * u, 28.5 * u, 22 * u, 31.5 * u, 27 * u);
  ctx.bezierCurveTo(34.5 * u, 32 * u, 38 * u, 32 * u, 41 * u, 27 * u);
  ctx.quadraticCurveTo(44 * u, 23.6 * u, 47 * u, 26 * u);
  ctx.strokeStyle = '#00E5FF';
  ctx.lineWidth = Math.max(1.6, 3.4 * u);
  ctx.lineCap = 'round';
  ctx.stroke();

  // Start & end pulse dots
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(22 * u, 27 * u, Math.max(1.4, 2.6 * u), 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#00E5FF';
  ctx.beginPath();
  ctx.arc(47 * u, 26 * u, Math.max(1.4, 2.6 * u), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Brand text + creator handle
  const tx = ix + iconBox + gap;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 4;

  if (formattedHandle) {
    ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('LetChat FLOW', tx, y + badgeH * 0.36);

    ctx.font = `700 ${handleSize}px "DM Sans", system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = '#00E5FF';
    ctx.fillText(formattedHandle, tx, y + badgeH * 0.72);
  } else {
    ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('LetChat FLOW', tx, y + badgeH * 0.52);
  }

  ctx.restore();
}

function measureCornerEdgeDensity(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): number {
  if (rw <= 2 || rh <= 2) return 0;
  try {
    const data = ctx.getImageData(rx, ry, rw, rh).data;
    let brightEdgeHits = 0;
    let total = 0;
    for (let y = 1; y < rh - 1; y += 2) {
      for (let x = 1; x < rw - 1; x += 2) {
        const idx = (y * rw + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const rightIdx = (y * rw + (x + 1)) * 4;
        const rLuma =
          0.299 * data[rightIdx] + 0.587 * data[rightIdx + 1] + 0.114 * data[rightIdx + 2];
        if (luma > 185 && Math.abs(luma - rLuma) > 38) {
          brightEdgeHits += 1;
        }
        total += 1;
      }
    }
    return total > 0 ? brightEdgeHits / total : 0;
  } catch {
    return 0;
  }
}

function measureAvgLuma(ctx: CanvasRenderingContext2D, w: number, h: number): number {
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 16) {
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      count += 1;
    }
    return count > 0 ? sum / count : 100;
  } catch {
    return 100;
  }
}

/**
 * Quickly scans key frames of a video file to detect external app corner signs
 * (TikTok, Instagram Reels, CapCut, YouTube Shorts, Likee, etc.) and dark outro cards.
 */
export async function analyzeExternalAppVideo(file: File): Promise<ExternalWatermarkAnalysis> {
  const matchedSourceName = detectExternalAppByFilename(file.name);
  const emptyResult: ExternalWatermarkAnalysis = {
    matchedSourceName,
    hasExternalWatermark: Boolean(matchedSourceName),
    corners: {
      topLeft: Boolean(matchedSourceName),
      topRight: Boolean(matchedSourceName),
      bottomLeft: Boolean(matchedSourceName),
      bottomRight: Boolean(matchedSourceName),
    },
    trimEndSec: null,
    duration: 0,
  };

  if (typeof document === 'undefined') return emptyResult;

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const objUrl = URL.createObjectURL(file);
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (res: ExternalWatermarkAnalysis) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(objUrl);
      resolve(res);
    };

    const timer = setTimeout(() => finish(emptyResult), 3500);

    video.onerror = () => finish(emptyResult);

    video.onloadedmetadata = async () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (dur < 1.2) {
        finish({ ...emptyResult, duration: dur });
        return;
      }

      const sw = 160;
      const sh = Math.max(90, Math.round((video.videoHeight || 16) / Math.max(1, video.videoWidth || 9) * sw));
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        finish({ ...emptyResult, duration: dur });
        return;
      }

      const seekTo = (sec: number) =>
        new Promise<void>((resSeek) => {
          let done = false;
          const t = setTimeout(() => {
            if (!done) {
              done = true;
              resSeek();
            }
          }, 800);
          video.onseeked = () => {
            if (!done) {
              done = true;
              clearTimeout(t);
              resSeek();
            }
          };
          try {
            video.currentTime = Math.max(0, Math.min(dur - 0.1, sec));
          } catch {
            clearTimeout(t);
            resSeek();
          }
        });

      const cw = Math.round(sw * 0.36);
      const ch = Math.round(sh * 0.16);
      let tlScore = 0;
      let trScore = 0;
      let blScore = 0;
      let brScore = 0;
      let midLuma = 90;

      // Sample 18% and 55% frames to detect static corner logo overlays
      await seekTo(dur * 0.18);
      ctx.drawImage(video, 0, 0, sw, sh);
      tlScore = Math.max(tlScore, measureCornerEdgeDensity(ctx, 0, 0, cw, ch));
      trScore = Math.max(trScore, measureCornerEdgeDensity(ctx, sw - cw, 0, cw, ch));
      blScore = Math.max(blScore, measureCornerEdgeDensity(ctx, 0, sh - ch, cw, ch));
      brScore = Math.max(brScore, measureCornerEdgeDensity(ctx, sw - cw, sh - ch, cw, ch));

      await seekTo(dur * 0.55);
      ctx.drawImage(video, 0, 0, sw, sh);
      midLuma = measureAvgLuma(ctx, sw, sh);
      tlScore = (tlScore + measureCornerEdgeDensity(ctx, 0, 0, cw, ch)) / 2;
      trScore = (trScore + measureCornerEdgeDensity(ctx, sw - cw, 0, cw, ch)) / 2;
      blScore = (blScore + measureCornerEdgeDensity(ctx, 0, sh - ch, cw, ch)) / 2;
      brScore = (brScore + measureCornerEdgeDensity(ctx, sw - cw, sh - ch, cw, ch)) / 2;

      // Check final 1.2s for TikTok/CapCut dark outro sign-off card
      let trimEndSec: number | null = null;
      if (dur > 3.2) {
        await seekTo(dur - 0.35);
        ctx.drawImage(video, 0, 0, sw, sh);
        const endLuma = measureAvgLuma(ctx, sw, sh);
        if (endLuma < 24 && midLuma > 38) {
          await seekTo(dur - 1.35);
          ctx.drawImage(video, 0, 0, sw, sh);
          const earlierLuma = measureAvgLuma(ctx, sw, sh);
          trimEndSec = earlierLuma < 24 ? Math.max(1.5, dur - 1.55) : Math.max(1.5, dur - 1.0);
        }
      }

      const threshold = 0.032;
      const detectedCorners: WatermarkCornerFlags = {
        topLeft: Boolean(matchedSourceName) || tlScore > threshold,
        topRight: Boolean(matchedSourceName) || trScore > threshold,
        bottomLeft: Boolean(matchedSourceName) || blScore > threshold,
        bottomRight: Boolean(matchedSourceName) || brScore > threshold,
      };
      const anyCorner =
        detectedCorners.topLeft ||
        detectedCorners.topRight ||
        detectedCorners.bottomLeft ||
        detectedCorners.bottomRight;

      finish({
        matchedSourceName,
        hasExternalWatermark: Boolean(matchedSourceName) || anyCorner || trimEndSec !== null,
        corners: detectedCorners,
        trimEndSec,
        duration: dur,
      });
    };

    video.src = objUrl;
  });
}

function patchWatermarkCornerZone(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  corner: 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'
): void {
  const bw = Math.round(dstW * 0.32);
  const bh = Math.round(dstH * 0.11);
  const sw = Math.round(srcW * 0.32);
  const sh = Math.round(srcH * 0.11);
  const shiftY = Math.round(srcH * 0.12);

  let dx = 0;
  let dy = 0;
  let sx = 0;
  let sy = 0;

  if (corner === 'topLeft') {
    dx = 0;
    dy = 0;
    sx = Math.round(srcW * 0.06);
    sy = shiftY;
  } else if (corner === 'topRight') {
    dx = dstW - bw;
    dy = 0;
    sx = Math.max(0, srcW - sw - Math.round(srcW * 0.06));
    sy = shiftY;
  } else if (corner === 'bottomLeft') {
    dx = 0;
    dy = dstH - bh;
    sx = Math.round(srcW * 0.06);
    sy = Math.max(0, srcH - sh - shiftY);
  } else {
    dx = dstW - bw;
    dy = dstH - bh;
    sx = Math.max(0, srcW - sw - Math.round(srcW * 0.06));
    sy = Math.max(0, srcH - sh - shiftY);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, bw, bh);
  ctx.clip();
  ctx.filter = 'blur(7px)';
  ctx.drawImage(video, sx, sy, sw, sh, dx - 6, dy - 6, bw + 12, bh + 12);
  ctx.filter = 'none';
  ctx.restore();
}

/**
 * Automatically strips external app watermark signs (TikTok, Reels, CapCut, Shorts, etc.)
 * via smart edge overscan + corner logo cleanup + outro trim, and replaces them with
 * the LetChat FLOW app sign before upload.
 */
export async function processUploadedVideoBranding(
  file: File,
  options: {
    creatorHandle?: string;
    analysis?: ExternalWatermarkAnalysis | null;
    maxHeight?: number;
    filterCss?: string;
    overlayText?: MediaOverlayText | null;
    stickers?: string[];
    onProgress?: (pct: number) => void;
  } = {}
): Promise<File> {
  if (typeof MediaRecorder === 'undefined' || typeof document === 'undefined') {
    return file;
  }

  const analysis = options.analysis ?? (await analyzeExternalAppVideo(file));
  const mimeType = getSupportedVideoMimeType();
  const maxHeight = options.maxHeight ?? 720;
  const hasFilter = Boolean(options.filterCss && options.filterCss !== 'none');
  const hasOverlay = Boolean(options.overlayText?.text?.trim()) || (options.stickers?.length || 0) > 0;

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const objUrl = URL.createObjectURL(file);
    video.src = objUrl;
    video.muted = false;
    video.playsInline = true;

    let resolved = false;
    let audioHelper: { audioTracks: MediaStreamTrack[]; dispose: () => void } | null = null;
    const cleanup = () => {
      audioHelper?.dispose();
      URL.revokeObjectURL(objUrl);
    };

    const safeResolve = (out: File) => {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve(out);
    };

    video.onerror = () => safeResolve(file);

    video.onloadedmetadata = () => {
      const totalDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      // Guard mobile phones from freezing on ultra-long (> 70s) clips
      if (totalDur <= 0 || totalDur > 70) {
        safeResolve(file);
        return;
      }

      const clampedEnd =
        analysis.trimEndSec && analysis.trimEndSec < totalDur
          ? Math.max(1.2, analysis.trimEndSec)
          : totalDur;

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
        safeResolve(file);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        safeResolve(file);
        return;
      }

      const stream = canvas.captureStream(24);
      audioHelper = createSilentVideoAudioStream(video);
      audioHelper.audioTracks.forEach((t) => stream.addTrack(t));

      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, {
              mimeType,
              videoBitsPerSecond: 1_100_000,
              audioBitsPerSecond: 64_000,
            })
          : new MediaRecorder(stream);
      } catch {
        safeResolve(file);
        return;
      }

      const chunks: Blob[] = [];
      let stopped = false;
      let animId = 0;

      const finishStop = () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(animId);
        video.pause();
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            safeResolve(file);
          }
        }
      };

      const watchdog = setTimeout(() => {
        finishStop();
        setTimeout(() => safeResolve(file), 600);
      }, Math.min(75_000, Math.max(10_000, clampedEnd * 1600 + 6_000)));

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        clearTimeout(watchdog);
        const outType = recorder.mimeType || mimeType || 'video/webm';
        const blob = new Blob(chunks, { type: outType });
        if (blob.size > 0) {
          const outExt = mimeTypeToExtension(outType);
          safeResolve(
            new File([blob], file.name.replace(/\.[^.]+$/, `_letchat.${outExt}`), {
              type: outType,
            })
          );
        } else {
          safeResolve(file);
        }
      };

      // Slight 4.5% edge overscan crop strips border watermarks cleanly
      const cropInsetRatio = analysis.hasExternalWatermark ? 0.045 : 0;
      const cropX = Math.round(srcW * cropInsetRatio);
      const cropY = Math.round(srcH * cropInsetRatio);
      const cropW = Math.max(2, srcW - cropX * 2);
      const cropH = Math.max(2, srcH - cropY * 2);

      const drawFrame = () => {
        if (stopped || video.paused || video.ended) return;

        if (hasFilter && 'filter' in ctx && options.filterCss) {
          ctx.filter = options.filterCss;
        }
        ctx.drawImage(video, cropX, cropY, cropW, cropH, 0, 0, targetWidth, evenHeight);
        ctx.filter = 'none';

        // Clean detected external watermark corner zones if any
        if (analysis.hasExternalWatermark) {
          if (analysis.corners.topLeft) {
            patchWatermarkCornerZone(ctx, video, srcW, srcH, targetWidth, evenHeight, 'topLeft');
          }
          if (analysis.corners.topRight) {
            patchWatermarkCornerZone(ctx, video, srcW, srcH, targetWidth, evenHeight, 'topRight');
          }
          if (analysis.corners.bottomLeft) {
            patchWatermarkCornerZone(ctx, video, srcW, srcH, targetWidth, evenHeight, 'bottomLeft');
          }
          if (analysis.corners.bottomRight) {
            patchWatermarkCornerZone(ctx, video, srcW, srcH, targetWidth, evenHeight, 'bottomRight');
          }
        }

        // Preserve any user stickers/text overlays
        if (hasOverlay && options.stickers && options.stickers.length > 0) {
          const stickerSize = Math.max(24, Math.round(targetWidth * 0.09));
          ctx.font = `${stickerSize}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const startX =
            targetWidth * 0.5 - ((Math.min(options.stickers.length, 4) - 1) * stickerSize * 1.1) / 2;
          options.stickers.slice(0, 4).forEach((emoji, idx) => {
            ctx.fillText(emoji, startX + idx * stickerSize * 1.1, evenHeight * 0.16);
          });
        }

        if (options.overlayText?.text?.trim()) {
          const fontSize = Math.max(18, Math.round(targetWidth * 0.055));
          ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const yPos =
            options.overlayText.position === 'top'
              ? evenHeight * 0.16
              : options.overlayText.position === 'bottom'
                ? evenHeight * 0.82
                : evenHeight * 0.5;
          const label = options.overlayText.text.trim().slice(0, 80);
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          const metrics = ctx.measureText(label);
          const boxW = Math.min(targetWidth * 0.9, metrics.width + fontSize);
          const boxH = fontSize * 1.65;
          ctx.fillRect(targetWidth / 2 - boxW / 2, yPos - boxH / 2, boxW, boxH);
          ctx.fillStyle = options.overlayText.color || '#FFFFFF';
          ctx.fillText(label, targetWidth / 2, yPos, targetWidth * 0.84);
        }

        // Replace external sign with LetChat FLOW sign
        drawLetChatFlowSign(ctx, targetWidth, evenHeight, video.currentTime, {
          creatorHandle: options.creatorHandle,
          bounceCorners: true,
        });

        options.onProgress?.(Math.min(99, Math.round((video.currentTime / clampedEnd) * 100)));

        if (video.currentTime >= clampedEnd) {
          finishStop();
          return;
        }
        animId = requestAnimationFrame(drawFrame);
      };

      video.onplay = () => {
        recorder.start(250);
        drawFrame();
      };
      video.onended = () => finishStop();
      video.play().catch(() => {
        clearTimeout(watchdog);
        safeResolve(file);
      });
    };
  });
}

/**
 * Renders a downloaded Moment video with the official LetChat FLOW app logo
 * attached like TikTok (alternating corners + creator handle).
 * Returns null cleanly on unsupported browsers/long clips so caller can fall back.
 */
export async function renderBrandedVideoDownload(
  sourceBlob: Blob,
  options: {
    creatorHandle?: string;
    onProgress?: (pct: number) => void;
  } = {}
): Promise<{ blob: Blob; ext: string } | null> {
  if (typeof MediaRecorder === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  const mimeType = getSupportedVideoMimeType();

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const objUrl = URL.createObjectURL(sourceBlob);
    video.src = objUrl;
    video.muted = false;
    video.playsInline = true;

    let resolved = false;
    let audioHelper: { audioTracks: MediaStreamTrack[]; dispose: () => void } | null = null;
    const finish = (out: { blob: Blob; ext: string } | null) => {
      if (resolved) return;
      resolved = true;
      audioHelper?.dispose();
      URL.revokeObjectURL(objUrl);
      resolve(out);
    };

    video.onerror = () => finish(null);

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (dur <= 0 || dur > 75) {
        finish(null);
        return;
      }

      const srcH = video.videoHeight || 720;
      const srcW = video.videoWidth || 1280;
      const targetHeight = Math.min(720, srcH);
      const scale = targetHeight / srcH;
      const targetWidth = Math.max(2, Math.round((srcW * scale) / 2) * 2);
      const evenHeight = Math.max(2, Math.round(targetHeight / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = evenHeight;
      if (typeof canvas.captureStream !== 'function') {
        finish(null);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        finish(null);
        return;
      }

      const stream = canvas.captureStream(24);
      audioHelper = createSilentVideoAudioStream(video);
      audioHelper.audioTracks.forEach((t) => stream.addTrack(t));

      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, {
              mimeType,
              videoBitsPerSecond: 1_100_000,
              audioBitsPerSecond: 64_000,
            })
          : new MediaRecorder(stream);
      } catch {
        finish(null);
        return;
      }

      const chunks: Blob[] = [];
      let stopped = false;
      let animId = 0;

      const finishStop = () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(animId);
        video.pause();
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            finish(null);
          }
        }
      };

      const watchdog = setTimeout(() => {
        finishStop();
        setTimeout(() => finish(null), 600);
      }, Math.min(80_000, Math.max(10_000, dur * 1600 + 6_000)));

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        clearTimeout(watchdog);
        const outType = recorder.mimeType || mimeType || 'video/webm';
        const outBlob = new Blob(chunks, { type: outType });
        if (outBlob.size > 0) {
          finish({ blob: outBlob, ext: mimeTypeToExtension(outType) });
        } else {
          finish(null);
        }
      };

      const draw = () => {
        if (stopped || video.paused || video.ended) return;
        ctx.drawImage(video, 0, 0, targetWidth, evenHeight);
        drawLetChatFlowSign(ctx, targetWidth, evenHeight, video.currentTime, {
          creatorHandle: options.creatorHandle,
          bounceCorners: true,
        });
        options.onProgress?.(Math.min(99, Math.round((video.currentTime / dur) * 100)));
        if (video.currentTime >= dur) {
          finishStop();
          return;
        }
        animId = requestAnimationFrame(draw);
      };

      video.onplay = () => {
        recorder.start(250);
        draw();
      };
      video.onended = () => finishStop();
      video.play().catch(() => {
        clearTimeout(watchdog);
        finish(null);
      });
    };
  });
}

/**
 * Attaches the LetChat FLOW app logo badge onto a downloaded image Blob.
 */
export async function renderBrandedImageDownload(
  sourceBlob: Blob,
  creatorHandle?: string
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const objUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = objUrl;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return null;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    drawLetChatFlowSign(ctx, w, h, 0, { creatorHandle, bounceCorners: false });
    return await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}
