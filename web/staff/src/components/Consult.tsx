'use client';

import { careArea, DURATION_LABEL, SEVERITY_LABEL, type Triage } from '@albarakah/domain';
import { ChatPanel, confirmAction, fmtDay, fmtRelative, fmtTime, fmtWhen, haptic, initials, invalidate, promptText, QrCard, Segmented, Sheet, SkeletonList, statusLabel, statusTone, toast, plural } from '@albarakah/ui';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { api, useGet } from '@/lib/api';
import { message, telLink } from '@/lib/app';
import {
  type Booking, canClose, canRing, CHANNEL, type DoctorMe, FREQ, freqLabel, loadTemplates, outsideCall, type PastVisit, type PatientHistory, patientOf, printRx, type RxPhoto, type RxTemplate, rxText,
  rxWarnings, saveTemplates, visitLabel,
} from '@/lib/doctor';
import { clearDraft, EMPTY_ITEM, savedLabel, useVisitDraft } from '@/lib/draft';
import type { Rx, RxItem } from '@/lib/types';
import { BookingCalls } from './Calls';
import { ScanSheet } from './Scanner';
import { useVisitDock } from './VisitDock';

const INSTR = ['After meal', 'Before meal', 'With water', 'At bedtime', 'Empty stomach'];
const DAYS = [3, 5, 7, 14, 30];

/** One booking: patient card, guided steps, join, prior visits and the e-prescription composer. */
export function BookingSheet({ booking, onClose }: { booking: Booking | null; onClose: () => void }) {
  return (
    <Sheet open={!!booking} onClose={onClose} title={booking ? `${patientOf(booking)}, ${booking.code}` : 'Booking'}>
      {booking ? <BookingBody b={booking} onDone={onClose} /> : null}
    </Sheet>
  );
}

