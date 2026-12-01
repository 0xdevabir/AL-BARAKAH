'use client';

import { fmtTime, statusLabel, statusTone } from '@albarakah/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useGet } from '@/lib/api';
import { InstantConsult, type Kiosk } from './InstantConsult';

interface Session {
  id: string; code: string; status: string; createdAt: string; acceptedAt: string | null;
  patientName: string | null; memberId: string | null; areaLabel: string; doctor: string | null;
}

/**
 * A partner's medical-centre desk (for example a university). The desk signs in once, then sends each
 * student to the live doctors without paying; the centre is billed for the month's sessions.
 */
export function KioskDesk({ kiosk }: { kiosk: Kiosk }) {
  const { data: sessions, error } = useGet<Session[]>('/kiosk/sessions', { pollMs: 10_000 });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const waiting = (sessions ?? []).filter((s) => s.status === 'CONFIRMED' && !s.acceptedAt);
  const today = (sessions ?? []).filter((s) => new Date(s.createdAt).toDateString() === new Date(now).toDateString());

  return (
    <div className="page stack screen">
      <div>
        <h1 className="title" style={{ marginBottom: 4 }}>{kiosk.name}</h1>
        <p className="muted">Doctor desk · {kiosk.code}. Each student answers four questions, then a live doctor picks the call up.</p>
      </div>
      {!kiosk.isActive ? <p className="notice">This desk is switched off. Please contact Al-Barakah support.</p> : <InstantConsult kiosk={kiosk} />}

      <div className="row between">
        <h2 className="section-title" style={{ margin: 0 }}>Today</h2>
        <span className="muted small">{today.length} student{today.length === 1 ? '' : 's'}{waiting.length ? ` · ${waiting.length} waiting` : ''}</span>
      </div>
      {error ? <p className="error">{error.message}</p> : null}
      {sessions && !today.length ? <p className="muted">No students yet today.</p> : null}
      <ul className="kiosk-list">
        {today.map((s) => {
          const wait = Math.max(0, Math.floor((now - new Date(s.createdAt).getTime()) / 60_000));
          const isWaiting = s.status === 'CONFIRMED' && !s.acceptedAt;
          return (
            <li key={s.id}>
              <Link href={`/doctors/bookings/${s.id}`}>
                <span className="grow" style={{ minWidth: 0 }}>
                  <strong className="ellipsis" style={{ display: 'block' }}>{s.patientName ?? 'Student'}{s.memberId ? ` · ${s.memberId}` : ''}</strong>
                  <span className="muted small" style={{ display: 'block' }}>
                    {s.areaLabel} · {fmtTime(s.createdAt)}{s.doctor ? ` · ${s.doctor}` : ''}
                  </span>
                </span>
                <span className={`chip ${isWaiting ? 'warn' : statusTone(s.status)}`}>
                  {isWaiting ? `Waiting ${wait} min` : s.status === 'CONFIRMED' ? 'With doctor' : statusLabel(s.status)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
