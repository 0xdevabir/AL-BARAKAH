'use client';

import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { useEffect, useState } from 'react';
import { haptic } from './feedback.js';

export interface KioskIssued { kiosk: { id: string; name: string }; code: string; expiresAt: string; qrSvg: string }

/**
 * Signs a shared device in: scan with it, or type the code on it. Shown once, to an admin, and turns into a tick
 * by itself when the device has used the code.
 */
export function KioskCode({ issued, paired, onNew, onDone }: { issued: KioskIssued; paired: boolean; onNew: () => void; onDone: () => void }) {
  useLang();
  const [now, setNow] = useState(() => Date.now());
  // Counted from when it appeared, so a device clock that is wrong does not matter.
  const [until, setUntil] = useState(0);
  useEffect(() => {
    setUntil(Date.now() + 600_000);
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [issued.code]);
  useEffect(() => { if (paired) haptic('success'); }, [paired]);

  const left = Math.max(0, Math.ceil((until - now) / 1000));
  if (paired) {
    return (
      <div className="kc kc-done" role="status">
        <span className="kc-tick" aria-hidden="true"><svg viewBox="0 0 24 24"><path pathLength={1} d="m5.5 12.5 4.3 4.3 8.7-9.3" /></svg></span>
        <strong>{say`${issued.kiosk.name} is ready`}</strong>
        <p>{say('The start screen is open on the device. It stays signed in until you remove it here or make a new code.')}</p>
        <button type="button" className="btn primary block" onClick={onDone}>{say('Done')}</button>
      </div>
    );
  }
  if (until && !left) {
    return (
      <div className="kc kc-done">
        <strong>{say('This code has run out')}</strong>
        <p>{say('Codes work for 10 minutes and only once.')}</p>
        <button type="button" className="btn primary block" onClick={onNew}>{say('Make a new code')}</button>
      </div>
    );
  }
  return (
    <div className="kc">
      <div className="kc-qr" role="img" aria-label={say('QR code that signs the kiosk in')} dangerouslySetInnerHTML={{ __html: issued.qrSvg }} />
      <div className="kc-how">
        <p>{say('Scan this with the tablet’s camera. Or open')}{' '}<b>{say('barakabari.com/login')}</b>{' '}{say('on it, tap')}{' '}<b>{say('Set up a kiosk')}</b>{say(', and type:')}</p>
        <p className="kc-code" aria-label={say`Code ${issued.code.split('').join(' ')}`}>
          {[issued.code.slice(0, 4), issued.code.slice(4)].map((part, p) => (
            <span key={p}>{part.split('').map((c, i) => <b key={i} style={{ animationDelay: `${(p * 4 + i) * 45}ms` }}>{c}</b>)}</span>
          ))}
        </p>
        <p className="kc-wait"><i aria-hidden="true" />{say`Waiting for the device. The code works for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} more.`}</p>
      </div>
    </div>
  );
}
