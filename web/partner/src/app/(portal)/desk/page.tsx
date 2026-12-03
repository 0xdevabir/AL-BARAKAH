'use client';

import { fmtTime } from '@albarakah/ui';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { NewPatient } from '@/components/NewPatient';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import { type SessionRow, since, type Stage, stageOf } from '@/lib/brand';

const LANES: { stage: Stage; title: string; empty: string }[] = [
  { stage: 'waiting', title: 'Waiting for a doctor', empty: 'Nobody waiting' },
  { stage: 'live', title: 'With the doctor', empty: 'No call in progress' },
  { stage: 'done', title: 'Seen today', empty: 'No one seen yet today' },
];

/** The desk: send the next patient, and watch today's queue move from waiting to seen. */
export default function DeskPage() {
  const me = useMe();
  const noun = me.org.patientNoun || 'Patient';
  const [open, setOpen] = useState(false);
  const { data: rows, pending } = useGet<SessionRow[]>('/partner/sessions', { staleMs: 5_000, pollMs: 8_000 });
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
          <p className="eyebrow light">{greet}, {me.user.name.split(' ')[0] || 'there'}</p>
          <h1>Send a {noun.toLowerCase()} to a doctor</h1>
          <p>A verified doctor joins a video call in about {me.responseMinutes} minutes. Nothing to pay at the desk.</p>
          <button type="button" className="hero-btn" disabled={!me.org.isActive} onClick={() => setOpen(true)}>
            <span aria-hidden="true">+</span> New {noun.toLowerCase()}
          </button>
        </div>
        <div className="hero-stats">
          <div><b>{lanes.waiting.length}</b><span>waiting</span></div>
          <div><b>{lanes.live.length}</b><span>with doctor</span></div>
          <div><b>{lanes.done.length}</b><span>seen today</span></div>
          <div className={me.doctorsOnline ? 'on' : undefined}><b>{me.doctorsOnline}</b><span>doctors online</span></div>
        </div>
      </section>

      {pending && !rows ? <div className="lanes">{[0, 1, 2].map((i) => <span key={i} className="skel" style={{ height: 180, borderRadius: 22 }} />)}</div> : null}

      {rows ? (
        <div className="lanes">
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
                    <li key={r.id} style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }}>
                      <Link href={`/session/${r.id}`} className="ticket">
                        <span className="ticket-avatar">{(r.patientName ?? '?').slice(0, 1).toUpperCase()}</span>
                        <span className="grow" style={{ minWidth: 0 }}>
                          <strong>{r.patientName ?? noun}{r.memberId ? <small className="mono"> · {r.memberId}</small> : null}</strong>
                          <small>
                            {r.areaLabel}
                            {l.stage === 'waiting' ? ` · waiting ${since(r.createdAt, now)}` : l.stage === 'live' ? ` · ${r.doctor ?? 'Doctor'}` : ` · ${fmtTime(r.createdAt)}`}
                          </small>
                        </span>
                        {l.stage === 'live' ? <span className="ticket-tag live">Join</span> : l.stage === 'done' ? <span className="ticket-tag done">℞</span> : <span className="ticket-pulse" aria-hidden="true" />}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="lane-empty">{l.empty}</p>}
            </section>
          ))}
        </div>
      ) : null}

      {rows && (lanes.missed.length || lanes.cancelled.length) ? (
        <p className="muted small center">
          Also today: {lanes.missed.length} missed, {lanes.cancelled.length} cancelled · <Link href="/history">See history</Link>
        </p>
      ) : null}

      <NewPatient open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
