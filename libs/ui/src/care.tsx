'use client';

import { T } from './Bi.js';
import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { Icon } from './Icon.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiClient } from './api.js';
import { haptic, toast } from './feedback.js';
import { fmtDay, fmtPart, fmtTime, initials } from './format.js';
import { pdfJpegPages } from './pdf.js';
import { invalidate, useQuery } from './query.js';
import { answerOnOpen, RINGING_HERE } from './call.js';
import { chime, startRing } from './ring.js';

// ---- live events --------------------------------------------------------------------------------

/**
 * A server-sent event stream behind a one-use ticket (POST ticketPath → { ticket }). Reconnects with backoff, so
 * alerts keep arriving on flaky mobile networks. What was missed while the line was down is caught up on by asking
 * again for everything on screen. Messages are JSON; pings are ignored.
 */
export function useEventStream<T>(api: ApiClient, ticketPath: string | null, onEvent: (e: T) => void, onTicket?: (t: { ticket: string }) => void) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  const got = useRef(onTicket);
  got.current = onTicket;
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!ticketPath || typeof EventSource === 'undefined') return;
    let es: EventSource | null = null;
    let stopped = false;
    let dropped = false;
    let retry = 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (stopped) return;
      timer = setTimeout(() => void connect(), retry);
      retry = Math.min(retry * 2, 30_000);
    };
    async function connect() {
      try {
        const res = await api.post<{ ticket: string }>(ticketPath!);
        const { ticket } = res;
        if (stopped) return;
        got.current?.(res);
        es = new EventSource(`${api.base}/orders/events/stream?ticket=${encodeURIComponent(ticket)}`);
        es.onopen = () => {
          retry = 1000;
          setConnected(true);
          if (dropped) invalidate('');
          dropped = false;
        };
        es.onmessage = (e) => {
          try {
            if (e.data) cb.current(JSON.parse(e.data) as T);
          } catch {
            /* ping */
          }
        };
        es.onerror = () => {
          es?.close();
          dropped = true;
          setConnected(false);
          schedule();
        };
      } catch {
        schedule();
      }
    }
    void connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      es?.close();
    };
  }, [api, ticketPath]);
  return connected;
}

// ---- calls ------------------------------------------------------------------------------------

export interface Meeting {
  id: string;
  consultationId: string;
  code: string;
  title: string;
  agenda: string;
  startsAt: string;
  endsAt: string;
  provider: 'GOOGLE_MEET' | 'LINK';
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  /** Our own call: opened from the visit, so there is no outside link. */
  own: boolean;
  joinUrl: string;
  doctor: { name: string };
  patient: { name: string };
  role?: 'doctor' | 'patient';
}

type UserEvent =
  | { type: 'meeting.scheduled' | 'meeting.reminder' | 'meeting.live' | 'meeting.changed' | 'meeting.link' | 'meeting.cancelled'; meetingId: string; consultationId: string; title: string; startsAt: string }
  | { type: 'chat.message'; consultationId: string; from: string; preview: string }
  | { type: 'call.ring'; consultationId: string; from: string; link: string; video?: boolean }
  | { type: 'call.over'; consultationId: string };

function desktopNotice(title: string, body: string, url?: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  try {
    const n = new Notification(title, { body, tag: title });
    n.onclick = () => {
      window.focus();
      if (url) window.open(url, '_blank', 'noopener');
    };
  } catch {
    /* Android WebView */
  }
}

/** "in 8 min", "now", "Tue 4:30 PM". */
export function callWhen(m: Pick<Meeting, 'startsAt' | 'endsAt' | 'status'>, now = Date.now()) {
  const s = new Date(m.startsAt).getTime();
  if (m.status === 'LIVE' || (s <= now && new Date(m.endsAt).getTime() > now)) return say('Happening now');
  const mins = Math.round((s - now) / 60_000);
  if (mins <= 0) return say('Starting');
  if (mins < 60) return say`In ${mins} min`;
  return `${fmtDay(m.startsAt)}, ${fmtTime(m.startsAt)}`;
}

/**
 * Mounted once per portal. Rings when the other side calls, wherever the user is in the portal, and drops a banner
 * 10 minutes before each planned call, for the patient and the doctor alike. Chat messages arrive as toasts.
 */
