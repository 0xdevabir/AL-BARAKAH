'use client';

import { formatTk, num, say, SkeletonList, useLang } from '@albarakah/ui';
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
  if (o.today.waiting) return say`${o.today.waiting} ${n}${o.today.waiting === 1 ? ' is' : say('s are')} waiting for a doctor.`;
  if (o.today.live) return say`${o.today.live} ${n}${o.today.live === 1 ? ' is' : say('s are')} with a doctor.`;
  if (o.today.done) return say`${visits(o.today.done)} finished today. Nobody is waiting.`;
  return o.doctorsOnline ? say`No visits yet today. ${o.doctorsOnline} doctor${o.doctorsOnline === 1 ? ' is' : say('s are')} online.` : say('No visits yet today.');
}

/** The admin's first screen: what is happening now, how the month is going, and what still needs setting up. */
export default function OverviewPage() {
  useLang();
  const me = useMe();
  const router = useRouter();
  const admin = me.user.partnerRole === 'OWNER';
  const { data: o, error } = useGet<Overview>(admin ? '/partner/overview' : null, { pollMs: 15_000 });
  useEffect(() => { if (!admin) router.replace('/desk'); }, [admin, router]);
  if (!admin) return null;

  const left = o ? STEPS.filter((s) => !o.setup[s.key]) : [];
  const flow = o ? [
    { key: 'waiting', label: say('Waiting'), n: o.today.waiting },
    { key: 'live', label: say('With the doctor'), n: o.today.live },
    { key: 'done', label: say('Seen today'), n: o.today.done },
  ] : [];
  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">{brandName(me.org)}</h1>
          <p className="muted" aria-live="polite">{o ? nowLine(o, say(me.org.patientNoun || 'Patient')) : ' '}</p>
        </div>
        <Link href="/desk" className="btn primary">{say('Open the desk')}</Link>
      </div>
      {error && !o ? <p className="error">{say(error.message)}</p> : null}
      {!o && !error ? <SkeletonList rows={4} /> : null}
      {o ? (
        <div className="ov">
          <Link href="/desk" className="ov-flow">
            {flow.map((f) => (
              <span key={f.key} className={`ov-step ${f.key}${f.n ? ' on' : ''}`}><b key={f.n}>{num(f.n)}</b><small>{say(f.label)}</small></span>
            ))}
          </Link>

          {left.length ? (
            <section className="card-soft ov-setup">
              <h2>{say('Finish setting up')}{' '}<small>{say`${STEPS.length - left.length} of ${STEPS.length} done`}</small></h2>
              <span className="ov-bar" aria-hidden="true"><i style={{ width: `${((STEPS.length - left.length) / STEPS.length) * 100}%` }} /></span>
              <ul>
                {STEPS.map((s) => {
                  const done = o.setup[s.key];
                  const body = <><span className="ov-check">{done ? <Tick /> : null}</span><span className="grow"><strong>{say(s.label)}</strong>{done ? null : <small>{say(s.why)}</small>}</span></>;
                  return <li key={s.key} data-done={done || undefined}>{done ? <div>{body}</div> : s.href.startsWith('#') ? <a href={s.href}>{body}</a> : <Link href={s.href}>{body}</Link>}</li>;
                })}
              </ul>
            </section>
          ) : null}

          <section className="card-soft ov-days">
            <h2>{say('Visits in the last two weeks')}</h2>
            <DayChart days={o.days} />
          </section>

          <Link href="/billing" className="running ov-month">
            <h2>{say('This month so far')}</h2>
            <p className="running-sum"><Count to={o.month.amountPoisha} format={formatTk} /></p>
            <p>{say`for ${visits(o.month.completed)} finished`}</p>
            {o.due.bills ? <p className="ov-due">{say`${formatTk(o.due.amountPoisha)} from ${o.due.bills === 1 ? say('an earlier bill') : say`${o.due.bills} earlier bills`} is waiting to be paid`}</p> : null}
          </Link>

          <div className="ov-kiosks" id="kiosks"><Kiosks kiosks={o.kiosks} /></div>
        </div>
      ) : null}
    </div>
  );
}
