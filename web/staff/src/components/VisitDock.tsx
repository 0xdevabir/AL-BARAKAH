'use client';

import { DURATION_LABEL, SEVERITY_LABEL } from '@albarakah/domain';
import { CallPanel, ChatPanel, confirmAction, fmtTime, Icon, move, useCall } from '@albarakah/ui';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { api, useGet } from '@/lib/api';
import { type Booking, canClose, canRing, type DoctorMe, outsideCall, patientOf, type RxPhoto } from '@/lib/doctor';
import { savedLabel, useVisitDraft } from '@/lib/draft';
import { ageOf, type CareContext, Composer, PatientContext, RxPhotos } from './Consult';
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

/**
 * Keeps one visit open across every screen of the doctor portal, and across reloads. It has to sit outside the screens:
 * anything inside them is rebuilt on every page change, which would hang up the call.
 */
export function VisitDockProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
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
      {enabled && openId ? <VisitDock key={openId} id={openId} dial={dial.id === openId ? dial.n : 0} grown={grown} raised={raised} onClose={close} /> : null}
    </DockContext.Provider>
  );
}

const TABS = [['rx', 'Rx'], ['notes', 'Notes'], ['files', 'Patient'], ['chat', 'Chat']] as const;
type Tab = (typeof TABS)[number][0];
type DocPiP = { requestWindow: (o: { width: number; height: number }) => Promise<Window> };

