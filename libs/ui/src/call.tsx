'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient } from './api.js';
import { startRing } from './ring.js';
import { haptic, toast } from './feedback.js';
import { useEventStream } from './care.js';

type Side = 'doctor' | 'patient';
interface CallState { callId: string; by: Side; from: string; to: string | null; ringingAt: number; liveAt: number | null; name: string }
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

/** Set just before opening the visit from a ringing banner, so one tap answers the call. */
/** Sent when a visit's own panel starts ringing, so the portal-wide banner for the same call steps aside. */
export const RINGING_HERE = 'call:ringing-here';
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
  if (name === 'NotAllowedError') return 'Allow the microphone for this site, then try again.';
  if (name === 'NotFoundError') return 'No microphone was found on this device.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.';
  return (e as Error)?.message || 'The call could not start.';
}

/**
 * Our own audio call for one visit: WebRTC sound straight between the two devices, with the ring and the
 * handshake passed over the visit's event stream. `guest` is the token from the QR code on a patient's phone.
 */
export function useCall(api: ApiClient, consultationId: string | null, guest?: string) {
  const [phase, setPhaseState] = useState<CallPhase>('idle');
  const [name, setName] = useState('');
  const [liveAt, setLiveAt] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [weak, setWeak] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const peer = useRef('');
  if (!peer.current && typeof crypto !== 'undefined') peer.current = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const phaseRef = useRef<CallPhase>('idle');
  const s = useRef({
    callId: '', other: '', caller: false, side: null as Side | null, ice: [] as RTCIceServer[],
    pc: null as RTCPeerConnection | null, mic: null as MediaStream | null, audio: null as HTMLAudioElement | null,
    pending: [] as RTCIceCandidateInit[], chain: Promise.resolve() as Promise<unknown>,
    ringTimer: 0 as unknown as ReturnType<typeof setTimeout>, lostTimer: undefined as ReturnType<typeof setTimeout> | undefined, busy: false,
  });

  const url = useCallback((action: string) => `${guest ? '/guest' : ''}/calls/${consultationId}/${action}${guest ? `?t=${encodeURIComponent(guest)}` : ''}`, [consultationId, guest]);
  const setPhase = useCallback((p: CallPhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  /** Lets go of the microphone and the connection on this device only. */
  const reset = useCallback(() => {
    const c = s.current;
    clearTimeout(c.ringTimer);
    clearTimeout(c.lostTimer);
    c.lostTimer = undefined;
    c.pc?.close();
    c.mic?.getTracks().forEach((t) => t.stop());
    if (c.audio) c.audio.srcObject = null;
    Object.assign(c, { callId: '', other: '', caller: false, pc: null, mic: null, pending: [], chain: Promise.resolve() });
    setPhase('idle');
    setLiveAt(null);
    setMuted(false);
    setWeak(false);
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

  const makePeer = useCallback(() => {
    const c = s.current;
    const pc = new RTCPeerConnection({ iceServers: c.ice });
    c.pc = pc;
    c.mic?.getTracks().forEach((t) => pc.addTrack(t, c.mic!));
    pc.onicecandidate = (e) => {
      if (e.candidate) void signal('ice', e.candidate.toJSON());
    };
    pc.ontrack = (e) => {
      const el = (c.audio ??= new Audio());
      el.autoplay = true;
      el.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      void el.play().catch(() => setError('Tap the screen once to hear the call.'));
    };
    pc.onconnectionstatechange = () => {
      if (c.pc !== pc) return;
      const st = pc.connectionState;
      if (st === 'connected') {
        clearTimeout(c.lostTimer);
        c.lostTimer = undefined;
        setWeak(false);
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
  }, [hangup, setPhase, signal]);

  const onSignal = useCallback(async (kind: 'offer' | 'answer' | 'ice', raw: string) => {
    const c = s.current;
    const data = JSON.parse(raw) as RTCSessionDescriptionInit & RTCIceCandidateInit;
    if (kind === 'ice') {
      if (c.pc?.remoteDescription) await c.pc.addIceCandidate(data).catch(() => undefined);
      else c.pending.push(data);
      return;
    }
    const pc = c.pc ?? makePeer();
    await pc.setRemoteDescription(data);
    for (const i of c.pending.splice(0)) await pc.addIceCandidate(i).catch(() => undefined);
    if (kind === 'offer') {
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await signal('answer', answer);
    }
  }, [makePeer, signal]);

  const ringIn = useCallback((st: CallState) => {
    s.current.callId = st.callId;
    setName(st.name);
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
    const pc = makePeer();
    void pc.createOffer().then(async (o) => {
      await pc.setLocalDescription(o);
      await signal('offer', o);
    }).catch(() => hangup());
  }, [hangup, makePeer, setPhase, signal]);

  const getMic = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot make calls. Open the page in Chrome or Safari.');
    s.current.mic ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    // Unlock sound while the tap still counts.
    s.current.audio ??= new Audio();
  }, []);

  const accept = useCallback(async () => {
    const c = s.current;
    if (c.busy || !c.callId) return;
    c.busy = true;
    const callId = c.callId;
    setError(null);
    try {
      await getMic();
      if (c.callId !== callId) return; // the caller gave up while the microphone prompt was open
      clearTimeout(c.ringTimer);
      setPhase('connecting');
      const r = await api.post<{ from: string; liveAt: number }>(url('accept'), { callId, peer: peer.current });
      c.other = r.from;
      setLiveAt(r.liveAt);
      if (!c.pc) makePeer();
    } catch (e) {
      const taken = (e as { code?: string }).code === 'CALL_TAKEN';
      reset();
      if (taken) setPhase('elsewhere');
      else setError(micError(e));
    } finally {
      c.busy = false;
    }
  }, [api, getMic, makePeer, reset, setPhase, url]);

  const start = useCallback(async () => {
    const c = s.current;
    if (c.busy || phaseRef.current === 'incoming') return void (phaseRef.current === 'incoming' && accept());
    if (phaseRef.current !== 'idle' && phaseRef.current !== 'elsewhere') return;
    c.busy = true;
    setError(null);
    try {
      await getMic();
      setPhase('outgoing');
      const r = await api.post<{ callId: string; answer: boolean }>(url('start'), { peer: peer.current });
      c.callId = r.callId;
      c.caller = !r.answer;
      if (r.answer) {
        c.busy = false;
        await accept();
        return;
      }
      c.ringTimer = setTimeout(() => {
        if (phaseRef.current !== 'outgoing') return;
        hangup();
        setError('No answer. Try again in a moment.');
      }, RING_MS);
    } catch (e) {
      reset();
      setError(micError(e));
    } finally {
      c.busy = false;
    }
  }, [accept, api, getMic, hangup, reset, setPhase, url]);

  const early = useRef<CallEvent[]>([]);
  const handle = useCallback((e: CallEvent) => {
    const c = s.current;
    if (e.type === 'ring') {
      if (e.from === peer.current) return;
      if (e.by === c.side) return; // our own side is calling from another device
      if (phaseRef.current === 'idle' || phaseRef.current === 'elsewhere' || phaseRef.current === 'incoming') {
        ringIn(e);
        window.dispatchEvent(new CustomEvent(RINGING_HERE, { detail: consultationId }));
        if (consultationId && takeAnswer(consultationId)) void accept();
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
    setMuted((m) => {
      s.current.mic?.getAudioTracks().forEach((t) => { t.enabled = m; });
      return !m;
    });
    haptic('light');
  }, []);

  return { phase, name, liveAt, muted, weak, error, start, accept, hangup, toggleMute, clearError: () => setError(null) };
}

export type Call = ReturnType<typeof useCall>;

const Phone = ({ down = false }: { down?: boolean }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={down ? { rotate: '135deg' } : undefined}>
    <path d="M6.6 10.8a15.2 15.2 0 006.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.2.4 2.4.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 013 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.3 0 .7-.2 1z" />
  </svg>
);
const Mic = ({ off }: { off: boolean }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" />{off ? <path d="M4 4l16 16" /> : null}
  </svg>
);

/** "4:07" since the call was answered. */
function Clock({ from }: { from: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const sec = Math.max(0, Math.floor((now - from) / 1000));
  return <span className="tnum">{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</span>;
}

/**
 * The call, as a panel: call button when idle, then ringing, talking, mute and end in the same place. `size`:
 * `big` for the kiosk and phones, `bar` for the doctor's floating visit panel.
 */
export function CallPanel({ call, consultationId, peerName, peerPhoto, canCall, size = 'big', idleText, callLabel }: {
  call: Call;
  consultationId: string;
  peerName: string;
  peerPhoto?: string | null;
  canCall: boolean;
  size?: 'big' | 'bar';
  idleText?: string;
  callLabel?: string;
}) {
  const { phase } = call;
  const who = peerName || call.name;
  const status =
    phase === 'incoming' ? 'is calling you'
      : phase === 'outgoing' ? 'Ringing…'
        : phase === 'connecting' ? 'Connecting…'
          : phase === 'live' ? (call.weak ? 'Weak connection, reconnecting…' : null)
            : phase === 'elsewhere' ? 'Call is on another device'
              : call.error ?? idleText ?? (canCall ? 'Audio call' : 'The call opens when the visit starts');
  const active = phase !== 'idle' && phase !== 'elsewhere';
  return (
    <section className={`acall ${size} ${phase}`} data-call={consultationId} data-phase={phase} aria-label="Audio call">
      <span className="acall-face" aria-hidden="true">
        {peerPhoto
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
          ? <img src={peerPhoto} alt="" />
          : <span>{who.replace(/^(Dr\.?|Prof\.?)\s+/i, '').slice(0, 1).toUpperCase() || '?'}</span>}
      </span>
      <span className="acall-text" role="status">
        <strong>{who}</strong>
        <small className={!active && call.error ? 'bad' : undefined}>
          {phase === 'live' && !call.weak && call.liveAt ? <>{call.muted ? 'Muted · ' : ''}<Clock from={call.liveAt} /></> : status}
        </small>
        {active && call.error ? <small className="bad">{call.error}</small> : null}
      </span>
      {phase === 'live' ? <span className={`acall-wave${call.muted ? ' off' : ''}`} aria-hidden="true"><i /><i /><i /><i /><i /></span> : null}
      <span className="acall-actions">
        {phase === 'incoming' ? (
          <>
            <button type="button" className="acall-btn end" onClick={call.hangup}><Phone down /><span>Decline</span></button>
            <button type="button" className="acall-btn go pulse" onClick={() => void call.accept()}><Phone /><span>Answer</span></button>
          </>
        ) : active ? (
          <>
            {phase !== 'outgoing' ? <button type="button" className={`acall-btn${call.muted ? ' on' : ''}`} aria-pressed={call.muted} onClick={call.toggleMute}><Mic off={call.muted} /><span>{call.muted ? 'Unmute' : 'Mute'}</span></button> : null}
            <button type="button" className="acall-btn end" onClick={call.hangup}><Phone down /><span>{phase === 'outgoing' ? 'Cancel' : 'End'}</span></button>
          </>
        ) : !canCall && size === 'bar' ? null : (
          <button type="button" className="acall-btn go" disabled={!canCall} onClick={() => void call.start()}><Phone /><span>{phase === 'elsewhere' ? 'Call from here' : callLabel ?? 'Call'}</span></button>
        )}
      </span>
    </section>
  );
}
