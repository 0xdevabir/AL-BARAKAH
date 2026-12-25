'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PushAsk } from '@/components/PushAsk';

/** The whole screen while every suitable doctor's device rings. Closing it leaves the request running. */
export function Seeking({ since, minutes, photoUrl, initial, areaLabel, onHide }: {
  since: string | null; minutes: number; photoUrl?: string | null; initial: string; areaLabel?: string | null; onHide: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);
  const sec = since ? Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000)) : 0;
  const late = sec > minutes * 60;
  return createPortal(
    <div className="seeking">
      <div className="seeking-radar" aria-hidden="true">
        <i /><i /><i />
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link */}
        <span className="seeking-face">{photoUrl ? <img src={photoUrl} alt="" /> : initial}</span>
      </div>
      <h1 role="status">Finding your doctor</h1>
      <p>
        {late
          ? 'This is taking longer than usual. We are still ringing doctors, and you are refunded automatically if nobody can take the call.'
          : `Every ${areaLabel ? `${areaLabel.toLowerCase()} ` : ''}doctor online is being rung now. Someone usually answers within ${minutes} minutes.`}
      </p>
      <strong className="seeking-time" aria-hidden="true">{String(Math.floor(sec / 60)).padStart(2, '0')}:{String(sec % 60).padStart(2, '0')}</strong>
      <PushAsk className="seeking-push" text="Leaving this screen? Let your phone ring when the doctor calls." />
      <button type="button" className="seeking-hide" onClick={onHide}>Details or cancel</button>
    </div>,
    document.body,
  );
}
