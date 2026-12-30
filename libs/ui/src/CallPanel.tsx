'use client';

import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Call } from './call.js';
import { Icon } from './Icon.js';

const Phone = ({ down = false }: { down?: boolean }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={down ? { rotate: '135deg' } : undefined}>
    <path d="M6.6 10.8a15.2 15.2 0 006.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.2.4 2.4.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 013 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.3 0 .7-.2 1z" />
  </svg>
);
const Line = ({ children, off }: { children: React.ReactNode; off?: boolean }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}{off !== undefined ? <path className={`vc-slash${off ? ' on' : ''}`} pathLength={1} d="M4 4l16 16" /> : null}
  </svg>
);
const Mic = ({ off }: { off: boolean }) => <Line off={off}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></Line>;
const Cam = ({ off }: { off?: boolean }) => <Line off={off}><rect x="2.5" y="6" width="13" height="12" rx="3.5" /><path d="M15.5 10.8l5-2.8v8l-5-2.8" /></Line>;
const Flip = () => <Line><path d="M4 11a8 8 0 0113.7-4.7L20 8.5M20 4v4.5h-4.5M20 13a8 8 0 01-13.7 4.7L4 15.5M4 20v-4.5h4.5" /></Line>;
const Grow = ({ out }: { out: boolean }) => <Line>{out ? <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" /> : <path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7" />}</Line>;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clock = (from: number, to: number) => {
  const sec = Math.max(0, Math.floor((to - from) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

/** "4:07" since the call was answered. */
function Clock({ from }: { from: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="tnum">{clock(from, now)}</span>;
}

function Face({ who, photo, className }: { who: string; photo?: string | null; className: string }) {
  return (
    <span className={className} aria-hidden="true">
      {photo
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
        ? <img src={photo} alt="" />
        : <span>{who.replace(/^(Dr\.?|Prof\.?)\s+/i, '').slice(0, 1).toUpperCase() || '?'}</span>}
    </span>
  );
}

function Picture({ stream, onShape, className }: { stream: MediaStream; onShape?: (tall: boolean) => void; className?: string }) {
  // Attached on every mount, so the picture survives the panel moving into its own window.
  const attach = useCallback((el: HTMLVideoElement | null) => {
    if (!el || el.srcObject === stream) return;
    el.srcObject = stream;
    void el.play().catch(() => undefined);
  }, [stream]);
  return (
    <video
      ref={attach}
      className={className}
      autoPlay
      playsInline
      muted
      disablePictureInPicture
      onResize={(e) => onShape?.(e.currentTarget.videoHeight > e.currentTarget.videoWidth)}
    />
  );
}

type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** Your own picture: it fills the screen while ringing, then springs into a corner tile that can be thrown to any corner. */
function SelfView({ call, big }: { call: Call; big: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ corner: Corner; n: number }>({ corner: 'tr', n: 0 });
  const from = useRef<{ left: number; top: number; width: number; height: number } | null>(null);
  const wasBig = useRef(big);

  useLayoutEffect(() => {
    const el = box.current;
    const stage = el?.parentElement;
    if (!el || !stage) return;
    const old = wasBig.current && !big ? { left: 0, top: 0, width: stage.clientWidth, height: stage.clientHeight } : from.current;
    from.current = null;
    wasBig.current = big;
    if (!old || reduced()) return;
    const px = (r: typeof old) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, right: 'auto', bottom: 'auto' });
    el.animate(
      [px(old), px({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight })],
      { duration: 560, easing: 'cubic-bezier(0.3, 1.24, 0.4, 1)' },
    );
  }, [big, at]);

  function drag(e: React.PointerEvent<HTMLDivElement>) {
    if (big || (e.target as HTMLElement).closest('button')) return;
    const el = e.currentTarget;
    const stage = el.parentElement!;
    const start = { x: e.clientX, y: e.clientY, left: el.offsetLeft, top: el.offsetTop };
    let last = { x: e.clientX, y: e.clientY, t: e.timeStamp, vx: 0, vy: 0 };
    el.setPointerCapture(e.pointerId);
    el.classList.add('held');
    const move = (ev: PointerEvent) => {
      const dt = Math.max(1, ev.timeStamp - last.t);
      last = { x: ev.clientX, y: ev.clientY, t: ev.timeStamp, vx: (ev.clientX - last.x) / dt, vy: (ev.clientY - last.y) / dt };
      el.style.translate = `${ev.clientX - start.x}px ${ev.clientY - start.y}px`;
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.classList.remove('held');
      el.style.translate = '';
      const left = start.left + last.x - start.x;
      const top = start.top + last.y - start.y;
      from.current = { left, top, width: el.offsetWidth, height: el.offsetHeight };
      // A flick carries it on to where it was heading.
      const cx = left + el.offsetWidth / 2 + last.vx * 160;
      const cy = top + el.offsetHeight / 2 + last.vy * 160;
      setAt((a) => ({ corner: `${cy < stage.clientHeight / 2 ? 't' : 'b'}${cx < stage.clientWidth / 2 ? 'l' : 'r'}` as Corner, n: a.n + 1 }));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  return (
    <div ref={box} className={`vc-self${big ? ' big' : ''}${call.facing === 'user' ? ' mirror' : ''}${call.camBusy ? ' busy' : ''}`} data-corner={at.corner} onPointerDown={drag}>
      {call.localVideo ? <Picture stream={call.localVideo} /> : null}
      {!big && call.muted ? <span className="vc-self-mute" aria-hidden="true"><Mic off /></span> : null}
    </div>
  );
}

function Control({ icon, label, onClick, tone, pressed, disabled }: { icon: React.ReactNode; label: string; onClick: () => void; tone?: 'end' | 'go'; pressed?: boolean; disabled?: boolean }) {
  useLang();
  return (
    <button type="button" className={`vc-btn${tone ? ` ${tone}` : ''}${pressed ? ' on' : ''}`} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <i>{icon}</i><span>{say(label)}</span>
    </button>
  );
}

/** The picture call: the other person edge to edge, you in a corner, glass controls that step aside while you talk. */
function Stage({ call, who, photo, wide, setWide, ended }: { call: Call; who: string; photo?: string | null; wide: boolean; setWide: (v: boolean) => void; ended: string | null }) {
  useLang();
  const root = useRef<HTMLDivElement>(null);
  const settle = useRef<(() => void) | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [tall, setTall] = useState<boolean | null>(null);
  const [stageTall, setStageTall] = useState(false);
  const { phase } = call;
  const live = phase === 'live';
  const seeing = live && call.peerCamera && !!call.remoteVideo;

  // Full screen is the browser's own top layer, so nothing on the page can sit over the call or clip it.
  useLayoutEffect(() => {
    const el = root.current;
    if (el && 'showPopover' in el) {
      if (wide) {
        el.setAttribute('popover', 'manual');
        try {
          el.showPopover();
        } catch {
          el.removeAttribute('popover'); // the fixed position alone still fills the screen
        }
      } else el.removeAttribute('popover');
    }
    settle.current?.();
    settle.current = null;
  }, [wide]);

  const resize = useCallback((next: boolean) => {
    const doc = root.current?.ownerDocument as (Document & { startViewTransition?: (f: () => Promise<void>) => { finished: Promise<void> } }) | undefined;
    if (!doc?.startViewTransition || reduced()) return setWide(next);
    doc.startViewTransition(() => new Promise<void>((done) => {
      settle.current = done;
      setWide(next);
    })).finished.catch(() => undefined);
  }, [setWide]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setStageTall(el.clientHeight > el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!wide) return;
    const doc = root.current?.ownerDocument;
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) resize(false);
    };
    root.current?.focus({ preventScroll: true });
    doc?.addEventListener('keydown', esc);
    return () => doc?.removeEventListener('keydown', esc);
  }, [wide, resize]);

  // Controls step aside after a few quiet seconds, but only while there is a face to look at.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wake = useCallback(() => {
    clearTimeout(timer.current);
    setQuiet(false);
    if (seeing) timer.current = setTimeout(() => setQuiet(true), 4500);
  }, [seeing]);
  useEffect(() => {
    wake();
    return () => clearTimeout(timer.current);
  }, [wake]);

  const status = ended ?? (phase === 'incoming' ? say('Video call') : phase === 'outgoing' ? say('Ringing…') : phase === 'connecting' ? say('Connecting…') : call.weak ? say('Weak connection, reconnecting…') : null);
  return (
    <div
      ref={root}
      className={`vcall ${ended ? 'ended' : phase}${wide ? ' wide' : ''}${quiet && !call.error ? ' quiet' : ''}${seeing ? ' seeing' : ''}`}
      role={wide ? 'dialog' : 'group'}
      aria-label={say`Video call with ${who}`}
      tabIndex={-1}
      onPointerMove={(e) => { if (e.pointerType === 'mouse') wake(); }}
      onPointerDown={wake}
      onFocus={wake}
    >
      {call.remoteVideo && !ended ? <Picture stream={call.remoteVideo} onShape={setTall} className={`vc-remote${tall !== null && tall !== stageTall ? ' whole' : ''}`} /> : null}
      {call.localVideo && !ended ? <SelfView call={call} big={!live} /> : null}
      <span className="vc-shade" aria-hidden="true" />

      <div className="vc-who" aria-hidden={seeing || undefined}>
        <Face who={who} photo={photo} className="vc-face" />
        <strong>{who}</strong>
        <span>{status ?? (live ? say('Camera is off') : '')}</span>
      </div>

      <header className="vc-top">
        <span className="vc-name" role="status">
          <strong>{who}</strong>
          <small>
            {live && !call.weak && call.liveAt ? <Clock from={call.liveAt} /> : status}
            {live && call.peerMuted ? <em><Mic off />{say('Muted')}</em> : null}
          </small>
        </span>
        {live ? <span className={`vc-bars q${call.weak ? 1 : call.quality}`} role="img" aria-label={call.weak || call.quality === 1 ? say('Poor connection') : call.quality === 2 ? say('Fair connection') : say('Good connection')}><i /><i /><i /></span> : null}
        {ended ? null : <button type="button" className="vc-size" aria-label={wide ? say('Make the call smaller') : say('Full screen')} onClick={() => resize(!wide)}><Grow out={!wide} /></button>}
      </header>

      {call.error && !ended ? <p className="vc-note" role="alert">{call.error}<button type="button" aria-label={say('Dismiss')} onClick={call.clearError}><Icon name="close" size={16} /></button></p> : null}

      {ended ? null : (
        <div className="vc-controls">
          {phase === 'incoming' ? (
            <>
              <Control icon={<Phone down />} label={say('Decline')} tone="end" onClick={call.hangup} />
              <Control icon={<Phone />} label={say('Sound only')} disabled={call.opening} onClick={() => void call.accept(false)} />
              <Control icon={<Cam />} label={say('Answer')} tone="go" disabled={call.opening} onClick={() => void call.accept(true)} />
            </>
          ) : (
            <>
              <Control icon={<Mic off={call.muted} />} label={call.muted ? say('Unmute') : say('Mute')} pressed={call.muted} onClick={call.toggleMute} />
              <Control icon={<Cam off={!call.localVideo} />} label={call.localVideo ? say('Camera off') : say('Camera on')} pressed={!call.localVideo} disabled={call.camBusy} onClick={call.toggleCamera} />
              {call.canFlip && call.localVideo ? <Control icon={<Flip />} label={say('Flip')} disabled={call.camBusy} onClick={call.flipCamera} /> : null}
              <Control icon={<Phone down />} label={phase === 'outgoing' ? say('Cancel') : say('End')} tone="end" onClick={call.hangup} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The call, as a panel: call buttons when idle, then ringing, talking and ending in the same place. With a camera on it
 * becomes the picture stage. `size`: `big` for the kiosk and phones, `bar` for the doctor's floating visit panel.
 * `immersive` opens picture calls full screen; left out, only the big panel does.
 */
export function CallPanel({ call, consultationId, peerName, peerPhoto, canCall, size = 'big', immersive = size === 'big', idleText }: {
  call: Call;
  consultationId: string;
  peerName: string;
  peerPhoto?: string | null;
  canCall: boolean;
  size?: 'big' | 'bar';
  immersive?: boolean;
  idleText?: React.ReactNode;
}) {
  useLang();
  const { phase } = call;
  const who = peerName || call.name;
  const active = phase !== 'idle' && phase !== 'elsewhere';
  const picture = call.video && active && (phase !== 'incoming' || immersive);
  const [wide, setWide] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const shown = useRef<number | null>(null);

  // Every picture call opens the way this screen prefers, whatever size the last one was left at.
  useLayoutEffect(() => {
    if (picture) setWide(immersive);
  }, [picture, immersive]);
  // Hold the last screen for a moment, so the call closes with its length instead of vanishing.
  useEffect(() => {
    if (picture && phase === 'live') shown.current = call.liveAt ?? Date.now();
    else if (!active && shown.current) {
      setEnded(say`Call ended after ${clock(shown.current, Date.now())}`);
      shown.current = null;
    }
  }, [picture, phase, active, call.liveAt]);
  useEffect(() => {
    if (!ended) return;
    const t = setTimeout(() => setEnded(null), 1700);
    return () => clearTimeout(t);
  }, [ended]);

  const status =
    phase === 'incoming' ? (call.video ? say('wants to video call you') : say('is calling you'))
      : phase === 'outgoing' ? say('Ringing…')
        : phase === 'connecting' ? say('Connecting…')
          : phase === 'live' ? (call.weak ? say('Weak connection, reconnecting…') : null)
            : phase === 'elsewhere' ? say('Call is on another device')
              : call.error ?? idleText ?? (canCall ? say('Video or audio call') : say('The call opens when the visit starts'));
  const stage = picture || (ended && !active);
  return (
    <section className={stage ? 'acall-stage' : `acall ${size} ${phase}`} data-call={consultationId} data-phase={phase} aria-label={say('Call')}>
      {stage ? <Stage call={call} who={who} photo={peerPhoto} wide={wide} setWide={setWide} ended={active ? null : ended} /> : (
        <>
          <Face who={who} photo={peerPhoto} className="acall-face" />
          <span className="acall-text" role="status">
            <strong>{who}</strong>
            <small className={!active && call.error ? 'bad' : undefined}>
              {phase === 'live' && !call.weak && call.liveAt ? <>{call.muted ? say('Muted, ') : ''}<Clock from={call.liveAt} /></> : status}
            </small>
            {active && call.error ? <small className="bad">{call.error}</small> : null}
          </span>
          {phase === 'live' ? <span className={`acall-wave${call.muted ? ' off' : ''}`} aria-hidden="true"><i /><i /><i /><i /><i /></span> : null}
          <span className="acall-actions">
            {phase === 'incoming' ? (
              <>
                <button type="button" className="acall-btn end" onClick={call.hangup}><Phone down /><span>{say('Decline')}</span></button>
                {call.video ? <button type="button" className="acall-btn" disabled={call.opening} aria-label={say('Answer with sound only')} onClick={() => void call.accept(false)}><Phone /></button> : null}
                <button type="button" className="acall-btn go pulse" disabled={call.opening} onClick={() => void call.accept(call.video)}>{call.video ? <Cam /> : <Phone />}<span>{say('Answer')}</span></button>
              </>
            ) : active ? (
              <>
                {phase !== 'outgoing' ? (
                  <>
                    <button type="button" className={`acall-btn${call.muted ? ' on' : ''}`} aria-pressed={call.muted} onClick={call.toggleMute}><Mic off={call.muted} /><span>{call.muted ? say('Unmute') : say('Mute')}</span></button>
                    <button type="button" className="acall-btn" disabled={call.camBusy} onClick={call.toggleCamera}><Cam /><span>{say('Camera')}</span></button>
                  </>
                ) : null}
                <button type="button" className="acall-btn end" onClick={call.hangup}><Phone down /><span>{phase === 'outgoing' ? say('Cancel') : say('End')}</span></button>
              </>
            ) : !canCall && size === 'bar' ? null : (
              <>
                <button type="button" className="acall-btn" disabled={!canCall || call.opening} onClick={() => void call.start(false)}><Phone /><span>{say('Audio')}</span></button>
                <button type="button" className={`acall-btn go${call.opening ? ' opening' : ''}`} disabled={!canCall || call.opening} onClick={() => void call.start(true)}><Cam /><span>{call.opening ? say('Opening…') : say('Video call')}</span></button>
              </>
            )}
          </span>
        </>
      )}
    </section>
  );
}
