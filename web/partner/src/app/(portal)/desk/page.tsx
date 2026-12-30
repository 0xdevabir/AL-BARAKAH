'use client';

import { Bi, bnNum, bnOf, fmtTime, haptic, num, say, T, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Face, Tick } from '@/components/Face';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import { type SessionRow, type Stage, stageOf } from '@/lib/brand';
import { goTo, handOver } from '@/lib/motion';

/**
 * The desk: one device, one patient at a time. People queue in the room, not on the screen, so it shows
 * only the start button and who was seen today. A visit left open by mistake can still be reopened.
 */
export default function DeskPage() {
  useLang();
  const me = useMe();
  const noun = say(me.org.patientNoun || 'Patient');

  const router = useRouter();
  const { data: rows, pending } = useGet<SessionRow[]>('/partner/sessions', { staleMs: 5_000, pollMs: 8_000 });
  // Cards rise in once, when the desk opens.
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    if (!rows || !entering) return;
    const t = setTimeout(() => setEntering(false), 1000);
    return () => clearTimeout(t);
  }, [rows, entering]);
  const by = useMemo(() => {
    const all: Record<Stage, SessionRow[]> = { waiting: [], live: [], done: [], missed: [], cancelled: [] };
    for (const r of rows ?? []) all[stageOf(r)].push(r);
    return all;
  }, [rows]);
  const open = [...by.live, ...by.waiting];
  const hour = Number(new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Dhaka' }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="page stack">
      <section className="hero rise">
        <span className="hero-glow" aria-hidden="true" />
        <div className="hero-copy">
          <p className="hero-greet">{me.user.partnerRole === 'KIOSK' ? <T line>{greet}</T> : <Bi line bn={`${bnOf(greet)}, ${me.user.name.split(' ')[0] ?? ''}`} en={greet} />}</p>
          <h1><T>Not feeling well?</T></h1>
          <p><Bi bn={`এখান থেকেই ভিডিও কলে ডাক্তার দেখান, সাধারণত ${bnNum(me.responseMinutes)} মিনিটের মধ্যে। এখানে কোনো টাকা লাগবে না।`} en={`Talk to a verified doctor on a call from here, usually within ${me.responseMinutes} minutes. Nothing to pay at the desk.`} /></p>
        </div>
        {me.org.isActive ? (
          <Link
            href="/new" className="hero-btn"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              haptic('light');
              goTo('open', () => router.push('/new'), e.currentTarget.firstElementChild);
            }}
          >
            <Face className="hero-btn-mark" />
            <span className="hero-btn-text"><strong><T>See a doctor now</T></strong><small><T line>Tap here to start</T></small></span>
          </Link>
        ) : null}
      </section>

      {open.map((r) => (
        <Link key={r.id} href={`/session/${r.id}`} className="desk-open" onClick={() => { if (!r.acceptedAt) handOver(r.id, r.patientName ?? noun, null, r.code); }}>
          <Face name={r.patientName} className="ticket-avatar" />
          <span className="grow"><strong><Bi bn={`${r.patientName ?? noun}-এর দেখানো এখনো শেষ হয়নি`} en={`${r.patientName ?? noun}’s visit is still open`} /></strong><small>{r.acceptedAt ? <Bi line bn={r.doctor ?? 'ডাক্তার'} en="is on it" /> : <T line>Looking for a doctor</T>}</small></span>
          <span className="ticket-tag live"><T>Go back to it</T></span>
        </Link>
      ))}

      {pending && !rows ? <span className="skel" style={{ height: 180, borderRadius: 22 }} /> : null}

      {rows ? (
        <section className={`lane done${entering ? ' enter' : ''}`}>
          <header>
            <span className="lane-dot" aria-hidden="true" />
            <h2><T line>Seen today</T></h2>
            <span className="lane-n">{num(by.done.length)}</span>
          </header>
          {by.done.length ? (
            <ul>
              {by.done.map((r, i) => (
                <li key={r.id} style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }}>
                  <Link href={`/session/${r.id}`} className="ticket">
                    <span className="ticket-who">
                      <Face name={r.patientName} className="ticket-avatar" />
                      {r.doctor ? <Face name={r.doctor} photo={r.doctorPhoto} className="ticket-doc" /> : null}
                    </span>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <strong>{r.patientName ?? noun}{r.memberId ? <small className="mono"> {r.memberId}</small> : null}</strong>
                      <small>{say(r.areaLabel)}, {fmtTime(r.createdAt)}</small>
                    </span>
                    <span className="ticket-tag done"><Tick /></span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="lane-empty"><T>No one seen yet today</T></p>}
        </section>
      ) : null}

      {rows && me.user.partnerRole !== 'KIOSK' && (by.missed.length || by.cancelled.length) ? (
        <p className="muted small center">
          {say`Also today: ${by.missed.length} missed, ${by.cancelled.length} cancelled.`}{' '}<Link href="/history">{say('See history')}</Link>
        </p>
      ) : null}

    </div>
  );
}
