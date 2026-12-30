'use client';

import { Bi, fmtPart, fmtTime, haptic, invalidate, Link, say, Sheet, T, toast, useLang } from '@albarakah/ui';
import { useMemo, useState } from 'react';
import { api, useGet } from '@/lib/api';
import { byDay, dayName, partsOf, type Slot } from '@/lib/doctors';
import { Glyph } from './Glyph';

interface Options { canCancel: boolean; canReschedule: boolean; reschedulesLeft: number; canRate: boolean; reason: string | null; paid: boolean }
interface CareFile { id: string; name: string; contentType: string; createdAt: string; url: string }
interface Props {
  id: string; doctorId: string | null; status: string; kind?: 'SCHEDULED' | 'INSTANT';
  rating?: number | null; review?: string | null; cancelledBy?: string | null; doctorName?: string;
}
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 10;

/** Everything a patient can do around a booking besides joining the call. */
export function BookingCare({ id, doctorId, status, kind, rating, review, cancelledBy, doctorName }: Props) {
  useLang();
  const open = ['HOLD', 'CONFIRMED', 'COMPLETED'].includes(status);
  const { data: opts } = useGet<Options>(open ? `/consultations/${id}/options` : null, { staleMs: 15_000 });
  const { data: files } = useGet<CareFile[]>(open ? `/consultations/${id}/files` : null, { staleMs: 60_000 });
  const [moving, setMoving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    invalidate(`/consultations/${id}`);
    invalidate('/consultations');
  };

  async function cancel(reason: string | null) {
    setBusy(true);
    try {
      const r = await api.post<{ refundDue: boolean }>(`/consultations/${id}/cancel`, reason ? { reason } : {});
      setLeaving(false);
      toast(r.refundDue ? 'Cancelled. Your refund is on its way.' : 'Booking cancelled');
      refresh();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!ACCEPT.split(',').includes(f.type)) return toast('Use a photo (JPEG, PNG, WebP) or a PDF', 'bad');
    if (f.size > MAX_BYTES) return toast('Files must be under 8 MB', 'bad');
    setBusy(true);
    try {
      const name = f.name.slice(0, 120) || say('Report');
      const { key, url } = await api.post<{ key: string; url: string }>(`/consultations/${id}/files/upload-url`, { contentType: f.type, name });
      const put = await fetch(url, { method: 'PUT', headers: { 'content-type': f.type }, body: f });
      if (!put.ok) throw new Error('The upload failed. Please try again.');
      await api.post(`/consultations/${id}/files`, { key, name, contentType: f.type });
      invalidate(`/consultations/${id}/files`);
      toast('Shared with your doctor');
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {status === 'COMPLETED' ? <Rate id={id} canRate={!!opts?.canRate} rating={rating} review={review} doctorName={doctorName} onDone={refresh} /> : null}

      {open && (status !== 'COMPLETED' || files?.length) ? (
        <section className="visit-card">
          <div>
            <h2 className="visit-h">{status === 'COMPLETED' ? <T>What you shared</T> : <T>Reports and photos</T>}</h2>
            <p className="muted small">{status === 'COMPLETED' ? <T>Only you and your doctor can see these.</T> : say`Old prescriptions, test results or a photo of the problem. Only your doctor can see them. Up to ${MAX_FILES}.`}</p>
          </div>
          <ul className="care-tiles">
            {files?.map((f) => (
              <li key={f.id}>
                <a href={f.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link, not optimisable */}
                  {f.contentType.startsWith('image/') ? <img src={f.url} alt="" loading="lazy" /> : <span className="care-pdf"><Glyph name="doc" size={30} /></span>}
                  <span>{f.name}</span>
                </a>
              </li>
            ))}
            {status !== 'COMPLETED' && (files?.length ?? 0) < MAX_FILES ? (
              <li>
                <label className={`care-add${busy ? ' busy' : ''}`}>
                  <input type="file" accept={ACCEPT} disabled={busy} onChange={(e) => void upload(e)} />
                  <Glyph name="plus" size={26} />
                  <span>{busy ? <T>Working…</T> : <T>Add a report or photo</T>}</span>
                </label>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}

      {opts && (opts.canCancel || opts.canReschedule || (!opts.canCancel && opts.reason && status === 'CONFIRMED')) ? (
        <div className="group">
          {opts.canReschedule ? (
            <button className="row between" type="button" onClick={() => setMoving(true)} disabled={busy}>
              <span><T>Change the time</T></span>
              <span className="muted small">{say`${opts.reschedulesLeft} change${opts.reschedulesLeft === 1 ? '' : 's'} left`}</span>
            </button>
          ) : null}
          {opts.canCancel ? (
            <button className="row between" type="button" onClick={() => setLeaving(true)} disabled={busy}>
              <span className="bad"><T>Cancel visit</T></span>
              <span className="muted small">{opts.paid ? <T>Full refund</T> : null}</span>
            </button>
          ) : opts.reason ? (
            <div className="row"><span className="muted small">{opts.reason}</span></div>
          ) : null}
        </div>
      ) : null}

      {status === 'CANCELLED' || status === 'REFUNDED' ? (
        <p className="notice" style={{ margin: 0 }}>
          {status === 'REFUNDED' ? <T>Cancelled and refunded.</T> : cancelledBy === 'PATIENT' ? <T>You cancelled this booking. Any payment is being refunded.</T> : <T>This booking was cancelled.</T>}
        </p>
      ) : null}


      {['COMPLETED', 'NO_SHOW', 'CANCELLED', 'REFUNDED'].includes(status) && kind !== 'INSTANT' && doctorId ? (
        <Link className="btn block" href={`/doctors/${doctorId}`}><T>Book this doctor again</T></Link>
      ) : null}

      <Sheet open={leaving} onClose={() => setLeaving(false)} title={say('Cancel this visit?')} heading={<T>Cancel this visit?</T>}>
        <CancelForm paid={!!opts?.paid} busy={busy} onKeep={() => setLeaving(false)} onCancel={(reason) => void cancel(reason)} />
      </Sheet>
      {moving && doctorId ? <Reschedule id={id} doctorId={doctorId} onClose={() => setMoving(false)} onDone={() => { setMoving(false); refresh(); }} /> : null}
    </>
  );
}

const WHY = ['I feel better', 'The time doesn’t suit me', 'I saw another doctor', 'Booked by mistake'];

/** One screen instead of two questions in a row: what happens to the money, why (if they like), and the two ways out. */
function CancelForm({ paid, busy, onKeep, onCancel }: { paid: boolean; busy: boolean; onKeep: () => void; onCancel: (reason: string | null) => void }) {
  useLang();
  const [why, setWhy] = useState<string | null>(null);
  return (
    <div className="stack">
      <p>{paid ? <T>Your bKash payment goes back to the same number, usually within 3 working days.</T> : <T>Your time is given to another patient.</T>}</p>
      <div className="why" role="group" aria-label={say('Why are you cancelling? You can skip this.')}>
        {WHY.map((w) => <button key={w} type="button" aria-pressed={why === w} onClick={() => { haptic(); setWhy(why === w ? null : w); }}>{say(w)}</button>)}
      </div>
      <button type="button" className="btn danger block" disabled={busy} onClick={() => onCancel(why)}>{busy ? <T>Cancelling…</T> : <T>Cancel visit</T>}</button>
      <button type="button" className="btn block" onClick={onKeep}><T>Keep it</T></button>
    </div>
  );
}

const Star = ({ on }: { on: boolean }) => <svg viewBox="0 0 24 24" className={on ? 'on' : undefined} aria-hidden="true"><path d="m12 3.2 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1-5.4-3-5.4 3 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>;
const SAY = ['', 'Poor', 'Not great', 'Fine', 'Good', 'Excellent'];

function Rate({ id, canRate, rating, review, doctorName, onDone }: { id: string; canRate: boolean; rating?: number | null; review?: string | null; doctorName?: string; onDone: () => void }) {
  useLang();
  const [stars, setStars] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (rating) {
    return (
      <div className="visit-card">
        <h2 className="visit-h"><T>Your rating</T></h2>
        <span className="rate" role="img" aria-label={say`${rating} of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} on={n <= rating} />)}</span>
        {review ? <span className="muted small">“{review}”</span> : null}
      </div>
    );
  }
  if (!canRate) return null;
  async function send() {
    setBusy(true);
    try {
      await api.post(`/consultations/${id}/rate`, { rating: stars, ...(text.trim() ? { review: text.trim() } : {}) });
      toast('Thank you for your feedback');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="visit-card">
      <div>
        <h2 className="visit-h"><Bi bn="ডাক্তার কেমন লাগল?" en={`How was ${doctorName ?? 'your visit'}?`} /></h2>
        <p className="muted small" aria-live="polite">{SAY[stars] || say('Your stars help other patients choose.')}</p>
      </div>
      <div className="rate" role="radiogroup" aria-label={say('Rating')}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={say`${n} star${n === 1 ? '' : 's'}`} onClick={() => { haptic(); setStars(n); }}><Star on={n <= stars} /></button>
        ))}
      </div>
      {stars ? (
        <>
          <textarea className="input" maxLength={500} rows={2} aria-label={say('Anything to add?')} placeholder={say('Anything to add? You can skip this')} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn primary block" type="button" disabled={busy} onClick={() => void send()}>{busy ? <T>Sending…</T> : <T>Send rating</T>}</button>
        </>
      ) : null}
    </div>
  );
}

function Reschedule({ id, doctorId, onClose, onDone }: { id: string; doctorId: string; onClose: () => void; onDone: () => void }) {
  useLang();
  const { data: slots, error } = useGet<Slot[]>(`/doctors/${doctorId}/slots`, { staleMs: 15_000 });
  const days = useMemo(() => byDay(slots ?? []), [slots]);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [busy, setBusy] = useState(false);
  const day = days.find((d) => d.key === dayKey) ?? days[0];

  async function save() {
    if (!slot) return;
    setBusy(true);
    try {
      await api.post(`/consultations/${id}/reschedule`, { startsAt: slot.start });
      toast(say`Moved to ${dayName(slot.start)}, ${fmtTime(slot.start)}`);
      invalidate(`/doctors/${doctorId}/slots`);
      onDone();
    } catch (e) {
      toast((e as Error).message, 'bad');
      invalidate(`/doctors/${doctorId}/slots`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title={say('Pick a new time')} heading={<T>Pick a new time</T>}>
      <div className="stack">
        {error ? <p className="error">{say(error.message)}</p> : null}
        {slots && !days.length ? <p className="notice"><T>No other free times this week.</T></p> : null}
        {days.length ? (
          <div className="day-strip" role="tablist" aria-label={say('Day')}>
            {days.map((d) => (
              <button key={d.key} type="button" role="tab" aria-selected={d.key === day?.key} className={`day-pill${d.key === day?.key ? ' on' : ''}`} onClick={() => { setDayKey(d.key); setSlot(null); }}>
                <span className="dp-week">{fmtPart(d.date, { weekday: 'short' })}</span>
                <strong>{fmtPart(d.date, { day: 'numeric' })}</strong>
                <span className="dp-count">{say`${d.slots.length} free`}</span>
              </button>
            ))}
          </div>
        ) : null}
        {day ? partsOf(day.slots).map((p) => (
          <div key={p.name} className="time-part">
            <span className="muted small"><T line>{p.name}</T></span>
            <div className="time-grid" role="radiogroup" aria-label={say(p.name)}>
              {p.slots.map((s) => (
                <button key={s.start} type="button" role="radio" aria-checked={slot?.start === s.start} className={`time-chip${slot?.start === s.start ? ' on' : ''}`} onClick={() => setSlot(s)}>
                  {fmtTime(s.start)}
                </button>
              ))}
            </div>
          </div>
        )) : null}
        <button className="btn primary block" type="button" disabled={!slot || busy} onClick={() => void save()}>
          {busy ? <T>Moving…</T> : slot ? <Bi bn="এই সময়ে নিন" en={`Move to ${dayName(slot.start)}, ${fmtTime(slot.start)}`} /> : <T>Choose a time</T>}
        </button>
      </div>
    </Sheet>
  );
}
