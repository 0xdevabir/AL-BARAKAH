'use client';

import { ChatPanel, fmtTime, haptic, invalidate } from '@albarakah/ui';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, useApi, useGet } from '@/lib/api';
import { type Booking, canClose, type DoctorMe, patientOf, type RxPhoto } from '@/lib/doctor';
import { savedLabel, useVisitDraft } from '@/lib/draft';
import { Composer, PatientContext, RxPhotos } from './Consult';

interface DockApi {
  openId: string | null;
  open: (bookingId: string) => void;
  close: () => void;
}

const DockContext = createContext<DockApi>({ openId: null, open: () => undefined, close: () => undefined });
export const useVisitDock = () => useContext(DockContext);

const STORE = 'visit-dock';

/** Keeps one visit's note taker open across every screen of the doctor portal, and across reloads. */
export function VisitDockProvider({ children }: { children: React.ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    try {
      setOpenId(sessionStorage.getItem(STORE));
    } catch {
      /* storage blocked */
    }
  }, []);
  const open = useCallback((id: string) => {
    setOpenId(id);
    try {
      sessionStorage.setItem(STORE, id);
    } catch {
      /* storage blocked */
    }
  }, []);
  const close = useCallback(() => {
    setOpenId(null);
    try {
      sessionStorage.removeItem(STORE);
    } catch {
      /* storage blocked */
    }
  }, []);
  return (
    <DockContext.Provider value={{ openId, open, close }}>
      {children}
      {openId ? <VisitDock key={openId} id={openId} onClose={close} /> : null}
    </DockContext.Provider>
  );
}

type Tab = 'notes' | 'rx' | 'files' | 'chat';
type DocPiP = { requestWindow: (o: { width: number; height: number }) => Promise<Window> };

