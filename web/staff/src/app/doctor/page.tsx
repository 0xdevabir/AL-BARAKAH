'use client';

import { formatTk } from '@albarakah/domain';
import { EmptyState, fmtTime, initials, LargeTitle, Link, Rating, SkeletonList, StatTile, plural, useFlip } from '@albarakah/ui';
import { useEffect, useMemo, useState } from 'react';
import { BookingSheet } from '@/components/Consult';
import { openCommand } from '@/components/DoctorCommand';
import { DutyCard, LiveBoard, QueueList } from '@/components/DoctorQueue';
import { Icon } from '@/components/Icon';
import { useVisitDock } from '@/components/VisitDock';
import { useApi, useGet } from '@/lib/api';
import { pct } from '@/lib/app';
import { type Booking, canClose, CHANNEL, type DoctorMe, type DoctorSummary, canRing, type PatientRow, patientOf, type QueueItem } from '@/lib/doctor';

function countdown(ms: number) {
  if (ms <= 0) return 'Now';
  const m = Math.ceil(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min` : plural(Math.round(h / 24), 'day');
}

const dhakaDay = (d: string | number | Date) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const weekday = (d: string | number | Date) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Asia/Dhaka' });
const dateNum = (d: string | number | Date) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Asia/Dhaka' });

export default function DoctorToday() {
  const { user } = useApi();
  const { data: s } = useGet<DoctorSummary>('/doctor/summary', { pollMs: 120_000 });
  const { data: me } = useGet<DoctorMe>('/doctor/me', { staleMs: 300_000 });
  const { data: upcoming, pending } = useGet<Booking[]>('/doctor/bookings?scope=upcoming', { pollMs: 60_000 });
  // Requests for a named doctor (scheduled bookings) wait here for a yes or no.
  const { data: queue } = useGet<QueueItem[]>('/doctor/queue', { pollMs: 60_000 });
  const { data: pub } = useGet<{ instantResponseMinutes: number }>('/settings/public', { staleMs: 600_000 });
  const { data: patients } = useGet<PatientRow[]>('/doctor/patients', { staleMs: 300_000 });
  const [open, setOpen] = useState<Booking | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [day, setDay] = useState(() => dhakaDay(Date.now()));
  const [way, setWay] = useState(1);
  const list = useFlip<HTMLOListElement>();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const todayKey = dhakaDay(now);
  // A week at a glance: the next 7 days with how many patients each.
  const week = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const at = now + i * 86_400_000;
        const key = dhakaDay(at);
        return { key, at, count: (upcoming ?? []).filter((b) => dhakaDay(b.startsAt) === key).length };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [upcoming, todayKey],
  );
  const agenda = useMemo(() => (upcoming ?? []).filter((b) => dhakaDay(b.startsAt) === day), [upcoming, day]);
  const toClose = (upcoming ?? []).filter((b) => new Date(b.endsAt).getTime() < now);
  const next = upcoming?.find((b) => new Date(b.endsAt).getTime() >= now) ?? null;
  const toStart = next ? new Date(next.startsAt).getTime() - now : 0;
  // An instant visit is on from the moment it is picked up; the page's clock may still be a few seconds behind.
  const inCall = next && (toStart <= 0 || next.kind === 'INSTANT');
  const dock = useVisitDock();
  const hour = Number(new Date(now).toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Dhaka' }));
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const closed = s ? s.completedMonth + s.noShowMonth : 0;
  const leftToday = (upcoming ?? []).filter((b) => dhakaDay(b.startsAt) === todayKey && new Date(b.endsAt).getTime() >= now).length;
  const followUps = (patients ?? []).filter((p) => p.followUpDue && new Date(p.followUpDue).getTime() < now).length;
  const nextStep = !next ? -1 : inCall ? (canClose(next, now) ? 2 : 1) : toStart < 15 * 60_000 ? 1 : 0;

  return (
    <>
      <LargeTitle
        sub={`${hello}${user ? `, ${user.name.replace(/^Dr\.?\s*/i, 'Dr. ')}` : ''}`}
        action={<button type="button" className="btn small ghost cmdk-btn" onClick={openCommand}>Search <span className="sr-only">patients and bookings</span><kbd aria-hidden="true">⌘K</kbd></button>}
      >
        Today
      </LargeTitle>

      {me ? <DutyCard me={me} /> : null}
      {me ? <LiveBoard me={me} /> : null}
      {queue?.length ? (
        <>
          <p className="group-label">Waiting for you <b>{queue.length}</b></p>
          <QueueList items={queue} responseMinutes={pub?.instantResponseMinutes} />
        </>
      ) : null}

      {s && !s.hasAvailability && me?.tier !== 'INTERN' ? (
        <Link href="/doctor/availability" className="notice bad row" style={{ gap: 10 }}>
          <Icon name="clock" size={18} /> <span className="grow">Patients cannot book you until you set your hours.</span> <Icon name="next" size={16} />
        </Link>
      ) : null}
      {toClose.length ? (
        <button type="button" className="notice row press" style={{ gap: 10, width: '100%', marginTop: 10 }} onClick={() => setOpen(toClose[0]!)}>
          <Icon name="doc" size={18} />
          <span className="grow" style={{ textAlign: 'left' }}>{toClose.length === 1 ? '1 visit needs closing' : `${toClose.length} visits need closing`}. Write the ℞ or mark a no-show.</span> <Icon name="next" size={16} />
        </button>
      ) : null}

      {followUps ? (
        <Link href="/doctor/patients?filter=followup" className="notice row press" style={{ gap: 10, marginTop: 10 }}>
          <Icon name="users" size={18} />
          <span className="grow">{followUps === 1 ? '1 patient is' : `${followUps} patients are`} past the follow-up you asked for and have not booked</span> <Icon name="next" size={16} />
        </Link>
      ) : null}

      {next ? (
        <div className={`hero-card next-hero${inCall ? ' live' : ''}`} style={{ marginTop: 12 }}>
          <div className="row between" style={{ alignItems: 'flex-start' }}>
            <span>
              <span className="muted small">{inCall ? 'In progress' : 'Next patient'}</span>
              <div className="big-num">{inCall ? 'Now' : countdown(toStart)}</div>
            </span>
            <span className="hero-avatar" aria-hidden="true">{initials(patientOf(next))}</span>
          </div>
          <strong>{patientOf(next)}</strong>
          <span className="muted small" style={{ display: 'block' }}>
            {fmtTime(next.startsAt)} – {fmtTime(next.endsAt)}{next.reason ? `, “${next.reason}”` : ''}
          </span>
          <ol className="hero-steps" aria-label="Steps">
            {['Review', 'Call', 'Write ℞'].map((t, i) => (
              <li key={t} className={i < nextStep ? 'done' : i === nextStep ? 'now' : undefined}>{i < nextStep ? <Icon name="check" size={14} /> : null}{t}</li>
            ))}
          </ol>
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="btn" onClick={(e) => (nextStep === 2 ? dock.open(next.id, e.currentTarget.closest('.hero-card')) : setOpen(next))}>{nextStep === 2 ? 'Write ℞' : 'Open'}</button>
            {canRing(next) ? <button type="button" className="btn primary" onClick={(e) => dock.call(next.id, e.currentTarget.closest('.hero-card'))}><Icon name="phone" size={18} /> Call</button> : null}
          </div>
        </div>
      ) : null}

      <p className="group-label">Schedule</p>
      <div className="week-strip" role="tablist" aria-label="Day" style={{ '--at': Math.max(0, week.findIndex((w) => w.key === day)) } as React.CSSProperties}>
        {week.map((w, i) => (
          <button
            key={w.key}
            type="button"
            role="tab"
            aria-selected={day === w.key}
            className={`week-day${day === w.key ? ' on' : ''}`}
            onClick={() => {
              setWay(w.key < day ? -1 : 1);
              setDay(w.key);
            }}
          >
            <span>{i === 0 ? 'Today' : weekday(w.at)}</span>
            <strong>{dateNum(w.at)}</strong>
            <i className={w.count ? 'has' : undefined}>{w.count || ''}</i>
          </button>
        ))}
      </div>

      {pending ? <SkeletonList rows={4} /> : null}
      <div key={day} className="day-pane" style={{ '--way': way } as React.CSSProperties}>
      {upcoming && !agenda.length ? (
        <EmptyState icon="stetho" title={day === todayKey ? 'Nothing booked today' : 'Nothing booked this day'}>
          {upcoming.length ? 'Pick another day above to see your bookings.' : 'New bookings show up here.'}
        </EmptyState>
      ) : null}
      {agenda.length ? (
        <ol className="agenda" ref={list}>
          {agenda.flatMap((b, i) => {
            const past = new Date(b.endsAt).getTime() < now;
            const nowOn = !past && new Date(b.startsAt).getTime() <= now;
            // Draw the "now" line before the first visit that has not started yet.
            const nowLine = day === todayKey && !nowOn && !past && (i === 0 || new Date(agenda[i - 1]!.endsAt).getTime() < now);
            return [
              nowLine ? <li key="now" data-k="now" className="agenda-now" aria-label="Now"><b>{fmtTime(new Date(now))}</b></li> : null,
              <li key={b.id} data-k={b.id} className={`${past ? 'past' : ''}${nowOn ? ' on' : ''}`}>
                <span className="agenda-time">{fmtTime(b.startsAt)}</span>
                <button type="button" className="agenda-card press" onClick={() => setOpen(b)}>
                  <span className={`cell-icon${nowOn ? ' live' : ''}`}><Icon name="phone" size={18} /></span>
                  <span className="cell-main">
                    <strong>{patientOf(b)}</strong>
                    <span className="cell-sub">{b.reason || CHANNEL[b.channel]}, until {fmtTime(b.endsAt)}</span>
                  </span>
                  {nowOn ? <span className="chip live">Now</span> : past ? <span className="chip warn">To close</span> : null}
                </button>
              </li>,
            ];
          })}
        </ol>
      ) : null}
      </div>

      {s ? (
        <div className="stats" style={{ marginTop: 24 }}>
          <StatTile label="Left today" value={leftToday} hint={`${s.today} booked`} />
          <StatTile label="Seen this month" value={s.completedMonth} hint={s.ratings && s.rating ? <Rating value={s.rating} count={s.ratings} /> : undefined} />
          <StatTile label="Earned this month" value={formatTk(s.earnedMonthPoisha)} hint="Your share" />
          <StatTile label="No-show rate" value={closed ? pct(s.noShowMonth / closed) : '—'} tone={closed && s.noShowMonth / closed > 0.2 ? 'warn' : undefined} hint={`${s.patients} patient${s.patients === 1 ? '' : 's'} so far`} />
        </div>
      ) : null}

      <BookingSheet booking={open} onClose={() => setOpen(null)} />
    </>
  );
}
