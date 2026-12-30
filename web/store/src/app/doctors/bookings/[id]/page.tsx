'use client';

import { Back, CallCard, CallPanel, ChannelIcon, ChatPanel, DocPages, DoctorPortrait, EmptyState, fmtDay, fmtTime, formatTk, glide, haptic, invalidate, Link, type Meeting, move, plural, printPage, QrCard, say, Skeleton, statusLabel, statusTone, T, toast, useCall, useLang, useRouter } from '@albarakah/ui';
import { pieceNoun } from '@albarakah/domain';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api, useGet } from '@/lib/api';
import { useSignedIn } from '@/lib/auth';
import { calendarLink, CHANNEL, countdown, dayName } from '@/lib/doctors';
import { openedVisit, visitsAreBehind } from '@/lib/opened';
import { addRxToCart, announceRxAdded, type RxCartItem, rxLinePrice } from '@/lib/rxcart';
import { BookingCare } from '@/components/BookingCare';
import { Glyph } from '@/components/Glyph';
import { MedicinePlan } from '@/components/MedicinePlan';
import { type Rx, rxLine, RxPad } from '@/components/RxPad';
import { Seeking } from '@/components/Seeking';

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
  prescription: Rx | null;
  prescribedAt?: string | null;
  followUpAt?: string | null;
  /** Until when the prescription is valid for the doctor's follow-up. */
  rxValidUntil: string | null;
  orders: { id: string; code: string; status: string; createdAt: string }[];
  /** Set when a medical centre asked for the visit; the plan is for the patient's own account only. */
  organizationId?: string | null;
  doctor: { name: string; specialty: string; bmdcNo: string; qualifications: string; workplace: string; photoUrl?: string | null; whatsapp: string | null } | null;
}

const rxText = (b: Booking) => {
  const rx = b.prescription!;
  return [
    b.doctor ? `${b.doctor.name}, ${say(b.doctor.specialty)}, BMDC ${b.doctor.bmdcNo}` : '',
    rx.diagnosis && say`Diagnosis: ${rx.diagnosis}`,
    ...rx.items.map((i, n) => `${n + 1}. ${i.medicine} ${i.dose}: ${rxLine(i)}`),
    rx.advice && say`Advice: ${rx.advice}`,
    rx.followUpDays ? say`Follow up in ${plural(rx.followUpDays, 'day')}` : '',
  ].filter(Boolean).join('\n');
};