export function CallAlerts({ api, enabled, onOpenChat, visitLink, go }: {
  api: ApiClient;
  enabled: boolean;
  /** Where a chat toast takes the user. */
  onOpenChat?: (consultationId: string) => void;
  /** This portal's page for a visit, where its call lives. */
  visitLink: (consultationId: string) => string;
  /** The portal's own router. */
  go: (link: string) => void;
}) {
  useLang();
  const [ring, setRing] = useState<{ id: string; from: string; link: string; video?: boolean } | null>(null);
  useEffect(() => {
    if (!ring) return;
    const stop = startRing('in');
    const t = setTimeout(() => setRing(null), 45_000);
    return () => {
      stop();
      clearTimeout(t);
    };
  }, [ring]);
  useEffect(() => {
    const here = (e: Event) => setRing((r) => (r?.id === (e as CustomEvent<string>).detail ? null : r));
    window.addEventListener(RINGING_HERE, here);
    return () => window.removeEventListener(RINGING_HERE, here);
  }, []);
  const { data: calls } = useQuery<Meeting[]>(enabled ? '/me/meetings' : null, () => api.get<Meeting[]>('/me/meetings'), { staleMs: 30_000, pollMs: 60_000 });
  const [now, setNow] = useState(() => Date.now());
  const [hidden, setHidden] = useState<Record<string, string>>({});
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    // Asked once, after the first call shows up, so the request has an obvious reason.
    if (calls?.length && typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission().catch(() => undefined);
  }, [calls?.length]);

  useEventStream<UserEvent>(api, enabled ? '/me/events/ticket' : null, (e) => {
    if (e.type === 'call.over') return setRing((r) => (r?.id === e.consultationId ? null : r));
    if (e.type === 'call.ring') {
      // The visit's own call panel is on screen and already ringing.
      if (document.querySelector(`[data-call="${e.consultationId}"]`)) return;
      setRing({ id: e.consultationId, from: e.from, link: e.link, video: e.video });
      haptic('warning');
      return;
    }
    if (e.type === 'chat.message') {
      invalidate('/chat/unread');
      invalidate(`/chat/${e.consultationId}`);
      // An open chat window already shows it.
      if (document.querySelector(`[data-chat="${e.consultationId}"]`)) return;
      toast(`${e.from}: ${e.preview}`, 'info', onOpenChat ? { label: say('Open'), run: () => onOpenChat(e.consultationId) } : undefined);
      return;
    }
    invalidate('/me/meetings');
    invalidate('/consultations');
    invalidate('/doctor');
    if (e.type === 'meeting.live') {
      chime();
      haptic('success');
      desktopNotice(say('Your call is starting'), e.title);
    } else if (e.type === 'meeting.reminder') {
      desktopNotice(say('Call in 10 minutes'), e.title);
    } else if (e.type === 'meeting.scheduled' || e.type === 'meeting.changed') {
      toast(e.type === 'meeting.scheduled' ? say`Call booked: ${fmtDay(e.startsAt)}, ${fmtTime(e.startsAt)}` : say`Call moved to ${fmtDay(e.startsAt)}, ${fmtTime(e.startsAt)}`, 'info');
    } else if (e.type === 'meeting.link') {
      toast('Your call has a new link', 'info');
    } else if (e.type === 'meeting.cancelled') {
      toast('A call was cancelled', 'info');
    }
  });

  const due = (calls ?? []).filter((m) => {
    const s = new Date(m.startsAt).getTime();
    return m.status !== 'CANCELLED' && m.status !== 'ENDED' && s - now <= 10 * 60_000 && new Date(m.endsAt).getTime() > now;
  });
  if (ring) {
    return (
      <dialog className="call-banner" tabIndex={-1} role="alertdialog" aria-label={say`${ring.from} is calling you`} ref={openRing} onCancel={() => setRing(null)}>
        <span className="call-ring" aria-hidden="true">{phoneIcon}</span>
        <span className="call-text">
          <strong>{ring.from}</strong>
          <span>{ring.video ? say('wants to video call you') : say('is calling you')}</span>
        </span>
        <button
          type="button"
          className="btn small care"
          onClick={() => {
            answerOnOpen(ring.id);
            setRing(null);
            go(ring.link);
          }}
        >
          {say('Answer')}
        </button>
        <button type="button" className="call-x" aria-label={say('Stop ringing')} onClick={() => setRing(null)}><Icon name="close" size={16} /></button>
      </dialog>
    );
  }
  const m = due.find((x) => hidden[x.id] !== (x.status === 'LIVE' || new Date(x.startsAt).getTime() <= now ? 'live' : 'soon'));
  if (!m) return null;
  const live = m.status === 'LIVE' || new Date(m.startsAt).getTime() <= now;
  const other = m.role === 'doctor' ? m.patient.name : m.doctor.name;
  return (
    <div className={`call-banner${live ? '' : ' soon'}`} role="alert">
      <span className="call-ring" aria-hidden="true">{phoneIcon}</span>
      <span className="call-text">
        <strong>{live ? say`Your call with ${other} is starting` : say`Call with ${other} ${callWhen(m, now).toLowerCase()}`}</strong>
        <span>{m.own ? say('Video call') : m.provider === 'GOOGLE_MEET' ? say('Google Meet') : say('Call')}, {fmtTime(m.startsAt)}–{fmtTime(m.endsAt)}</span>
      </span>
      {m.own ? (
        <button
          type="button"
          className={`btn small${live ? ' care' : ' primary'}`}
          onClick={() => {
            haptic('light');
            setHidden((h) => ({ ...h, [m.id]: live ? 'live' : 'soon' }));
            go(visitLink(m.consultationId));
          }}
        >
          {say('Open')}
        </button>
      ) : (
        <a className={`btn small${live ? ' care' : ' primary'}`} href={m.joinUrl} target="_blank" rel="noreferrer" onClick={() => haptic('light')}>{say('Join')}</a>
      )}
      <button type="button" className="call-x" aria-label={say('Hide')} onClick={() => setHidden((h) => ({ ...h, [m.id]: live ? 'live' : 'soon' }))}><Icon name="close" size={16} /></button>
    </div>
  );
}

