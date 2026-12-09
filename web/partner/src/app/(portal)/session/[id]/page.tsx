'use client';

import { DURATION_LABEL, SEVERITY_LABEL, type Triage } from '@albarakah/domain';
import { confirmAction, DocPages, fmtDay, fmtTime, haptic, invalidate, QrCard, SkeletonList, toast } from '@albarakah/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { useMe } from '@/components/PortalShell';
import { api, useGet } from '@/lib/api';
import { brandName, since, STAGE_LABEL, stageOf } from '@/lib/brand';

interface RxItem { medicine: string; dose: string; frequency: string; days: number; instructions: string }
interface Session {
  id: string; code: string; status: string; createdAt: string; startsAt: string; endsAt: string; acceptedAt: string | null;
  patientName: string | null; memberId: string | null; patientPhone: string | null; reason: string | null; triage: Triage | null;
  areaLabel: string; specialty: string; sentBy: string; waitingSince: string | null; responseMinutes: number; videoLink: string | null;
  prescription: { diagnosis: string; items: RxItem[]; advice: string; followUpDays: number } | null;
  rxPhotos: { id: string; contentType: string; url: string }[];
  rxValidUntil: string | null;
  nextCall: { joinUrl: string; startsAt: string; status: string; title: string } | null;
  doctor: { name: string; specialty: string; bmdcNo: string; qualifications: string | null; workplace: string | null; photoUrl: string | null } | null;
}

const STEPS = ['Sent to doctors', 'Doctor on the call', 'Prescription ready'];