function BookingBody({ b, onDone }: { b: Booking; onDone: () => void }) {
  const { data: me } = useGet<DoctorMe>('/doctor/me', { staleMs: 300_000 });
  const { data: hist } = useGet<PatientHistory>(b.organization ? null : `/doctor/patients/${b.customerId}`, { staleMs: 60_000 });
  const [tab, setTab] = useState<'visit' | 'history' | 'chat'>(() => (typeof location !== 'undefined' && new URLSearchParams(location.search).get('chat') ? 'chat' : 'visit'));
  const { data: ctx } = useGet<CareContext>(`/doctor/bookings/${b.id}/context`, { staleMs: 30_000 });
  const dock = useVisitDock();
  const docked = dock.openId === b.id;
  const now = Date.now();
  const outside = outsideCall(b);
  const live = b.status === 'CONFIRMED' && new Date(b.startsAt).getTime() - 10 * 60_000 <= now && new Date(b.endsAt).getTime() >= now;
  // A kiosk account is shared by many students, so its history belongs to nobody in particular.
  const past = b.organization ? [] : hist?.visits.filter((v) => v.id !== b.id) ?? [];
  const lastRx = past.find((v) => v.prescription?.items.length)?.prescription ?? null;
  const visitNo = hist ? hist.visits.filter((v) => v.status === 'COMPLETED' && v.id !== b.id).length + 1 : 0;
  const writable = b.status === 'CONFIRMED' && canClose(b, now);
  const kiosk = !!b.organization;
  const visits = kiosk ? ctx?.history.length ?? 0 : past.length;

  /** The visit panel carries the call, so the booking sheet steps out of the way. */
  function ring() {
    dock.call(b.id);
    onDone();
  }
  // Handwritten-prescription photos can be added during the call and for two days after closing it.
  const photosOpen = b.status === 'CONFIRMED' ? writable : b.status === 'COMPLETED' && now - new Date(b.endsAt).getTime() < 48 * 3_600_000;
  const { data: photos } = useGet<RxPhoto[]>(`/doctor/bookings/${b.id}/rx-photos`, { staleMs: 60_000 });
  const [busy, setBusy] = useState(false);

  /** Hands an instant call back to the board, e.g. the patient needs a different kind of doctor. */
  async function release() {
    const reason = await promptText({
      title: 'Hand this patient back?',
      message: 'They go back to the waiting list and another live doctor can pick them up. Nothing is charged to you.',
      placeholder: 'Why? e.g. needs a skin specialist (optional)',
      confirm: 'Hand back',
      destructive: true,
    });
    if (reason === null) return;
    setBusy(true);
    try {
      await api.post(`/doctor/bookings/${b.id}/release`, reason.trim() ? { reason: reason.trim() } : {});
      toast('Handed back to the waiting list');
      invalidate('/doctor');
      onDone();
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="patient-card">
        <PatientFace name={patientOf(b)} url={ctx?.photoUrl} />
        <span className="grow" style={{ minWidth: 0 }}>
          <strong className="ellipsis" style={{ display: 'block' }}>{patientOf(b)}</strong>
          <span className="muted small mono">{kiosk ? `${b.organization!.name}${b.memberId ? `, ID ${b.memberId}` : ''}` : b.patientPhone}</span>
          <span className="pt-tags">
            {kiosk ? <span className="chip"><Icon name="building" size={14} />Kiosk</span> : null}
            {b.areaLabel ? <span className="chip">{b.areaLabel}</span> : null}
            {kiosk ? (ctx ? <span className={`chip${ctx.previousVisits ? '' : ' live'}`}>{visitLabel(ctx.previousVisits + 1)}</span> : null)
              : hist ? <span className={`chip${visitNo === 1 ? ' live' : ''}`}>{visitLabel(visitNo)}</span> : null}
            {lastRx?.diagnosis ? <span className="chip">Last: {lastRx.diagnosis}</span> : null}
          </span>
        </span>
        <a className="btn small" href={telLink(b.patientPhone)} aria-label="Phone number, for a mobile call">SIM</a>
      </div>

      <div className="consult-when">
        <span>
          <strong>{fmtWhen(b.startsAt)} – {fmtTime(b.endsAt)}</strong>
          <span className="muted small" style={{ display: 'block' }}>{CHANNEL[b.channel]}, {fmtRelative(b.startsAt, now)}</span>
        </span>
        <span className={`chip ${live ? 'live' : statusTone(b.status)}`}>{live ? 'Live' : statusLabel(b.status)}</span>
      </div>
      {b.reason ? <div className="notice"><span className="muted small" style={{ display: 'block' }}>Patient says</span>“{b.reason}”</div> : null}
      <PatientContext id={b.id} />

      {b.status === 'CONFIRMED' ? (
        <ol className="guide" aria-label="Steps">
          <li className="now">
            <b>1</b>
            <span className="grow">
              <strong>Call the patient</strong>
              <span className="muted small">{kiosk ? `Rings the kiosk at ${b.organization!.name}` : 'Rings their phone in the app, with notes and prescription beside it'}</span>
            </span>
            {outside ? <a className="btn small ghost" href={outside.href} target="_blank" rel="noreferrer" onClick={() => dock.open(b.id)}>{outside.label}</a> : null}
            {canRing(b) ? <button type="button" className={`btn small${live ? ' care' : ''}`} onClick={ring}><Icon name="phone" size={16} /> Call</button> : null}
          </li>
          <li>
            <b>2</b>
            <span className="grow">
              <strong>Write the prescription</strong>
              <span className="muted small">{writable ? 'Type it below, or photograph your handwritten one' : `Opens at ${fmtTime(new Date(new Date(b.startsAt).getTime() - 15 * 60_000))}`}</span>
            </span>
          </li>
          <li>
            <b>3</b>
            <span className="grow">
              <strong>Complete the visit</strong>
              <span className="muted small">The patient gets the ℞ in their app instantly, and the session is added to your earnings</span>
            </span>
          </li>
        </ol>
      ) : null}

      {b.status !== 'NO_SHOW' ? (
        <button type="button" className="btn" disabled={docked} onClick={() => dock.open(b.id)}>
          <Icon name="list" size={18} /> {docked ? 'The visit panel is open' : 'Open the visit panel'}
        </button>
      ) : null}
      <BookingCalls b={b} />
      {b.kind === 'INSTANT' && b.status === 'CONFIRMED' && !b.prescription ? (
        <button type="button" className="btn small ghost" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => void release()}>
          <Icon name="undo" size={17} /> Hand back to the waiting list
        </button>
      ) : null}

      <Segmented
        label="Section"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'visit', label: 'This visit' },
          { value: 'chat', label: 'Messages' },
          { value: 'history', label: `Past visits${visits ? ` (${visits})` : ''}` },
        ]}
      />
      {tab === 'chat' ? (
        <div style={{ height: 'min(520px, 60dvh)' }}><ChatPanel api={api} consultationId={b.id} /></div>
      ) : tab === 'history' && kiosk ? (
        <PastVisits rows={ctx?.history ?? []} />
      ) : tab === 'history' ? (
        <History customerId={b.customerId} exclude={b.id} me={me} />
      ) : (
        <>
          {photosOpen || photos?.length ? <RxPhotos id={b.id} photos={photos ?? []} editable={photosOpen} readable={writable} /> : null}
          {b.status === 'CONFIRMED' ? (
            !writable ? <p className="muted">You can write the prescription from 15 minutes before the start time.</p>
            : docked ? <p className="notice">You are writing this prescription in the visit panel. Finish and send it from there.</p>
            : <Composer b={b} me={me} lastRx={lastRx} photos={photos?.length ?? 0} onDone={onDone} />
          ) : (
            <Outcome b={b} me={me} photos={photos?.length ?? 0} />
          )}
          {b.status === 'COMPLETED' ? (
            <QrCard
              api={api}
              path={`/doctor/bookings/${b.id}/share`}
              title={kiosk ? 'QR for the student' : 'Share this prescription'}
              text={kiosk ? 'The desk shows this too. The student scans it to keep the prescription, scanned pages and any follow-up call on their own phone.' : 'Opens the prescription, scanned pages and any follow-up call on any phone, without signing in.'}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function Outcome({ b, me, photos = 0 }: { b: Pick<Booking, 'notes' | 'prescription' | 'status' | 'startsAt' | 'patientName'> & { customer?: { name: string } }; me?: DoctorMe; photos?: number }) {
  if (b.status === 'NO_SHOW') return <p className="muted">The patient did not join.{b.notes ? ` Note: ${b.notes}` : ''}</p>;
  return (
    <div className="stack">
      {b.prescription ? <RxView rx={b.prescription} patient={b.customer ? patientOf({ patientName: b.patientName, customer: b.customer }) : ''} me={me} when={b.startsAt} /> : photos ? null : <p className="muted">No prescription was written.</p>}
      {b.notes ? <p className="small"><span className="muted">Private notes: </span>{b.notes}</p> : null}
    </div>
  );
}

export function RxView({ rx, patient, me, when }: { rx: Rx; patient: string; me?: DoctorMe; when?: string }) {
  return (
    <div className="rx-paper">
      <div className="row between">
        <strong className="rx-mark">℞</strong>
        <span className="row" style={{ gap: 4 }}>
          <button className="btn small ghost" onClick={() => void navigator.clipboard?.writeText(rxText(rx, patient, me)).then(() => toast('Prescription copied'), () => toast('Could not copy', 'bad'))}>Copy</button>
          <button className="btn small ghost" onClick={() => printRx(rx, patient, me, when) || toast('Allow pop-ups to print', 'bad')}>Print / PDF</button>
        </span>
      </div>
      {rx.diagnosis ? <p style={{ margin: 0 }}><span className="muted small">Diagnosis</span><br /><strong>{rx.diagnosis}</strong></p> : null}
      <ol className="rx-list">
        {rx.items.map((i, n) => (
          <li key={n}>
            <strong>{i.medicine}</strong> {i.dose}
            <span className="muted small" style={{ display: 'block' }}>
              {[i.frequency && `${i.frequency}${freqLabel(i.frequency) ? ` (${freqLabel(i.frequency)})` : ''}`, i.days ? plural(i.days, 'day') : '', i.instructions].filter(Boolean).join(', ')}
            </span>
          </li>
        ))}
      </ol>
      {rx.advice ? <p className="small" style={{ margin: 0 }}><span className="muted">Advice: </span>{rx.advice}</p> : null}
      {rx.followUpDays ? <p className="small" style={{ margin: 0 }}><span className="muted">Follow up in </span>{plural(rx.followUpDays, 'day')}</p> : null}
    </div>
  );
}

export function History({ customerId, exclude, me }: { customerId: string; exclude: string; me?: DoctorMe }) {
  const { data, pending, error } = useGet<PatientHistory>(`/doctor/patients/${customerId}`, { staleMs: 60_000 });
  const [open, setOpen] = useState<string | null>(null);
  if (pending) return <SkeletonList rows={3} />;
  if (error || !data) return <p className="error">{message(error)}</p>;
  const visits = data.visits.filter((v) => v.id !== exclude);
  return (
    <div className="stack">
      <p className="muted small">
        {data.patient.name}, {data.patient.phone}
        {data.patient.since ? `, with us since ${fmtDay(data.patient.since)}` : ''}
      </p>
      {visits.length ? (
        <ol className="visit-rail">
          {visits.map((v) => (
            <li key={v.id}>
              <button type="button" className="visit-head" onClick={() => setOpen(open === v.id ? null : v.id)} aria-expanded={open === v.id}>
                <span className="cell-main">
                  <strong>{fmtDay(v.startsAt)}</strong>
                  <span className="cell-sub">{v.prescription?.diagnosis || v.reason || CHANNEL[v.channel]}{v.prescription?.items.length ? `, ${plural(v.prescription.items.length, 'medicine')}` : ''}</span>
                </span>
                <span className={`chip ${statusTone(v.status)}`}>{statusLabel(v.status)}</span>
              </button>
              {open === v.id ? <div style={{ marginTop: 10 }}><Outcome b={{ ...v, customer: data.patient }} me={me} /></div> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">First visit with you.</p>
      )}
    </div>
  );
}

interface Med { id: string; name: string; genericName?: string | null; strength?: string | null; form?: string | null }

/** Medicine name field that suggests matches from the pharmacy catalogue, so the patient can order exactly what was written. */
function MedicineInput({ value, index, onPick, onChange }: { value: string; index: number; onPick: (m: Med) => void; onChange: (v: string) => void }) {
  const [hits, setHits] = useState<Med[]>([]);
  const [open, setOpen] = useState(false);
  const typed = useRef(false);
  useEffect(() => {
    const q = value.trim();
    if (!typed.current || q.length < 2) {
      setHits([]);
      return;
    }
    const ac = new AbortController();
    const t = setTimeout(() => {
      void api
        .get<{ items: Med[] }>(`/medicines?q=${encodeURIComponent(q)}`)
        .then((r) => !ac.signal.aborted && setHits(r.items.slice(0, 6)))
        .catch(() => undefined);
    }, 220);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [value]);

  return (
    <div className="med-input span">
      <input
        className="input"
        placeholder={`Medicine ${index + 1} — type to search the pharmacy`}
        maxLength={160}
        value={value}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          typed.current = true;
          setOpen(true);
          onChange(e.target.value);
        }}
      />
      {open && hits.length ? (
        <ul className="med-hits" role="listbox">
          {hits.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  typed.current = false;
                  setHits([]);
                  setOpen(false);
                  onPick(m);
                }}
              >
                <strong>{m.name}</strong>
                <span className="muted small">{[m.genericName, m.strength, m.form].filter(Boolean).join(', ')}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Composer({ b, me, lastRx, photos, onDone, showNotes = true }: { b: Booking; me?: DoctorMe; lastRx: Rx | null; photos: number; onDone: () => void; showNotes?: boolean }) {
  // Shared with the floating note taker and saved to the server as the doctor types, so nothing is lost.
  const draft = useVisitDraft(b.id);
  const { rx, notes, setRx, setNotes } = draft;
  const saved = savedLabel(draft);
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<RxTemplate[]>([]);
  useEffect(() => setTemplates(loadTemplates()), []);

  const filled = rx.items.filter((i) => i.medicine.trim());
  const blank = !filled.length && !rx.diagnosis.trim() && !rx.advice.trim();
  // Same query as the patient panel above, so it comes from cache.
  const { data: ctx } = useGet<CareContext>(`/doctor/bookings/${b.id}/context`, { staleMs: 30_000 });
  const warnings = rxWarnings(rx.items, ctx?.health.allergies ?? '');
  const setItem = (n: number, patch: Partial<RxItem>) => setRx((r) => ({ ...r, items: r.items.map((it, i) => (i === n ? { ...it, ...patch } : it)) }));
  const removeItem = (n: number) => setRx((r) => ({ ...r, items: r.items.length > 1 ? r.items.filter((_, i) => i !== n) : [{ ...EMPTY_ITEM }] }));
  const move = (n: number, by: number) =>
    setRx((r) => {
      const items = [...r.items];
      const [it] = items.splice(n, 1);
      items.splice(Math.max(0, Math.min(items.length, n + by)), 0, it!);
      return { ...r, items };
    });

  async function apply(src: Rx, what: string) {
    if (!blank && !(await confirmAction({ title: `Replace with ${what}?`, message: 'What you have written so far will be replaced.', confirm: 'Replace' }))) return;
    setRx({ ...src, items: src.items.length ? src.items.map((i) => ({ ...i })) : [{ ...EMPTY_ITEM }] });
    haptic('light');
  }

  async function saveTemplate() {
    if (!filled.length) return toast('Add at least one medicine first', 'bad');
    const name = await promptText({ title: 'Save as template', message: 'Reuse this prescription for similar cases.', placeholder: 'e.g. Viral fever, adult', initial: rx.diagnosis, confirm: 'Save', required: true });
    if (!name?.trim()) return;
    const next = [{ name: name.trim(), rx: { ...rx, items: filled } }, ...templates.filter((t) => t.name !== name.trim())];
    setTemplates(next);
    saveTemplates(next);
    toast('Template saved');
  }

  async function close(status: 'COMPLETED' | 'NO_SHOW') {
    if (status === 'NO_SHOW' && !(await confirmAction({ title: 'Mark as no-show?', message: 'Use this when the patient never joined the call.', confirm: 'No-show', destructive: true }))) return;
    // A photographed handwritten ℞ counts as the prescription; only a visit with neither needs a second look.
    if (status === 'COMPLETED' && warnings.some((w) => w.level === 'bad')) {
      const ok = await confirmAction({ title: 'Allergy warning', message: `${warnings.filter((w) => w.level === 'bad').map((w) => w.text).join(' ')} Send anyway?`, confirm: 'Send anyway', destructive: true });
      if (!ok) return;
    }
    if (status === 'COMPLETED' && blank && !photos) {
      const ok = await confirmAction({ title: 'Complete without a prescription?', message: 'The patient will not receive any written advice.', confirm: 'Complete' });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await api.patch(`/doctor/bookings/${b.id}`, {
        status,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(status === 'COMPLETED' && !blank ? { prescription: { ...rx, items: filled } } : {}),
      });
      clearDraft(b.id);
      haptic('success');
      toast(status === 'COMPLETED' ? 'Visit completed — prescription sent' : 'Marked as no-show');
      invalidate('/doctor');
      onDone();
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {lastRx || templates.length ? (
        <div className="hscroll chips-row" aria-label="Start from">
          {lastRx ? (
            <button type="button" className="chip live" onClick={() => void apply(lastRx, 'the last prescription')}>Repeat last ℞</button>
          ) : null}
          {templates.map((t) => (
            <button key={t.name} type="button" className="chip" onClick={() => void apply(t.rx, `“${t.name}”`)}>{t.name}</button>
          ))}
        </div>
      ) : null}

      <label className="field">
        <span>Diagnosis</span>
        <input className="input" value={rx.diagnosis} maxLength={300} placeholder="e.g. Acute gastritis" onChange={(e) => setRx({ ...rx, diagnosis: e.target.value })} />
      </label>

      <div className="day-head">
        <strong>Medicines</strong>
        <span className="muted small">{filled.length} of 20</span>
      </div>
      <p className="muted small" style={{ margin: 0 }}>Our pharmacy sells over-the-counter medicines only. Prescription-only medicines print on the ℞ for the patient to buy at a licensed pharmacy.</p>
      {rx.items.map((it, n) => (
        <div key={n} className="rx-item">
          <div className="rx-item-head span">
            <span className="rx-n">{n + 1}</span>
            <span className="grow" />
            {it.medicineId ? <span className="chip ok small" title="The patient can order this exact medicine in one tap">In pharmacy</span> : null}
            {n > 0 ? <button type="button" className="icon-btn" aria-label="Move up" onClick={() => move(n, -1)}><Icon name="up" size={18} /></button> : null}
            {n < rx.items.length - 1 ? <button type="button" className="icon-btn" aria-label="Move down" onClick={() => move(n, 1)}><Icon name="down" size={18} /></button> : null}
            <button type="button" className="icon-btn" aria-label="Remove medicine" onClick={() => removeItem(n)}><Icon name="trash" size={18} /></button>
          </div>
          <MedicineInput
            value={it.medicine}
            index={n}
            onChange={(v) => setItem(n, { medicine: v, medicineId: undefined })}
            onPick={(m) => setItem(n, { medicine: m.name, medicineId: m.id, dose: it.dose || (m.strength ?? '') })}
          />
          <input className="input" placeholder="Dose (20 mg)" maxLength={60} value={it.dose} onChange={(e) => setItem(n, { dose: e.target.value })} />
          <input className="input" inputMode="numeric" placeholder="Days" aria-label="Days" value={it.days || ''} onChange={(e) => setItem(n, { days: Math.min(365, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
          <div className="span hscroll chips-row" aria-label="How often">
            {FREQ.map((f) => (
              <button key={f.code} type="button" className={`chip freq${it.frequency === f.code ? ' live' : ''}`} onClick={() => setItem(n, { frequency: f.code })}>
                <b>{f.code}</b>
                <small>{f.label}</small>
              </button>
            ))}
          </div>
          <div className="span hscroll chips-row" aria-label="For how long">
            {DAYS.map((d) => (
              <button key={d} type="button" className={`chip${it.days === d ? ' live' : ''}`} onClick={() => setItem(n, { days: d })}>{plural(d, 'day')}</button>
            ))}
          </div>
          <div className="span hscroll chips-row" aria-label="Instructions">
            {INSTR.map((f) => (
              <button key={f} type="button" className={`chip${it.instructions === f ? ' live' : ''}`} onClick={() => setItem(n, { instructions: it.instructions === f ? '' : f })}>{f}</button>
            ))}
          </div>
        </div>
      ))}
      {rx.items.length < 20 ? (
        <button type="button" className="btn ghost" onClick={() => setRx((r) => ({ ...r, items: [...r.items, { ...EMPTY_ITEM }] }))}>
          <Icon name="plus" size={18} /> Add medicine
        </button>
      ) : null}

      <label className="field">
        <span>Advice</span>
        <textarea className="input" rows={3} maxLength={1000} placeholder="Diet, rest, warning signs…" value={rx.advice} onChange={(e) => setRx({ ...rx, advice: e.target.value })} />
      </label>
      <div className="field">
        <span>Follow up</span>
        <Segmented
          label="Follow up"
          value={String(rx.followUpDays)}
          onChange={(v) => setRx({ ...rx, followUpDays: Number(v) })}
          options={[{ value: '0', label: 'None' }, { value: '3', label: '3 d' }, { value: '7', label: '1 wk' }, { value: '14', label: '2 wk' }, { value: '30', label: '1 mo' }]}
        />
      </div>
      {showNotes ? (
        <label className="field">
          <span>Private notes <span className="muted small">(only you see these)</span></span>
          <textarea className="input" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
      ) : null}

      <details className="rx-preview">
        <summary className="muted small">Preview what the patient receives</summary>
        <RxView rx={{ ...rx, items: filled }} patient={patientOf(b)} me={me} when={b.startsAt} />
      </details>
      <div className="row between">
        <span className={`saved-at${saved.ok ? ' ok' : ''}`}>{saved.text}</span>
        <button type="button" className="btn small ghost" onClick={() => void saveTemplate()}>Save as template</button>
      </div>

      {warnings.length ? (
        <ul className="rx-checks" aria-label="Prescription checks">
          {warnings.map((w) => <li key={w.text} className={w.level}>{w.level === 'bad' ? <Icon name="warn" size={16} /> : null}{w.text}</li>)}
        </ul>
      ) : filled.length ? (
        <p className="rx-checks-ok small"><Icon name="check" size={16} /> No allergy matches, duplicates or missing doses found</p>
      ) : null}

      <div className="actions sticky-actions">
        <button className="btn danger" disabled={busy} onClick={() => void close('NO_SHOW')}>No-show</button>
        <button className="btn primary" disabled={busy} onClick={() => void close('COMPLETED')}>
          {busy ? 'Saving…' : blank ? (photos ? 'Send ℞ photo & complete' : 'Complete visit') : `Send ℞ & complete${filled.length ? ` (${filled.length})` : ''}`}
        </button>
      </div>
    </div>
  );
}

/** Phone photos are often 5–10 MB; a 2000 px JPEG keeps handwriting sharp and uploads quickly on mobile data. */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size < 1_500_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

const RX_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/**
 * Photos of a prescription written on the doctor's own paper. They reach the patient's app with the visit,
 * or straight away if added after closing it (allowed for two days). While the prescription is still being written
 * (`readable`), a scan is also read into it for the doctor to check.
 */
export function RxPhotos({ id, photos, editable, readable = false }: { id: string; photos: RxPhoto[]; editable: boolean; readable?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const path = `/doctor/bookings/${id}/rx-photos`;

  async function add(files: FileList | null) {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    setBusy(true);
    try {
      for (const file of list) {
        if (!RX_TYPES.includes(file.type)) throw new Error('Use a photo (JPEG, PNG or WebP) or a PDF');
        const body = await shrink(file);
        const contentType = body.type || file.type;
        if (body.size > 10 * 1024 * 1024) throw new Error('Each page must be under 10 MB');
        const { key, url } = await api.post<{ key: string; url: string }>(`${path}/upload-url`, { contentType });
        const put = await fetch(url, { method: 'PUT', headers: { 'content-type': contentType }, body });
        if (!put.ok) throw new Error('The upload failed. Please try again.');
        await api.post(path, { key, contentType });
      }
      haptic('success');
      toast(list.length === 1 ? 'Prescription page added' : `${list.length} pages added`);
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
      invalidate(path);
    }
  }

  async function remove(p: RxPhoto) {
    if (!(await confirmAction({ title: 'Remove this page?', message: 'The patient will no longer see it.', confirm: 'Remove', destructive: true }))) return;
    try {
      await api.del(`${path}/${p.id}`);
      invalidate(path);
    } catch (err) {
      toast(message(err), 'bad');
    }
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row between">
        <span className="small"><strong>Handwritten ℞</strong> <span className="muted">{photos.length ? `${photos.length} page${photos.length === 1 ? '' : 's'}` : 'optional'}</span></span>
        {editable && photos.length < 6 ? (
          <span className="row" style={{ gap: 6 }}>
            <button type="button" className="btn small primary" disabled={busy} onClick={() => setScanning(true)}>{readable ? 'Photograph & read' : 'Scan to PDF'}</button>
            <label className={`btn small${busy ? ' disabled' : ''}`}>
              {busy ? 'Uploading…' : 'Upload'}
              <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden disabled={busy} onChange={(e) => void add(e.target.files)} />
            </label>
          </span>
        ) : null}
      </div>
      <ScanSheet open={scanning} bookingId={id} read={readable} onClose={() => setScanning(false)} />
      {photos.length ? (
        <div className="rx-photos">
          {photos.map((p) => (
            <span key={p.id} className="rx-photo">
              <a href={p.url} target="_blank" rel="noreferrer" aria-label={`Open ${p.name}`}>
                {p.contentType === 'application/pdf' ? <span className="rx-photo-pdf">PDF</span> : <img src={p.url} alt={p.name} loading="lazy" />}
              </a>
              {editable ? <button type="button" className="rx-photo-x" aria-label={`Remove ${p.name}`} onClick={() => void remove(p)}><Icon name="close" size={14} /></button> : null}
            </span>
          ))}
        </div>
      ) : editable ? (
        <p className="muted small" style={{ margin: 0 }}>Wrote it on your own pad? {readable ? 'Photograph it: it is saved as a PDF and typed out here for you to check.' : 'Take a clear photo of each page and add it here.'}</p>
      ) : null}
    </div>
  );
}

export interface CareContext {
  health: { dateOfBirth: string | null; sex: string; weightKg: number | null; bloodGroup: string; allergies: string; conditions: string; medications: string; updatedAt: string | null };
  files: { id: string; name: string; kind?: string; contentType: string; url: string }[];
  previousVisits: number;
  history: PastVisit[];
  /** The photo taken at the centre when this visit was asked for. */
  photoUrl: string | null;
  firstSeenAt: string | null;
  triage: Triage | null;
  areaLabel: string | null;
  kiosk: { organization: { name: string; code: string } | null; patientName: string | null; memberId: string | null } | null;
}

const ageOf = (dob: string) => {
  const d = new Date(dob);
  const n = new Date();
  return n.getFullYear() - d.getFullYear() - (n < new Date(n.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0);
};

/** What the patient told the system before the call: who it is for, the problem, how long and how bad. */
function TriageCard({ t, area, name }: { t: Triage; area: string | null; name?: string | null }) {
  return (
    <div className="group">
      <div className="row between"><span className="muted small">Asked for</span><span className="small">{area ?? careArea(t.area).label}</span></div>
      <div className="row between"><span className="muted small">Patient</span><span className="small">{name || (t.forWhom === 'SELF' ? 'Self' : 'Someone else')}, {t.age} y, {t.sex.toLowerCase()}</span></div>
      {t.symptoms.length ? <div className="row between" style={{ gap: 12 }}><span className="muted small">Symptoms</span><span className="small" style={{ textAlign: 'right' }}>{t.symptoms.join(', ')}</span></div> : null}
      <div className="row between"><span className="muted small">For</span><span className="small">{DURATION_LABEL[t.duration]}, {SEVERITY_LABEL[t.severity]}</span></div>
    </div>
  );
}

function PatientFace({ name, url }: { name: string; url?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
  return url ? <img className="pt-avatar" src={url} alt={name} /> : <span className="pt-avatar" aria-hidden="true">{initials(name)}</span>;
}

/** What earlier doctors found and prescribed, newest first. */
function PastVisits({ rows }: { rows: PastVisit[] }) {
  if (!rows.length) return <p className="muted small" style={{ margin: 0 }}>This is their first visit.</p>;
  return (
    <ul className="past-visits">
      {rows.map((v) => (
        <li key={v.id}>
          <strong>{v.diagnosis || v.reason || 'Visit'}</strong>
          <span className="muted small">{fmtDay(v.startsAt)}{v.doctor ? `, ${v.doctor}` : ''}, {v.code}</span>
          {v.medicines.length ? <span className="small">{v.medicines.join(', ')}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** The patient's own health profile and shared reports: what the doctor should read before prescribing. */
export function PatientContext({ id }: { id: string }) {
  const { data } = useGet<CareContext>(`/doctor/bookings/${id}/context`, { staleMs: 30_000 });
  if (!data) return null;
  const h = data.health;
  const t = data.triage;
  // Prescription photos are the doctor's own output and are shown with the prescription, not here.
  const files = data.files.filter((f) => f.kind !== 'RX');
  const facts = [
    h.dateOfBirth ? `${ageOf(h.dateOfBirth)} yrs` : '',
    h.sex ? h.sex[0] + h.sex.slice(1).toLowerCase() : '',
    h.weightKg ? `${h.weightKg} kg` : '',
    h.bloodGroup,
  ].filter(Boolean);
  const profile = !!(facts.length || h.allergies || h.conditions || h.medications || files.length);
  return (
    <div className="stack" style={{ gap: 8 }}>
      {t?.redFlags.length ? (
        <div className="error small" role="alert"><strong>Warning signs reported:</strong> {t.redFlags.join(', ')}. Consider sending the patient to emergency care.</div>
      ) : null}
      {data.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
        <a href={data.photoUrl} target="_blank" rel="noreferrer"><img className="visit-face" src={data.photoUrl} alt="The patient, photographed before this visit" /></a>
      ) : null}
      {data.kiosk ? (
        <p className="muted small" style={{ margin: 0 }}>
          Seen at {data.kiosk.organization?.name ?? 'a partner kiosk'}{data.kiosk.memberId ? `, student ID ${data.kiosk.memberId}` : ''}{data.firstSeenAt ? `, first seen ${fmtDay(data.firstSeenAt)}` : ''}. The centre is billed; nothing to collect.
        </p>
      ) : null}
      {t ? <TriageCard t={t} area={data.areaLabel} name={data.kiosk?.patientName} /> : null}
      {h.allergies ? <div className="error small" role="note"><strong>Allergies:</strong> {h.allergies}</div> : null}
      {profile ? (
        <div className="group">
          {facts.length ? <div className="row between"><span className="muted small">Profile</span><span className="small">{facts.join(', ')}</span></div> : null}
          {h.conditions ? <div className="row between" style={{ gap: 12 }}><span className="muted small">Conditions</span><span className="small" style={{ textAlign: 'right' }}>{h.conditions}</span></div> : null}
          {h.medications ? <div className="row between" style={{ gap: 12 }}><span className="muted small">Takes</span><span className="small" style={{ textAlign: 'right' }}>{h.medications}</span></div> : null}
          {files.map((f) => (
            <a key={f.id} className="row between" href={f.url} target="_blank" rel="noreferrer">
              <span className="small ellipsis"><Icon name={f.contentType === 'application/pdf' ? 'doc' : 'image'} size={16} /> {f.name}</span>
              <span className="muted small">Open</span>
            </a>
          ))}
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>{data.kiosk ? 'The centre has no allergies or conditions on file.' : 'The patient has not filled in a health profile.'} Ask about allergies and current medicines.</p>
      )}
      {data.history.length ? (
        <>
          <p className="group-label" style={{ margin: '6px 2px 0' }}>Past visits <b>{data.previousVisits}</b></p>
          <PastVisits rows={data.history.slice(0, 5)} />
        </>
      ) : null}
    </div>
  );
}
