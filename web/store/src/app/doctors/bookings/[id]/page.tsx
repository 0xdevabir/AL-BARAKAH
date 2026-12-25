'use client';

import { formatTk, pieceNoun } from '@albarakah/domain';
import { CallCard, CallPanel, ChatPanel, DocPages, haptic, fmtDay, fmtTime, invalidate, type Meeting, QrCard, Skeleton, statusLabel, statusTone, toast, useCall } from '@albarakah/ui';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, useGet } from '@/lib/api';
import { useSignedIn } from '@/lib/auth';
import { calendarLink, CHANNEL, countdown, dayName } from '@/lib/doctors';
import { addRxToCart, announceRxAdded, type RxCartItem, rxLinePrice } from '@/lib/rxcart';
import { BookingCare } from '@/components/BookingCare';
import { Seeking } from '@/components/Seeking';

interface RxItem { medicine: string; dose: string; frequency: string; days: number; instructions: string }
interface Booking {
  id: string; code: string; startsAt: string; endsAt: string; status: string; channel: 'GOOGLE_MEET' | 'WHATSAPP' | 'IN_APP'; feePoisha: number;
  kind?: 'SCHEDULED' | 'INSTANT';
  /** Empty while an instant request waits on the live board for a doctor to pick it up. */
  doctorId: string | null;
  areaLabel?: string | null;
  patientName?: string | null;
  /** A handwritten prescription the doctor photographed and uploaded. */
  rxPhotos?: { id: string; name?: string; contentType: string; createdAt: string; url: string }[];
  /** Calls the doctor scheduled: the visit itself or follow-ups. */
  meetings?: Meeting[];
  nextCall?: Meeting | null;
  rating?: number | null; review?: string | null; cancelledBy?: string | null; rescheduledCount?: number;
  /** Either side can ring the other, from the moment the doctor takes the visit until it is closed. */
  callOpen: boolean;
  /** The picture taken before the questions. */
  photoUrl?: string | null;
  /** Only when the doctor booked this call on Google Meet instead. */
  videoLink?: string | null;
  /** Set while a paid instant consult waits for a doctor to pick it up. */
  waitingSince?: string | null;
  responseMinutes?: number;
  reason?: string | null;
  prescription: { diagnosis: string; items: RxItem[]; advice: string; followUpDays: number } | null;
  /** Until when the prescription is valid for the doctor's follow-up. */
  rxValidUntil: string | null;
  orders: { id: string; code: string; status: string; createdAt: string }[];
  doctor: { name: string; specialty: string; bmdcNo: string; qualifications: string; workplace: string; photoUrl?: string | null; whatsapp: string | null } | null;
}

const rxText = (b: Booking) => {
  const rx = b.prescription!;
  return [
    b.doctor ? `${b.doctor.name} · ${b.doctor.specialty} · BMDC ${b.doctor.bmdcNo}` : '',
    rx.diagnosis && `Diagnosis: ${rx.diagnosis}`,
    ...rx.items.map((i, n) => `${n + 1}. ${i.medicine} ${i.dose} — ${i.frequency}${i.days ? ` × ${i.days} days` : ''}${i.instructions ? ` (${i.instructions})` : ''}`),
    rx.advice && `Advice: ${rx.advice}`,
    rx.followUpDays ? `Follow up in ${rx.followUpDays} days` : '',
  ].filter(Boolean).join('\n');
};