/** The movable panel itself; pops out to an always-on-top window where the browser allows (Chrome, Edge). */
function VisitDock({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: b, error } = useGet<Booking>(`/doctor/bookings/${id}`, { staleMs: 15_000, pollMs: 60_000 });
  const { data: me } = useGet<DoctorMe>('/doctor/me', { staleMs: 300_000 });
  const { data: photos } = useGet<RxPhoto[]>(`/doctor/bookings/${id}/rx-photos`, { staleMs: 60_000 });
  const { data: unread } = useGet<{ byConsultation: Record<string, number> }>('/chat/unread', { staleMs: 20_000, pollMs: 60_000 });
  const { user } = useApi();
  const [tab, setTab] = useState<Tab>('notes');
  const [min, setMin] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [pip, setPip] = useState<Window | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Start bottom-right, or where the doctor last left it.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`${STORE}:pos`) ?? 'null') as { x: number; y: number } | null;
      if (saved) return setPos(clamp(saved));
    } catch {
      /* ignore */
    }
    setPos(clamp({ x: window.innerWidth - 460, y: window.innerHeight - 680 }));
  }, []);

  function clamp(p: { x: number; y: number }) {
    const w = panel.current?.offsetWidth ?? 440;
    const h = panel.current?.offsetHeight ?? 120;
    return { x: Math.max(8, Math.min(window.innerWidth - w - 8, p.x)), y: Math.max(8, Math.min(window.innerHeight - Math.min(h, 120) - 8, p.y)) };
  }

  function drag(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest('button, a') || pip) return;
    const from = { px: e.clientX, py: e.clientY, x: pos?.x ?? 0, y: pos?.y ?? 0 };
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let last = pos;
    const move = (ev: PointerEvent) => {
      last = clamp({ x: from.x + ev.clientX - from.px, y: from.y + ev.clientY - from.py });
      setPos(last);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      try {
        localStorage.setItem(`${STORE}:pos`, JSON.stringify(last));
      } catch {
        /* ignore */
      }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }

  const canPop = typeof window !== 'undefined' && 'documentPictureInPicture' in window;
  async function popOut() {
    try {
      const w = await (window as unknown as { documentPictureInPicture: DocPiP }).documentPictureInPicture.requestWindow({ width: 420, height: 680 });
      // The pop-out is a blank document: give it the portal's styles.
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          const style = w.document.createElement('style');
          style.textContent = Array.from(sheet.cssRules).map((r) => r.cssText).join('\n');
          w.document.head.appendChild(style);
        } catch {
          if (sheet.href) {
            const link = w.document.createElement('link');
            link.rel = 'stylesheet';
            link.href = sheet.href;
            w.document.head.appendChild(link);
          }
        }
      }
      w.document.body.style.margin = '0';
      w.document.title = 'Note taker';
      w.addEventListener('pagehide', () => setPip(null));
      setPip(w);
      setMin(false);
    } catch {
      /* refused or unsupported */
    }
  }
  useEffect(() => () => pip?.close(), [pip]);

  const writable = !!b && b.status === 'CONFIRMED' && canClose(b);
  const chatUnread = unread?.byConsultation[id] ?? 0;
  const call = b?.nextCall ?? null;
  const join = call?.joinUrl ?? b?.videoLink ?? me?.meetLink ?? null;

  const body = (
    <div
      ref={panel}
      className={`vdock${min ? ' min' : ''}`}
      style={pip ? { position: 'static', width: '100%', height: '100dvh', borderRadius: 0, boxShadow: 'none', animation: 'none' } : pos ? { left: pos.x, top: pos.y } : { right: 20, bottom: 20 }}
      role="dialog"
      aria-label="Floating note taker"
    >
      <div className="vdock-bar" onPointerDown={drag} onDoubleClick={() => !pip && setMin((m) => !m)}>
        <span className="rec" aria-hidden="true" />
        <span className="grow" style={{ minWidth: 0 }}>
          <strong>{b ? patientOf(b) : error ? 'Visit' : 'Loading…'}</strong>
          <small>{b ? `${b.code} · ${b.status === 'CONFIRMED' ? `${fmtTime(b.startsAt)}–${fmtTime(b.endsAt)}` : b.status === 'COMPLETED' ? 'Completed' : 'Closed'}` : 'Notes and prescription'}</small>
        </span>
        {canPop && !pip ? <button type="button" className="vdock-btn" title="Pop out over the Meet window" aria-label="Pop out" onClick={() => void popOut()}>⧉</button> : null}
        {!pip ? <button type="button" className="vdock-btn" aria-label={min ? 'Expand' : 'Minimise'} onClick={() => setMin((m) => !m)}>{min ? '▢' : '–'}</button> : null}
        <button type="button" className="vdock-btn" aria-label="Close the note taker" onClick={() => (pip ? pip.close() : onClose())}>×</button>
      </div>
      {min ? null : (
        <>
          <div className="vdock-tabs" role="tablist">
            {([['notes', 'Notes'], ['rx', '℞ Rx'], ['files', 'Patient'], ['chat', 'Chat']] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {label}
                {k === 'chat' && chatUnread ? <span className="badge">{chatUnread}</span> : null}
              </button>
            ))}
          </div>
          {join && b?.status === 'CONFIRMED' ? (
            <div className="vdock-call">
              <span className="grow">{call?.provider === 'GOOGLE_MEET' ? 'Google Meet' : 'Video call'}{call ? ` · ${fmtTime(call.startsAt)}` : ''}</span>
              <a className="btn small care" href={join} target="_blank" rel="noreferrer" onClick={() => haptic('light')}>Join call</a>
            </div>
          ) : null}
          {tab === 'chat' ? (
            <div className="vdock-body flush"><ChatPanel api={api} consultationId={id} me={user?.id} compact /></div>
          ) : (
            <div className="vdock-body">
              {!b ? (
                error ? <p className="error">{error.message}</p> : <span className="skel" style={{ height: 200 }} />
              ) : tab === 'notes' ? (
                <NotesPad id={id} startsAt={b.startsAt} />
              ) : tab === 'rx' ? (
                writable ? (
                  <Composer
                    b={b}
                    me={me}
                    lastRx={null}
                    photos={photos?.length ?? 0}
                    showNotes={false}
                    onDone={() => {
                      invalidate('/doctor');
                      pip?.close();
                      onClose();
                    }}
                  />
                ) : (
                  <p className="muted">{b.status === 'CONFIRMED' ? 'The prescription opens 15 minutes before the start time.' : 'This visit is closed. Its prescription is on the booking.'}</p>
                )
              ) : (
                <div className="stack">
                  <RxPhotos id={id} photos={photos ?? []} editable={writable || (b.status === 'COMPLETED' && Date.now() - new Date(b.endsAt).getTime() < 48 * 3_600_000)} />
                  <PatientContext id={id} />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

  return pip ? createPortal(body, pip.document.body) : body;
}

const SOAP = 'S: \nO: \nA: \nP: ';
const PHRASES = ['Fever', 'Cough', 'Headache', 'BP ', 'Pulse ', 'SpO₂ ', 'Advised rest', 'Review in 1 week'];

/** Free-form private notes while on the call, saved to the server every couple of seconds. */
function NotesPad({ id, startsAt }: { id: string; startsAt: string }) {
  const draft = useVisitDraft(id);
  const area = useRef<HTMLTextAreaElement>(null);
  const saved = savedLabel(draft);

  function insert(text: string) {
    const el = area.current;
    const v = draft.notes;
    const at = el ? el.selectionStart : v.length;
    const next = v.slice(0, at) + text + v.slice(el ? el.selectionEnd : at);
    draft.setNotes(next.slice(0, 5000));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + text.length, at + text.length);
    });
  }
  const stamp = () => {
    const mins = Math.max(0, Math.round((Date.now() - new Date(startsAt).getTime()) / 60_000));
    insert(`${draft.notes && !draft.notes.endsWith('\n') ? '\n' : ''}[${fmtTime(new Date())} · ${mins} min] `);
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="notes-tools">
        <button type="button" onClick={stamp}>⏱ Time</button>
        <button type="button" onClick={() => insert(draft.notes ? `\n${SOAP}` : SOAP)}>SOAP</button>
        {PHRASES.map((p) => <button key={p} type="button" onClick={() => insert(p.endsWith(' ') ? p : `${p}. `)}>{p.trim()}</button>)}
      </div>
      <textarea
        ref={area}
        className="notes-pad"
        rows={12}
        maxLength={5000}
        value={draft.notes}
        placeholder="Type while you talk. Only you can see these notes."
        onChange={(e) => draft.setNotes(e.target.value)}
      />
      <div className="row between">
        <span className={`saved-at${saved.ok ? ' ok' : ''}`}>{saved.text}</span>
        <span className="muted small">{draft.notes.length} / 5000</span>
      </div>
    </div>
  );
}
