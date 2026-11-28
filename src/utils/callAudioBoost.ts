export interface CallAudioBoostController {
  attachStream: (stream: MediaStream | null) => boolean;
  setSpeakerAndVolume: (speakerOn: boolean, volumePercent: number) => void;
  resume: () => Promise<boolean>;
  isWebAudioActive: () => boolean;
  destroy: () => void;
}

/**
 * High-loudness Web Audio GainNode + DynamicsCompressor amplifier for WebRTC calls.
 * Boosts quiet peer microphone feeds (default 1.8x on speaker at 100%, up to 2.7x at 150%)
 * without clipping or double-playback echo.
 */
export function createCallAudioBoost(
  onWebAudioActiveChange?: (active: boolean) => void
): CallAudioBoostController {
  let ctx: AudioContext | null = null;
  let gainNode: GainNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let currentStreamId: string | null = null;
  let currentTrackId: string | null = null;
  let speaker = true;
  let volumePct = 100;
  let active = false;

  const computeGain = () => {
    const pct = Math.max(0, Math.min(150, volumePct)) / 100;
    const baseBoost = speaker ? 1.85 : 0.65;
    return pct * baseBoost;
  };

  const notifyActive = () => {
    const isRunning = Boolean(ctx && ctx.state === 'running' && sourceNode);
    if (isRunning !== active) {
      active = isRunning;
      onWebAudioActiveChange?.(active);
    }
  };

  const ensureContext = () => {
    if (typeof window === 'undefined') return null;
    if (!ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
      gainNode = ctx.createGain();
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.2;

      gainNode.gain.value = computeGain();
      gainNode.connect(compressor);
      compressor.connect(ctx.destination);

      ctx.onstatechange = () => {
        notifyActive();
      };
    }
    return ctx;
  };

  const attachStream = (stream: MediaStream | null): boolean => {
    if (!stream) return false;
    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack || audioTrack.readyState === 'ended') {
      return false;
    }
    if (currentStreamId === stream.id && currentTrackId === audioTrack.id && sourceNode) {
      if (ctx?.state === 'suspended') {
        ctx.resume().then(notifyActive).catch(() => {});
      }
      notifyActive();
      return active;
    }

    const audioCtx = ensureContext();
    if (!audioCtx || !gainNode) return false;

    try {
      if (sourceNode) {
        sourceNode.disconnect();
        sourceNode = null;
      }
      const audioOnlyStream = new MediaStream([audioTrack]);
      sourceNode = audioCtx.createMediaStreamSource(audioOnlyStream);
      sourceNode.connect(gainNode);
      currentStreamId = stream.id;
      currentTrackId = audioTrack.id;
      gainNode.gain.setTargetAtTime(computeGain(), audioCtx.currentTime, 0.02);

      if (audioCtx.state === 'suspended') {
        audioCtx.resume().then(notifyActive).catch(() => {});
      }
      notifyActive();
      return active;
    } catch {
      return false;
    }
  };

  const setSpeakerAndVolume = (speakerOn: boolean, volumePercent: number) => {
    speaker = speakerOn;
    volumePct = volumePercent;
    if (ctx && gainNode) {
      try {
        gainNode.gain.setTargetAtTime(computeGain(), ctx.currentTime, 0.02);
      } catch {
        gainNode.gain.value = computeGain();
      }
    }
  };

  const resume = async (): Promise<boolean> => {
    const audioCtx = ensureContext();
    if (!audioCtx) return false;
    if (audioCtx.state === 'suspended') {
      try {
        await audioCtx.resume();
      } catch {
        return false;
      }
    }
    notifyActive();
    return audioCtx.state === 'running' && Boolean(sourceNode);
  };

  const destroy = () => {
    active = false;
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      sourceNode = null;
    }
    if (gainNode) {
      try {
        gainNode.disconnect();
      } catch {
        // ignore
      }
      gainNode = null;
    }
    if (compressor) {
      try {
        compressor.disconnect();
      } catch {
        // ignore
      }
      compressor = null;
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
    currentStreamId = null;
    currentTrackId = null;
  };

  return {
    attachStream,
    setSpeakerAndVolume,
    resume,
    isWebAudioActive: () => active,
    destroy,
  };
}

export const HIGH_QUALITY_CALL_AUDIO: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  sampleRate: 48000,
  channelCount: 1,
};

export async function applyOutputSinkPreference(
  mediaEl: HTMLMediaElement | null,
  speakerOn: boolean
): Promise<void> {
  if (!mediaEl || typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return;
  }
  const elWithSink = mediaEl as HTMLMediaElement & {
    setSinkId?: (sinkId: string) => Promise<void>;
  };
  if (typeof elWithSink.setSinkId !== 'function') return;

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((d) => d.kind === 'audiooutput');
    if (outputs.length === 0) return;

    const preferred = speakerOn
      ? outputs.find((d) => /speaker|loud|default/i.test(d.label)) || outputs[0]
      : outputs.find((d) => /earpiece|headphone|receiver|communications/i.test(d.label)) ||
        outputs[0];

    if (preferred?.deviceId) {
      await elWithSink.setSinkId(preferred.deviceId).catch(() => {});
    }
  } catch {
    // Browser blocked enumerateDevices or setSinkId; GainNode handles loudness cleanly
  }
}