/** An open sheet covers and blocks the page, so a call that rings then has to open above it. */
function openRing(el: HTMLDialogElement | null) {
  if (!el || el.open) return;
  if (document.querySelector('dialog:modal')) {
    el.showModal();
    el.focus(); // not the Answer button: a space being typed would pick up the call
  } else el.setAttribute('open', '');
}

const phoneIcon = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8a15.2 15.2 0 006.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.2.4 2.4.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 013 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.3 0 .7-.2 1z" /></svg>
);

/** One call in a list: date tile, who and when, and a way in when it is time. Our own calls open through `onOpen`. */
export function CallCard({ m, now = Date.now(), actions, onOpen }: { m: Meeting; now?: number; actions?: React.ReactNode; onOpen?: () => void }) {
  useLang();
  const live = m.status === 'LIVE' || (new Date(m.startsAt).getTime() <= now && new Date(m.endsAt).getTime() > now);
  const soon = new Date(m.startsAt).getTime() - now < 10 * 60_000;
  const closed = m.status === 'ENDED' || m.status === 'CANCELLED';
  return (
    <div className={`call-card${live && !closed ? ' live' : ''}`}>
      <span className="call-date" aria-hidden="true">
        <small>{fmtPart(m.startsAt, { month: 'short' })}</small>
        <b>{fmtPart(m.startsAt, { day: 'numeric' })}</b>
      </span>
      <span className="call-main">
        {/* The title names the doctor; the doctor's own list names the patient instead. */}
        <strong>{m.role === 'doctor' ? say`${m.title.split(' with ')[0]} with ${m.patient.name}` : say(m.title)}</strong>
        <span>
          {closed ? (m.status === 'CANCELLED' ? say('Cancelled') : say('Ended')) : callWhen(m, now)}, {fmtTime(m.startsAt)}–{fmtTime(m.endsAt)}
        </span>
        <span className="gmeet-mark">{m.provider === 'GOOGLE_MEET' ? <><i aria-hidden="true" />{say('Google Meet')}</> : say('Video call')}</span>
      </span>
      {actions}
      {closed || actions ? null : m.own ? (
        onOpen ? <button type="button" className={`btn small${live ? ' care' : soon ? ' primary' : ''}`} onClick={onOpen}>{live ? say('Open now') : say('Open')}</button> : null
      ) : (
        <a className={`btn small${live ? ' care' : soon ? ' primary' : ''}`} href={m.joinUrl} target="_blank" rel="noreferrer">{live ? say('Join now') : say('Join')}</a>
      )}
    </div>
  );
}

