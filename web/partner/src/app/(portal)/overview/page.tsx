'use client';

import { formatTk } from '@albarakah/domain';
import { SkeletonList } from '@albarakah/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Count } from '@/components/Count';
import { DayChart, visits } from '@/components/DayChart';
import { Tick } from '@/components/Face';
import { Kiosks } from '@/components/Kiosks';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import { brandName } from '@/lib/brand';
import type { Member } from '@/lib/team';

interface Overview {
  today: { waiting: number; live: number; done: number };
  month: { completed: number; amountPoisha: number };
  due: { bills: number; amountPoisha: number };
  days: { day: string; sessions: number }[];
  doctorsOnline: number;
  kiosks: Member[];
  people: number;
  setup: { branded: boolean; support: boolean; kiosk: boolean; staff: boolean };
}

const STEPS: { key: keyof Overview['setup']; label: string; why: string; href: string }[] = [
  { key: 'branded', label: 'Add your name and logo', why: 'Patients see them on the kiosk and on prescriptions.', href: '/settings' },
  { key: 'support', label: 'Add a help line', why: 'The desk calls it when something goes wrong.', href: '/settings#help' },
  { key: 'kiosk', label: 'Set up a kiosk', why: 'So patients can start a visit themselves.', href: '#kiosks' },
  { key: 'staff', label: 'Add your staff', why: 'Desk staff send patients. Another admin can run things when you are away.', href: '/team' },
];

/** One sentence about right now, so the page can be read in a glance. */
function nowLine(o: Overview, noun: string) {
  const n = noun.toLowerCase();
  if (o.today.waiting) return `${o.today.waiting} ${n}${o.today.waiting === 1 ? ' is' : 's are'} waiting for a doctor.`;
  if (o.today.live) return `${o.today.live} ${n}${o.today.live === 1 ? ' is' : 's are'} with a doctor.`;
  if (o.today.done) return `${visits(o.today.done)} finished today. Nobody is waiting.`;
  return o.doctorsOnline ? `No visits yet today. ${o.doctorsOnline} doctor${o.doctorsOnline === 1 ? ' is' : 's are'} online.` : 'No visits yet today.';
}

/** The admin's first screen: what is happening now, how the month is going, and what still needs setting up. */
export default function OverviewPage() {
  const me = useMe();
  const router = useRouter();
  const admin = me.user.partnerRole === 'OWNER';
  const { data: o, error } = useGet<Overview>(admin ? '/partner/overview' : null, { pollMs: 15_000 });
  useEffect(() => { if (!admin) router.replace('/desk'); }, [admin, router]);
  if (!admin) return null;

  const left = o ? STEPS.filter((s) => !o.setup[s.key]) : [];
  const flow = o ? [
    { key: 'waiting', label: 'Waiting', n: o.today.waiting },
    { key: 'live', label: 'With the doctor', n: o.today.live },
    { key: 'done', label: 'Seen today', n: o.today.done },
  ] : [];
  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">{brandName(me.org)}</h1>
          <p className="muted" aria-live="polite">{o ? nowLine(o, me.org.patientNoun || 'Patient') : ' '}</p>
        </div>
        <Link href="/desk" className="btn primary">Open the desk</Link>
      </div>
      {error && !o ? <p className="error">{error.message}</p> : null}
      {!o && !error ? <SkeletonList rows={4} /> : null}
      {o ? (
        <div className="ov">
          <Link href="/desk" className="ov-flow" aria-label={flow.map((f) => `${f.label}: ${f.n}`).join(', ')}>
            {flow.map((f) => (
              <span key={f.key} className={`ov-step ${f.key}${f.n ? ' on' : ''}`}><b key={f.n}>{f.n}</b><small>{f.label}</small></span>
            ))}
          </Link>

          {left.length ? (
            <section className="card-soft ov-setup">
              <h2>Finish setting up <small>{STEPS.length - left.length} of {STEPS.length} done</small></h2>
              <span className="ov-bar" aria-hidden="true"><i style={{ width: `${((STEPS.length - left.length) / STEPS.length) * 100}%` }} /></span>
              <ul>
                {STEPS.map((s) => {
                  const done = o.setup[s.key];
                  const body = <><span className="ov-check">{done ? <Tick /> : null}</span><span className="grow"><strong>{s.label}</strong>{done ? null : <small>{s.why}</small>}</span></>;
                  return <li key={s.key} data-done={done || undefined}>{done ? <div>{body}</div> : s.href.startsWith('#') ? <a href={s.href}>{body}</a> : <Link href={s.href}>{body}</Link>}</li>;
                })}
              </ul>
            </section>
          ) : null}

          <section className="card-soft ov-days">
            <h2>Visits in the last two weeks</h2>
            <DayChart days={o.days} />
          </section>

          <Link href="/billing" className="running ov-month">
            <h2>This month so far</h2>
            <p className="running-sum"><Count to={o.month.amountPoisha} format={formatTk} /></p>
            <p>for {visits(o.month.completed)} finished</p>
            {o.due.bills ? <p className="ov-due">{formatTk(o.due.amountPoisha)} from {o.due.bills === 1 ? 'an earlier bill' : `${o.due.bills} earlier bills`} is waiting to be paid</p> : null}
          </Link>

          <div className="ov-kiosks" id="kiosks"><Kiosks kiosks={o.kiosks} /></div>
        </div>
      ) : null}
    </div>
  );
}