export default function BookingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const user = useSignedIn(`/doctors/bookings/${id}`);
  const [fast, setFast] = useState(false);
  const { data: b, error } = useGet<Booking>(user ? `/consultations/${id}` : null, { pollMs: fast ? 5_000 : 30_000 });
  const instant = b?.kind === 'INSTANT';
  const seeking = !!b && instant && b.status === 'CONFIRMED' && !b.callOpen;
  // Poll quickly while an instant consult waits, so the doctor appears within seconds.
  useEffect(() => setFast(!!b && instant && b.status !== 'COMPLETED' && b.status !== 'CANCELLED'), [b, instant]);
  const [seekHidden, setSeekHidden] = useState(false);
  const wasSeeking = useRef(false);
  useEffect(() => {
    if (wasSeeking.current && b?.callOpen) {
      haptic('success');
      toast(`${b.doctor?.name ?? 'Your doctor'} is here and will call you now`);
    }
    wasSeeking.current = seeking;
  }, [seeking, b]);
  // After the visit the doctor can still ring for a follow-up, so keep listening.
  const call = useCall(api, b && (b.callOpen || (b.status === 'COMPLETED' && b.doctor)) ? id : null);
  // A handwritten-prescription link expires in two minutes; refresh the booking while it is on screen.
  useEffect(() => {
    if (!b?.rxPhotos?.length || fast) return;
    const t = setInterval(() => invalidate(`/consultations/${id}`), 90_000);
    return () => clearInterval(t);
  }, [b?.rxPhotos?.length, fast, id]);
  const hasRx = !!b?.prescription?.items.length && b.status === 'COMPLETED';
  const { data: rxCart } = useGet<{ items: RxCartItem[] }>(hasRx ? `/consultations/${id}/rx-cart` : null, { staleMs: 60_000 });
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  // A chat notification lands here with ?chat=1: open the conversation and bring it into view.
  const [chatOpen, setChatOpen] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get('chat')) {
      setChatOpen(true);
      setTimeout(() => document.getElementById('chat')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400);
    }
  }, []);
  const { data: unread } = useGet<{ byConsultation: Record<string, number> }>(user ? '/chat/unread' : null, { staleMs: 20_000, pollMs: 60_000 });

  if (error) return <div className="page"><p className="error">{error.message}</p></div>;
  if (!b) {
    return (
      <div className="page stack">
        <Skeleton h={36} w="60%" />
        <Skeleton h={160} r={22} />
        <Skeleton h={120} r={18} />
      </div>
    );
  }

  const doc = b.doctor;
  const calls = (b.meetings ?? []).filter((m) => m.status === 'SCHEDULED' || m.status === 'LIVE');
  const visitOn = b.status === 'CONFIRMED' && b.callOpen;
  const canChat = !!doc && (b.status === 'CONFIRMED' || b.status === 'COMPLETED');
  // During an instant visit the conversation is part of the visit, so it is open from the start.
  const showChat = chatOpen || (instant && visitOn);
  const newMsgs = unread?.byConsultation[b.id] ?? 0;
  const outside = b.status !== 'CONFIRMED' ? null
    : b.videoLink ? { href: b.videoLink, label: 'Open Google Meet' }
      : doc?.whatsapp ? { href: `https://wa.me/${doc.whatsapp.replace(/\D/g, '')}`, label: 'Open WhatsApp' } : null;
  const startsIn = new Date(b.startsAt).getTime() - now;
  const ended = new Date(b.endsAt).getTime() <= now;
  // An instant request is not "happening" until a doctor has picked it up.
  const live = b.status === 'CONFIRMED' && (instant ? b.callOpen : startsIn <= 0 && !ended);
  const joinable = b.status === 'CONFIRMED' && (instant ? b.callOpen : startsIn < 10 * 60_000 && !ended);
  const rx = b.prescription;
  const whatsapp = b.channel === 'WHATSAPP';
  const rxLines = rxCart?.items ?? [];
  const buyable = rxLines.filter((i) => i.medicine && i.inStock);
  const rxTotal = buyable.reduce((n, i) => n + rxLinePrice(i), 0);
  const rxValid = !!b.rxValidUntil && new Date(b.rxValidUntil).getTime() > now;

  function orderRx() {
    if (!b) return;
    const added = addRxToCart(rxLines, { consultationId: b.id, code: b.code, doctor: b.doctor?.name ?? 'Doctor', validUntil: b.rxValidUntil });
    announceRxAdded(added, rxLines.length);
    if (added) router.push('/cart');
  }

  // Where the patient is in the journey; each step says plainly what happens.
  const stage = b.status === 'HOLD' ? 0 : b.status === 'CONFIRMED' ? (live || joinable ? 2 : 1) : b.status === 'COMPLETED' ? (rx ? 4 : 3) : -1;
  const steps = [
    { t: 'Booked', d: b.status === 'HOLD' ? 'Waiting for your bKash payment' : 'Paid and confirmed' },
    { t: 'Get ready', d: 'Keep old prescriptions and test reports nearby, and find a quiet spot' },
    { t: whatsapp ? 'Answer the WhatsApp call' : 'Answer the doctor’s call', d: whatsapp ? 'The doctor calls your number at the time' : instant ? 'This app rings as soon as a doctor picks up' : 'This app rings at your time' },
    { t: 'Consultation done', d: 'The doctor writes your prescription' },
    { t: 'Prescription ready', d: 'Order the medicines from the store in a tap' },
  ];

  // A doctor is on an instant visit right now: the call and the chat are the whole job, so they come first.
  const inVisit = instant && visitOn && !!doc;
  const chat = canChat ? (
    <section id="chat" className="stack" style={{ gap: 8, scrollMarginTop: 80 }}>
      {showChat ? (
        <div style={{ height: 'min(560px, 72dvh)' }}><ChatPanel api={api} consultationId={b.id} /></div>
      ) : (
        <button type="button" className="card row press" style={{ border: 0, width: '100%', textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }} onClick={() => setChatOpen(true)}>
          <span className="cell-icon" aria-hidden="true">💬</span>
          <span className="grow">
            <strong style={{ display: 'block' }}>Message {doc!.name}</strong>
            <span className="muted small">Ask a question or send a photo of a report. Private to this visit.</span>
          </span>
          {newMsgs ? <span className="chip live">{newMsgs} new</span> : <span className="chev" />}
        </button>
      )}
    </section>
  ) : null;

  return (
    <div className={`page stack screen${inVisit ? ' in-visit' : ''}`}>
      <Link className="btn small back glass" href="/doctors/bookings">‹ Consultations</Link>

      <section className={`consult-hero${live ? ' live' : ''}`}>
        <span className={`chip ${live ? 'live' : statusTone(b.status)}`}>{live ? 'Happening now' : statusLabel(b.status)}</span>
        <h1 className="title" style={{ margin: '10px 0 2px' }}>{doc ? doc.name : instant ? 'Doctor on call' : 'Doctor'}</h1>
        <p className="muted" style={{ margin: 0 }}>
          {doc ? doc.specialty : b.areaLabel ? `Looking for: ${b.areaLabel}` : 'Any available doctor'}
          {b.patientName ? ` · for ${b.patientName}` : ''}
        </p>
        {seeking ? (
          <button type="button" className="instant-wait press" onClick={() => setSeekHidden(false)}>
            <span className="instant-pulse" aria-hidden="true" />
            <strong>Still finding your doctor</strong>
            <span className="muted small">You are refunded automatically if nobody can take the call.</span>
          </button>
        ) : null}
        <div className="consult-when" hidden={instant}>
          <div>
            <span className="muted small">{dayName(b.startsAt, now)}</span>
            <strong>{fmtTime(b.startsAt)} – {fmtTime(b.endsAt)}</strong>
          </div>
          {b.status === 'CONFIRMED' && !ended ? (
            <div style={{ textAlign: 'right' }}>
              <span className="muted small">{live ? 'Started' : 'Starts in'}</span>
              <strong>{live ? 'Now' : countdown(startsIn)}</strong>
            </div>
          ) : null}
        </div>
        {outside && joinable ? <a className="btn block" href={outside.href} target="_blank" rel="noreferrer">{outside.label}</a> : null}
        {!instant && b.status === 'CONFIRMED' && !ended && startsIn > 10 * 60_000 ? (
          <a className="btn ghost block small" href={calendarLink(`Doctor call · ${doc?.name ?? "Doctor"}`, b.startsAt, b.endsAt, `${CHANNEL[b.channel].label}. Open BarakaBari to answer. Booking ${b.code}`)} target="_blank" rel="noreferrer">
            🔔 Add a reminder to my calendar
          </a>
        ) : null}
        {b.status === 'HOLD' ? <p className="notice" style={{ margin: 0 }}>Waiting for payment. The doctor is told as soon as it is paid.</p> : null}
      </section>

      {b.callOpen || (call.phase !== 'idle' && call.phase !== 'elsewhere') ? (
        <CallPanel
          call={call}
          consultationId={b.id}
          peerName={doc?.name ?? 'Your doctor'}
          peerPhoto={doc?.photoUrl}
          canCall={joinable && b.callOpen}
          size={joinable || call.phase !== 'idle' ? 'big' : 'bar'}
          idleText={joinable ? 'The doctor calls you here. You can also call them.' : 'The doctor will ring you here at your time'}
          callLabel="Call the doctor"
        />
      ) : null}
      {seeking && !seekHidden ? (
        <Seeking since={b.waitingSince ?? null} minutes={b.responseMinutes ?? 10} photoUrl={b.photoUrl} initial={(b.patientName ?? user?.name ?? '?').slice(0, 1).toUpperCase()} areaLabel={b.areaLabel} onHide={() => setSeekHidden(true)} />
      ) : null}

      {/* While the visit is on, the call panel already covers its own call; list follow-ups or extra calls. */}
      {calls.length && (b.status !== 'CONFIRMED' || calls.length > 1) ? (
        <section className="stack" style={{ gap: 8 }}>
          <h2 className="section" style={{ margin: '4px 2px 0' }}>{b.status === 'COMPLETED' ? 'Follow-up calls' : 'Your calls'}</h2>
          {calls.map((m) => <CallCard key={m.id} m={m} now={now} />)}
          <p className="muted small" style={{ margin: '0 2px' }}>We remind you 10 minutes before, and ring this app when the doctor starts the call.</p>
        </section>
      ) : null}

      {inVisit ? chat : null}

      {stage >= 0 && !inVisit ? (
        <ol className="journey" aria-label="What happens next">
          {steps.map((s, i) => (
            <li key={s.t} className={i < stage ? 'done' : i === stage ? 'now' : undefined}>
              <span className="journey-dot" aria-hidden="true">{i < stage ? '✓' : i + 1}</span>
              <span>
                <strong>{s.t}</strong>
                <span className="muted small" style={{ display: 'block' }}>{s.d}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      <div className="group">
        <div className="row between"><span className="muted">Call</span><span>{CHANNEL[b.channel].icon} {CHANNEL[b.channel].label}</span></div>
        <div className="row between"><span className="muted">Fee</span><span className="price">{formatTk(b.feePoisha)}</span></div>
        <div className="row between"><span className="muted">Booking</span><span className="mono">{b.code}</span></div>
        {b.reason ? <div className="row between" style={{ gap: 16 }}><span className="muted">About</span><span style={{ textAlign: 'right' }}>{b.reason}</span></div> : null}
      </div>

      {rx ? (
        <div className="card stack rx-card">
          <div className="row between">
            <strong style={{ fontSize: '1.4rem', fontFamily: 'Georgia, serif' }}>℞ Prescription</strong>
            <span className="row" style={{ gap: 4 }}>
              <button className="btn small ghost" onClick={() => void navigator.clipboard?.writeText(rxText(b)).then(() => toast('Copied'), () => toast('Could not copy', 'bad'))}>Copy</button>
              <button className="btn small ghost" onClick={() => window.print()}>Print</button>
            </span>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            {(doc ? [doc.name, doc.qualifications, `BMDC ${doc.bmdcNo}`, doc.workplace] : []).filter(Boolean).join(' · ')}
          </p>
          {rx.diagnosis ? <p style={{ margin: 0 }}><span className="muted small">Diagnosis</span><br /><strong>{rx.diagnosis}</strong></p> : null}
          {rx.items.length ? (
            <ol className="rx-items">
              {rx.items.map((i, n) => {
                const line = rxLines[n];
                const m = line?.medicine;
                return (
                  <li key={n}>
                    <span className="rx-n">{n + 1}</span>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <strong>{i.medicine}</strong> {i.dose}
                      <span className="muted small" style={{ display: 'block' }}>{[i.frequency, i.days ? `${i.days} days` : '', i.instructions].filter(Boolean).join(' · ')}</span>
                      {m && line.qty ? (
                        <span className="small" style={{ display: 'block' }}>
                          {line.inStock ? (
                            <>
                              {line.unit === 'PIECE' ? `${line.qty} ${pieceNoun(m.form, line.qty)}` : `${line.qty} pack${line.qty === 1 ? '' : 's'}`}
                              {' · '}<span className="price">{formatTk(rxLinePrice(line))}</span>
                            </>
                          ) : <span className="muted">Out of stock</span>}
                        </span>
                      ) : null}
                      {rxCart && !m ? (
                        <span className="muted small" style={{ display: 'block' }}>Not sold online — show this prescription at any licensed pharmacy.</span>
                      ) : null}
                    </span>
                    {m ? <Link className="btn small" href={`/medicine/${m.slug}`}>View</Link> : null}
                  </li>
                );
              })}
            </ol>
          ) : null}
          {buyable.length ? (
            <div className="stack" style={{ gap: 6 }}>
              <button className="btn primary block" onClick={orderRx}>
                Order {buyable.length === rxLines.length ? 'all' : buyable.length} prescribed medicine{buyable.length === 1 ? '' : 's'} · {formatTk(rxTotal)}
              </button>
              <span className="muted small" style={{ textAlign: 'center' }}>
                {rxValid
                  ? `The full course, delivered. Prescription valid until ${fmtDay(b.rxValidUntil!)}.`
                  : 'Over-the-counter medicines from your prescription, delivered. Book a follow-up if your symptoms continue.'}
              </span>
            </div>
          ) : rxCart && rxLines.length ? (
            <p className="muted small" style={{ margin: 0 }}>
              {rxLines.some((l) => l.medicine) ? 'These medicines are out of stock right now. Please check back soon.' : 'We only sell over-the-counter medicines online. Take this prescription to any licensed pharmacy.'}
            </p>
          ) : null}
          {b.orders.length ? (
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <span className="muted small">Ordered:</span>
              {b.orders.map((o) => (
                <Link key={o.id} className="chip mono" href={`/orders/${o.id}`}>{o.code} · {statusLabel(o.status)}</Link>
              ))}
            </div>
          ) : null}
          {rx.advice ? <p className="small" style={{ margin: 0 }}><span className="muted">Advice: </span>{rx.advice}</p> : null}
          {rx.followUpDays ? (
            <div className="notice row between" style={{ gap: 10 }}>
              <span>Follow up in {rx.followUpDays} days</span>
              <Link className="btn small primary" href="/doctors">Book again</Link>
            </div>
          ) : null}
        </div>
      ) : b.status === 'COMPLETED' && !b.rxPhotos?.length ? (
        <p className="muted small">The doctor has not added a prescription for this call.</p>
      ) : null}

      {b.rxPhotos?.length ? (
        <section className="card stack">
          <div className="row between">
            <strong>{rx ? 'Handwritten prescription' : '℞ Prescription'}</strong>
            <span className="muted small">{b.rxPhotos.length} page{b.rxPhotos.length === 1 ? '' : 's'}</span>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            Written by {doc?.name ?? 'your doctor'} on paper and photographed. Show it at any pharmacy, or tap a page to open it full size and save it.
          </p>
          {b.rxPhotos.filter((p) => p.contentType === 'application/pdf').map((p) => (
            <DocPages key={p.id} url={p.url} name={p.name ?? 'Prescription'} />
          ))}
          {b.rxPhotos.some((p) => p.contentType !== 'application/pdf') ? (
            <div className="rx-photos">
              {b.rxPhotos.filter((p) => p.contentType !== 'application/pdf').map((p, n) => (
                <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="rx-photo">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link, not optimisable */}
                  <img src={p.url} alt={`Prescription page ${n + 1}`} loading="lazy" />
                </a>
              ))}
            </div>
          ) : null}
          {b.rxValidUntil ? <span className="muted small">Valid for follow-up until {fmtDay(b.rxValidUntil)}.</span> : null}
        </section>
      ) : null}

      {inVisit ? null : chat}

      {b.status === 'COMPLETED' && (rx || b.rxPhotos?.length) ? (
        <QrCard api={api} path={`/consultations/${b.id}/share`} title="Show it at a pharmacy" text="Opens this prescription and its scanned pages on any phone, without signing in. Show the code or share the link." />
      ) : null}

      <BookingCare id={b.id} doctorId={b.doctorId} status={b.status} kind={b.kind} rating={b.rating} review={b.review} cancelledBy={b.cancelledBy} />
    </div>
  );
}
