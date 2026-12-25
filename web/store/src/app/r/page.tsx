'use client';

import { CallCard, DocPages, fmtDay, fmtTime, type Meeting, Skeleton } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { BrandLockup } from '@/components/BrandLockup';

interface Shared {
  code: string;
  status: 'CONFIRMED' | 'COMPLETED';
  startsAt: string;
  patientName: string | null;
  memberId: string | null;
  areaLabel: string | null;
  organization: { name: string; logoUrl: string | null; primaryColor: string | null; supportPhone: string | null } | null;
  doctor: { name: string; specialty: string; bmdcNo: string; qualifications: string; workplace: string; photoUrl: string } | null;
  prescription: { diagnosis: string; items: { medicine: string; dose: string; frequency: string; days: number; instructions: string }[]; advice: string; followUpDays: number } | null;
  prescribedAt: string | null;
  rxValidUntil: string | null;
  followUpOn: string | null;
  files: { id: string; name: string; contentType: string; url: string }[];
  meetings: Pick<Meeting, 'id' | 'title' | 'startsAt' | 'endsAt' | 'status' | 'joinUrl' | 'provider' | 'own'>[];
  bookAgainUrl: string;
}

/**
 * What a kiosk patient's QR code opens: their prescription on their own phone, the scanned pages, the follow-up
 * date and any call the doctor booked. No sign-in; the link itself is the key.
 */
export default function SharedRx() {
  const [s, setS] = useState<Shared | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const c = q.get('c');
    const t = q.get('t');
    if (!c || !t) return setErr('This link is incomplete. Scan the code again.');
    const load = () => api.get<Shared>(`/share/consultations/${encodeURIComponent(c)}?t=${encodeURIComponent(t)}`).then(setS, (e: Error) => setErr(e.message));
    void load();
    // Signed file links last two minutes, and a follow-up call may start while the page is open.
    const r = setInterval(() => void load(), 90_000);
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      clearInterval(r);
      clearInterval(tick);
    };
  }, []);

  if (err) {
    return (
      <div className="page stack" style={{ paddingTop: 48 }}>
        <BrandLockup size={30} />
        <div className="empty"><span className="empty-icon" aria-hidden="true">🔒</span><strong className="empty-title">Prescription not found</strong><p>{err}</p></div>
      </div>
    );
  }
  if (!s) return <div className="page stack" style={{ paddingTop: 48 }}><Skeleton h={40} w="50%" /><Skeleton h={320} r={18} /></div>;

  const rx = s.prescription;
  const calls = s.meetings.map((m) => ({ ...m, consultationId: '', code: s.code, agenda: '', doctor: { name: s.doctor?.name ?? '' }, patient: { name: s.patientName ?? '' } }) as Meeting);
  const brand = s.organization?.primaryColor || undefined;

  return (
    <div className="page stack shared-rx" style={brand ? ({ '--brand': brand } as React.CSSProperties) : undefined}>
      <header className="shared-head">
        {s.organization?.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- partner logo from its own bucket
          <img src={s.organization.logoUrl} alt="" width={40} height={40} style={{ borderRadius: 10, objectFit: 'contain', background: '#fff' }} />
        ) : <BrandLockup size={28} />}
        <span className="grow">
          <strong>{s.organization?.name ?? 'BarakaBari'}</strong>
          <small>Doctor consultation · Ref <span className="mono">{s.code}</span></small>
        </span>
      </header>

      {calls.length ? (
        <section className="stack" style={{ gap: 8 }}>
          <h2 className="section" style={{ margin: 0 }}>Your follow-up call</h2>
          {calls.map((m) => <CallCard key={m.id} m={m} now={now} />)}
          <p className="muted small" style={{ margin: 0 }}>Keep this page saved. {calls.some((m) => !m.own) ? 'Open it at the time and tap Join.' : 'The doctor will ring you at that time.'}</p>
        </section>
      ) : null}

      <article className="rx-pad">
        <div className="rx-pad-top">
          <div>
            <strong className="rx-pad-doc">{s.doctor?.name ?? 'Doctor'}</strong>
            <small>{[s.doctor?.qualifications, s.doctor?.specialty].filter(Boolean).join(' · ')}</small>
            {s.doctor ? <small>BMDC Reg. {s.doctor.bmdcNo}{s.doctor.workplace ? ` · ${s.doctor.workplace}` : ''}</small> : null}
          </div>
          <span className="rx-pad-date">{fmtDay(s.prescribedAt ?? s.startsAt)}</span>
        </div>
        <dl className="rx-pad-meta">
          <div><dt>Patient</dt><dd>{s.patientName ?? '—'}{s.memberId ? <span className="mono"> · {s.memberId}</span> : null}</dd></div>
          {s.areaLabel ? <div><dt>Seen for</dt><dd>{s.areaLabel}</dd></div> : null}
        </dl>
        {s.status !== 'COMPLETED' ? (
          <p className="muted">The doctor has not finished this visit yet. This page updates by itself.</p>
        ) : (
          <>
            {rx?.diagnosis ? <p className="rx-pad-dx"><small>Diagnosis</small>{rx.diagnosis}</p> : null}
            {rx?.items.length ? (
              <>
                <span className="rx-pad-symbol" aria-hidden="true">℞</span>
                <ol className="rx-pad-items">
                  {rx.items.map((i, n) => (
                    <li key={n}>
                      <strong>{i.medicine} {i.dose}</strong>
                      <span>{[i.frequency, i.days ? `${i.days} days` : '', i.instructions].filter(Boolean).join(' · ')}</span>
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
            {rx?.advice ? <p className="rx-pad-dx"><small>Advice</small>{rx.advice}</p> : null}
            {s.files.map((f) =>
              f.contentType === 'application/pdf'
                ? <DocPages key={f.id} url={f.url} name={f.name} />
                // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
                : <a key={f.id} href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={f.name} style={{ width: '100%', borderRadius: 8 }} /></a>,
            )}
            {!rx?.items.length && !s.files.length ? <p className="muted">No medicine was prescribed at this visit.</p> : null}
            <footer className="rx-pad-foot">
              {s.followUpOn ? <span><small>Follow up</small><b>{fmtDay(s.followUpOn)}</b></span> : null}
              {s.rxValidUntil ? <span><small>Valid until</small><b>{fmtDay(s.rxValidUntil)}</b></span> : null}
              <span><small>Issued</small><b>{fmtTime(s.prescribedAt ?? s.startsAt)}</b></span>
            </footer>
          </>
        )}
      </article>

      <div className="stack" style={{ gap: 8 }}>
        {s.status === 'COMPLETED' ? <button type="button" className="btn block" onClick={() => window.print()}>Print or save as PDF</button> : null}
        <a className="btn primary block" href={s.bookAgainUrl}>{s.followUpOn ? 'Book a follow-up' : 'See a doctor again'}</a>
        {s.organization?.supportPhone ? <a className="btn ghost block" href={`tel:${s.organization.supportPhone}`}>Call {s.organization.name}</a> : null}
      </div>
      <p className="muted small" style={{ textAlign: 'center' }}>Anyone with this link can see this prescription. Share it only with people you trust.</p>
    </div>
  );
}
