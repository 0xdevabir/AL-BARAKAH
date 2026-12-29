'use client';

import { Bi, bnNum, ChannelIcon, DoctorPhoto, fmtTime, haptic, Link, Skeleton, T, useRouter } from '@albarakah/ui';
import { formatTk } from '@albarakah/domain';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api, useApi, useGet } from '@/lib/api';
import { byDay, CHANNEL, type Channel, dayName, type Doctor, partsOf, type Slot } from '@/lib/doctors';
import { keepNote, noteFor } from '@/lib/opened';

const REASONS = ['Fever', 'Cold & cough', 'Stomach', 'Skin', 'Child health', 'Follow-up', 'Report review'];

export function DoctorAvatar({ d, size = 52 }: { d: Pick<Doctor, 'id' | 'name' | 'photoUrl'>; size?: number }) {
  return <DoctorPhoto d={d} size={size} />;
}

/**
 * Booking in two calm steps: pick a time (day strip, then grouped times) and how to talk,
 * then review everything with the price before paying. `at` is a start time already tapped; `resume` comes back from
 * signing in, so it goes straight to the review.
 */
export function BookDoctor({ doctor, fee, at, via, resume }: { doctor: Doctor; fee: number; at?: string; via?: string; resume?: boolean }) {
  const router = useRouter();
  const { user } = useApi();
  const { data: slots, pending, error: slotErr } = useGet<Slot[]>(`/doctors/${doctor.id}/slots`, { staleMs: 30_000 });
  const { data: health } = useGet<{ updatedAt: string | null; allergies: string }>(user ? '/me/health' : null, { staleMs: 300_000 });
  const days = useMemo(() => byDay(slots ?? []), [slots]);
  const [dayKey, setDayKey] = useState('');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [channel, setChannel] = useState<Channel>(doctor.channels.find((c) => c === via) ?? doctor.channels[0] ?? 'GOOGLE_MEET');
  const [reason, setReason] = useState('');
  const [step, setStepNow] = useState<'time' | 'review'>('time');
  const [turn, setTurn] = useState<'on' | 'back'>();
  const box = useRef<HTMLDivElement>(null);
  const setStep = (to: 'time' | 'review') => {
    const sheet = box.current?.closest<HTMLElement>('.sheet');
    const from = sheet?.offsetHeight;
    flushSync(() => { setTurn(to === 'review' ? 'on' : 'back'); setStepNow(to); });
    sheet?.querySelector('.sheet-body')?.scrollTo(0, 0);
    // The two steps differ in length: the sheet grows or shrinks to the next one instead of jumping.
    if (sheet && from && !matchMedia('(prefers-reduced-motion: reduce)').matches) sheet.animate([{ height: `${from}px` }, { height: `${sheet.offsetHeight}px` }], { duration: 460, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (resume) setReason(noteFor(doctor.id));
  }, [resume, doctor.id]);

  // Opens on the day of the time that was tapped, or the first free day.
  useEffect(() => {
    if (dayKey || !days[0]) return;
    const wanted = at ? slots?.find((s) => s.start === at) : undefined;
    setDayKey((wanted && days.find((d) => d.slots.includes(wanted))?.key) ?? days[0].key);
    if (wanted) {
      setSlot(wanted);
      if (resume) setStepNow('review');
    } else if (at) setError('That time has just been taken. Please pick another.');
  }, [days, dayKey, slots, at, resume]);
  const day = days.find((d) => d.key === dayKey) ?? days[0];

  function pick(s: Slot) {
    haptic('light');
    setSlot(s);
  }

  async function book() {
    if (!slot) return;
    if (!api.ready) await api.restore();
    if (!api.user) {
      keepNote(doctor.id, reason);
      const back = `/doctors/${doctor.id}?${new URLSearchParams({ book: '1', at: slot.start, via: channel })}`;
      router.push(`/login?next=${encodeURIComponent(back)}`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const c = await api.post<{ id: string }>('/consultations', {
        doctorId: doctor.id,
        startsAt: slot.start,
        channel,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      haptic('success');
      const { redirectUrl } = await api.post<{ redirectUrl: string }>('/payments/start', { purpose: 'CONSULTATION', refId: c.id });
      location.href = redirectUrl;
    } catch (err) {
      setError((err as Error).message);
      // The slot may have just been taken: send them back to choose another.
      setSlot(null);
      setStep('time');
    } finally {
      setBusy(false);
    }
  }

  const head = (
    <div className="book-doc">
      <DoctorAvatar d={doctor} size={46} />
      <span className="grow" style={{ minWidth: 0 }}>
        <strong className="ellipsis" style={{ display: 'block' }}>{doctor.name}</strong>
        <span className="muted small">{doctor.specialty}</span>
      </span>
      <span className="price">{formatTk(fee)}</span>
    </div>
  );

  const steps = (
    <ol className="book-steps" aria-label="Steps">
      <li className={step === 'time' ? 'on' : 'done'}>{step === 'time' ? <T>Time</T> : <button type="button" onClick={() => setStep('time')}><T>Time</T></button>}</li>
      <li className={step === 'review' ? 'on' : undefined}><T>Check and pay</T></li>
    </ol>
  );

  if (step === 'review' && slot) {
    return (
      <div className="stack book" ref={box} data-turn={turn}>
        {steps}
        {head}
        <div className="book-summary">
          <div><span className="muted small"><T>When</T></span><strong>{dayName(slot.start)}, {fmtTime(slot.start)} – {fmtTime(slot.end)}</strong></div>
          <div><span className="muted small"><T>How</T></span><strong><ChannelIcon c={channel} size={18} /> <T>{CHANNEL[channel].label}</T></strong></div>
          {reason.trim() ? <div><span className="muted small"><T>About</T></span><strong>{reason.trim()}</strong></div> : null}
          <div className="book-total"><span><T>Consultation fee</T></span><strong className="price">{formatTk(fee)}</strong></div>
        </div>
        <ol className="book-next">
          <li><b>1</b><span><T>Pay with bKash to confirm. The slot is held for you meanwhile.</T></span></li>
          <li><b>2</b><span>{channel === 'GOOGLE_MEET' ? <T>A Join button appears 10 minutes before the call.</T> : <Bi bn={`ঠিক সময়ে ডাক্তার ${user?.phone ?? 'আপনার নম্বরে'} হোয়াটসঅ্যাপে কল দেবেন।`} en={`The doctor calls ${user?.phone ?? 'your number'} on WhatsApp at the time.`} />}</span></li>
          <li><b>3</b><span><T>Your prescription arrives in the app right after, and you can order the medicines in one tap.</T></span></li>
        </ol>
        {health && !health.updatedAt ? (
          <p className="notice small" style={{ margin: 0 }}>
            Tip: <Link href="/account/health">add your allergies and current medicines</Link> so the doctor can prescribe safely.
          </p>
        ) : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
        <button className="btn ghost block small" type="button" onClick={() => setStep('time')}><T>Change time</T></button>
        <div className="book-go">
          <button className="btn primary block" type="button" disabled={busy} onClick={() => void book()}>
            {busy ? <T>Booking…</T> : user ? <Bi bn={`বিকাশে ${formatTk(fee)} দিন`} en={`Pay ${formatTk(fee)} with bKash`} /> : <T>Sign in to book this time</T>}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="stack book" ref={box} data-turn={turn}>
      {steps}
      {head}

      <div className="field">
        <span><T>Choose a day</T></span>
        {pending ? <Skeleton h={68} r={16} /> : null}
        {slotErr ? <p className="error">{slotErr.message}</p> : null}
        {slots && !days.length ? <p className="notice"><T>No free times in the next week. Please check back later or pick another doctor.</T></p> : null}
        {days.length ? (
          <div className="day-strip" role="tablist" aria-label="Day">
            {days.map((d) => {
              const on = d.key === day?.key;
              const date = new Date(d.date);
              return (
                <button key={d.key} type="button" role="tab" aria-selected={on} className={`day-pill${on ? ' on' : ''}`} onClick={() => setDayKey(d.key)}>
                  <span className="dp-week">{dayName(d.date).startsWith('To') ? dayName(d.date) : date.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Asia/Dhaka' })}</span>
                  <strong>{date.toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Asia/Dhaka' })}</strong>
                  <span className="dp-count">{bnNum(d.slots.length)}টি ফাঁকা<span className="sr-only"> {d.slots.length} free</span></span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {day ? (
        <div className="field">
          <span><T>Choose a time</T></span>
          {partsOf(day.slots).map((p) => (
            <div key={p.name} className="time-part">
              <span className="muted small"><T line>{p.name}</T></span>
              <div className="time-grid" role="radiogroup" aria-label={p.name}>
                {p.slots.map((s) => (
                  <button key={s.start} type="button" role="radio" aria-checked={slot?.start === s.start} className={`time-chip${slot?.start === s.start ? ' on' : ''}`} onClick={() => pick(s)}>
                    {fmtTime(s.start)}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="field">
        <span><T>How would you like to talk?</T></span>
        <div className="channel-grid" role="radiogroup" aria-label="Call type">
          {doctor.channels.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={channel === c} className={`channel-card${channel === c ? ' on' : ''}`} onClick={() => setChannel(c)}>
              <span className="channel-icon" aria-hidden="true"><ChannelIcon c={c} size={24} /></span>
              <strong><T>{CHANNEL[c].label}</T></strong>
              <span className="muted small">{CHANNEL[c].hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span><T>What is it about?</T> <span className="muted small">(না দিলেও চলে, optional)</span></span>
        <div className="row wrap" style={{ gap: 6 }}>
          {REASONS.map((r) => (
            <button key={r} type="button" className={`chip${reason === r ? ' live' : ''}`} style={{ border: 0, cursor: 'pointer' }} onClick={() => setReason(reason === r ? '' : r)}><T line>{r}</T></button>
          ))}
        </div>
        <textarea className="input" value={reason} placeholder="Describe your symptoms, how long, any medicines you take" onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </div>

      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="book-go">
        <button className="btn primary block" type="button" disabled={!slot} onClick={() => setStep('review')}>
          {slot ? <Bi bn="এই সময়টা নিন" en={`Continue with ${dayName(slot.start).replace(/^To/, 'to')}, ${fmtTime(slot.start)}`} /> : <T>Pick a time to continue</T>}
        </button>
      </div>
    </div>
  );
}
