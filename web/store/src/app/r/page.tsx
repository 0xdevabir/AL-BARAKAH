'use client';

import { CallCard, DocPages, type Meeting, printPage, say, Skeleton, useLang } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { BrandLockup } from '@/components/BrandLockup';
import { Glyph } from '@/components/Glyph';
import { type Rx, RxPad } from '@/components/RxPad';

interface Shared {
  code: string;
  status: 'CONFIRMED' | 'COMPLETED';
  startsAt: string;
  patientName: string | null;
  memberId: string | null;
  areaLabel: string | null;
  organization: { name: string; logoUrl: string | null; primaryColor: string | null; supportPhone: string | null } | null;
  doctor: { name: string; specialty: string; bmdcNo: string; qualifications: string; workplace: string; photoUrl: string } | null;
  prescription: Rx | null;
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
  useLang();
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
        <div className="empty"><span className="empty-icon" aria-hidden="true"><Glyph name="lock" size={26} /></span><strong className="empty-title">{say('Prescription not found')}</strong><p>{say(err)}</p></div>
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
          {s.organization ? <strong>{s.organization.name}</strong> : null}
          <small>{say`Doctor consultation ${s.code}`}</small>
        </span>
      </header>

      {calls.length ? (
        <section className="stack" style={{ gap: 8 }}>
          <h2 className="section" style={{ margin: 0 }}>{say('Your follow-up call')}</h2>
          {calls.map((m) => <CallCard key={m.id} m={m} now={now} />)}
          <p className="muted small" style={{ margin: 0 }}>{say`Keep this page saved. ${calls.some((m) => !m.own) ? say('Open it at the time and tap Join.') : say('The doctor will ring you at that time.')}`}</p>
        </section>
      ) : null}

      <RxPad
        doctor={s.doctor} writtenAt={s.prescribedAt ?? s.startsAt} patient={s.patientName} memberId={s.memberId} area={s.areaLabel}
        rx={s.status === 'COMPLETED' ? rx ?? { diagnosis: '', items: [], advice: '', followUpDays: 0 } : null} followUpOn={s.followUpOn} validUntil={s.rxValidUntil}
      >
        {s.status !== 'COMPLETED' ? <p className="muted">{say('The doctor has not finished this visit yet. This page updates by itself.')}</p> : null}
        {s.files.map((f) =>
          f.contentType === 'application/pdf'
            ? <DocPages key={f.id} url={f.url} name={f.name} />
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
            : <a key={f.id} href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={f.name} style={{ width: '100%', borderRadius: 8 }} /></a>,
        )}
        {s.status === 'COMPLETED' && !rx?.items.length && !s.files.length ? <p className="muted">{say('No medicine was prescribed at this visit.')}</p> : null}
      </RxPad>

      <div className="stack" style={{ gap: 8 }}>
        {s.status === 'COMPLETED' ? <button type="button" className="btn block" onClick={() => printPage()}>{say('Print or save as PDF')}</button> : null}
        <a className="btn primary block" href={s.bookAgainUrl}>{s.followUpOn ? say('Book a follow-up') : say('See a doctor again')}</a>
        {s.organization?.supportPhone ? <a className="btn ghost block" href={`tel:${s.organization.supportPhone}`}>{say`Call ${s.organization.name}`}</a> : null}
      </div>
      <p className="muted small" style={{ textAlign: 'center' }}>{say('Anyone with this link can see this prescription. Share it only with people you trust.')}</p>
    </div>
  );
}
