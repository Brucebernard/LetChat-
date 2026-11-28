import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  PhoneIncoming,
  Volume2,
  VolumeX,
  RefreshCw,
} from 'lucide-react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { CallRow, CallSession, Profile } from '../../types';
import { playCallRingtoneCycle } from '../../utils/messageSounds';
import { getDisplayName, setCachedProfile } from '../../utils/appCache';
import { ProfileAvatar, VerifiedNameBadge } from '../Common/VerifiedBadge';
import {
  applyOutputSinkPreference,
  CallAudioBoostController,
  createCallAudioBoost,
  HIGH_QUALITY_CALL_AUDIO,
} from '../../utils/callAudioBoost';

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.metered.ca:80' },
  { urls: 'stun:stun.l.google.com:19302' },
];

function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface VideoCallOverlayProps {
  callSession: CallSession;
  onEnd: () => void;
}

export default function VideoCallOverlay({ callSession, onEnd }: VideoCallOverlayProps) {
  const { profile, session } = useAuth();
  const { lowDataMode, voiceCallTone, videoCallTone } = useSettings();
  const { showToast } = useToast();

  const isCaller = callSession.callerId === profile?.id;
  const peerId = isCaller ? callSession.receiverId : callSession.callerId;
  const isVoiceCall = callSession.callType === 'voice';

  const [status, setStatus] = useState<string>(callSession.status || 'ringing');
  const [peerConnected, setPeerConnected] = useState(false);
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [callVolume, setCallVolume] = useState<number>(100);
  const [webAudioActive, setWebAudioActive] = useState(false);
  const [autoplayMutedFallback, setAutoplayMutedFallback] = useState(false);
  const [cameraOff, setCameraOff] = useState(isVoiceCall);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [callSeconds, setCallSeconds] = useState(0);
  const [peerProfile, setPeerProfile] = useState<Profile | null>(callSession.peer || null);
  const [connectionHint, setConnectionHint] = useState<string>('Connecting...');

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteMediaRef = useRef<HTMLVideoElement | null>(null);
  const audioBoostRef = useRef<CallAudioBoostController | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const signalChannelRef = useRef<RealtimeChannel | null>(null);
  const signalSubscribedRef = useRef(false);
  const rowChannelRef = useRef<RealtimeChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>(FALLBACK_ICE_SERVERS);
  const activeCallIdRef = useRef<string | undefined>(callSession.id);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const localIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const lastOfferSentRef = useRef<RTCSessionDescriptionInit | null>(null);
  const remoteOfferRef = useRef<RTCSessionDescriptionInit | null>(callSession.offer || null);
  const answerAppliedRef = useRef(false);
  const relayRetriedRef = useRef(false);
  const peerConnectedRef = useRef(false);
  const startedAtRef = useRef<string | null>(null);
  const endedRef = useRef(false);
  const roleRef = useRef<'caller' | 'callee'>(isCaller ? 'caller' : 'callee');

  if (!audioBoostRef.current) {
    audioBoostRef.current = createCallAudioBoost((active) => {
      setWebAudioActive(active);
    });
  }

  useEffect(() => {
    peerConnectedRef.current = peerConnected;
  }, [peerConnected]);

  // Load full peer profile (display_name, username, avatar_url, is_verified)
  useEffect(() => {
    if (!peerProfile && peerId) {
      supabase
        .from('profiles')
        .select('*')
        .eq('id', peerId)
        .maybeSingle()
        .then(({ data }) => {
          if (data) {
            const raw = data as Record<string, unknown>;
            const p: Profile = {
              id: String(raw.id || ''),
              username: String(raw.username || ''),
              display_name: String(raw.display_name || raw.full_name || raw.name || raw.username || ''),
              name: String(raw.name || raw.full_name || raw.username || ''),
              full_name: String(raw.full_name || raw.name || ''),
              bio: String(raw.about || raw.bio || ''),
              avatar_url: String(raw.avatar_url || ''),
              role: String(raw.role || 'user'),
              is_verified: Boolean(raw.is_verified),
            };
            setCachedProfile(p);
            setPeerProfile(p);
          }
        });
    }
  }, [peerId, peerProfile]);

  // Play selected voice/video ringtone while ringing
  useEffect(() => {
    if (status !== 'ringing') return;
    const selectedTone = isVoiceCall ? voiceCallTone : videoCallTone;
    if (selectedTone === 'silent') return;

    let ctx: AudioContext | null = null;
    const playTone = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!ctx) ctx = new AudioCtx();
        playCallRingtoneCycle(selectedTone, isCaller ? 'caller' : 'receiver', ctx);
      } catch {
        // Ignore if browser blocks AudioContext prior to user gesture
      }
    };

    playTone();
    const interval = setInterval(playTone, isCaller ? 3200 : 2400);
    return () => {
      clearInterval(interval);
      if (ctx) ctx.close().catch(() => {});
    };
  }, [status, isCaller, isVoiceCall, voiceCallTone, videoCallTone]);

  // Live duration counter when peer is connected
  useEffect(() => {
    if (!peerConnected) return;
    const timer = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [peerConnected]);

  // Keep local camera PIP attached and playing
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current && !cameraOff) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.play().catch(() => {});
    }
  }, [cameraOff, status]);

  // Periodically check videoWidth in case a mobile browser renders frames without firing onLoadedData
  useEffect(() => {
    if (status !== 'accepted' || remoteHasVideo) return;
    const checker = setInterval(() => {
      const el = remoteMediaRef.current;
      if (el && el.videoWidth > 0 && el.videoHeight > 0) {
        setRemoteHasVideo(true);
      }
    }, 350);
    return () => clearInterval(checker);
  }, [status, remoteHasVideo]);

  // Sync speaker gain, sink preference, and element fallback volume
  useEffect(() => {
    audioBoostRef.current?.setSpeakerAndVolume(speakerOn, callVolume);
    const el = remoteMediaRef.current;
    if (!el) return;
    el.muted = webAudioActive || autoplayMutedFallback;
    el.volume = speakerOn
      ? Math.min(1.0, callVolume / 100)
      : Math.min(0.6, (callVolume / 100) * 0.6);
    applyOutputSinkPreference(el, speakerOn).catch(() => {});
  }, [speakerOn, callVolume, webAudioActive, autoplayMutedFallback]);

  const cleanupCallResources = useCallback(() => {
    signalSubscribedRef.current = false;
    if (audioBoostRef.current) {
      audioBoostRef.current.destroy();
      audioBoostRef.current = null;
    }
    if (rowChannelRef.current) {
      supabase.removeChannel(rowChannelRef.current);
      rowChannelRef.current = null;
    }
    if (signalChannelRef.current) {
      supabase.removeChannel(signalChannelRef.current);
      signalChannelRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    if (remoteMediaRef.current) remoteMediaRef.current.srcObject = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
  }, []);

  const fetchMeteredIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    if (!session?.access_token) return FALLBACK_ICE_SERVERS;
    try {
      const res = await fetch('/api/metered/ice', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) return FALLBACK_ICE_SERVERS;
      const data = (await res.json()) as { iceServers?: RTCIceServer[] };
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        iceServersRef.current = data.iceServers;
        return data.iceServers;
      }
    } catch {
      // use fallback STUN
    }
    return FALLBACK_ICE_SERVERS;
  }, [session?.access_token]);

  const acquireLocalMedia = useCallback(
    async (wantVideo: boolean): Promise<MediaStream | null> => {
      if (localStreamRef.current) return localStreamRef.current;
      const videoConstraint: MediaTrackConstraints | false = wantVideo
        ? lowDataMode
          ? { facingMode, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { max: 15 } }
          : { facingMode, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { max: 30 } }
        : false;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: HIGH_QUALITY_CALL_AUDIO,
          video: videoConstraint,
        });
        localStreamRef.current = stream;
        if (localVideoRef.current && wantVideo) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }
        return stream;
      } catch {
        if (wantVideo) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: HIGH_QUALITY_CALL_AUDIO,
              video: false,
            });
            localStreamRef.current = audioOnly;
            setCameraOff(true);
            showToast('Camera unavailable — connected with voice audio.', 'info');
            return audioOnly;
          } catch {
            showToast('Microphone access denied. Enable mic permission.', 'error');
            return null;
          }
        }
        showToast('Microphone access denied. Enable mic permission.', 'error');
        return null;
      }
    },
    [facingMode, lowDataMode, showToast]
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription || pendingIceRef.current.length === 0) return;
    const queued = [...pendingIceRef.current];
    pendingIceRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }, []);

  const replayLocalIceCandidates = useCallback(() => {
    const ch = signalChannelRef.current;
    if (!ch || !signalSubscribedRef.current || localIceCandidatesRef.current.length === 0) return;
    for (const candidate of localIceCandidatesRef.current) {
      ch.send({
        type: 'broadcast',
        event: 'ice-candidate',
        payload: { senderId: profile?.id, candidate },
      }).catch(() => {});
    }
  }, [profile?.id]);

  const tryPlayRemoteMedia = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    el.play().catch(() => {
      // Autoplay with audio blocked prior to user interaction — mute element so video frames ALWAYS render
      el.muted = true;
      setAutoplayMutedFallback(true);
      el.play().catch(() => {});
    });
  }, []);

  const setupPeerConnection = useCallback(
    (
      callId: string,
      iceServers: RTCIceServer[],
      localStream: MediaStream | null,
      policy: RTCIceTransportPolicy
    ): RTCPeerConnection => {
      if (pcRef.current) {
        try {
          pcRef.current.onicecandidate = null;
          pcRef.current.ontrack = null;
          pcRef.current.onconnectionstatechange = null;
          pcRef.current.oniceconnectionstatechange = null;
          pcRef.current.close();
        } catch {
          // ignore
        }
      }

      localIceCandidatesRef.current = [];

      const pc = new RTCPeerConnection({
        iceServers,
        iceTransportPolicy: policy,
        bundlePolicy: 'max-bundle',
      });
      pcRef.current = pc;

      if (localStream) {
        localStream.getTracks().forEach((track) => {
          pc.addTrack(track, localStream);
        });
      }

      // Ensure video m-line exists on video calls even if camera access was unavailable on this device
      if (!isVoiceCall && (!localStream || localStream.getVideoTracks().length === 0)) {
        try {
          pc.addTransceiver('video', { direction: 'recvonly' });
        } catch {
          // ignore
        }
      }

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;
      if (remoteMediaRef.current) {
        remoteMediaRef.current.srcObject = remoteStream;
      }

      const syncRemoteVideoFlag = () => {
        const vidTracks = remoteStream.getVideoTracks();
        const hasLiveVideo = vidTracks.some((t) => t.readyState === 'live' && t.enabled);
        const hasDimensions = Boolean(
          remoteMediaRef.current &&
            remoteMediaRef.current.videoWidth > 0 &&
            remoteMediaRef.current.videoHeight > 0
        );
        if (hasLiveVideo || hasDimensions) {
          setRemoteHasVideo(true);
        } else if (vidTracks.length === 0 || vidTracks.every((t) => t.readyState === 'ended')) {
          setRemoteHasVideo(false);
        }
      };

      pc.ontrack = (event) => {
        if (event.track) {
          if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
            remoteStream.addTrack(event.track);
          }
          event.track.addEventListener('unmute', syncRemoteVideoFlag);
          event.track.addEventListener('ended', syncRemoteVideoFlag);
        }
        const incStream = event.streams?.[0];
        if (incStream) {
          incStream.getTracks().forEach((t) => {
            if (!remoteStream.getTracks().some((existing) => existing.id === t.id)) {
              remoteStream.addTrack(t);
            }
          });
        }

        if (remoteMediaRef.current) {
          if (remoteMediaRef.current.srcObject !== remoteStream) {
            remoteMediaRef.current.srcObject = remoteStream;
          }
          remoteMediaRef.current.volume = speakerOn ? Math.min(1.0, callVolume / 100) : 0.55;
          tryPlayRemoteMedia(remoteMediaRef.current);
        }

        audioBoostRef.current?.attachStream(remoteStream);
        audioBoostRef.current?.resume().catch(() => {});

        if (event.track?.kind === 'video') {
          setRemoteHasVideo(true);
        } else {
          syncRemoteVideoFlag();
        }

        setPeerConnected(true);
        setStatus('accepted');
        setConnectionHint('HD Encrypted');
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const candJson = event.candidate.toJSON();
        localIceCandidatesRef.current.push(candJson);
        if (signalChannelRef.current && signalSubscribedRef.current) {
          signalChannelRef.current
            .send({
              type: 'broadcast',
              event: 'ice-candidate',
              payload: { senderId: profile?.id, candidate: candJson },
            })
            .catch(() => {});
        }
      };

      const handleConnState = () => {
        const cState = pc.connectionState;
        const iState = pc.iceConnectionState;
        if (cState === 'connected' || iState === 'connected' || iState === 'completed') {
          setPeerConnected(true);
          setStatus('accepted');
          setConnectionHint('HD Encrypted');
          syncRemoteVideoFlag();
        } else if (cState === 'connecting' || iState === 'checking') {
          setConnectionHint('Connecting...');
        } else if (cState === 'failed' || iState === 'failed') {
          if (!relayRetriedRef.current) {
            triggerTurnRelayRetry(callId);
          } else {
            setConnectionHint('Reconnecting...');
            pc.restartIce?.();
          }
        }
      };

      pc.onconnectionstatechange = handleConnState;
      pc.oniceconnectionstatechange = handleConnState;

      return pc;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isVoiceCall, profile?.id, tryPlayRemoteMedia]
  );

  const answerOfferOnCallee = useCallback(
    async (
      callId: string,
      offer: RTCSessionDescriptionInit,
      isRelayRetry = false
    ) => {
      if (roleRef.current !== 'callee' || endedRef.current) return;
      remoteOfferRef.current = offer;

      let activePc = pcRef.current;
      if (isRelayRetry) {
        relayRetriedRef.current = true;
        pendingIceRef.current = [];
        setConnectionHint('Retrying via Metered TURN...');
        activePc = setupPeerConnection(
          callId,
          iceServersRef.current,
          localStreamRef.current,
          'relay'
        );
      }

      if (!activePc) return;
      const canApply =
        isRelayRetry ||
        (!activePc.remoteDescription && activePc.signalingState === 'stable');
      if (!canApply) return;

      try {
        await activePc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushPendingIce(activePc);
        const ans = await activePc.createAnswer();
        await activePc.setLocalDescription(ans);
        const answerPayload = { type: ans.type, sdp: ans.sdp };
        const startedIso = startedAtRef.current || new Date().toISOString();
        startedAtRef.current = startedIso;

        if (signalChannelRef.current && signalSubscribedRef.current) {
          await signalChannelRef.current.send({
            type: 'broadcast',
            event: 'answer',
            payload: { senderId: profile?.id, answer: answerPayload },
          });
        }

        await supabase
          .from('calls')
          .update({
            status: 'accepted',
            answer: answerPayload,
            started_at: startedIso,
          })
          .eq('id', callId);

        replayLocalIceCandidates();
      } catch {
        // ignore transient signaling race
      }
    },
    [flushPendingIce, profile?.id, replayLocalIceCandidates, setupPeerConnection]
  );

  const triggerTurnRelayRetry = useCallback(
    async (callId: string) => {
      if (relayRetriedRef.current || endedRef.current || peerConnectedRef.current) return;
      const hasTurn = iceServersRef.current.some((s) => {
        const urls = Array.isArray(s.urls) ? s.urls.join(',') : s.urls;
        return urls.includes('turn:') || urls.includes('turns:');
      });
      if (!hasTurn) {
        pcRef.current?.restartIce?.();
        return;
      }

      relayRetriedRef.current = true;
      setConnectionHint('Retrying via Metered TURN...');

      if (roleRef.current === 'caller') {
        answerAppliedRef.current = false;
        pendingIceRef.current = [];
        const pc = setupPeerConnection(
          callId,
          iceServersRef.current,
          localStreamRef.current,
          'relay'
        );
        try {
          const offerDesc = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true,
            iceRestart: true,
          });
          await pc.setLocalDescription(offerDesc);
          const offerPayload = { type: offerDesc.type, sdp: offerDesc.sdp };
          lastOfferSentRef.current = offerPayload;
          await signalChannelRef.current?.send({
            type: 'broadcast',
            event: 'offer',
            payload: { senderId: profile?.id, offer: offerPayload, relayRetry: true },
          });
        } catch {
          // ignore
        }
      } else {
        // Ask caller to initiate relay renegotiation so both peers stay synchronized without race
        await signalChannelRef.current
          ?.send({
            type: 'broadcast',
            event: 'request-relay-offer',
            payload: { senderId: profile?.id },
          })
          .catch(() => {});
      }
    },
    [profile?.id, setupPeerConnection]
  );

  const subscribeSignalChannel = useCallback(
    (callId: string): Promise<RealtimeChannel> => {
      if (signalChannelRef.current) {
        return Promise.resolve(signalChannelRef.current);
      }

      const signalChannel = supabase.channel(`call-signal-${callId}`, {
        config: { broadcast: { self: false } },
      });
      signalChannelRef.current = signalChannel;

      signalChannel
        .on('broadcast', { event: 'ice-candidate' }, async ({ payload }) => {
          const data = payload as { senderId?: string; candidate?: RTCIceCandidateInit };
          const activePc = pcRef.current;
          if (!data?.candidate || data.senderId === profile?.id || !activePc) return;
          if (activePc.remoteDescription) {
            try {
              await activePc.addIceCandidate(new RTCIceCandidate(data.candidate));
            } catch {
              // ignore invalid candidate
            }
          } else {
            pendingIceRef.current.push(data.candidate);
          }
        })
        .on('broadcast', { event: 'callee-ready' }, async ({ payload }) => {
          const data = payload as { senderId?: string };
          if (!data?.senderId || data.senderId === profile?.id) return;
          if (roleRef.current === 'caller') {
            if (!answerAppliedRef.current && lastOfferSentRef.current) {
              signalChannel
                .send({
                  type: 'broadcast',
                  event: 'offer',
                  payload: { senderId: profile?.id, offer: lastOfferSentRef.current },
                })
                .catch(() => {});
            }
            replayLocalIceCandidates();
          }
        })
        .on('broadcast', { event: 'offer' }, async ({ payload }) => {
          const data = payload as {
            senderId?: string;
            offer?: RTCSessionDescriptionInit;
            relayRetry?: boolean;
          };
          if (!data?.offer || data.senderId === profile?.id) return;
          await answerOfferOnCallee(callId, data.offer, Boolean(data.relayRetry));
        })
        .on('broadcast', { event: 'request-relay-offer' }, async ({ payload }) => {
          const data = payload as { senderId?: string };
          if (!data?.senderId || data.senderId === profile?.id) return;
          if (roleRef.current === 'caller' && !relayRetriedRef.current) {
            await triggerTurnRelayRetry(callId);
          }
        })
        .on('broadcast', { event: 'answer' }, async ({ payload }) => {
          const data = payload as { senderId?: string; answer?: RTCSessionDescriptionInit };
          const activePc = pcRef.current;
          if (!data?.answer || data.senderId === profile?.id || !activePc || answerAppliedRef.current) {
            return;
          }
          answerAppliedRef.current = true;
          try {
            await activePc.setRemoteDescription(new RTCSessionDescription(data.answer));
            await flushPendingIce(activePc);
            replayLocalIceCandidates();
            setStatus('accepted');
          } catch {
            answerAppliedRef.current = false;
          }
        })
        .on('broadcast', { event: 'hangup' }, () => {
          if (!endedRef.current) {
            endedRef.current = true;
            showToast('Call ended', 'info');
            cleanupCallResources();
            onEnd();
          }
        });

      return new Promise((resolve) => {
        let resolved = false;
        const done = () => {
          if (resolved) return;
          resolved = true;
          signalSubscribedRef.current = true;
          resolve(signalChannel);
        };
        const safety = setTimeout(done, 3500);
        signalChannel.subscribe((st) => {
          if (st === 'SUBSCRIBED') {
            clearTimeout(safety);
            done();
          }
        });
      });
    },
    [
      answerOfferOnCallee,
      cleanupCallResources,
      flushPendingIce,
      onEnd,
      profile?.id,
      replayLocalIceCandidates,
      showToast,
      triggerTurnRelayRetry,
    ]
  );

  const attachSignalAndPeer = useCallback(
    async (callId: string, role: 'caller' | 'callee', wantVideo: boolean) => {
      roleRef.current = role;
      setConnectionHint('Connecting...');
      const [iceServers, localStream] = await Promise.all([
        fetchMeteredIceServers(),
        acquireLocalMedia(wantVideo),
      ]);

      const pc = setupPeerConnection(callId, iceServers, localStream, 'all');
      const signalChannel = await subscribeSignalChannel(callId);

      if (role === 'caller') {
        const offerDesc = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        await pc.setLocalDescription(offerDesc);
        const offerPayload = { type: offerDesc.type, sdp: offerDesc.sdp };
        lastOfferSentRef.current = offerPayload;

        await supabase.from('calls').update({ offer: offerPayload }).eq('id', callId);

        await signalChannel.send({
          type: 'broadcast',
          event: 'offer',
          payload: { senderId: profile?.id, offer: offerPayload },
        });
        replayLocalIceCandidates();
      } else if (role === 'callee') {
        // Notify caller that callee is subscribed and ready to receive replayed ICE candidates
        await signalChannel
          .send({
            type: 'broadcast',
            event: 'callee-ready',
            payload: { senderId: profile?.id },
          })
          .catch(() => {});

        let offer = remoteOfferRef.current;
        if (!offer) {
          const { data: latestRow } = await supabase
            .from('calls')
            .select('offer')
            .eq('id', callId)
            .maybeSingle();
          offer = (latestRow as { offer?: RTCSessionDescriptionInit | null } | null)?.offer || null;
        }
        if (offer) {
          await answerOfferOnCallee(callId, offer, false);
        }
      }
    },
    [
      acquireLocalMedia,
      answerOfferOnCallee,
      fetchMeteredIceServers,
      profile?.id,
      replayLocalIceCandidates,
      setupPeerConnection,
      subscribeSignalChannel,
    ]
  );

  // Initialize Supabase `calls` row subscription & dial offer
  useEffect(() => {
    let mounted = true;

    const subscribeRow = (callId: string) => {
      const rowSub = supabase
        .channel(`call-row-${callId}`)
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'calls', filter: `id=eq.${callId}` },
          async ({ new: rawRow }) => {
            const row = rawRow as CallRow;
            if (row.offer && !remoteOfferRef.current) {
              remoteOfferRef.current = row.offer;
              if (roleRef.current === 'callee' && pcRef.current && !pcRef.current.remoteDescription) {
                await answerOfferOnCallee(callId, row.offer, false);
              }
            }
            if (row.answer && isCaller && pcRef.current && !answerAppliedRef.current) {
              answerAppliedRef.current = true;
              try {
                await pcRef.current.setRemoteDescription(new RTCSessionDescription(row.answer));
                await flushPendingIce(pcRef.current);
                replayLocalIceCandidates();
              } catch {
                answerAppliedRef.current = false;
              }
            }
            if (row.started_at && !startedAtRef.current) {
              startedAtRef.current = row.started_at;
            }
            setStatus(row.status);
            if (
              (row.status === 'ended' ||
                row.status === 'declined' ||
                row.status === 'rejected' ||
                row.status === 'missed') &&
              !endedRef.current
            ) {
              endedRef.current = true;
              showToast(
                row.status === 'missed'
                  ? 'No answer'
                  : row.status === 'ended'
                    ? 'Call ended'
                    : 'Call declined',
                'info'
              );
              cleanupCallResources();
              onEnd();
            }
          }
        )
        .subscribe();
      rowChannelRef.current = rowSub;
    };

    const start = async () => {
      if (!profile) return;

      if (isCaller) {
        await fetchMeteredIceServers();
        const { data: created, error } = await supabase
          .from('calls')
          .insert({
            caller_id: profile.id,
            receiver_id: peerId,
            type: isVoiceCall ? 'voice' : 'video',
            status: 'ringing',
          })
          .select()
          .single();

        if (!mounted || error || !created) {
          if (mounted) {
            showToast('Unable to place call right now.', 'error');
            onEnd();
          }
          return;
        }

        const cid = String((created as CallRow).id);
        activeCallIdRef.current = cid;
        subscribeRow(cid);
        await attachSignalAndPeer(cid, 'caller', !isVoiceCall);
      } else if (callSession.id) {
        activeCallIdRef.current = callSession.id;
        subscribeRow(callSession.id);
        await fetchMeteredIceServers();
      }
    };

    start();

    return () => {
      mounted = false;
      cleanupCallResources();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 30-second unanswered call timeout: end cleanly with "No answer"
  useEffect(() => {
    if (status !== 'ringing') return;
    const noAnswerTimer = setTimeout(async () => {
      if (endedRef.current || status !== 'ringing') return;
      endedRef.current = true;
      const cid = activeCallIdRef.current || callSession.id;
      if (signalChannelRef.current) {
        signalChannelRef.current
          .send({ type: 'broadcast', event: 'hangup', payload: { senderId: profile?.id } })
          .catch(() => {});
      }
      if (cid && isCaller) {
        await supabase
          .from('calls')
          .update({ status: 'missed', ended_at: new Date().toISOString() })
          .eq('id', cid);
      }
      showToast('No answer', 'info');
      cleanupCallResources();
      onEnd();
    }, 30_000);

    return () => clearTimeout(noAnswerTimer);
  }, [status, isCaller, callSession.id, profile?.id, showToast, cleanupCallResources, onEnd]);

  // Max 7 seconds in "Connecting..." before forcing Metered TURN Relay retry
  useEffect(() => {
    if (status !== 'accepted' || peerConnected) return;
    setConnectionHint('Connecting...');
    const relayTimer = setTimeout(() => {
      const cid = activeCallIdRef.current || callSession.id;
      if (cid && !peerConnectedRef.current && !endedRef.current) {
        triggerTurnRelayRetry(cid);
      }
    }, 7_000);

    return () => clearTimeout(relayTimer);
  }, [status, peerConnected, callSession.id, triggerTurnRelayRetry]);

  const acceptCall = async () => {
    const cid = activeCallIdRef.current || callSession.id;
    if (!cid) return;
    audioBoostRef.current?.resume().catch(() => {});
    setAutoplayMutedFallback(false);
    setStatus('accepted');
    setConnectionHint('Connecting...');
    const startedIso = new Date().toISOString();
    startedAtRef.current = startedIso;
    await supabase
      .from('calls')
      .update({ status: 'accepted', started_at: startedIso })
      .eq('id', cid);
    await attachSignalAndPeer(cid, 'callee', !isVoiceCall);
  };

  const endCall = async () => {
    if (endedRef.current) return;
    endedRef.current = true;
    const cid = activeCallIdRef.current || callSession.id;
    const finalStatus = !isCaller && status === 'ringing' ? 'declined' : 'ended';
    if (signalChannelRef.current) {
      signalChannelRef.current
        .send({ type: 'broadcast', event: 'hangup', payload: { senderId: profile?.id } })
        .catch(() => {});
    }
    if (cid) {
      await supabase
        .from('calls')
        .update({
          status: finalStatus,
          ended_at: new Date().toISOString(),
        })
        .eq('id', cid);
    }
    cleanupCallResources();
    onEnd();
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  };

  const toggleCamera = async () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const existing = stream.getVideoTracks();
    if (existing.length > 0) {
      const nextOff = !cameraOff;
      existing.forEach((t) => {
        t.enabled = !nextOff;
      });
      setCameraOff(nextOff);
      return;
    }

    if (cameraOff) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
        });
        const track = camStream.getVideoTracks()[0];
        if (!track) return;
        stream.addTrack(track);
        const pc = pcRef.current;
        if (pc) {
          const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (videoSender) {
            await videoSender.replaceTrack(track);
          } else {
            pc.addTrack(track, stream);
          }
        }
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }
        setCameraOff(false);
      } catch {
        showToast('Could not access camera.', 'error');
      }
    }
  };

  const flipCamera = async () => {
    const stream = localStreamRef.current;
    const pc = pcRef.current;
    if (!stream || cameraOff) return;
    const oldTrack = stream.getVideoTracks()[0];
    if (!oldTrack) return;

    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextCam = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode, width: { ideal: 640 }, height: { ideal: 480 } },
      });
      const newTrack = nextCam.getVideoTracks()[0];
      if (!newTrack) return;

      if (pc) {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }
      stream.removeTrack(oldTrack);
      oldTrack.stop();
      stream.addTrack(newTrack);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
      setFacingMode(nextMode);
    } catch {
      showToast('Unable to switch camera on this device.', 'error');
    }
  };

  const showPeerAvatarOverlay = status === 'ringing' || !peerConnected || !remoteHasVideo;
  const peerDisplayName = peerProfile ? getDisplayName(peerProfile) : 'Connecting...';

  return (
    <div
      className="flow-immersive-dark fixed inset-0 z-50 bg-[#0A0A0A] text-white flex flex-col justify-between"
      onClick={() => {
        audioBoostRef.current?.resume().catch(() => {});
        if (autoplayMutedFallback) setAutoplayMutedFallback(false);
      }}
    >
      {/* FULL SCREEN Remote video element (other person's face) — never opacity-0 so mobile browsers decode frames immediately */}
      <video
        ref={remoteMediaRef}
        autoPlay
        playsInline
        muted={webAudioActive || autoplayMutedFallback}
        onLoadedMetadata={(e) => {
          tryPlayRemoteMedia(e.currentTarget);
          if (e.currentTarget.videoWidth > 0) setRemoteHasVideo(true);
        }}
        onLoadedData={(e) => {
          if (e.currentTarget.videoWidth > 0) setRemoteHasVideo(true);
        }}
        onPlaying={(e) => {
          if (e.currentTarget.videoWidth > 0) setRemoteHasVideo(true);
        }}
        onResize={(e) => {
          if (e.currentTarget.videoWidth > 0) setRemoteHasVideo(true);
        }}
        className="absolute inset-0 z-0 w-full h-full object-cover"
      />

      {/* Ambient gradient glow & backdrop behind avatar while waiting for video */}
      {showPeerAvatarOverlay && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-[5] pointer-events-none bg-[#0A0A0A]/90"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 35%, rgba(124, 58, 237, 0.25), transparent 55%), radial-gradient(circle at 20% 80%, rgba(0, 229, 255, 0.14), transparent 50%)',
          }}
        />
      )}

      {/* Top Call Status Pill */}
      <div className="relative z-20 p-4 flex items-center justify-between gap-2">
        <div className="px-3.5 py-1.5 rounded-full bg-black/50 backdrop-blur-xl border border-white/15 text-[11px] font-bold tracking-wide text-[#00E5FF] flex items-center gap-1.5">
          <span>LetChat FLOW · {isVoiceCall ? 'Voice' : 'Video'}</span>
        </div>

        {status === 'accepted' && (
          <div className="px-3.5 py-1.5 rounded-full bg-black/50 backdrop-blur-xl border border-white/15 text-xs font-bold tabular-nums text-white flex items-center gap-1.5">
            {peerConnected && peerProfile && (
              <span className="max-w-[110px] truncate text-zinc-200">{peerDisplayName}</span>
            )}
            <span className="text-[#00E5FF]">
              {peerConnected ? formatCallDuration(callSeconds) : connectionHint}
            </span>
          </div>
        )}
      </div>

      {/* Avatar & Ringing / Voice Call View */}
      {showPeerAvatarOverlay && (
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center space-y-4 px-6 text-center">
          <div className="relative">
            <div className="p-[3px] rounded-full bg-gradient-to-br from-[#7C3AED] to-[#00E5FF] shadow-2xl shadow-[#7C3AED]/40">
              <ProfileAvatar
                profile={peerProfile}
                fallbackName={peerDisplayName}
                sizeClass="w-28 h-28 text-3xl"
                badgeSize={20}
              />
            </div>
            {status === 'ringing' && (
              <>
                <span className="absolute -inset-2 rounded-full border-2 border-[#00E5FF]/50 animate-ping pointer-events-none" />
                <span className="absolute -inset-4 rounded-full border border-[#7C3AED]/40 animate-pulse pointer-events-none" />
              </>
            )}
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-extrabold tracking-tight flex items-center justify-center gap-1.5">
              <span>{peerDisplayName}</span>
              <VerifiedNameBadge isVerified={peerProfile?.is_verified} username={peerProfile?.username} size={18} />
            </h2>
            {peerProfile?.username && (
              <p className="text-xs text-zinc-400">@{peerProfile.username}</p>
            )}
          </div>

          <p className="text-sm font-semibold text-[#00E5FF]">
            {status === 'ringing'
              ? isCaller
                ? isVoiceCall
                  ? 'Calling (Voice)...'
                  : 'Calling (Video)...'
                : isVoiceCall
                  ? 'Incoming Voice Call...'
                  : 'Incoming Video Call...'
              : peerConnected
                ? isVoiceCall
                  ? `Voice Connected · ${formatCallDuration(callSeconds)}`
                  : `Connected · ${formatCallDuration(callSeconds)}`
                : connectionHint}
          </p>
        </div>
      )}

      {/* Local Camera Preview PIP — Bottom-Right Small Window */}
      {!cameraOff && (
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className={`absolute bottom-28 right-4 z-20 w-28 h-40 rounded-2xl object-cover border-2 border-white/30 bg-[#12121A] shadow-2xl ${
            facingMode === 'user' ? 'scale-x-[-1]' : ''
          }`}
        />
      )}

      {/* Bottom Controls + High-Output Volume Slider */}
      <div className="relative z-20 pb-8 pt-5 px-4 flex flex-col items-center gap-3.5 bg-gradient-to-t from-black/95 via-black/65 to-transparent">
        {(status === 'accepted' || isCaller) && (
          <div className="w-full max-w-xs px-3.5 py-2 rounded-2xl bg-black/55 backdrop-blur-xl border border-white/15 flex items-center gap-2.5">
            <Volume2 size={16} className={speakerOn ? 'text-[#00E5FF]' : 'text-zinc-400'} />
            <input
              type="range"
              min={0}
              max={150}
              step={5}
              value={callVolume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setCallVolume(v);
                audioBoostRef.current?.resume().catch(() => {});
              }}
              aria-label="Call volume"
              className="flex-1 accent-[#00E5FF] cursor-pointer h-1.5"
            />
            <span className="text-[11px] font-bold tabular-nums text-[#00E5FF] min-w-[36px] text-right">
              {callVolume}%
            </span>
          </div>
        )}

        <div className="flex items-center justify-center gap-4">
        {!isCaller && status === 'ringing' ? (
          <>
            <button
              type="button"
              onClick={endCall}
              className="min-h-[62px] min-w-[62px] flex items-center justify-center rounded-full bg-red-600 hover:bg-red-700 shadow-lg shadow-red-600/30 transition"
              aria-label="Decline Call"
            >
              <PhoneOff size={24} />
            </button>
            <button
              type="button"
              onClick={acceptCall}
              className="min-h-[62px] min-w-[62px] flex items-center justify-center rounded-full bg-gradient-to-r from-[#7C3AED] to-[#00E5FF] text-white animate-pulse shadow-lg shadow-[#00E5FF]/30 transition"
              aria-label="Accept Call"
            >
              <PhoneIncoming size={24} />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMute}
              className={`min-h-[54px] min-w-[54px] flex items-center justify-center rounded-full transition border ${
                muted
                  ? 'bg-white text-black border-white'
                  : 'bg-white/10 text-white border-white/15 hover:bg-white/20'
              }`}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              title={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? <MicOff size={22} /> : <Mic size={22} />}
            </button>

            <button
              type="button"
              onClick={() => {
                setSpeakerOn((s) => !s);
                audioBoostRef.current?.resume().catch(() => {});
              }}
              className={`min-h-[54px] min-w-[54px] flex items-center justify-center rounded-full transition border ${
                speakerOn
                  ? 'bg-[#7C3AED] text-white border-[#7C3AED]'
                  : 'bg-white/10 text-white border-white/15 hover:bg-white/20'
              }`}
              aria-label={speakerOn ? 'Speaker On' : 'Earpiece'}
              title={speakerOn ? 'Speaker On' : 'Earpiece Mode'}
            >
              {speakerOn ? <Volume2 size={22} /> : <VolumeX size={22} />}
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              className={`min-h-[54px] min-w-[54px] flex items-center justify-center rounded-full transition border ${
                cameraOff
                  ? 'bg-white text-black border-white'
                  : 'bg-white/10 text-white border-white/15 hover:bg-white/20'
              }`}
              aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
              title={cameraOff ? 'Camera On' : 'Camera Off'}
            >
              {cameraOff ? <VideoOff size={22} /> : <Video size={22} />}
            </button>

            {!cameraOff && (
              <button
                type="button"
                onClick={flipCamera}
                className="min-h-[54px] min-w-[54px] flex items-center justify-center rounded-full bg-white/10 text-white border border-white/15 hover:bg-white/20 transition"
                aria-label="Switch Camera"
                title="Switch Camera"
              >
                <RefreshCw size={20} />
              </button>
            )}

            <button
              type="button"
              onClick={endCall}
              className="min-h-[54px] min-w-[54px] flex items-center justify-center rounded-full bg-red-600 hover:bg-red-700 transition shadow-lg shadow-red-600/30"
              aria-label="End Call"
              title="End Call"
            >
              <PhoneOff size={22} />
            </button>
          </>
        )}
        </div>
      </div>
    </div>
  );
}