// ---- chat -------------------------------------------------------------------------------------

interface ChatMessage {
  id: string;
  mine: boolean;
  from: 'doctor' | 'patient';
  senderName: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  viaPhone: boolean;
  file: { name: string; contentType: string; url: string } | null;
}
interface Thread {
  consultationId: string;
  code: string;
  side: 'patient' | 'doctor' | 'desk';
  open: boolean;
  closesAt: string | null;
  peer: { name: string; role: 'doctor' | 'patient'; specialty: string | null; photoUrl: string | null };
  messages: ChatMessage[];
}
type ChatEvent = { type: 'message' | 'read' | 'typing'; by: string; id?: string };

const CHAT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** Shrinks a phone photo for chat: 1600 px is plenty to read a report, and quick on mobile data. */
async function shrinkPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size < 900_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.84));
    return out ?? file;
  } catch {
    return file;
  }
}

/** Secure messages between patient and doctor about one visit, with photos and PDFs; live, with read ticks. */
export function ChatPanel({ api, consultationId, guest, className = '', compact = false, phoneCode = false }: {
  api: ApiClient;
  consultationId: string;
  /** The token from the QR code, when a patient has this chat open on their own phone without signing in. */
  guest?: string;
  className?: string;
  compact?: boolean;
  /** Offers the QR code that opens this chat on the patient's own phone. */
  phoneCode?: boolean;
}) {
  useLang();
  const at = useCallback((action = '') => `${guest ? '/guest' : ''}/chat/${consultationId}${action}${guest ? `?t=${encodeURIComponent(guest)}` : ''}`, [consultationId, guest]);
  const key = at();
  const me = useRef('');
  const [showCode, setShowCode] = useState(true);
  const cameraInput = useRef<HTMLInputElement>(null);
  const { data, error, refetch } = useQuery<Thread>(key, () => api.get<Thread>(key), { staleMs: 5_000, pollMs: 45_000 });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEventStream<ChatEvent>(api, at('/ticket'), (e) => {
    if (e.type === 'typing') {
      if (e.by === me.current) return;
      setTyping(true);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), 3500);
      return;
    }
    if (e.type === 'message' && e.by !== me.current) setTyping(false);
    void refetch();
    invalidate('/chat/unread');
  }, (t) => {
    me.current = (t as { me?: string }).me ?? '';
  });

  const count = data?.messages.length ?? 0;
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: count > 1 ? 'smooth' : 'auto' });
  }, [count, typing]);

  const ping = useCallback(() => {
    if (Date.now() - lastTyping.current < 2500) return;
    lastTyping.current = Date.now();
    void api.post(at('/typing')).catch(() => undefined);
  }, [api, at]);

  async function send(file?: { key: string; name: string; contentType: string }) {
    const body = text.trim();
    if (!body && !file) return;
    setBusy(true);
    try {
      await api.post(at('/messages'), { body: file ? '' : body, ...(file ? { file } : {}) });
      if (!file) setText('');
      haptic('light');
      await refetch();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function attach(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;

    if (fileInput.current) fileInput.current.value = '';
    if (cameraInput.current) cameraInput.current.value = '';
    if (!CHAT_TYPES.includes(f.type)) return toast('Send a photo (JPEG, PNG, WebP) or a PDF', 'bad');
    setBusy(true);
    try {
      const blob = await shrinkPhoto(f);
      const contentType = blob.type || f.type;
      if (blob.size > 10 * 1024 * 1024) throw new Error('Files must be under 10 MB');
      const { key: fileKey, url } = await api.post<{ key: string; url: string }>(at('/upload-url'), { contentType });
      const put = await fetch(url, { method: 'PUT', headers: { 'content-type': contentType }, body: blob });
      if (!put.ok) throw new Error('The upload failed. Please try again.');
      setBusy(false);
      await send({ key: fileKey, name: f.name.slice(0, 120) || 'Photo', contentType });
    } catch (err) {
      toast((err as Error).message, 'bad');
      setBusy(false);
    }
  }

  const groups = useMemo(() => {
    const out: { day: string; items: ChatMessage[] }[] = [];
    for (const m of data?.messages ?? []) {
      const day = fmtDay(m.createdAt);
      if (out.at(-1)?.day !== day) out.push({ day, items: [] });
      out.at(-1)!.items.push(m);
    }
    return out;
  }, [data?.messages]);

  if (error) return <div className={`chat ${className}`}><p className="chat-closed">{say(error.message)}</p></div>;
  const peer = data?.peer;
  return (
    <section className={`chat ${className}`} data-chat={consultationId} aria-label={say('Messages')}>
      {compact ? null : (
        <header className="chat-head">
          <span className="avatar" aria-hidden="true">{peer?.photoUrl ? <img src={peer.photoUrl} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} /> : initials(peer?.name ?? '…')}</span>
          <span className="grow" style={{ minWidth: 0 }}>
            <strong>{peer?.name ?? say('Loading…')}</strong>
            {typing ? <small className="typing">{say('typing…')}</small> : <small>{say`${peer?.role === 'doctor' ? peer.specialty ?? say('Your doctor') : say('Patient')}, private to this visit`}</small>}
          </span>
          {phoneCode ? <button type="button" className="btn small" aria-expanded={showCode} onClick={() => setShowCode((v) => !v)}>{showCode ? say('Hide code') : say('Use my phone')}</button> : null}
        </header>
      )}
      {phoneCode && showCode ? <PhoneCode api={api} consultationId={consultationId} /> : null}
      <div className="chat-log" ref={log}>
        {data && !data.messages.length ? (
          <p className="chat-day" style={{ marginTop: 'auto', marginBottom: 'auto', textAlign: 'center', maxWidth: '30ch' }}>
            {data.side === 'doctor' ? say('Send the patient instructions, a photo or a report.') : say('Ask your doctor a question, or send a photo of a report.')}
          </p>
        ) : null}
        {groups.map((g) => (
          <div key={g.day} style={{ display: 'contents' }}>
            <span className="chat-day">{g.day}</span>
            {g.items.map((m) => (
              <div key={m.id} className={`bubble${m.mine ? ' mine' : ''}`}>
                {m.file ? (
                  m.file.contentType.startsWith('image/')
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
                    ? <a href={m.file.url} target="_blank" rel="noreferrer"><img className="bubble-img" src={m.file.url} alt={m.file.name} loading="lazy" /></a>
                    : <a className="bubble-file" href={m.file.url} target="_blank" rel="noreferrer"><Icon name="doc" size={18} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.file.name}</span></a>
                ) : null}
                {m.body}
                <span className="bubble-meta">
                  {m.viaPhone && !guest ? say('from phone, ') : ''}{fmtTime(m.createdAt)}
                  {m.mine ? <span className={`ticks${m.readAt ? ' read' : ''}`} aria-label={m.readAt ? say('Read') : say('Sent')}><Icon name="check" size={12} />{m.readAt ? <Icon name="check" size={12} /> : null}</span> : null}
                </span>
              </div>
            ))}
          </div>
        ))}
        {typing && compact ? <span className="chat-day">{say('typing…')}</span> : null}
      </div>
      {data && !data.open ? (
        <p className="chat-closed">{say('This conversation has closed. Book a follow-up to ask more.')}</p>
      ) : (
        <form className="chat-compose" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <button type="button" className="chat-icon-btn" aria-label={say('Attach a photo or PDF')} disabled={busy || !data} onClick={() => fileInput.current?.click()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 12.5l-8.5 8.5a5 5 0 01-7-7L14 5.5a3.3 3.3 0 014.7 4.7L10.2 18.7a1.7 1.7 0 01-2.4-2.4L15.5 8.6" /></svg>
          </button>
          <input ref={fileInput} type="file" hidden accept={CHAT_TYPES.join(',')} onChange={(e) => void attach(e.target.files)} />
          <button type="button" className="chat-icon-btn chat-cam" aria-label={say('Take a picture')} disabled={busy || !data} onClick={() => cameraInput.current?.click()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" /><circle cx="12" cy="13" r="3.5" /></svg>
          </button>
          <input ref={cameraInput} type="file" hidden accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(e) => void attach(e.target.files)} />
          <textarea
            rows={1}
            value={text}
            maxLength={2000}
            placeholder={say('Write a message')}
            aria-label={say('Message')}
            onChange={(e) => {
              setText(e.target.value);
              ping();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button type="submit" className="chat-icon-btn send" aria-label={say('Send')} disabled={busy || !text.trim()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
          </button>
        </form>
      )}
    </section>
  );
}

// ---- scanned documents ------------------------------------------------------------------------

/**
 * A prescription PDF shown as pages, because phones and the Android app cannot display a PDF inline. Our scanner's
 * PDFs hold one JPEG per page, which are read straight out of the file; any other PDF gets an Open button.
 */
export function DocPages({ url, name }: { url: string; name: string }) {
  useLang();
  const [pages, setPages] = useState<string[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let urls: string[] = [];
    let live = true;
    fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => {
        urls = pdfJpegPages(new Uint8Array(buf)).map((b) => URL.createObjectURL(b));
        if (live) setPages(urls);
      })
      .catch(() => live && setPages([]));
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
    // The signed link changes every refetch; the file behind it does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url.split('?')[0]]);

  if (pages === null) return <div className="doc-pages"><span className="doc-page skel" /></div>;
  if (!pages.length) {
    return (
      <a className="bubble-file" href={url} target="_blank" rel="noreferrer" style={{ background: 'var(--surface)' }}>
        <Icon name="doc" size={18} />
        <span className="grow">{name}</span>
        <span className="muted small">{say('Open PDF')}</span>
      </a>
    );
  }
  return (
    <>
      <div className="doc-pages">
        {pages.map((p, i) => (
          <button key={p} type="button" className="doc-page" onClick={() => setOpen(true)} aria-label={say`Open page ${i + 1} of ${name}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
            <img src={p} alt="" />
          </button>
        ))}
      </div>
      {open ? (
        <div className="doc-viewer" role="dialog" aria-modal="true" aria-label={name}>
          <div className="doc-viewer-bar">
            <strong>{say`${name}, ${pages.length} page${pages.length === 1 ? '' : 's'}`}</strong>
            <a className="btn small" href={url} target="_blank" rel="noreferrer" download>{say('Download PDF')}</a>
            <button type="button" className="btn small" onClick={() => setOpen(false)}>{say('Close')}</button>
          </div>
          <div className="doc-viewer-scroll">
            {pages.map((p, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- local object URL
              <img key={p} src={p} alt={say`Page ${i + 1}`} />
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

// ---- QR ---------------------------------------------------------------------------------------

/** The code that opens this visit's chat, and its call, on the patient's own phone. */
export function PhoneCode({ api, consultationId }: { api: ApiClient; consultationId: string }) {
  useLang();
  const path = `/chat/${consultationId}/phone`;
  const { data, error } = useQuery<{ url: string; qrSvg: string }>(path, () => api.get(path), { staleMs: 3_600_000 });
  if (error) return null;
  return (
    <div className="phone-code">
      <span className="qr-code" role="img" aria-label={say('QR code that opens this chat on a phone')}>
        {data ? <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: data.qrSvg }} /> : <span className="skel" style={{ width: '100%', height: '100%' }} />}
      </span>
      <span>
        <strong>{say('Open this chat on your phone')}</strong>
        <span>{say('Point your phone camera at the code. Send pictures and messages to the doctor from there. No app, no sign-in.')}</span>
      </span>
    </div>
  );
}

/** The code a patient scans to carry their prescription and follow-ups away on their own phone. */
export function QrCard({ api, path, title = say('Take your prescription with you'), heading, text }: { api: ApiClient; path: string; title?: string; /** More than plain text, e.g. in two languages. */ heading?: React.ReactNode; text?: React.ReactNode }) {
  useLang();
  const { data, error } = useQuery<{ url: string; qrSvg: string }>(path, () => api.get(path), { staleMs: 3_600_000 });
  if (error) return null;
  return (
    <section className="qr-card">
      <div className="qr-code" role="img" aria-label={say('QR code')}>
        {data ? <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: data.qrSvg }} /> : <span className="skel" style={{ width: '100%', height: '100%' }} />}
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <h2>{heading ?? title}</h2>
        <p>{text ?? say('Scan with your phone camera to open this prescription, the scanned pages and your follow-up call. No app or sign-in needed.')}</p>
        {data ? (
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn small" onClick={() => void navigator.clipboard?.writeText(data.url).then(() => toast('Link copied'), () => toast('Could not copy', 'bad'))}>{say('Copy link')}</button>
            {typeof navigator !== 'undefined' && 'share' in navigator ? (
              <button type="button" className="btn small ghost" onClick={() => void navigator.share({ title, url: data.url }).catch(() => undefined)}>{say('Share')}</button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