/**
 * The visit itself, as a full page: the call on one side; prescription, notes, patient and chat on the other. Made small
 * it becomes a tile in the corner and the call goes on. Pops out to an always-on-top window in Chrome and Edge.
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
  // After a reload (`raised` is 0) it comes back at the size it was.
  const [min, setMin] = useState(() => {
    try {
      return !raised && sessionStorage.getItem(`${STORE}:min`) === '1';
    } catch {
      return false;
    }
  });
  // Asking for a visit that is already here, but minimised, brings it back up.
  useEffect(() => {
    if (raised) setMin(false);
  }, [raised]);
  useEffect(() => {
    try {
      sessionStorage.setItem(`${STORE}:min`, min ? '1' : '0');
    } catch {
      /* storage blocked */
    }
  }, [min]);
  const shrink = (next: boolean) => move('dock', () => flushSync(() => setMin(next)));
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
    if (talking && !(await confirmAction({ title: 'End the call?', message: 'Closing the visit hangs up. Minimise it to keep talking.', confirm: 'End call', destructive: true }))) return;
    onClose();
  }

  // The page stands alone: what is behind it neither scrolls nor takes the keyboard.
  const page = !min && !pip;
  useEffect(() => {
    if (!page) return;
    const portal = document.querySelector<HTMLElement>('.portal');
    const before = document.activeElement;
    document.documentElement.classList.add('visit-open');
    if (portal) portal.inert = true;
    panel.current?.focus({ preventScroll: true });
    return () => {
      document.documentElement.classList.remove('visit-open');
      if (portal) portal.inert = false;
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [page]);

  // Going to another screen makes the call small, never ends it.
  const pathname = usePathname();
  const cameFrom = useRef(pathname);
  useEffect(() => {
    if (cameFrom.current === pathname) return;
    cameFrom.current = pathname;
    setMin(true);
  }, [pathname]);

  // With the keyboard up on a phone, the page fits the space left above it and the picture makes room for the writing.
  useEffect(() => {
    const el = panel.current;
    const view = window.visualViewport;
    if (!page || !el || !view || !matchMedia('(pointer: coarse)').matches) return;
    let { width, height: full } = view;
    const fit = () => {
      if (view.scale > 1.01) return;
      if (view.width !== width) [width, full] = [view.width, 0];
      full = Math.max(full, view.height);
      const keys = full - view.height > 140;
      el.style.setProperty('--page-h', `${view.height}px`);
      el.style.setProperty('--page-y', `${view.offsetTop}px`);
      if (keys === 'keys' in el.dataset) return;
      if (keys) el.dataset.keys = '';
      else delete el.dataset.keys;
      if (keys) requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: 'nearest' }));
    };
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
      el.style.removeProperty('--page-h');
      el.style.removeProperty('--page-y');
      delete el.dataset.keys;
    };
  }, [page]);

  const canPop = typeof window !== 'undefined' && 'documentPictureInPicture' in window;
  async function popOut() {
    try {
      const w = await (window as unknown as { documentPictureInPicture: DocPiP }).documentPictureInPicture.requestWindow({ width: 440, height: 760 });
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

  const rxPhotos = photosOpen || photos?.length ? <RxPhotos id={id} photos={photos ?? []} editable={photosOpen} readable={writable} /> : null;
  const name = b ? patientOf(b) : error ? 'Visit' : 'Loading…';
  const body = (
    <div
      ref={panel}
      className={`vdock ${min ? 'min' : 'spread'}${sent ? ' done' : ''}${grown ? '' : ' drop'}`}
      role="dialog"
      aria-modal={page || undefined}
      aria-label="Visit panel"
      tabIndex={-1}
    >
      <header className="vdock-bar" onClick={(e) => min && !(e.target as HTMLElement).closest('button') && shrink(false)}>
        {page ? <button type="button" className="vdock-btn" data-back aria-label="Minimise" title="Make this small and use the rest of the portal" onClick={() => shrink(true)}><Icon name="down" size={20} /></button> : null}
        <span className="grow vdock-who">
          <strong>{name}</strong>
          <small>{b ? `${b.code}, ${b.status === 'CONFIRMED' ? `${fmtTime(b.startsAt)}–${fmtTime(b.endsAt)}` : b.status === 'COMPLETED' ? 'Completed' : 'Closed'}` : 'Notes and prescription'}</small>
        </span>
        {canPop && page && !sent ? <button type="button" className="vdock-btn vdock-pop" title="Keep on top of other windows" aria-label="Pop out" onClick={() => void popOut()}><Icon name="open" size={18} /></button> : null}
        {min ? <button type="button" className="vdock-btn" aria-label="Expand" onClick={() => shrink(false)}><Icon name="up" size={18} /></button> : null}
        <button type="button" className="vdock-btn" aria-label="Close the visit panel" onClick={() => (pip ? pip.close() : void shut())}><Icon name="close" size={18} /></button>
      </header>
      {sent || (min && call.phase === 'idle') ? null : (
        <div className="vdock-side">
          {ringable ? (
            <CallPanel
              call={call}
              consultationId={id}
              peerName={b ? patientOf(b) : ''}
              peerPhoto={ctx?.photoUrl}
              canCall
              size="bar"
              idleText={b?.organization ? `Rings ${b.organization.name}` : 'Rings their phone'}
            />
          ) : b ? (
            <p className="vdock-nocall">{b.status === 'CONFIRMED' ? 'You can call once you have accepted this visit.' : 'This visit is closed.'}</p>
          ) : null}
          {outside && !min ? (
            <div className="vdock-call">
              <span className="grow">{outside.label}{b?.nextCall ? `, ${fmtTime(b.nextCall.startsAt)}` : ''}</span>
              <a className="btn small" href={outside.href} target="_blank" rel="noreferrer">Open</a>
            </div>
          ) : null}
          {b && ctx && !min ? <Glance b={b} ctx={ctx} /> : null}
        </div>
      )}
      {min ? null : sent ? (
        <div className="vdock-work"><div className="vdock-body"><VisitSent sent={sent} onClose={onClose} /></div></div>
      ) : (
        <div className="vdock-work">
          <div className="vdock-tabs" role="tablist" aria-label="Visit" style={{ '--at': at } as React.CSSProperties}>
            {TABS.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {label}
                {k === 'chat' && chatUnread ? <span className="badge">{chatUnread}</span> : null}
              </button>
            ))}
          </div>
          {tab === 'chat' ? (
            <div key="chat" className="vdock-body flush"><ChatPanel api={api} consultationId={id} compact /></div>
          ) : (
            <div key={tab} className={`vdock-body${tab === 'notes' ? ' fill' : ''}`}>
              {!b ? (
                error ? <p className="error">{error.message}</p> : <span className="skel" style={{ height: 200 }} />
              ) : tab === 'notes' ? (
                <NotesPad id={id} startsAt={b.startsAt} />
              ) : tab === 'rx' ? (
                <div className="stack">
                  {writable ? (
                    <Composer
                      b={b}
                      me={me}
                      lastRx={null}
                      photos={photos?.length ?? 0}
                      showNotes={false}
                      handwritten={rxPhotos}
                      onDone={(s) => {
                        if (talking) call.hangup();
                        if (s) return setSent(s);
                        pip?.close();
                        onClose();
                      }}
                    />
                  ) : (
                    <>
                      {rxPhotos}
                      <p className="muted">{b.status === 'CONFIRMED' ? 'The prescription opens 15 minutes before the start time.' : 'This visit is closed. Its prescription is on the booking.'}</p>
                    </>
                  )}
                </div>
              ) : (
                <PatientContext id={id} />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return pip ? createPortal(body, pip.document.body) : body;
}

/** What the doctor needs in sight the whole time they talk and prescribe. On a phone only the warnings stay up. */
function Glance({ b, ctx }: { b: Booking; ctx: CareContext }) {
  const { health: h, triage: t } = ctx;
  const age = t?.age ?? (h.dateOfBirth ? ageOf(h.dateOfBirth) : null);
  const about = [age !== null ? `${age} years` : '', (t?.sex ?? h.sex ?? '').toLowerCase(), h.weightKg ? `${h.weightKg} kg` : ''].filter(Boolean).join(', ');
  const problem = t?.symptoms.join(', ') || b.reason;
  return (
    <dl className="glance">
      {t?.redFlags.length ? <div className="alert"><dt>Warning signs</dt><dd>{t.redFlags.join(', ')}</dd></div> : null}
      <div className={h.allergies ? 'alert' : undefined}><dt>Allergies</dt><dd>{h.allergies || 'None on file. Ask the patient.'}</dd></div>
      {problem ? <div><dt>Here for</dt><dd>{problem}{t ? `. ${DURATION_LABEL[t.duration]}, ${SEVERITY_LABEL[t.severity].toLowerCase()}` : ''}</dd></div> : null}
      {about ? <div><dt>Patient</dt><dd>{about[0]!.toUpperCase() + about.slice(1)}</dd></div> : null}
      {h.conditions ? <div><dt>Conditions</dt><dd>{h.conditions}</dd></div> : null}
      {h.medications ? <div><dt>Takes</dt><dd>{h.medications}</dd></div> : null}
    </dl>
  );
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
    <div className="notes">
      <div className="notes-tools" role="group" aria-label="Add to the notes">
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
