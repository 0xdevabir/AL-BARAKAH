'use client';

import { CARE_AREAS, type CareAreaKey, careArea, DURATION_LABEL, RED_FLAGS, SEVERITY_LABEL, type Triage } from '@albarakah/domain';
import { AREA_HUE, AreaIcon, Bi, bnOf, CameraShot, confirmAction, haptic, invalidate, LangButton, say, T, uploadVisitPhoto, useLang } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { BrandMark } from '@/components/BrandMark';
import { Face, Stethoscope, Tick } from '@/components/Face';
import { useMe } from '@/components/PortalShell';
import { api } from '@/lib/api';
import { brandName, normalisePhone } from '@/lib/brand';
import { forgetReturned, goTo, handOver, move, whoReturned } from '@/lib/motion';

/** The emergency notice opens below the choices, so on a small screen it has to come to the reader. */
const showAlarm = (el: HTMLElement | null) =>
  el?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

type Draft = {
  name: string; phone: string; memberId: string; age: string; sex: Triage['sex'] | null; photo: Blob | null;
  area: CareAreaKey | null; symptoms: string[]; duration: Triage['duration'] | null; severity: Triage['severity'] | null; redFlags: string[]; note: string;
};
const BLANK: Draft = { name: '', phone: '', memberId: '', age: '', sex: null, photo: null, area: null, symptoms: [], duration: null, severity: null, redFlags: [], note: '' };
const STEPS = ['info', 'photo', 'area', 'feel', 'since', 'bad', 'danger'] as const;
const PHOTO = STEPS.indexOf('photo');
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const SEVERITY_HINT: Record<Triage['severity'], string> = { MILD: 'I can go about my day', MODERATE: 'It gets in the way', SEVERE: 'It is hard to do anything' };
const MOUTH: Record<Triage['severity'], string> = { MILD: 'M15 28q9 7 18 0', MODERATE: 'M15 31q9 0 18 0', SEVERE: 'M15 34q9-8 18 0' };
/** Days shown filled on the little two-week strip. */
const DAYS: Record<Triage['duration'], number> = { TODAY: 1, DAYS: 3, WEEK: 7, LONGER: 14 };
/** A half-filled form is wiped when the patient walks away, so the next one never sees it. */
const IDLE_MS = 3 * 60_000;
const WARN_S = 20;
const Hint = ({ children }: { children: string }) => <small><T>{children}</T></small>;
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });
const nth = (i: number) => ({ '--i': i }) as React.CSSProperties;

/**
 * The kiosk's own screen for one patient: who they are, a picture, five short questions, then straight to the search
 * for a doctor. One thing per screen, big targets, no navigation to wander into. Their own face travels along the rail
 * towards the doctor as they go. Nothing to pay here.
 */