/** One patient's session: waiting, on the call, then a prescription on the centre's letterhead, ready to print. */
export default function SessionPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const noun = me.org.patientNoun || 'Patient';
  const [final, setFinal] = useState(false);
  const { data: s, error } = useGet<Session>(`/partner/sessions/${id}`, { staleMs: 3_000, pollMs: final ? 60_000 : 5_000 });
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);
  const stage = s ? stageOf(s) : null;
  const { data: share } = useGet<{ url: string; qrSvg: string }>(stage === 'done' ? `/partner/sessions/${id}/share` : null, { staleMs: 3_600_000 });
  useEffect(() => {
    if (stage) setFinal(!['waiting', 'live'].includes(stage));
  }, [stage]);

  // Tell the desk the moment a doctor picks the patient up.
  const [seenStage, setSeenStage] = useState<string | null>(null);
  useEffect(() => {
    if (!stage) return;
    if (seenStage === 'waiting' && stage === 'live') {
      haptic('success');
      toast('A doctor has joined. Open the call.');
    }
    setSeenStage(stage);
  }, [stage, seenStage]);

  async function cancel() {
    if (!(await confirmAction({ title: 'Take this patient off the board?', message: 'Doctors will no longer see the request.', confirm: 'Cancel request', destructive: true }))) return;
    setBusy(true);
    try {
      await api.post(`/partner/sessions/${id}/cancel`);
      invalidate('/partner/sessions');
      toast('Request cancelled');
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div className="page"><p className="error">{error.message}</p><Link href="/desk" className="btn">Back to the desk</Link></div>;
  if (!s || !stage) return <div className="page"><SkeletonList rows={4} /></div>;

  const step = stage === 'waiting' ? 0 : stage === 'live' ? 1 : stage === 'done' ? 3 : -1;
  const waitedMs = s.waitingSince ? now - new Date(s.waitingSince).getTime() : 0;
  const mm = Math.floor(waitedMs / 60_000);
  const ss = Math.floor((waitedMs % 60_000) / 1000);
  const rx = s.prescription;

  return (
    <div className="page stack">
      <div className="crumbs no-print">
        <Link href="/desk">‹ Desk</Link>
        <span className="mono muted">{s.code}</span>
      </div>

      <section className={`sess-hero ${stage} no-print rise`}>
        <div className="sess-who">
          <span className="ticket-avatar lg">{(s.patientName ?? '?').slice(0, 1).toUpperCase()}</span>
          <span className="grow" style={{ minWidth: 0 }}>
            <strong>{s.patientName ?? noun}</strong>
            <small>{[s.memberId, s.triage ? `${s.triage.age} y, ${s.triage.sex.toLowerCase()}` : null, s.areaLabel].filter(Boolean).join(' · ')}</small>
          </span>
          <span className={`stage-chip ${stage}`}>{STAGE_LABEL[stage]}</span>
        </div>

        {step >= 0 ? (
          <ol className="sess-steps">
            {STEPS.map((t, i) => <li key={t} className={i < step ? 'done' : i === step ? 'on' : undefined}><i />{t}</li>)}
          </ol>
        ) : null}

        {stage === 'waiting' ? (
          <div className="sess-wait">
            <div className="radar" aria-hidden="true"><span /><span /><span /><b>+</b></div>
            <div>
              <strong className="mono sess-timer">{String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')}</strong>
              <p>Alerting {s.specialty.toLowerCase()} doctors. Usually someone picks up within {s.responseMinutes} minutes. Keep this screen open, it updates by itself.</p>
              <button type="button" className="btn small ghost danger" disabled={busy} onClick={() => void cancel()}>Cancel request</button>
            </div>
          </div>
        ) : null}

        {stage === 'live' && s.doctor ? (
          <div className="sess-live">
            <DoctorLine d={s.doctor} />
            {s.videoLink ? (
              <a href={s.videoLink} target="_blank" rel="noreferrer" className="join-btn">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 10l5-3v10l-5-3M3 7h12v10H3z" /></svg>
                Join the video call
              </a>
            ) : <p className="muted">The doctor will call shortly.</p>}
            <p className="small">Seat the {noun.toLowerCase()} in front of the camera. The call is {Math.round((new Date(s.endsAt).getTime() - new Date(s.startsAt).getTime()) / 60_000)} minutes; the prescription appears here when the doctor finishes.</p>
          </div>
        ) : null}

        {stage === 'missed' ? <p className="sess-note">The doctor marked this call as missed. Send the {noun.toLowerCase()} again from the desk if they still need care.</p> : null}
        {stage === 'cancelled' ? <p className="sess-note">This request was cancelled.</p> : null}
      </section>

      {stage === 'done' ? (
        <>
          <div className="no-print">
            <QrCard
              api={api}
              path={`/partner/sessions/${id}/share`}
              title={`Hand the ${noun.toLowerCase()} their prescription`}
              text={`They scan this with their phone camera to keep the prescription, scanned pages and ${s.nextCall ? 'their follow-up call' : 'any follow-up call'} on their own phone. No app or sign-in needed. It is printed on the slip too.`}
            />
          </div>
          {s.nextCall ? (
            <p className="notice no-print" style={{ margin: 0 }}>
              Follow-up call booked for {fmtDay(s.nextCall.startsAt)}, {fmtTime(s.nextCall.startsAt)}. The {noun.toLowerCase()} joins from the QR page{s.patientPhone ? ' and gets an SMS' : ''}.
            </p>
          ) : null}
          <div className="row between no-print">
            <h2 className="h2">Prescription</h2>
            <button type="button" className="btn primary small brand-btn" onClick={() => window.print()}>Print</button>
          </div>
          <article className="rx-sheet rise">
            <header className="rx-head">
              <BrandMark brand={me.org} size={52} />
              <span className="grow">
                <strong>{brandName(me.org)}</strong>
                <small>{me.org.tagline || 'Telemedicine consultation'}{me.org.supportPhone ? ` · ${me.org.supportPhone}` : ''}</small>
              </span>
              <span className="rx-code"><small>Ref</small><b className="mono">{s.code}</b></span>
            </header>
            <div className="rx-meta">
              <div><small>{noun}</small><b>{s.patientName}</b>{s.memberId ? <span className="mono">{s.memberId}</span> : null}</div>
              <div><small>Age / sex</small><b>{s.triage ? `${s.triage.age} y · ${s.triage.sex.toLowerCase()}` : '—'}</b></div>
              <div><small>Date</small><b>{fmtDay(s.startsAt)}</b><span>{fmtTime(s.startsAt)}</span></div>
            </div>
            {s.triage ? (
              <p className="rx-cc"><small>Complaint</small>{[...s.triage.symptoms, s.reason && !s.triage.symptoms.length ? s.reason : null].filter(Boolean).join(', ') || s.areaLabel} · {DURATION_LABEL[s.triage.duration]} · {SEVERITY_LABEL[s.triage.severity]}</p>
            ) : null}
            {rx?.diagnosis ? <p className="rx-dx"><small>Diagnosis</small>{rx.diagnosis}</p> : null}
            {rx?.items.length ? (
              <>
                <p className="rx-symbol" aria-hidden="true">℞</p>
                <ol className="rx-items">
                  {rx.items.map((it, i) => (
                    <li key={i}>
                      <strong>{it.medicine}</strong>
                      <span>{[it.dose, it.frequency, it.days ? `${it.days} days` : null].filter(Boolean).join(' · ')}</span>
                      {it.instructions ? <em>{it.instructions}</em> : null}
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
            {rx?.advice ? <p className="rx-advice"><small>Advice</small>{rx.advice}</p> : null}
            {rx?.followUpDays ? <p className="rx-advice"><small>Follow-up</small>In {rx.followUpDays} days</p> : null}
            {s.rxPhotos.length ? (
              <div className="rx-photos">
                {s.rxPhotos.map((p) => (
                  p.contentType === 'application/pdf'
                    ? <DocPages key={p.id} url={p.url} name="Scanned prescription" />
                    : <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="Handwritten prescription" /></a>
                ))}
              </div>
            ) : null}
            {!rx?.items.length && !s.rxPhotos.length ? <p className="muted">The doctor did not prescribe medicine for this call.</p> : null}
            <footer className="rx-foot">
              {share ? (
                <span className="rx-qr" aria-label="Scan to keep this prescription">
                  <span dangerouslySetInnerHTML={{ __html: share.qrSvg }} />
                  <small>Scan to keep it on your phone</small>
                </span>
              ) : null}
              {s.doctor ? (
                <span className="rx-sign">
                  <b>{s.doctor.name}</b>
                  <small>{[s.doctor.qualifications, s.doctor.specialty].filter(Boolean).join(' · ')}</small>
                  <small>BMDC Reg. {s.doctor.bmdcNo}</small>
                </span>
              ) : null}
              <span className="rx-valid">
                {s.rxValidUntil ? <>Valid until {fmtDay(s.rxValidUntil)}</> : null}
                <small>Video consultation via BarakaBari</small>
              </span>
            </footer>
          </article>
        </>
      ) : null}

      {s.triage ? (
        <section className="card-soft no-print">
          <h3>Sent to the doctor</h3>
          <dl className="kv">
            <dt>Problem</dt><dd>{[...s.triage.symptoms].join(', ') || s.areaLabel}</dd>
            <dt>Since</dt><dd>{DURATION_LABEL[s.triage.duration]} · {SEVERITY_LABEL[s.triage.severity]}</dd>
            {s.triage.redFlags.length ? <><dt>Warning signs</dt><dd className="error">{s.triage.redFlags.join(', ')}</dd></> : null}
            {s.reason ? <><dt>Notes</dt><dd>{s.reason}</dd></> : null}
            <dt>Sent by</dt><dd>{s.sentBy} · {fmtTime(s.createdAt)} ({since(s.createdAt, now)} ago)</dd>
          </dl>
        </section>
      ) : null}
    </div>
  );
}

function DoctorLine({ d }: { d: NonNullable<Session['doctor']> }) {
  return (
    <div className="doc-line">
      <span className="doc-photo">{d.photoUrl ? <img src={d.photoUrl} alt="" /> : d.name.replace(/^dr\.?\s*/i, '').slice(0, 1)}</span>
      <span className="grow" style={{ minWidth: 0 }}>
        <strong>{d.name}</strong>
        <small>{[d.specialty, d.qualifications].filter(Boolean).join(' · ')}</small>
        <small className="verified">✓ BMDC {d.bmdcNo}</small>
      </span>
    </div>
  );
}
