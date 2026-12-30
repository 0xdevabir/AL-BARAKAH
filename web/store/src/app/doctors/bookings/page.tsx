'use client';

import { DoctorPhoto, DoctorPortrait, EmptyState, fmtPart, fmtTime, glide, Link, say, Segmented, Skeleton, SkeletonList, statusLabel, statusTone, T, useLang } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Glyph } from '@/components/Glyph';
import { useGet } from '@/lib/api';
import { useSignedIn } from '@/lib/auth';
import { CHANNEL, type Channel, countdown, dayName } from '@/lib/doctors';
import { openedVisit, openVisit } from '@/lib/opened';

interface Row {
  id: string;
  startsAt: string;
  endsAt: string;
  status: string;
  kind?: 'SCHEDULED' | 'INSTANT';
  acceptedAt?: string | null;
  channel: Channel;
  doctor: { id: string; specialty: string; photoUrl: string | null; user: { name: string } } | null;
  patientName?: string | null;
  prescribedAt?: string | null;
}
const who = (r: Row) => ({ id: r.doctor?.id ?? r.id, name: r.doctor?.user.name ?? (['CONFIRMED', 'HOLD'].includes(r.status) ? say('Finding a doctor') : say('Doctor on call')), photoUrl: r.doctor?.photoUrl });
const month = (d: string) => fmtPart(d, { month: 'long', year: 'numeric' });

export default function BookingsPage() {
  useLang();
  const user = useSignedIn('/doctors/bookings');
  const { data: rows, error, pending } = useGet<Row[]>(user ? '/consultations' : null, { pollMs: 60_000 });
  const [picked, setTab] = useState<'upcoming' | 'past' | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const [upcoming, months] = useMemo(() => {
    const up: Row[] = [];
    const done = new Map<string, Row[]>();
    for (const r of rows ?? []) {
      // An instant visit has no set end: it is on until the doctor closes it.
      const open = ['CONFIRMED', 'HOLD'].includes(r.status) && (r.kind === 'INSTANT' || new Date(r.endsAt).getTime() > now);
      if (open) up.push(r);
      else done.set(month(r.startsAt), [...(done.get(month(r.startsAt)) ?? []), r]);
    }
    return [up.sort((a, b) => a.startsAt.localeCompare(b.startsAt)), [...done]];
  }, [rows, now]);
  // With nothing coming up, the past visits and prescriptions are what they came for.
  const tab = picked ?? (!upcoming.length && months.length ? 'past' : 'upcoming');
  const [next, ...later] = upcoming;

  return (
    <div className="page visits stack screen">
      <h1 className="title"><T>Your visits</T></h1>
      <Segmented
        label={say('Visits')}
        value={tab}
        onChange={setTab}
        options={[{ value: 'upcoming', label: <T>Coming up</T>, badge: upcoming.length || undefined }, { value: 'past', label: <T>Past visits</T> }]}
      />
      {error && !rows ? <p className="error" role="alert">{say(error.message)}</p> : null}
      {pending ? <><Skeleton h={190} r={26} /><SkeletonList rows={2} /></> : null}

      {rows && tab === 'upcoming' ? (
        next ? (
          <>
            <NextVisit r={next} now={now} />
            {later.length ? <ul className="visit-list">{later.map((r) => <VisitRow key={r.id} r={r} now={now} />)}</ul> : null}
          </>
        ) : (
          <EmptyState icon={<Glyph name="calendar" size={26} />} title={<T>Nothing coming up</T>} action={<Link className="btn primary" href="/doctors">{say('Find a doctor')}</Link>}>
            <T>Book a doctor and the call shows up here.</T>
          </EmptyState>
        )
      ) : null}
      {rows && tab === 'past' ? (
        months.length ? months.map(([m, list]) => (
          <section key={m}>
            <h2 className="visit-h">{m}</h2>
            <ul className="visit-list">{list.map((r) => <VisitRow key={r.id} r={r} now={now} />)}</ul>
          </section>
        )) : (
          <EmptyState icon={<Glyph name="rx" size={26} />} title={<T>No past visits</T>} action={<Link className="btn primary" href="/doctors">{say('Find a doctor')}</Link>}>
            <T>Every visit and its prescription is kept here.</T>
          </EmptyState>
        )
      ) : null}
    </div>
  );
}

/** Opening a visit, the doctor's picture travels into the page and back. */
function useOpen(r: Row) {
  const router = useRouter();
  const [here] = useState(() => openedVisit()?.id === r.id);
  const href = `/doctors/bookings/${r.id}`;
  const doctor = r.doctor;
  const onClick = doctor
    ? glide('visit', () => router.push(href), (el) => openVisit({ id: r.id, doctor: { ...who(r), specialty: doctor.specialty } }, el))
    : undefined;
  return { href, onClick, here: here ? ' here' : '' };
}

/** The one that matters most: the doctor's face, when it is, and the way in. */
function NextVisit({ r, now }: { r: Row; now: number }) {
  useLang();
  const ms = new Date(r.startsAt).getTime() - now;
  const { href, onClick, here } = useOpen(r);
  const instant = r.kind === 'INSTANT';
  const ready = r.status === 'CONFIRMED' && (instant ? !!r.acceptedAt : ms < 10 * 60_000);
  return (
    <Link href={href} onClick={onClick} className={`visit-next${ready ? ' ready' : ''}${here}`}>
      {r.doctor ? <DoctorPortrait d={who(r)} eager /> : <span className="visit-seek" aria-hidden="true"><Glyph name="search" size={34} /></span>}
      <span>
        <strong>{who(r).name}</strong>
        <small>{r.doctor?.specialty ?? say('Instant visit')}{r.patientName ? say`, for ${r.patientName}` : ''}</small>
        <span className="visit-next-when">
          {instant ? (ready ? <T>Your doctor is here</T> : <T>You are next in line</T>) : `${dayName(r.startsAt, now)}, ${fmtTime(r.startsAt)}`}
          {instant ? null : <small>{r.status === 'HOLD' ? <T line>Waiting for your payment</T> : ms <= 0 ? <T line>Happening now</T> : say`Starts in ${countdown(ms)}`}</small>}
        </span>
        <span className={`btn small${ready || r.status === 'HOLD' ? ' primary' : ''}`}>{ready ? <T>Join the call</T> : r.status === 'HOLD' ? <T>Finish booking</T> : <T>Open</T>}</span>
      </span>
    </Link>
  );
}

function VisitRow({ r, now }: { r: Row; now: number }) {
  useLang();
  const { href, onClick, here } = useOpen(r);
  return (
    <li>
      <Link href={href} onClick={onClick} className={here.trim()}>
        <DoctorPhoto d={who(r)} size={52} />
        <span className="grow">
          <strong>{who(r).name}</strong>
          <small>{dayName(r.startsAt, now)}, {fmtTime(r.startsAt)}{r.patientName ? say`, for ${r.patientName}` : ''}</small>
          <small>{say(r.doctor?.specialty ?? CHANNEL[r.channel].label)}</small>
        </span>
        {r.status === 'COMPLETED' ? (r.prescribedAt ? <span className="visit-has"><Glyph name="rx" size={18} /><T>Prescription</T></span> : null) : <span className={`chip ${r.status === 'CONFIRMED' ? 'ok' : statusTone(r.status)}`}>{statusLabel(r.status)}</span>}
        <span className="chev" aria-hidden="true" />
      </Link>
    </li>
  );
}
