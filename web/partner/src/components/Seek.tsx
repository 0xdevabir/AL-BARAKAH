'use client';

import { Bi, bnNum, LangButton, say, T, useLang } from '@albarakah/ui';
import { Face, Stethoscope, Tick } from './Face';

export interface FoundDoctor { name: string; specialty: string; bmdcNo: string; photoUrl: string | null }

/**
 * The whole screen while a doctor is found: the patient in the middle, one marker circling them for each doctor who is
 * really online. When a doctor answers, the same screen brings the two of them together.
 */
export function Seek({ name, photo, code, online, minutes, waitedMs, danger, doctor, busy, onAway, onCancel, onContinue }: {
  name: string; photo: string | null; code: string | null; online: number | null; minutes: number | null; waitedMs: number; danger: boolean;
  doctor: FoundDoctor | null; busy: boolean; onAway: () => void; onCancel: () => void; onContinue: () => void;
}) {
  useLang();
  const first = name.trim().split(/\s+/)[0] || 'you';
  const s = Math.max(0, Math.floor(waitedMs / 1000));
  const slow = minutes !== null && waitedMs > minutes * 60_000;
  const around = Math.min(online ?? 0, 6);
  const [bn, en] = slow
    ? ['একটু বেশি সময় লাগছে। চাইলে ডেস্কে ফিরেও অপেক্ষা করতে পারেন: ডাক্তার ধরলে সেখানে দেখা যাবে।', 'This is taking longer than usual. You can also wait in the background: the desk shows when a doctor answers.']
    : online
      ? [
        `${bnNum(online)} জন ডাক্তার অনলাইনে আছেন, তাঁদের কাছে কল যাচ্ছে।${minutes ? ` সাধারণত ${bnNum(minutes)} মিনিটের মধ্যে কেউ ধরেন।` : ''}`,
        `${online} doctor${online === 1 ? ' is' : 's are'} online and ringing now.${minutes ? ` Someone usually answers within ${minutes} minutes.` : ''}`,
      ]
      : online === 0
        ? ['আমাদের ডাক্তারদের ফোনে জানানো হচ্ছে। যিনি আগে ফাঁকা হবেন তিনিই ধরবেন, কাছেই থাকুন।', 'We are alerting our doctors on their phones. The first one free will answer, please stay close.']
        : ['আপনার উত্তর ডাক্তারদের কাছে যাচ্ছে।', 'Your answers are on their way to our doctors.'];
  return (
    <div className={`seek${doctor ? ' found' : ''}`} onClick={doctor ? onContinue : undefined}>
      {/* The whole screen goes on to the call once a doctor is found; this one button does not. */}
      <div className="seek-lang" onClick={(e) => e.stopPropagation()}><LangButton /></div>
      {code ? <span className="seek-code mono">{code}</span> : null}
      <div className="seek-radar" aria-hidden="true">
        <span className="seek-rings"><i /><i /><i /></span>
        <span className="seek-orbit">
          {Array.from({ length: around }, (_, i) => <span key={i} style={{ '--a': `${(360 / around) * i}deg`, '--i': i } as React.CSSProperties}><em><Stethoscope /></em></span>)}
        </span>
        <Face name={name} photo={photo} className="seek-face" />
        {doctor ? <Face name={doctor.name} photo={doctor.photoUrl} className="seek-face doc" /> : null}
        {doctor ? <span className="seek-joined"><Tick /></span> : null}
      </div>
      <div className="seek-say" role="status" key={doctor ? 'found' : 'seek'}>
        {doctor ? (
          <>
            <h1><Bi bn={`${doctor.name} এসে গেছেন`} en={`${doctor.name} is here`} /></h1>
            <p>{say(doctor.specialty)}, BMDC {doctor.bmdcNo}</p>
          </>
        ) : (
          <>
            <h1><Bi bn={`${first === 'you' ? 'আপনার' : `${first}-এর`} জন্য ডাক্তার খোঁজা হচ্ছে`} en={`Finding a doctor for ${first}`} /></h1>
            <p><Bi bn={bn} en={en} /></p>
          </>
        )}
      </div>
      {doctor ? <button type="button" className="seek-go" onClick={onContinue}><T>Start the call</T></button> : (
        <>
          <strong className="mono seek-timer" aria-hidden="true">{String(Math.floor(s / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</strong>
          {danger ? <p className="seek-alarm"><Bi
            bn={<>বিপদের লক্ষণ নিয়ে এখানে অপেক্ষা করবেন না। কর্মীদের জানান, বা <a href="tel:999">৯৯৯</a> নম্বরে কল করুন।</>}
            en={<>Do not wait here with danger signs. Tell the staff, or call <a href="tel:999">999</a>.</>}
          /></p> : null}
          <div className="seek-actions">
            <button type="button" onClick={onAway}><T>Wait in the background</T></button>
            <button type="button" disabled={busy} onClick={onCancel}><T>Cancel</T></button>
          </div>
        </>
      )}
    </div>
  );
}
