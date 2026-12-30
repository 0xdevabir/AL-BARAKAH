'use client';

import { say } from './lang.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient } from './api.js';
import { startRing } from './ring.js';
import { haptic, toast } from './feedback.js';
import { useEventStream } from './care.js';

type Side = 'doctor' | 'patient';
interface CallState { callId: string; by: Side; from: string; to: string | null; ringingAt: number; liveAt: number | null; name: string; video?: boolean }
type CallEvent =
  | ({ type: 'ring' } & CallState)
  | { type: 'accepted'; callId: string; to: string; from: string; liveAt: number }
  | { type: 'signal'; callId: string; from: string; to: string; kind: 'offer' | 'answer' | 'ice'; data: string }
  | { type: 'ended'; callId: string; reason: 'ended' | 'cancelled' | 'declined' | 'replaced' };
interface Ticket { ticket: string; side: Side; iceServers: RTCIceServer[]; state: CallState | null }

/** idle: nothing. incoming/outgoing: ringing. connecting: answered, sound not through yet. live: talking. elsewhere: on another device. */
export type CallPhase = 'idle' | 'incoming' | 'outgoing' | 'connecting' | 'live' | 'elsewhere';

const RING_MS = 45_000;
/** How long a dropped connection may try to come back before the call ends. */
const LOST_MS = 25_000;
const ANSWER_KEY = 'albarakah:answer';
const MIC: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
/** Enough to see a face or a rash clearly; the browser lowers it by itself on slow internet, before the sound suffers. */
const VIDEO: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } };
const VIDEO_BITS = 1_200_000;

/** Sent when a visit's own panel starts ringing, so the portal-wide banner for the same call steps aside. */
export const RINGING_HERE = 'call:ringing-here';
/** Set just before opening the visit from a ringing banner, so one tap answers the call. */
export function answerOnOpen(consultationId: string) {
  try {
    sessionStorage.setItem(ANSWER_KEY, `${consultationId}|${Date.now()}`);
  } catch {
    /* private mode: they tap Answer on the next screen */
  }
}
function takeAnswer(consultationId: string) {
  try {
    const [id, at] = (sessionStorage.getItem(ANSWER_KEY) ?? '').split('|');
    if (id !== consultationId) return false;
    sessionStorage.removeItem(ANSWER_KEY);
    return Date.now() - Number(at) < RING_MS;
  } catch {
    return false;
  }
}

function micError(e: unknown) {
  const name = (e as DOMException)?.name;
  if (name === 'NotAllowedError') return say('Allow the microphone for this site, then try again.');
  if (name === 'NotFoundError') return say('No microphone was found on this device.');
  if (name === 'NotReadableError') return say('Another app is using the microphone. Close it and try again.');
  return (e as Error)?.message || say('The call could not start.');
}
function cameraError(e: unknown) {
  const name = (e as DOMException)?.name;
  if (name === 'NotAllowedError') return say('The camera is blocked. Allow it for this site to be seen.');
  if (name === 'NotReadableError') return say('Another app is using the camera. Close it and try again.');
  return say('No camera was found on this device.');
}
const stopAll = (m: MediaStream | null | undefined) => m?.getTracks().forEach((t) => t.stop());

/** Sound goes first when the connection is slow, and the picture is capped so it does not eat a patient's data pack. */
function tune(pc: RTCPeerConnection) {
  for (const sender of pc.getSenders()) {
    const kind = sender.track?.kind ?? 'video';
    const p = sender.getParameters();
    const e = p.encodings?.[0];
    if (!e) continue;
    if (kind === 'audio') e.priority = e.networkPriority = 'high';
    else e.maxBitrate = VIDEO_BITS;
    void sender.setParameters(p).catch(() => undefined);
  }
}

/**
 * Our own audio and video call for one visit: WebRTC straight between the two devices, with the ring and the
 * handshake passed over the visit's event stream. `guest` is the token from the QR code on a patient's phone.
 * Every call carries a video line from the start, so a camera goes on or off without dialling again.
 */