export default function BookingDetailPage() {
  useLang();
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
      toast(say`${b.doctor?.name ?? say('Your doctor')} is here and will call you now`);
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
  // A chat message lands here with ?chat=1 and a medicine reminder with ?plan=1: bring that part into view.
  const [chatOpen, setChatOpen] = useState(false);
  const loaded = !!b;
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const to = q.get('chat') ? 'chat' : q.get('plan') ? 'plan' : null;
    if (!to || !loaded) return;
    if (to === 'chat') setChatOpen(true);
    const t = setTimeout(() => document.getElementById(to)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 500);
    return () => clearTimeout(t);
  }, [loaded]);
  const { data: unread } = useGet<{ byConsultation: Record<string, number> }>(user ? '/chat/unread' : null, { staleMs: 20_000, pollMs: 60_000 });

  const back = <Back href="/doctors/bookings" onClick={glide('visit-back', () => (visitsAreBehind() ? router.back() : router.push('/doctors/bookings')))}><T>Your visits</T></Back>;
  if (error && !b) {
    return (
      <div className="page stack">
        {back}
        <EmptyState icon={<Glyph name="calendar" size={26} />} title={<T>We could not open this visit</T>} action={<Link className="btn primary" href="/doctors/bookings"><T>See your visits</T></Link>}>{say(error.message)}</EmptyState>
      </div>
    );
  }
  if (!b) {
    const from = openedVisit()?.id === id ? openedVisit()!.doctor : null;
    return (
      <div className="page visit" aria-busy="true">
        {back}
        {from ? (
          <header className="visit-who"><DoctorPortrait d={from} eager /><div><h1>{from.name}</h1><p>{say(from.specialty)}</p></div></header>
        ) : <div className="visit-who"><Skeleton h={132} r={26} /></div>}
        <div className="visit-main"><Skeleton h={220} r={26} /><Skeleton h={320} r={26} /></div>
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
    : b.videoLink ? { href: b.videoLink, label: say('Open Google Meet') }
      : doc?.whatsapp ? { href: `https://wa.me/${doc.whatsapp.replace(/\D/g, '')}`, label: say('Open WhatsApp') } : null;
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
    const added = addRxToCart(rxLines, { consultationId: b.id, code: b.code, doctor: b.doctor?.name ?? say('Doctor'), validUntil: b.rxValidUntil });
    announceRxAdded(added, rxLines.length);
    if (added) router.push('/cart');
  }

  // Only what is still to come, said plainly. Once the visit is over the prescription speaks for itself.
  const waiting = b.status === 'HOLD' || (b.status === 'CONFIRMED' && !ended && !live);
  const steps = [
    ...(b.status === 'HOLD' ? [{ t: say('Pay with bKash'), d: say('The doctor is told as soon as it is paid.') }] : []),
    { t: say('Get ready'), d: say('Keep old prescriptions and test reports nearby, and find a quiet spot with good light.') },
    { t: whatsapp ? say('Answer the WhatsApp call') : say('Answer the doctor’s call'), d: whatsapp ? say('The doctor calls your number at the time.') : instant ? say('This app rings as soon as a doctor picks up.') : say('This app rings at your time.') },
    { t: say('Read your prescription'), d: say('It appears on this page when the doctor finishes, with a plan for each day.') },
  ];

  // A doctor is on an instant visit right now: the call and the chat are the whole job, so they come first.
  const inVisit = instant && visitOn && !!doc;
  const chat = canChat ? (
    <section id="chat" className="stack" style={{ gap: 8, scrollMarginTop: 80 }}>
      {showChat ? (
        <div style={{ height: 'min(560px, 72dvh)' }}><ChatPanel api={api} consultationId={b.id} /></div>
      ) : (
        <button type="button" className="visit-chat press" onClick={() => setChatOpen(true)}>
          <span className="cell-icon" aria-hidden="true"><Glyph name="chat" /></span>
          <span className="grow">
            <strong style={{ display: 'block' }}>{say`Message ${doc!.name}`}</strong>
            <span className="muted small"><T>Ask a question or send a photo of a report. Private to this visit.</T></span>
          </span>
          {newMsgs ? <span className="chip live">{say`${newMsgs} new`}</span> : <span className="chev" />}
        </button>
      )}
    </section>
  ) : null;

  const who = { id: b.doctorId ?? b.id, name: doc?.name ?? say('Doctor on call'), photoUrl: doc?.photoUrl };
  return (
    <div className={`page visit screen${inVisit ? ' in-visit' : ''}`}>
      {back}

      <header className={`visit-who${live ? ' live' : ''}`}>
        {doc ? <DoctorPortrait d={who} eager /> : <span className="visit-seek" aria-hidden="true"><Glyph name="search" size={34} /></span>}
        <div>
          <span className={`chip ${live ? 'live' : b.status === 'CONFIRMED' ? 'ok' : statusTone(b.status)}`}>{live ? <T line>Happening now</T> : b.status === 'COMPLETED' ? say`Seen ${fmtDay(b.startsAt)}` : statusLabel(b.status)}</span>
          <h1>{doc ? doc.name : seeking ? <T>Finding a doctor</T> : <T>Doctor on call</T>}</h1>
          <p>{doc ? doc.specialty : b.areaLabel ?? say('Any available doctor')}</p>
          {b.patientName ? <p>{say`For ${b.patientName}`}</p> : null}
        </div>
      </header>

      <div className="visit-main">
        {seeking ? (
          <button type="button" className="instant-wait press" onClick={() => setSeekHidden(false)}>
            <span className="instant-pulse" aria-hidden="true" />
            <strong><T>Still finding your doctor</T></strong>
            <span className="muted small"><T>You are refunded automatically if nobody can take the call.</T></span>
          </button>
        ) : null}

        {!instant && (b.status === 'CONFIRMED' || b.status === 'HOLD') && !ended ? (
          <section className={`visit-when${live ? ' live' : ''}`} aria-label={say('Your time')}>
            <p>{dayName(b.startsAt, now)}</p>
            <strong>{fmtTime(b.startsAt)}</strong>
            <p>{b.status === 'HOLD' ? say('Held for you while you pay') : live ? say`Until ${fmtTime(b.endsAt)}` : say`Starts in ${countdown(startsIn)}`}</p>
            {b.status === 'CONFIRMED' && startsIn > 10 * 60_000 ? (
              <a className="btn small" href={calendarLink(`Doctor call with ${doc?.name ?? 'your doctor'}`, b.startsAt, b.endsAt, `${say(CHANNEL[b.channel].label)}. Open BarakaBari to answer. Booking ${b.code}`)} target="_blank" rel="noreferrer">
                <Glyph name="calendar" size={18} /> <T>Add to my calendar</T>
              </a>
            ) : null}
            {outside && joinable ? <a className="btn" href={outside.href} target="_blank" rel="noreferrer">{outside.label}</a> : null}
          </section>
        ) : outside && joinable ? <a className="btn block" href={outside.href} target="_blank" rel="noreferrer">{outside.label}</a> : null}

        {b.callOpen || (call.phase !== 'idle' && call.phase !== 'elsewhere') ? (
          <CallPanel
            call={call}
            consultationId={b.id}
            peerName={doc?.name ?? say('Your doctor')}
            peerPhoto={doc?.photoUrl}
            canCall={joinable && b.callOpen}
            size={joinable || call.phase !== 'idle' ? 'big' : 'bar'}
            idleText={joinable ? say('The doctor calls you here. You can also call them.') : say('The doctor will ring you here at your time')}
          />
        ) : null}
        {seeking && !seekHidden ? (
          <Seeking since={b.waitingSince ?? null} minutes={b.responseMinutes ?? 10} photoUrl={b.photoUrl} initial={(b.patientName ?? user?.name ?? '?').slice(0, 1).toUpperCase()} onHide={() => move('seek', () => flushSync(() => setSeekHidden(true)))} />
        ) : null}

        {/* While the visit is on, the call panel already covers its own call; list follow-ups or extra calls. */}
        {calls.length && (b.status !== 'CONFIRMED' || calls.length > 1) ? (
          <section className="stack" style={{ gap: 8 }}>
            <h2 className="visit-h">{b.status === 'COMPLETED' ? <T>Follow-up calls</T> : <T>Your calls</T>}</h2>
            {calls.map((m) => <CallCard key={m.id} m={m} now={now} />)}
            <p className="muted small"><T>We remind you 10 minutes before, and ring this app when the doctor starts the call.</T></p>
          </section>
        ) : null}

        {inVisit ? chat : null}

        {waiting && !inVisit ? (
          <ol className="visit-steps" aria-label={say('What happens next')}>
            {steps.map((x) => <li key={x.t}><strong><T>{x.t}</T></strong><span><T>{x.d}</T></span></li>)}
          </ol>
        ) : null}

        {hasRx && !b.organizationId ? <MedicinePlan id={b.id} items={rx!.items} now={now} /> : null}

        {rx ? (
          <section className="stack" style={{ gap: 12 }}>
            <div className="visit-hrow">
              <h2 className="visit-h"><T>Prescription</T></h2>
              <span>
                <button type="button" className="btn small" onClick={() => void navigator.clipboard?.writeText(rxText(b)).then(() => toast('Copied'), () => toast('Could not copy', 'bad'))}><T>Copy</T></button>
                <button type="button" className="btn small" onClick={() => printPage()}><T>Print</T></button>
              </span>
            </div>
            <RxPad doctor={doc} writtenAt={b.prescribedAt ?? b.endsAt} patient={b.patientName ?? user?.name} area={b.areaLabel} rx={rx} followUpOn={b.followUpAt} validUntil={b.rxValidUntil} />
          </section>
        ) : b.status === 'COMPLETED' && !b.rxPhotos?.length ? (
          <p className="notice"><T>The doctor did not add a prescription for this visit.</T></p>
        ) : null}

        {b.rxPhotos?.length ? (
          <section className="visit-card">
            <div>
              <h2 className="visit-h">{rx ? <T>Handwritten prescription</T> : <T>Prescription</T>}</h2>
              <p className="muted small">{say`Written by ${doc?.name ?? say('your doctor')} on paper and photographed. Show it at any pharmacy, or tap a page to open and save it.`}</p>
            </div>
            {b.rxPhotos.filter((p) => p.contentType === 'application/pdf').map((p) => (
              <DocPages key={p.id} url={p.url} name={p.name ?? say('Prescription')} />
            ))}
            {b.rxPhotos.some((p) => p.contentType !== 'application/pdf') ? (
              <div className="rx-photos">
                {b.rxPhotos.filter((p) => p.contentType !== 'application/pdf').map((p, n) => (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="rx-photo">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link, not optimisable */}
                    <img src={p.url} alt={say`Prescription page ${n + 1}`} loading="lazy" />
                  </a>
                ))}
              </div>
            ) : null}
            {b.rxValidUntil ? <p className="muted small">{say`Valid for follow-up until ${fmtDay(b.rxValidUntil)}.`}</p> : null}
          </section>
        ) : null}

        {rxCart && rxLines.length ? (
          <section className="visit-card">
            <h2 className="visit-h">{rxLines.length === 1 ? <T>Get this medicine</T> : <T>Get these medicines</T>}</h2>
            {rxLines.some((l) => l.medicine) ? (
              <ul className="visit-buy">
                {rxLines.map((l, n) => (
                  <li key={n}>
                    <span>
                      {l.medicine ? <Link href={`/medicine/${l.medicine.slug}`}>{rx!.items[n]?.medicine}</Link> : <strong>{rx!.items[n]?.medicine}</strong>}
                      <small>
                        {!l.medicine ? say('Not sold online. Any licensed pharmacy can help.') : !l.inStock ? say('Out of stock') : !l.qty ? '' : l.unit === 'PIECE' ? `${l.qty} ${pieceNoun(l.medicine.form, l.qty)}` : say`${l.qty} pack${l.qty === 1 ? '' : 's'}`}
                      </small>
                    </span>
                    {l.medicine && l.inStock && l.qty ? <b className="price">{formatTk(rxLinePrice(l))}</b> : null}
                  </li>
                ))}
              </ul>
            ) : <p className="muted small"><T>We only sell over-the-counter medicines online. Take this prescription to any licensed pharmacy.</T></p>}
            {buyable.length ? (
              <>
                <button type="button" className="btn primary block" onClick={orderRx}>
                  {say`Order ${buyable.length === rxLines.length ? say('all of them') : say`${buyable.length} of ${rxLines.length}`} for ${formatTk(rxTotal)}`}
                </button>
                <p className="muted small">{rxValid ? say`Enough for the full course, delivered. Prescription valid until ${fmtDay(b.rxValidUntil!)}.` : say('Over-the-counter medicines from your prescription, delivered.')}</p>
              </>
            ) : null}
            {b.orders.length ? (
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="muted small"><T>Ordered already:</T></span>
                {b.orders.map((o) => <Link key={o.id} className="chip" href={`/orders/${o.id}`}>{o.code}, {statusLabel(o.status).toLowerCase()}</Link>)}
              </div>
            ) : null}
          </section>
        ) : null}

        {b.status === 'COMPLETED' && b.followUpAt && !calls.length && new Date(b.followUpAt).getTime() > now ? (
          <section className="visit-follow">
            <span><strong>{say`See your doctor again: ${dayName(b.followUpAt, now)}`}</strong><small>{say('We remind you the day before.')}</small></span>
            <Link className="btn small primary" href={b.doctorId ? `/doctors/${b.doctorId}` : '/doctors'}><T>Choose a time</T></Link>
          </section>
        ) : null}

        {inVisit ? null : chat}
        <BookingCare id={b.id} doctorId={b.doctorId} status={b.status} kind={b.kind} rating={b.rating} review={b.review} cancelledBy={b.cancelledBy} doctorName={doc?.name} />
      </div>

      <aside className="visit-side">
        <dl className="visit-facts">
          <div><dt><T line>Call</T></dt><dd><ChannelIcon c={b.channel} size={16} /> {say(CHANNEL[b.channel].label)}</dd></div>
          {b.status === 'COMPLETED' || ended ? <div><dt><T>When</T></dt><dd>{fmtDay(b.startsAt)}, {fmtTime(b.startsAt)}</dd></div> : null}
          <div><dt><T>Fee</T></dt><dd className="price">{formatTk(b.feePoisha)}</dd></div>
          <div><dt><T>Booking</T></dt><dd>{b.code}</dd></div>
          {b.reason ? <div className="long"><dt><T>What you told us</T></dt><dd>{b.reason}</dd></div> : null}
        </dl>
        {b.status === 'COMPLETED' && (rx || b.rxPhotos?.length) ? (
          <QrCard api={api} path={`/consultations/${b.id}/share`} title={say('Show it at a pharmacy')} text={say('Opens this prescription on any phone, without signing in. Show the code or share the link.')} />
        ) : null}
      </aside>
    </div>
  );
}
