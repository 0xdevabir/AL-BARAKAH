'use client';

import { fmtTime, haptic } from '@albarakah/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Face, Tick } from '@/components/Face';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import { type SessionRow, since, type Stage, stageOf } from '@/lib/brand';
import { goTo, handOver, move } from '@/lib/motion';

const LANES: { stage: Stage; title: string; empty: string }[] = [
  { stage: 'waiting', title: 'Waiting for a doctor', empty: 'Nobody waiting' },
  { stage: 'live', title: 'With the doctor', empty: 'No call in progress' },
  { stage: 'done', title: 'Seen today', empty: 'No one seen yet today' },
];

/** The desk: send the next patient, and watch today's queue move from waiting to seen. */
export default function DeskPage() {
  const me = useMe();
  const noun = me.org.patientNoun || 'Patient';

  const router = useRouter();
  const { data: fresh, pending } = useGet<SessionRow[]>('/partner/sessions', { staleMs: 5_000, pollMs: 8_000 });
  // When someone's stage changes, their card glides to its new column instead of jumping there.
  const [rows, setRows] = useState(fresh);
  const seen = useRef(fresh);
  useEffect(() => {
    if (!fresh || fresh === seen.current) return;
    const where = (list: SessionRow[]) => list.map((r) => r.id + stageOf(r)).join();
    const moved = seen.current && where(seen.current) !== where(fresh);
    seen.current = fresh;
    if (moved) move('lanes', () => flushSync(() => setRows(fresh)));
    else setRows(fresh);
  }, [fresh]);
  // Cards rise in once, when the desk opens.
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    if (!rows || !entering) return;
    const t = setTimeout(() => setEntering(false), 1000);
    return () => clearTimeout(t);
  }, [rows, entering]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const lanes = useMemo(() => {
    const by: Record<Stage, SessionRow[]> = { waiting: [], live: [], done: [], missed: [], cancelled: [] };
    for (const r of rows ?? []) by[stageOf(r)].push(r);
    by.waiting.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return by;
  }, [rows]);
  const hour = Number(new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Dhaka' }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="page stack">
      <section className="hero rise">
        <span className="hero-glow" aria-hidden="true" />
        <div className="hero-copy">
          <p className="hero-greet">{me.user.partnerRole === 'KIOSK' ? greet : `${greet}, ${me.user.name.split(' ')[0] || 'there'}`}</p>
          <h1>Not feeling well?</h1>
          <p>Talk to a verified doctor on a call from here, usually within {me.responseMinutes} minutes. Nothing to pay at the desk.</p>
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
            <span className="hero-btn-text"><strong>See a doctor now</strong><small>Tap here to start</small></span>
          </Link>
        ) : null}
      </section>

      {pending && !rows ? <div className="lanes">{[0, 1, 2].map((i) => <span key={i} className="skel" style={{ height: 180, borderRadius: 22 }} />)}</div> : null}

      {rows ? (
        <div className={`lanes${entering ? ' enter' : ''}`}>
          {LANES.map((l, li) => (
            <section key={l.stage} className={`lane ${l.stage}`} style={{ animationDelay: `${li * 60}ms` }}>
              <header>
                <span className="lane-dot" aria-hidden="true" />
                <h2>{l.title}</h2>
                <span className="lane-n">{lanes[l.stage].length}</span>
              </header>
              {lanes[l.stage].length ? (
                <ul>
                  {lanes[l.stage].map((r, i) => (
                    <li key={r.id} style={{ animationDelay: `${Math.min(i, 6) * 40}ms`, '--ticket': `t-${r.id}` } as React.CSSProperties}>
                      <Link href={`/session/${r.id}`} className="ticket" onClick={() => { if (l.stage === 'waiting') handOver(r.id, r.patientName ?? noun, null, r.code); }}>
                        <span className="ticket-who">
                          <Face name={r.patientName} className="ticket-avatar" />
                          {l.stage !== 'waiting' && r.doctor ? <Face name={r.doctor} photo={r.doctorPhoto} className="ticket-doc" /> : null}
                        </span>
                        <span className="grow" style={{ minWidth: 0 }}>
                          <strong>{r.patientName ?? noun}{r.memberId ? <small className="mono"> · {r.memberId}</small> : null}</strong>
                          <small>
                            {r.areaLabel}
                            {l.stage === 'waiting' ? ` · waiting ${since(r.createdAt, now)}` : l.stage === 'live' ? ` · ${r.doctor ?? 'Doctor'}` : ` · ${fmtTime(r.createdAt)}`}
                          </small>
                        </span>
                        {l.stage === 'live' ? <span className="ticket-tag live">Open</span> : l.stage === 'done' ? <span className="ticket-tag done"><Tick /></span> : <span className="ticket-pulse" aria-hidden="true" />}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="lane-empty">{l.empty}</p>}
            </section>
          ))}
        </div>
      ) : null}

      {rows && me.user.partnerRole !== 'KIOSK' && (lanes.missed.length || lanes.cancelled.length) ? (
        <p className="muted small center">
          Also today: {lanes.missed.length} missed, {lanes.cancelled.length} cancelled. <Link href="/history">See history</Link>
        </p>
      ) : null}

    </div>
  );
}
