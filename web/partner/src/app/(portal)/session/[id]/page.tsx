'use client';

import { DURATION_LABEL, SEVERITY_LABEL, type Triage } from '@albarakah/domain';
import { Bi, CallPanel, ChatPanel, confirmAction, DocPages, fmtDate, fmtDay, fmtTime, haptic, invalidate, plural, printPage, QrCard, say, SkeletonList, T, toast, useCall, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { BrandMark } from '@/components/BrandMark';
import { Face, Tick } from '@/components/Face';
import { useMe } from '@/components/PortalShell';
import { Seek } from '@/components/Seek';
import { api, useGet } from '@/lib/api';
import { brandName, since, type Stage, STAGE_LABEL, stageOf } from '@/lib/brand';
import { goTo, handedOver, move } from '@/lib/motion';

interface RxItem { medicine: string; dose: string; frequency: string; days: number; instructions: string }
interface Session {
  id: string; code: string; status: string; createdAt: string; startsAt: string; endsAt: string; acceptedAt: string | null;
  patientName: string | null; memberId: string | null; patientPhone: string | null; reason: string | null; triage: Triage | null;
  areaLabel: string; specialty: string; sentBy: string; waitingSince: string | null; responseMinutes: number;
  callOpen: boolean; callSeconds: number; patientId: string | null; photoUrl: string | null; doctorsOnline: number | null;
  prescription: { diagnosis: string; items: RxItem[]; advice: string; followUpDays: number } | null;
  rxPhotos: { id: string; contentType: string; url: string }[];
  rxValidUntil: string | null;
  nextCall: { startsAt: string; status: string; title: string } | null;
  doctor: { name: string; specialty: string; bmdcNo: string; qualifications: string | null; workplace: string | null; photoUrl: string | null } | null;
}

const STEPS = ['Sent to doctors', 'Doctor on the call', 'Prescription ready'];

/** One patient's session: the full-screen search for a doctor, our own call with the chat beside it, then a prescription on the centre's letterhead, ready to print. */
export default function SessionPage() {
  useLang();
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const router = useRouter();
  const noun = say(me.org.patientNoun || 'Patient');
  const [final, setFinal] = useState(false);
  const { data: s, error } = useGet<Session>(`/partner/sessions/${id}`, { staleMs: 3_000, pollMs: final ? 60_000 : 5_000 });
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);
  const stage = s ? stageOf(s) : null;
  const call = useCall(api, s?.callOpen ? id : null);
  const { data: share } = useGet<{ url: string; qrSvg: string }>(stage === 'done' ? `/partner/sessions/${id}/share` : null, { staleMs: 3_600_000 });
  useEffect(() => {
    if (stage) setFinal(!['waiting', 'live'].includes(stage));
  }, [stage]);

  // Two moments worth showing, only when they happen in front of the patient: the doctor answers, the prescription lands.
  const [seen, setSeen] = useState<Stage | null>(null);
  const [meeting, setMeeting] = useState(false);
  const [justDone, setJustDone] = useState(false);
  if (stage && stage !== seen) {
    setSeen(stage);
    setMeeting(seen === 'waiting' && stage === 'live');
    if (seen === 'live' && stage === 'done') setJustDone(true);
  }
  const join = () => move('join', () => flushSync(() => setMeeting(false)));
  useEffect(() => {
    if (!meeting) return;
    haptic('success');
    const t = setTimeout(join, 3_000);
    return () => clearTimeout(t);
  }, [meeting]);
  useEffect(() => {
    if (justDone) haptic('success');
  }, [justDone]);

  // The signed picture link changes on every refresh; keeping the first one stops it from reloading.
  const hand = handedOver(id);
  const kept = useRef<string | null>(null);
  kept.current ??= hand?.photo ?? s?.photoUrl ?? null;
  const photo = kept.current;

  async function cancel() {
    if (!(await confirmAction({ title: 'Cancel this request?', message: 'Doctors will no longer see it.', confirm: 'Cancel request', destructive: true }))) return;
    setBusy(true);
    try {
      await api.post(`/partner/sessions/${id}/cancel`);
      invalidate('/partner/sessions');
      toast('Request cancelled');
      goTo('close', () => router.replace('/desk'));
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  const away = () => goTo('away', () => router.push('/desk'));

  if (error) return <div className="page"><p className="error">{say(error.message)}</p><Link href="/desk" className="btn">{say('Back to the desk')}</Link></div>;
  if (!s || !stage) {
    if (hand) return <Seek name={hand.name} photo={photo} code={hand.code} online={null} minutes={null} waitedMs={0} danger={false} doctor={null} busy={busy} onAway={away} onCancel={() => void cancel()} onContinue={join} />;
    return <div className="page"><SkeletonList rows={4} /></div>;
  }

  const step = stage === 'waiting' ? 0 : stage === 'live' ? 1 : stage === 'done' ? 3 : -1;
  const waitedMs = s.waitingSince ? now - new Date(s.waitingSince).getTime() : 0;
  const rx = s.prescription;
  const first = s.patientName?.split(/\s+/)[0] ?? 'you';

  if (stage === 'waiting' || meeting) {
    return (
      <Seek
        name={s.patientName ?? noun} photo={photo} code={s.code} online={s.doctorsOnline} minutes={s.responseMinutes} waitedMs={waitedMs}
        danger={!!s.triage?.redFlags.length} doctor={meeting ? s.doctor : null} busy={busy} onAway={away} onCancel={() => void cancel()} onContinue={join}
      />
    );
  }

  const sent = s.triage ? (
    <section className="card-soft no-print">
      <h3>{say('Sent to the doctor')}</h3>
      <dl className="kv">
        <dt>{say('Problem')}</dt><dd>{s.triage.symptoms.map((x) => say(x)).join(', ') || say(s.areaLabel)}</dd>
        <dt>{say('Since')}</dt><dd>{say(DURATION_LABEL[s.triage.duration])}, {say(SEVERITY_LABEL[s.triage.severity]).toLowerCase()}</dd>
        {s.triage.redFlags.length ? <><dt>{say('Warning signs')}</dt><dd className="error">{s.triage.redFlags.map((x) => say(x)).join(', ')}</dd></> : null}
        {s.reason && !(s.triage.symptoms.length && s.reason.endsWith(s.triage.symptoms.join(', '))) ? <><dt>{say('Notes')}</dt><dd>{s.reason}</dd></> : null}
        <dt>{say('Sent by')}</dt><dd>{say`${s.sentBy}, ${fmtTime(s.createdAt)} (${since(s.createdAt, now)} ago)`}</dd>
      </dl>
    </section>
  ) : null;
  const hasRx = !!rx?.items.length || s.rxPhotos.length > 0;
  const panel = s.doctor && (stage === 'live' || (stage === 'done' && call.phase !== 'idle')) ? (
    <CallPanel call={call} consultationId={id} peerName={s.doctor.name} peerPhoto={s.doctor.photoUrl} canCall={s.callOpen} size="big" idleText={<T>The doctor calls you here. You can also call them.</T>} />
  ) : null;

  return (
    <div className="page stack">
      <div className="crumbs no-print">
        <Link href="/desk">{say('‹ Desk')}</Link>
        <span className="mono muted">{s.code}</span>
      </div>

      {stage === 'done' ? (
        <section className={`finish no-print${justDone ? ' fresh' : ''}`}>
          <span className="finish-mark"><Face name={s.patientName} photo={photo} className="sess-me" /><Tick /></span>
          <span className="grow">
            <h1><Bi bn={`দেখানো শেষ, ${first}`} en={`All done, ${first}`} /></h1>
            <p><T>{hasRx ? 'Take the prescription with you: print it, or scan the code with a phone.' : 'The doctor has finished this visit. No medicine was prescribed.'}</T></p>
          </span>
          <span className="finish-do">
            {s.patientId ? <Link href={`/patients/${s.patientId}`} className="btn ghost">{say('Profile')}</Link> : null}
            <button type="button" className="btn" onClick={() => printPage()}><T>Print</T></button>
            <button type="button" className="btn primary" onClick={() => goTo('close', () => router.push('/desk'))}><Bi bn="পরের জন" en={`Next ${noun.toLowerCase()}`} /></button>
          </span>
        </section>
      ) : (
        <section className={`sess-hero ${stage} no-print`}>
          <div className="sess-who">
            <Face name={s.patientName} photo={photo} className="sess-me" />
            <span className="grow" style={{ minWidth: 0 }}>
              <strong>{s.patientName ?? noun}</strong>
              <small>{[s.memberId, s.triage ? say`${s.triage.age} years, ${s.triage.sex.toLowerCase()}` : null, say(s.areaLabel)].filter(Boolean).join(', ')}</small>
            </span>
            {s.patientId ? <Link href={`/patients/${s.patientId}`} className="btn small ghost">{say('Profile')}</Link> : null}
            <span className={`stage-chip ${stage}`}><T line>{STAGE_LABEL[stage]}</T></span>
          </div>

          {step >= 0 ? (
            <ol className="sess-steps">
              {STEPS.map((t, i) => <li key={t} className={i < step ? 'done' : i === step ? 'on' : undefined}><i /><T>{t}</T></li>)}
            </ol>
          ) : null}

          {stage === 'live' && s.doctor ? <DoctorLine d={s.doctor} /> : null}

          {stage === 'missed' ? <p className="sess-note"><Bi bn="ডাক্তার কল দিয়ে কাউকে পাননি। এখনো দরকার হলে ডেস্ক থেকে আবার শুরু করুন।" en={`The doctor marked this call as missed. Send the ${noun.toLowerCase()} again from the desk if they still need care.`} /></p> : null}
          {stage === 'cancelled' ? <p className="sess-note"><T>This request was cancelled.</T></p> : null}
        </section>
      )}

      {/* One wrapper for both stages, so a call still running when the visit is closed is not cut. */}
      {panel || stage === 'live' ? (
        <div className={`no-print${stage === 'live' ? ' sess-live' : ''}`}>
          <div>{panel}</div>
          {stage === 'live' ? <section className="sess-chat"><ChatPanel api={api} consultationId={id} phoneCode /></section> : null}
        </div>
      ) : null}

      {stage === 'done' ? (
        <div className="sess-done">
          <article className={`rx-sheet${justDone ? ' fresh' : ''}`}>
            <header className="rx-head">
              <BrandMark brand={me.org} size={52} />
              <span className="grow">
                <strong>{brandName(me.org)}</strong>
                <small>{me.org.tagline || say('Telemedicine consultation')}{me.org.supportPhone ? `, ${me.org.supportPhone}` : ''}</small>
              </span>
              <span className="rx-code"><small>{say('Ref')}</small><b className="mono">{s.code}</b></span>
            </header>
            <div className="rx-meta">
              <div><small>{noun}</small><b>{s.patientName}</b>{s.memberId ? <span className="mono">{s.memberId}</span> : null}</div>
              <div><small>{say('Age / sex')}</small><b>{s.triage ? say`${s.triage.age} years, ${s.triage.sex.toLowerCase()}` : '—'}</b></div>
              <div><small>{say('Date')}</small><b>{fmtDate(s.startsAt)}</b><span>{fmtTime(s.startsAt)}</span></div>
            </div>
            {s.triage ? (
              <p className="rx-cc"><small>{say('Complaint')}</small>{(s.triage.symptoms.length ? s.triage.symptoms.map((x) => say(x)).join(', ') : s.reason) || say(s.areaLabel)}, {say(DURATION_LABEL[s.triage.duration])}, {say(SEVERITY_LABEL[s.triage.severity])}</p>
            ) : null}
            {rx?.diagnosis ? <p className="rx-dx"><small>{say('Diagnosis')}</small>{rx.diagnosis}</p> : null}
            {rx?.items.length ? (
              <>
                <p className="rx-symbol" aria-hidden="true">℞</p>
                <ol className="rx-items">
                  {rx.items.map((it, i) => (
                    <li key={i}>
                      <strong>{it.medicine}</strong>
                      <span>{[it.dose, it.frequency, it.days ? plural(it.days, 'day') : null].filter(Boolean).join(', ')}</span>
                      {it.instructions ? <em>{say(it.instructions)}</em> : null}
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
            {rx?.advice ? <p className="rx-advice"><small>{say('Advice')}</small>{rx.advice}</p> : null}
            {rx?.followUpDays ? <p className="rx-advice"><small>{say('Follow-up')}</small>{say`In ${plural(rx.followUpDays, 'day')}`}</p> : null}
            {s.rxPhotos.length ? (
              <div className="rx-photos">
                {s.rxPhotos.map((p) => (
                  p.contentType === 'application/pdf'
                    ? <DocPages key={p.id} url={p.url} name="Scanned prescription" />
                    : <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={say('Handwritten prescription')} /></a>
                ))}
              </div>
            ) : null}
            {!rx?.items.length && !s.rxPhotos.length ? <p className="muted">{say('The doctor did not prescribe medicine for this call.')}</p> : null}
            <footer className="rx-foot">
              {share ? (
                <span className="rx-qr">
                  <span role="img" aria-label={say('QR code')} dangerouslySetInnerHTML={{ __html: share.qrSvg }} />
                  <small>{say('Scan to keep it on your phone')}</small>
                </span>
              ) : null}
              {s.doctor ? (
                <span className="rx-sign">
                  <b>{s.doctor.name}</b>
                  <small>{[s.doctor.qualifications, s.doctor.specialty].filter(Boolean).join(', ')}</small>
                  <small>{say`BMDC Reg. ${s.doctor.bmdcNo}`}</small>
                </span>
              ) : null}
              <span className="rx-valid">
                {s.rxValidUntil ? <>{say`Valid until ${fmtDate(s.rxValidUntil)}`}</> : null}
                <small>{say('Online consultation via BarakaBari')}</small>
              </span>
            </footer>
          </article>
          <aside className="stack no-print">
            <QrCard
              api={api}
              path={`/partner/sessions/${id}/share`}
              heading={<Bi bn="প্রেসক্রিপশন ফোনে নিন" en="Take the prescription on your phone" />}
              text={<Bi bn="ফোনের ক্যামেরা দিয়ে এই কোড স্ক্যান করুন। প্রেসক্রিপশন আর ফলো-আপ কল আপনার ফোনেই থাকবে। কোনো অ্যাপ বা লগইন লাগবে না।" en="Scan this code with your phone camera. The prescription and any follow-up call stay on your phone. No app or sign-in needed." />}
            />
            {s.nextCall ? (
              <p className="notice" style={{ margin: 0 }}>
                {say`Follow-up call booked for ${fmtDay(s.nextCall.startsAt)}, ${fmtTime(s.nextCall.startsAt)}. The ${noun.toLowerCase()} joins from the QR page${s.patientPhone ? say(' and gets an SMS') : ''}.`}
              </p>
            ) : null}
            {sent}
          </aside>
        </div>
      ) : sent}
    </div>
  );
}

function DoctorLine({ d }: { d: NonNullable<Session['doctor']> }) {
  useLang();
  return (
    <div className="doc-line">
      <Face name={d.name} photo={d.photoUrl} className="doc-photo" />
      <span className="grow" style={{ minWidth: 0 }}>
        <strong>{d.name}</strong>
        <small>{[d.specialty, d.qualifications].filter(Boolean).join(', ')}</small>
        <small className="verified">{say`✓ BMDC ${d.bmdcNo}`}</small>
      </span>
    </div>
  );
}
