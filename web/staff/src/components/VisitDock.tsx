'use client';

import { CallPanel, ChatPanel, confirmAction, fmtTime, Icon, move, useCall } from '@albarakah/ui';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { api, useGet } from '@/lib/api';
import { type Booking, canClose, canRing, type DoctorMe, outsideCall, patientOf, type RxPhoto } from '@/lib/doctor';
import { savedLabel, useVisitDraft } from '@/lib/draft';
import { type CareContext, Composer, PatientContext, RxPhotos } from './Consult';
import { type Sent, VisitSent } from './VisitSent';

interface DockApi {
  openId: string | null;
  /** `from` is the card that was tapped: the panel grows out of it. `also` changes the page in the same movement. */
  open: (bookingId: string, from?: Element | null, also?: () => void) => void;
  /** Opens the visit and rings the patient. */
  call: (bookingId: string, from?: Element | null, also?: () => void) => void;
  close: () => void;
}

const DockContext = createContext<DockApi>({ openId: null, open: () => undefined, call: () => undefined, close: () => undefined });
export const useVisitDock = () => useContext(DockContext);

const STORE = 'visit-dock';

/** Keeps one visit's note taker open across every screen of the doctor portal, and across reloads. */
export function VisitDockProvider({ children }: { children: React.ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [dial, setDial] = useState<{ id: string; n: number }>({ id: '', n: 0 });
  useEffect(() => {
    try {
      setOpenId(sessionStorage.getItem(STORE));
    } catch {
      /* storage blocked */
    }
  }, []);
  const [grown, setGrown] = useState(false);
  const [raised, setRaised] = useState(0);
  const show = useCallback((id: string, from: Element | null | undefined, change: () => void) => {
    const update = () => {
      change();
      setOpenId(id);
      setGrown(!!from);
      setRaised((n) => n + 1);
    };
    if (from instanceof HTMLElement && from.isConnected) {
      from.dataset.from = '';
      move('dock', () => {
        delete from.dataset.from;
        flushSync(update);
      });
    } else update();
    try {
      sessionStorage.setItem(STORE, id);
    } catch {
      /* storage blocked */
    }
  }, []);
  const open = useCallback<DockApi['open']>((id, from, also) => show(id, from, () => also?.()), [show]);
  const call = useCallback<DockApi['call']>((id, from, also) => show(id, from, () => {
    also?.();
    setDial((d) => ({ id, n: d.n + 1 }));
  }), [show]);
  const close = useCallback(() => {
    setOpenId(null);
    try {
      sessionStorage.removeItem(STORE);
    } catch {
      /* storage blocked */
    }
  }, []);
  return (
    <DockContext.Provider value={{ openId, open, call, close }}>
      {children}
      {openId ? <VisitDock key={openId} id={openId} dial={dial.id === openId ? dial.n : 0} grown={grown} raised={raised} onClose={close} /> : null}
    </DockContext.Provider>
  );
}

const TABS = [['rx', 'Rx'], ['notes', 'Notes'], ['files', 'Patient'], ['chat', 'Chat']] as const;
type Tab = (typeof TABS)[number][0];
type DocPiP = { requestWindow: (o: { width: number; height: number }) => Promise<Window> };

/**
 * The movable panel itself: the call, notes, prescription, patient and chat for one visit. It owns the call, so the
 * doctor keeps talking while they move around the portal. Pops out to an always-on-top window in Chrome and Edge.
 */
function VisitDock({ id, dial, grown, raised, onClose }: { id: string; dial: number; grown: boolean; raised: number; onClose: () => void }) {
  const { data: b, error } = useGet<Booking>(`/doctor/bookings/${id}`, { staleMs: 15_000, pollMs: 60_000 });
  const { data: me } = useGet<DoctorMe>('/doctor/me', { staleMs: 300_000 });
  const { data: photos } = useGet<RxPhoto[]>(`/doctor/bookings/${id}/rx-photos`, { staleMs: 60_000 });
  const { data: unread } = useGet<{ byConsultation: Record<string, number> }>('/chat/unread', { staleMs: 20_000, pollMs: 60_000 });
  const { data: ctx } = useGet<CareContext>(`/doctor/bookings/${id}/context`, { staleMs: 30_000 });
  const ringable = !!b && canRing(b);
  const [sent, setSent] = useState<Sent | null>(null);
  const call = useCall(api, ringable && !sent ? id : null);
  const [tab, setTab] = useState<Tab>('rx');
  const [min, setMin] = useState(false);
  // Asking for a visit that is already here, but minimised, brings it back up.
  useEffect(() => setMin(false), [raised]);
  const shrink = (next: boolean) => move('dock', () => flushSync(() => setMin(next)));
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [pip, setPip] = useState<Window | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  // "Call the patient" was tapped somewhere in the portal: ring as soon as the visit has loaded.
  const dialled = useRef(0);
  const { start } = call;
  useEffect(() => {
    if (!dial || !ringable || dialled.current === dial) return;
    dialled.current = dial;
    setMin(false);
    void start(true);
  }, [dial, ringable, start]);

  const talking = call.phase === 'outgoing' || call.phase === 'connecting' || call.phase === 'live';
  const at = TABS.findIndex(([k]) => k === tab);
  async function shut() {
    if (talking && !(await confirmAction({ title: 'End the call?', message: 'Closing this panel hangs up. Minimise it to keep talking.', confirm: 'End call', destructive: true }))) return;
    onClose();
  }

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
    if ((e.target as HTMLElement).closest('button, a') || pip || min) return;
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
  const outside = b?.status === 'CONFIRMED' ? outsideCall(b) : null;
  const photosOpen = writable || (b?.status === 'COMPLETED' && Date.now() - new Date(b.endsAt).getTime() < 48 * 3_600_000);

  const body = (
    <div
      ref={panel}
      className={`vdock${min ? ' min' : ''}${grown ? '' : ' drop'}`}
      style={pip ? { position: 'static', width: '100%', height: '100dvh', borderRadius: 0, boxShadow: 'none', animation: 'none' } : pos ? { left: pos.x, top: pos.y } : { right: 20, bottom: 20 }}
      role="dialog"
      aria-label="Visit panel"
    >
      <div className="vdock-bar" onPointerDown={drag} onClick={(e) => min && !pip && !(e.target as HTMLElement).closest('button') && shrink(false)}>
        <span className="rec" aria-hidden="true" />
        <span className="grow" style={{ minWidth: 0 }}>
          <strong>{b ? patientOf(b) : error ? 'Visit' : 'Loading…'}</strong>
          <small>{b ? `${b.code}, ${b.status === 'CONFIRMED' ? `${fmtTime(b.startsAt)}–${fmtTime(b.endsAt)}` : b.status === 'COMPLETED' ? 'Completed' : 'Closed'}` : 'Notes and prescription'}</small>
        </span>
        {canPop && !pip ? <button type="button" className="vdock-btn" title="Keep on top of other windows" aria-label="Pop out" onClick={() => void popOut()}><Icon name="open" size={16} /></button> : null}
        {!pip ? <button type="button" className="vdock-btn" aria-label={min ? 'Expand' : 'Minimise'} onClick={() => shrink(!min)}><Icon name={min ? 'up' : 'minus'} size={16} /></button> : null}
        <button type="button" className="vdock-btn" aria-label="Close the visit panel" onClick={() => (pip ? pip.close() : void shut())}><Icon name="close" size={16} /></button>
      </div>
      {ringable && !sent && (!min || call.phase !== 'idle') ? (
        <CallPanel
          call={call}
          consultationId={id}
          peerName={b ? patientOf(b) : ''}
          peerPhoto={ctx?.photoUrl}
          canCall
          size="bar"
          idleText={b?.organization ? `Rings ${b.organization.name}` : 'Rings their phone'}
        />
      ) : null}
      {min ? null : sent ? (
        <div className="vdock-body"><VisitSent sent={sent} onClose={onClose} /></div>
      ) : (
        <>
          <div className="vdock-tabs" role="tablist" style={{ '--at': at } as React.CSSProperties}>
            {TABS.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {label}
                {k === 'chat' && chatUnread ? <span className="badge">{chatUnread}</span> : null}
              </button>
            ))}
          </div>
          {outside ? (
            <div className="vdock-call">
              <span className="grow">{outside.label}{b?.nextCall ? `, ${fmtTime(b.nextCall.startsAt)}` : ''}</span>
              <a className="btn small" href={outside.href} target="_blank" rel="noreferrer">Open</a>
            </div>
          ) : null}
          {tab === 'chat' ? (
            <div key="chat" className="vdock-body flush"><ChatPanel api={api} consultationId={id} compact /></div>
          ) : (
            <div key={tab} className="vdock-body">
              {!b ? (
                error ? <p className="error">{error.message}</p> : <span className="skel" style={{ height: 200 }} />
              ) : tab === 'notes' ? (
                <NotesPad id={id} startsAt={b.startsAt} />
              ) : tab === 'rx' ? (
                <div className="stack">
                  {photosOpen || photos?.length ? <RxPhotos id={id} photos={photos ?? []} editable={photosOpen} readable={writable} /> : null}
                  {writable ? (
                    <Composer
                      b={b}
                      me={me}
                      lastRx={null}
                      photos={photos?.length ?? 0}
                      showNotes={false}
                      onDone={(s) => {
                        if (talking) call.hangup();
                        if (s) return setSent(s);
                        pip?.close();
                        onClose();
                      }}
                    />
                  ) : (
                    <p className="muted">{b.status === 'CONFIRMED' ? 'The prescription opens 15 minutes before the start time.' : 'This visit is closed. Its prescription is on the booking.'}</p>
                  )}
                </div>
              ) : (
                <PatientContext id={id} />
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
    insert(`${draft.notes && !draft.notes.endsWith('\n') ? '\n' : ''}[${fmtTime(new Date())}, ${mins} min] `);
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="notes-tools">
        <button type="button" onClick={stamp}><Icon name="clock" size={15} /> Time</button>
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