export default function NewVisitPage() {
  useLang();
  const me = useMe();
  const org = me.org;
  const router = useRouter();
  const noun = (org.patientNoun || 'Patient').toLowerCase();
  const [{ step, dir }, setAt] = useState<{ step: number; dir: 'next' | 'back' }>({ step: 0, dir: 'next' });
  const [start] = useState<Draft>(() => ({ ...BLANK, ...whoReturned() }));
  const [d, setD] = useState<Draft>(start);
  const [tried, setTried] = useState(0);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState<number | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const face = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const at = STEPS[step]!;
  const last = step === STEPS.length - 1;
  const areas = CARE_AREAS.filter((a) => me.careAreas.includes(a.key));
  const age = Number(d.age);
  const phone = normalisePhone(d.phone);
  const problems: Record<string, string | null> = {
    name: d.name.trim().length >= 2 ? null : say('Write the full name'),
    phone: phone ? null : say('Enter an 11-digit mobile number, like 01712 345678'),
    age: d.age !== '' && age >= 1 && age <= 120 ? null : say('Enter the age in years'),
    sex: d.sex ? null : say('Choose one'),
    memberId: org.memberIdRequired && !d.memberId.trim() ? say`Enter the ${org.memberIdLabel.toLowerCase()}` : null,
  };
  const ok: Record<(typeof STEPS)[number], boolean> = {
    info: !Object.values(problems).some(Boolean),
    photo: true,
    area: !!d.area,
    feel: d.symptoms.length > 0 || d.note.trim().length >= 3,
    since: !!d.duration,
    bad: !!d.severity,
    danger: !d.redFlags.length || ack,
  };
  const first = d.name.trim().split(/\s+/)[0];

  useEffect(() => {
    if (!d.photo) return setPreview(null);
    const u = URL.createObjectURL(d.photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [d.photo]);

  const leave = useCallback(() => goTo('close', () => router.replace('/desk')), [router]);
  useEffect(() => () => clearTimeout(soon.current), []);
  useEffect(forgetReturned, []);

  // Nobody touching the screen: count down in the open, then clear it.
  useEffect(() => {
    if (busy) return;
    let warn: ReturnType<typeof setTimeout>;
    let tick: ReturnType<typeof setInterval> | undefined;
    const awake = () => {
      clearTimeout(warn);
      clearInterval(tick);
      setClosing(null);
      warn = setTimeout(() => {
        let left = WARN_S;
        setClosing(left);
        tick = setInterval(() => {
          left -= 1;
          setClosing(left);
          if (left > 0) return;
          clearInterval(tick);
          leave();
        }, 1000);
      }, IDLE_MS - WARN_S * 1000);
    };
    awake();
    window.addEventListener('pointerdown', awake);
    window.addEventListener('keydown', awake);
    return () => {
      clearTimeout(warn);
      clearInterval(tick);
      window.removeEventListener('pointerdown', awake);
      window.removeEventListener('keydown', awake);
    };
  }, [leave, busy]);

  // Screen readers hear the new question; the first screen puts the cursor in the name instead.
  useEffect(() => {
    if (step) body.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, [step]);

  async function stop() {
    if (d === start || (await confirmAction({ title: 'Stop and start over?', message: 'What was filled in here will be cleared.', confirm: 'Clear and leave', destructive: true }))) leave();
  }
  function go(to: number) {
    clearTimeout(soon.current);
    setTried(0);
    setError('');
    const way = to > step ? 'next' : 'back';
    move(at === 'photo' && way === 'next' && d.photo ? 'keep' : way, () => flushSync(() => setAt({ step: to, dir: way })));
  }
  function next() {
    if (!ok[at]) {
      haptic('warning');
      return setTried((n) => n + 1);
    }
    haptic('light');
    if (last) void send();
    else go(step + 1);
  }
  function back() {
    if (step) go(step - 1);
    else void stop();
  }
  /** One tap answers the question: show the tick, then move on by itself. */
  function answer(v: Partial<Draft>) {
    setD((x) => ({ ...x, ...v }));
    setTried(0);
    haptic('light');
    clearTimeout(soon.current);
    soon.current = setTimeout(() => go(step + 1), 340);
  }

  async function send() {
    if (!d.area || !d.duration || !d.severity || !d.sex) return;
    setBusy(true);
    setError('');
    try {
      const photoKey = d.photo ? await uploadVisitPhoto(api, d.photo) : undefined;
      const label = careArea(d.area).label;
      const c = await api.post<{ id: string; code: string }>('/partner/sessions', {
        reason: (d.note.trim().length >= 3 ? d.note.trim() : [label, d.symptoms.join(', ')].filter(Boolean).join(': ')).slice(0, 500),
        triage: { forWhom: 'OTHER', age, sex: d.sex, area: d.area, symptoms: d.symptoms, duration: d.duration, severity: d.severity, redFlags: d.redFlags } satisfies Triage,
        patientName: d.name.trim(),
        patientPhone: phone,
        ...(d.memberId.trim() ? { memberId: d.memberId.trim() } : {}),
        ...(photoKey ? { photoKey } : {}),
      });
      haptic('success');
      invalidate('/partner/sessions');
      invalidate('/partner/patients');
      handOver(c.id, d.name.trim(), d.photo, c.code);
      goTo('open', () => router.replace(`/session/${c.id}`), face.current?.querySelector('.rail-face'));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const bad = (k: string) => (tried && problems[k] ? <small key={tried} className="error nudge" role="alert">{k === 'memberId' ? <Bi bn={`${bnOf(org.memberIdLabel) ?? org.memberIdLabel} লিখুন`} en={problems[k]} /> : <T>{problems[k]}</T>}</small> : null);
  const wrong = (text: string) => (tried && !ok[at] ? <p key={tried} className="error nudge" role="alert" ref={intoView}><T>{text}</T></p> : null);
  const good = (k: string, filled: unknown) => (filled && !problems[k] ? '' : undefined);
  const label = busy ? say('Sending to doctors')
    : at === 'photo' ? (d.photo ? say('Use this picture') : say('Skip the picture'))
      : at === 'danger' ? (d.redFlags.length ? say('Find a doctor for advice') : say('None of these, find a doctor'))
        : say('Next');

  return (
    <div className="kiosk" role="dialog" aria-modal="true" aria-label={say('See a doctor')} data-step={at} data-dir={dir}>
      <header className="kiosk-bar">
        <BrandMark brand={org} size={44} />
        <strong>{brandName(org)}</strong>
        <div
          ref={face} className="rail" role="progressbar" aria-label={say('How far along you are')} aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={step}
          aria-valuetext={say`Step ${step + 1} of ${STEPS.length}`} style={{ '--p': (step + (busy ? 1 : 0)) / STEPS.length } as React.CSSProperties}
        >
          <i />
          <Face name={d.name} photo={step > PHOTO ? preview : null} className="rail-face" />
          <span className={`rail-doc${busy ? ' near' : ''}`}><Stethoscope /></span>
        </div>
        <LangButton />
        <button type="button" className="kiosk-x" disabled={busy} onClick={() => void stop()}><T>Cancel</T></button>
      </header>

      <form className="kiosk-main" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
        <div className="kiosk-body" key={at} ref={body}>
          {at === 'info' ? (
            <>
              <h1 tabIndex={-1}>{start.name ? <Bi bn={`আবার স্বাগতম, ${start.name.split(/\s+/)[0]}`} en={`Welcome back, ${start.name.split(/\s+/)[0]}`} /> : <T>Tell us who you are</T>}</h1>
              {start.name ? <p className="kiosk-lead"><T>Check that this is still right, then go on.</T></p> : null}
              <div className="kiosk-form">
                <label className="field wide" data-ok={good('name', d.name)}><T line>Full name</T>
                  <input className="input" value={d.name} onChange={(e) => set('name', e.target.value)} maxLength={80} autoComplete="off" autoFocus={!start.name} />{bad('name')}
                </label>
                <label className="field" data-ok={good('phone', d.phone)}><T line>Mobile number</T>
                  <input className="input" type="tel" inputMode="tel" value={d.phone} onChange={(e) => set('phone', e.target.value)} placeholder="01712 345678" autoComplete="off" />{bad('phone')}
                </label>
                <label className="field" data-ok={good('memberId', d.memberId.trim())}><span><T line>{org.memberIdLabel}</T>{org.memberIdRequired ? '' : <small> <T line>(optional)</T></small>}</span>
                  <input className="input" value={d.memberId} onChange={(e) => set('memberId', e.target.value)} maxLength={40} autoComplete="off" />{bad('memberId')}
                </label>
                <label className="field" data-ok={good('age', d.age)}><T line>Age</T>
                  <input className="input" inputMode="numeric" value={d.age} onChange={(e) => set('age', e.target.value.replace(/\D/g, '').slice(0, 3))} autoComplete="off" />{bad('age')}
                </label>
                <div className="field" data-ok={good('sex', d.sex)}><T line>Sex</T>
                  <div className="kiosk-three" role="radiogroup" aria-label={say('Sex')}>
                    {(['MALE', 'FEMALE', 'OTHER'] as const).map((v) => (
                      <button key={v} type="button" role="radio" aria-checked={d.sex === v} onClick={() => { set('sex', v); haptic('light'); }}><T>{v === 'MALE' ? 'Male' : v === 'FEMALE' ? 'Female' : 'Other'}</T></button>
                    ))}
                  </div>{bad('sex')}
                </div>
              </div>
            </>
          ) : null}

          {at === 'photo' ? (
            <div className="kiosk-photo">
              <h1 tabIndex={-1}>{d.photo ? <T>Happy with this picture?</T> : <Bi bn={`${first}, ক্যামেরার দিকে তাকান`} en={`Look at the camera, ${first}`} />}</h1>
              {d.photo ? <p className="kiosk-lead"><T>Only the doctor and this centre see it.</T></p> : null}
              <CameraShot value={d.photo} onShot={(b) => set('photo', b)} />
            </div>
          ) : null}

          {at === 'area' ? (
            <>
              <h1 tabIndex={-1}><T>What is bothering you?</T></h1>
              <div className="kiosk-choices" role="radiogroup" aria-label={say('What is bothering you?')}>
                {areas.map((a, i) => (
                  <button key={a.key} type="button" role="radio" style={nth(i)} aria-checked={d.area === a.key} onClick={() => answer({ area: a.key, symptoms: d.area === a.key ? d.symptoms : [] })}>
                    <span className="area-glyph" style={{ '--hue': AREA_HUE[a.key] } as React.CSSProperties}><AreaIcon area={a.key} /></span>
                    <span><strong><T>{a.label}</T></strong><Hint>{a.hint}</Hint></span>
                    <Tick />
                  </button>
                ))}
              </div>
              {wrong('Choose the closest one.')}
            </>
          ) : null}

          {at === 'feel' && d.area ? (
            <>
              <div className="kiosk-area">
                <span className="area-glyph" style={{ '--hue': AREA_HUE[d.area] } as React.CSSProperties}><AreaIcon area={d.area} /></span>
                <b><T line>{careArea(d.area).label}</T></b>
              </div>
              <h1 tabIndex={-1}><T>Tap everything you feel</T></h1>
              <div className="kiosk-pills">
                {careArea(d.area).symptoms.map((s, i) => (
                  <button key={s} type="button" style={nth(i)} aria-pressed={d.symptoms.includes(s)} onClick={() => { set('symptoms', toggle(d.symptoms, s)); haptic('light'); }}><Tick /><T>{s}</T></button>
                ))}
              </div>
              <label className="field"><span><T line>Something else?</T> <small><T line>(optional)</T></small></span>
                <input className="input" value={d.note} maxLength={500} onChange={(e) => set('note', e.target.value)} autoComplete="off" />
              </label>
              {wrong('Tap at least one thing you feel, or write it.')}
            </>
          ) : null}

          {at === 'since' ? (
            <>
              <h1 tabIndex={-1}><T>How long have you felt this?</T></h1>
              <div className="kiosk-choices two" role="radiogroup" aria-label={say('How long have you felt this?')}>
                {(Object.keys(DURATION_LABEL) as Triage['duration'][]).map((k, i) => (
                  <button key={k} type="button" role="radio" style={nth(i)} aria-checked={d.duration === k} onClick={() => answer({ duration: k })}>
                    <span className="days" aria-hidden="true">{Array.from({ length: 14 }, (_, n) => <i key={n} className={n < DAYS[k] ? 'on' : undefined} style={{ '--n': n } as React.CSSProperties} />)}</span>
                    <strong><T>{DURATION_LABEL[k]}</T></strong>
                    <Tick />
                  </button>
                ))}
              </div>
              {wrong('Choose one.')}
            </>
          ) : null}

          {at === 'bad' ? (
            <>
              <h1 tabIndex={-1}><T>How bad is it now?</T></h1>
              <div className="kiosk-choices three" role="radiogroup" aria-label={say('How bad is it now?')}>
                {(Object.keys(SEVERITY_LABEL) as Triage['severity'][]).map((k, i) => (
                  <button key={k} type="button" role="radio" style={nth(i)} data-level={k} aria-checked={d.severity === k} onClick={() => answer({ severity: k })}>
                    <svg className="mood" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" /><path className="eyes" d="M17 19v2M31 19v2" /><path d={MOUTH[k]} /></svg>
                    <span><strong><T>{SEVERITY_LABEL[k]}</T></strong><Hint>{SEVERITY_HINT[k]}</Hint></span>
                    <Tick />
                  </button>
                ))}
              </div>
              {wrong('Choose how bad it is.')}
            </>
          ) : null}

          {at === 'danger' ? (
            <>
              <h1 tabIndex={-1}><T>Is any of this happening right now?</T></h1>
              <div className="kiosk-pills danger">
                {RED_FLAGS.map((f, i) => (
                  <button key={f} type="button" style={nth(i)} aria-pressed={d.redFlags.includes(f)} onClick={() => { set('redFlags', toggle(d.redFlags, f)); setAck(false); haptic('light'); }}><Tick /><T>{f}</T></button>
                ))}
              </div>
              {d.redFlags.length ? (
                <div className="np-alarm" role="alert" ref={showAlarm}>
                  <strong><T>This may be an emergency. Tell the staff here now.</T></strong>
                  <span><Bi
                    bn={<><a href="tel:999">৯৯৯</a> নম্বরে কল করুন, বা কাছের হাসপাতালের জরুরি বিভাগে যান। অনলাইন কলে এর চিকিৎসা হয় না।</>}
                    en={<>Call <a href="tel:999">999</a> or go to the nearest hospital emergency. An online call cannot examine or treat this.</>}
                  /></span>
                  <label>
                    <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                    <span><T>Staff know. Find a doctor for advice while help is arranged.</T></span>
                  </label>
                </div>
              ) : null}
              {wrong('Tell the staff, then tick the box.')}
            </>
          ) : null}

          {error ? <p className="notice bad" role="alert">{say(error)}</p> : null}
          {!org.isActive ? <p className="notice bad"><Bi bn="এই ডেস্ক এখন বন্ধ আছে, তাই নতুন রোগী পাঠানো যাবে না।" en={`This desk is paused, so new ${noun}s cannot be sent.`} /></p> : null}
        </div>

        <footer className="kiosk-foot">
          <button type="button" className="kiosk-back" disabled={busy} onClick={back}><T>Back</T></button>
          <button type="submit" className={`kiosk-next${busy ? ' busy' : ''}${at === 'photo' && !d.photo ? ' quiet' : ''}`} disabled={busy || !org.isActive}><span key={label}>{label}</span></button>
        </footer>
      </form>

      {closing !== null ? (
        <div className="kiosk-idle" role="alertdialog" aria-label={say('Are you still there?')}>
          <b style={{ '--left': closing / WARN_S } as React.CSSProperties}>{closing}</b>
          <span><strong><T>Are you still there?</T></strong><small><T>Your answers will be cleared. Touch the screen to keep going.</T></small></span>
        </div>
      ) : null}
    </div>
  );
}