export function useCall(api: ApiClient, consultationId: string | null, guest?: string) {
  const [phase, setPhaseState] = useState<CallPhase>('idle');
  const [name, setName] = useState('');
  const [liveAt, setLiveAt] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [weak, setWeak] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The call shows pictures: it was started as a video call, or either side turned a camera on. */
  const [video, setVideo] = useState(false);
  const [localVideo, setLocalVideo] = useState<MediaStream | null>(null);
  const [remoteVideo, setRemoteVideo] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState({ camera: false, muted: false });
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [canFlip, setCanFlip] = useState(false);
  const [camBusy, setCamBusy] = useState(false);
  /** Waiting for the microphone or camera to open. */
  const [opening, setOpening] = useState(false);
  /** 3 good, 2 fair, 1 poor. */
  const [quality, setQuality] = useState(3);

  const peer = useRef('');
  if (!peer.current && typeof crypto !== 'undefined') peer.current = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const phaseRef = useRef<CallPhase>('idle');
  const s = useRef({
    callId: '', other: '', caller: false, side: null as Side | null, ice: [] as RTCIceServer[],
    pc: null as RTCPeerConnection | null, mic: null as MediaStream | null, audio: null as HTMLAudioElement | null,
    cam: null as MediaStreamTrack | null, camOut: null as RTCRtpSender | null, line: null as RTCDataChannel | null,
    muted: false, camBusy: false,
    /** Goes up whenever a call is over, so a permission prompt answered late does not leave the camera or microphone on. */
    run: 0,
    pending: [] as RTCIceCandidateInit[], chain: Promise.resolve() as Promise<unknown>,
    ringTimer: 0 as unknown as ReturnType<typeof setTimeout>, lostTimer: undefined as ReturnType<typeof setTimeout> | undefined, busy: false,
  });

  const url = useCallback((action: string) => `${guest ? '/guest' : ''}/calls/${consultationId}/${action}${guest ? `?t=${encodeURIComponent(guest)}` : ''}`, [consultationId, guest]);
  const setPhase = useCallback((p: CallPhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  /** Lets go of the microphone, the camera and the connection on this device only. */
  const reset = useCallback(() => {
    const c = s.current;
    clearTimeout(c.ringTimer);
    clearTimeout(c.lostTimer);
    c.lostTimer = undefined;
    c.pc?.close();
    stopAll(c.mic);
    if (c.cam) c.cam.onended = null;
    c.cam?.stop();
    if (c.audio) c.audio.srcObject = null;
    Object.assign(c, { callId: '', other: '', caller: false, pc: null, mic: null, cam: null, camOut: null, line: null, muted: false, camBusy: false, pending: [], chain: Promise.resolve(), run: c.run + 1 });
    setPhase('idle');
    setLiveAt(null);
    setMuted(false);
    setWeak(false);
    setVideo(false);
    setLocalVideo(null);
    setRemoteVideo(null);
    setRemote({ camera: false, muted: false });
    setFacing('user');
    setCamBusy(false);
    setQuality(3);
  }, [setPhase]);

  const hangup = useCallback(() => {
    const callId = s.current.callId;
    reset();
    if (callId) void api.post(url('hangup'), { callId, peer: peer.current }).catch(() => undefined);
  }, [api, reset, url]);

  const signal = useCallback((kind: 'offer' | 'answer' | 'ice', data: unknown) => {
    const c = s.current;
    if (!c.callId || !c.other) return Promise.resolve();
    return api.post(url('signal'), { callId: c.callId, from: peer.current, to: c.other, kind, data: JSON.stringify(data) }).then(() => undefined, () => undefined);
  }, [api, url]);

  /** Tells the other device whether our camera and microphone are on, over the call's own line. */
  const tell = useCallback(() => {
    const c = s.current;
    if (c.line?.readyState === 'open') c.line.send(JSON.stringify({ camera: !!c.cam, muted: c.muted }));
  }, []);

  /** Puts a camera picture on the call, or takes it off with null. */
  const putCamera = useCallback((track: MediaStreamTrack | null) => {
    const c = s.current;
    if (c.cam && c.cam !== track) {
      c.cam.onended = null;
      c.cam.stop();
    }
    c.cam = track;
    if (track) {
      track.onended = () => putCamera(null); // unplugged, or permission taken back
      setVideo(true);
      setFacing(track.getSettings().facingMode === 'environment' ? 'environment' : 'user');
      void navigator.mediaDevices.enumerateDevices().then((d) => setCanFlip(d.filter((x) => x.kind === 'videoinput').length > 1), () => undefined);
    }
    setLocalVideo(track ? new MediaStream([track]) : null);
    void c.camOut?.replaceTrack(track).catch(() => undefined);
    tell();
  }, [tell]);

  const makePeer = useCallback((offering: boolean) => {
    const c = s.current;
    const pc = new RTCPeerConnection({ iceServers: c.ice });
    c.pc = pc;
    c.mic?.getTracks().forEach((t) => pc.addTrack(t, c.mic!));
    if (offering) {
      c.camOut = pc.addTransceiver('video', { direction: 'sendrecv', streams: c.mic ? [c.mic] : [] }).sender;
      void c.camOut.replaceTrack(c.cam).catch(() => undefined);
    }
    const line = pc.createDataChannel('state', { negotiated: true, id: 0 });
    c.line = line;
    line.onopen = tell;
    line.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data)) as { camera?: unknown; muted?: unknown };
        setRemote({ camera: m.camera === true, muted: m.muted === true });
        if (m.camera === true) setVideo(true);
      } catch {
        /* not ours */
      }
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) void signal('ice', e.candidate.toJSON());
    };
    pc.ontrack = (e) => {
      if (e.track.kind === 'video') return setRemoteVideo(new MediaStream([e.track]));
      const el = (c.audio ??= new Audio());
      el.autoplay = true;
      el.srcObject = new MediaStream([e.track]);
      void el.play().catch(() => {
        const text = say('Tap the screen once to hear the call.');
        setError(text);
        window.addEventListener('pointerdown', () => {
          if (c.pc === pc) void el.play().then(() => setError((e) => (e === text ? null : e)), () => undefined);
        }, { once: true });
      });
    };
    pc.onconnectionstatechange = () => {
      if (c.pc !== pc) return;
      const st = pc.connectionState;
      if (st === 'connected') {
        clearTimeout(c.lostTimer);
        c.lostTimer = undefined;
        setWeak(false);
        tune(pc);
        setPhase('live');
      } else if (st === 'disconnected' || st === 'failed') {
        setWeak(true);
        c.lostTimer ??= setTimeout(() => {
          setError('The connection was lost. Call again.');
          hangup();
        }, LOST_MS);
        if (st === 'failed' && c.caller) void pc.createOffer({ iceRestart: true }).then(async (o) => {
          await pc.setLocalDescription(o);
          await signal('offer', o);
        }).catch(() => undefined);
      }
    };
    // Answered, but the two devices never find each other: say so rather than hang on "Connecting".
    c.lostTimer = setTimeout(() => {
      setError('The two devices could not connect. Check the internet and call again.');
      hangup();
    }, LOST_MS);
    return pc;
  }, [hangup, setPhase, signal, tell]);

  const onSignal = useCallback(async (kind: 'offer' | 'answer' | 'ice', raw: string) => {
    const c = s.current;
    const data = JSON.parse(raw) as RTCSessionDescriptionInit & RTCIceCandidateInit;
    if (kind === 'ice') {
      if (c.pc?.remoteDescription) await c.pc.addIceCandidate(data).catch(() => undefined);
      else c.pending.push(data);
      return;
    }
    const pc = c.pc ?? makePeer(false);
    await pc.setRemoteDescription(data);
    for (const i of c.pending.splice(0)) await pc.addIceCandidate(i).catch(() => undefined);
    if (kind === 'offer') {
      const line = c.camOut ? undefined : pc.getTransceivers().find((x) => x.receiver.track.kind === 'video');
      if (line) {
        // Take up the caller's video line in both directions, camera on or not, so it can be turned on later.
        line.direction = 'sendrecv';
        c.camOut = line.sender;
        if (c.mic) line.sender.setStreams?.(c.mic);
        await line.sender.replaceTrack(c.cam);
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await signal('answer', answer);
    }
  }, [makePeer, signal]);

  const ringIn = useCallback((st: CallState) => {
    s.current.callId = st.callId;
    setName(st.name);
    setVideo(!!st.video);
    setError(null);
    setPhase('incoming');
    clearTimeout(s.current.ringTimer);
    s.current.ringTimer = setTimeout(() => {
      if (phaseRef.current === 'incoming') reset();
    }, Math.max(1000, RING_MS - (Date.now() - st.ringingAt)));
  }, [reset, setPhase]);

  const answered = useCallback((e: { from: string; liveAt: number }) => {
    const c = s.current;
    if (phaseRef.current !== 'outgoing') return;
    clearTimeout(c.ringTimer);
    c.other = e.from;
    setLiveAt(e.liveAt);
    setPhase('connecting');
    const pc = makePeer(true);
    void pc.createOffer().then(async (o) => {
      await pc.setLocalDescription(o);
      await signal('offer', o);
    }).catch(() => hangup());
  }, [hangup, makePeer, setPhase, signal]);

  /** The microphone, with the camera when asked. A blocked or missing camera never stops the call: it goes on with sound only. */
  const openMedia = useCallback(async (withVideo: boolean) => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot make calls. Open the page in Chrome or Safari.');
    // Unlock sound while the tap still counts.
    s.current.audio ??= new Audio();
    if (withVideo) {
      try {
        return { media: await navigator.mediaDevices.getUserMedia({ audio: MIC, video: { ...VIDEO, facingMode: 'user' } }), camProblem: null };
      } catch (e) {
        return { media: await navigator.mediaDevices.getUserMedia({ audio: MIC }), camProblem: cameraError(e) };
      }
    }
    return { media: await navigator.mediaDevices.getUserMedia({ audio: MIC }), camProblem: null };
  }, []);

  /** False when the call ended while the permission prompt was still open; everything just opened is closed again. */
  const takeMedia = useCallback((run: number, { media, camProblem }: { media: MediaStream; camProblem: string | null }) => {
    const c = s.current;
    if (c.run !== run) {
      stopAll(media);
      return false;
    }
    c.mic = new MediaStream(media.getAudioTracks());
    const cam = media.getVideoTracks()[0];
    if (cam) putCamera(cam);
    if (camProblem) setError(say`${camProblem} The call goes on with sound.`);
    return true;
  }, [putCamera]);

  const accept = useCallback(async (withVideo = false) => {
    const c = s.current;
    if (c.busy || !c.callId) return;
    c.busy = true;
    setOpening(true);
    const callId = c.callId;
    const run = c.run;
    setError(null);
    try {
      if (!c.mic && !takeMedia(run, await openMedia(withVideo))) return; // the caller gave up while the prompt was open
      setOpening(false);
      clearTimeout(c.ringTimer);
      setPhase('connecting');
      const r = await api.post<{ from: string; liveAt: number }>(url('accept'), { callId, peer: peer.current });
      if (c.run !== run) return;
      c.other = r.from;
      setLiveAt(r.liveAt);
      if (!c.pc) makePeer(false);
    } catch (e) {
      if (c.run !== run) return;
      const taken = (e as { code?: string }).code === 'CALL_TAKEN';
      reset();
      if (taken) setPhase('elsewhere');
      else setError(micError(e));
    } finally {
      c.busy = false;
      setOpening(false);
    }
  }, [api, makePeer, openMedia, reset, setPhase, takeMedia, url]);

  const start = useCallback(async (withVideo = false) => {
    const c = s.current;
    if (c.busy || phaseRef.current === 'incoming') return void (phaseRef.current === 'incoming' && accept(withVideo));
    if (phaseRef.current !== 'idle' && phaseRef.current !== 'elsewhere') return;
    c.busy = true;
    setOpening(true);
    const run = c.run;
    setError(null);
    try {
      if (!takeMedia(run, await openMedia(withVideo))) return;
      setOpening(false);
      setVideo(withVideo);
      setPhase('outgoing');
      const r = await api.post<{ callId: string; answer: boolean }>(url('start'), { peer: peer.current, video: !!c.cam });
      if (c.run !== run) {
        // Cancelled before the server had answered: stop the other side ringing for nobody.
        if (!r.answer) void api.post(url('hangup'), { callId: r.callId, peer: peer.current }).catch(() => undefined);
        return;
      }
      c.callId = r.callId;
      c.caller = !r.answer;
      if (r.answer) {
        c.busy = false;
        await accept(withVideo);
        return;
      }
      c.ringTimer = setTimeout(() => {
        if (phaseRef.current !== 'outgoing') return;
        hangup();
        setError('No answer. Try again in a moment.');
      }, RING_MS);
    } catch (e) {
      if (c.run !== run) return;
      reset();
      setError(micError(e));
    } finally {
      c.busy = false;
      setOpening(false);
    }
  }, [accept, api, hangup, openMedia, reset, setPhase, takeMedia, url]);

  /** Opens a camera during the call. `pick` chooses which one. */
  const openCamera = useCallback(async (pick: () => Promise<MediaTrackConstraints>) => {
    const c = s.current;
    if (c.camBusy || !c.mic) return;
    c.camBusy = true;
    setCamBusy(true);
    const run = c.run;
    try {
      const m = await navigator.mediaDevices.getUserMedia({ video: { ...VIDEO, ...(await pick()) } });
      if (c.run === run) putCamera(m.getVideoTracks()[0] ?? null);
      else stopAll(m);
    } catch (e) {
      if (c.run !== run) return;
      putCamera(null);
      setError(cameraError(e));
    } finally {
      if (c.run === run) {
        c.camBusy = false;
        setCamBusy(false);
      }
    }
  }, [putCamera]);

  const toggleCamera = useCallback(() => {
    haptic('light');
    if (s.current.cam) putCamera(null);
    else void openCamera(async () => ({ facingMode: 'user' }));
  }, [openCamera, putCamera]);

  /** Front to back on phones, or the next camera on a computer. */
  const flipCamera = useCallback(() => {
    const now = s.current.cam?.getSettings();
    if (!now) return;
    haptic('light');
    void openCamera(async () => {
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      // Phones open one camera at a time, so the current one has to close first.
      const cam = s.current.cam;
      if (cam) {
        cam.onended = null;
        cam.stop();
      }
      if (now.facingMode) return { facingMode: now.facingMode === 'environment' ? 'user' : 'environment' };
      const next = cams[(cams.findIndex((d) => d.deviceId === now.deviceId) + 1) % cams.length];
      return next ? { deviceId: { exact: next.deviceId } } : {};
    });
  }, [openCamera]);

  const early = useRef<CallEvent[]>([]);
  const handle = useCallback((e: CallEvent) => {
    const c = s.current;
    if (e.type === 'ring') {
      if (e.from === peer.current) return;
      if (e.by === c.side) return; // our own side is calling from another device
      if (phaseRef.current === 'idle' || phaseRef.current === 'elsewhere' || phaseRef.current === 'incoming') {
        ringIn(e);
        window.dispatchEvent(new CustomEvent(RINGING_HERE, { detail: consultationId }));
        if (consultationId && takeAnswer(consultationId)) void accept(!!e.video);
      }
      return;
    }
    // Our start request can still be on its way back when the other side answers.
    if (phaseRef.current === 'outgoing' && !c.callId) return void early.current.push(e);
    if (e.callId !== c.callId) return;
    if (e.type === 'accepted') {
      if (e.to === peer.current) answered(e);
      else if (phaseRef.current === 'incoming' && e.from !== peer.current && !c.busy) {
        reset();
        setPhase('elsewhere');
      }
    } else if (e.type === 'signal') {
      if (e.to === peer.current) c.chain = c.chain.then(() => (c.callId === e.callId ? onSignal(e.kind, e.data) : undefined)).catch(() => undefined);
    } else {
      const was = phaseRef.current;
      reset();
      if (was === 'outgoing' && e.reason === 'declined') setError('They could not take the call just now.');
      else if (was === 'live' || was === 'connecting') toast('Call ended', 'info');
    }
  }, [accept, answered, consultationId, onSignal, reset, ringIn, setPhase]);

  useEffect(() => {
    if (phase !== 'outgoing') return;
    const t = setInterval(() => {
      if (!s.current.callId || !early.current.length) return;
      for (const e of early.current.splice(0)) handle(e);
    }, 100);
    return () => {
      clearInterval(t);
      early.current = [];
    };
  }, [phase, handle]);

  // Whatever happened while this device was offline: a call may be ringing, answered, or over.
  const sync = useCallback((t: Ticket) => {
    const c = s.current;
    c.side = t.side;
    c.ice = t.iceServers;
    const st = t.state;
    const p = phaseRef.current;
    if (st && !st.liveAt && st.from !== peer.current && st.by !== t.side && (p === 'idle' || p === 'elsewhere')) handle({ type: 'ring', ...st });
    else if (st?.liveAt && p === 'outgoing' && st.callId === c.callId && st.to) answered({ from: st.to, liveAt: st.liveAt });
    else if (st?.liveAt && p === 'idle' && !c.busy && st.from !== peer.current && st.to !== peer.current) setPhase('elsewhere');
    else if (!st && p === 'elsewhere') setPhase('idle');
    else if (p === 'incoming' && st?.callId !== c.callId) reset();
  }, [answered, handle, reset, setPhase]);

  const connected = useEventStream<CallEvent>(api, consultationId ? url('ticket') : null, handle, (t) => sync(t as unknown as Ticket));
  // A ring sent between reading the state and the stream opening would be lost, so read it once more.
  useEffect(() => {
    if (connected) void api.post<Ticket>(url('ticket')).then(sync, () => undefined);
  }, [connected, api, url, sync]);
  // The other device's call ends without this tab being told which call it was.
  useEffect(() => {
    if (phase !== 'elsewhere') return;
    const t = setInterval(() => void api.post<Ticket>(url('ticket')).then(sync, () => undefined), 10_000);
    return () => clearInterval(t);
  }, [phase, api, url, sync]);

  useEffect(() => {
    if (phase !== 'incoming' && phase !== 'outgoing') return;
    return startRing(phase === 'incoming' ? 'in' : 'out');
  }, [phase]);

  // How good the line is, for the bars on the call screen.
  useEffect(() => {
    if (phase !== 'live') return;
    let lost = 0;
    let got = 0;
    const t = setInterval(() => {
      void s.current.pc?.getStats().then((all) => {
        let rtt = 0;
        let l = 0;
        let g = 0;
        all.forEach((r: Record<string, unknown> & { type: string }) => {
          if (r.type === 'candidate-pair' && r.nominated && typeof r.currentRoundTripTime === 'number') rtt = r.currentRoundTripTime;
          if (r.type === 'inbound-rtp') {
            l += Number(r.packetsLost ?? 0);
            g += Number(r.packetsReceived ?? 0);
          }
        });
        const share = (l - lost) / Math.max(1, l - lost + g - got);
        lost = l;
        got = g;
        setQuality(share > 0.08 || rtt > 0.6 ? 1 : share > 0.02 || rtt > 0.3 ? 2 : 3);
      }, () => undefined);
    }, 4000);
    return () => clearInterval(t);
  }, [phase]);

  // Keep the screen on while talking.
  const talking = phase === 'live' || phase === 'connecting';
  useEffect(() => {
    if (!talking || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let off = false;
    void navigator.wakeLock.request('screen').then((l) => {
      if (off) void l.release();
      else lock = l;
    }, () => undefined);
    return () => {
      off = true;
      void lock?.release();
    };
  }, [talking]);

  // Leaving the page ends a call this device is part of. A device that is only ringing must not decline for the others.
  useEffect(() => {
    const leave = () => {
      s.current.run++;
      if (phaseRef.current !== 'incoming' && s.current.callId) hangup();
      else if (phaseRef.current !== 'idle') reset();
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [hangup, reset]);

  const toggleMute = useCallback(() => {
    const c = s.current;
    c.muted = !c.muted;
    c.mic?.getAudioTracks().forEach((t) => { t.enabled = !c.muted; });
    setMuted(c.muted);
    tell();
    haptic('light');
  }, [tell]);

  return { phase, name, liveAt, muted, weak, error, start, accept, hangup, toggleMute, clearError: () => setError(null),
    video, localVideo, remoteVideo, peerCamera: remote.camera, peerMuted: remote.muted, facing, canFlip, camBusy, opening, quality, toggleCamera, flipCamera };
}

export type Call = ReturnType<typeof useCall>;
