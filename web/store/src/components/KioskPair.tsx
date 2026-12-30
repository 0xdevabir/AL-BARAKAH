'use client';

import { ApiError, Bi, haptic, say, T, useLang } from '@albarakah/ui';
import { useRef, useState } from 'react';
import { LoginFrame } from '@/components/LoginFrame';
import { useApi } from '@/lib/api';

const LENGTH = 8;
const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, LENGTH);

/**
 * Turns this device into a medical centre's kiosk with the code its admin was shown. A typed code is used as soon as
 * it is complete; a scanned one waits for a tap, because the person scanning may be holding their own phone.
 */
export function KioskPair({ scanned, onPaired, onCancel }: { scanned: string; onPaired: (u: { role: string }) => void; onCancel: () => void }) {
  useLang();
  const { api, user } = useApi();
  const [code, setCode] = useState(() => clean(scanned));
  const [state, setState] = useState<'' | 'busy' | 'bad' | 'done'>('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function pair(c: string) {
    if (state === 'busy' || c.length !== LENGTH) return;
    setState('busy');
    setError('');
    try {
      const u = await api.pairKiosk(c);
      haptic('success');
      setState('done');
      // Long enough to see that it worked.
      setTimeout(() => onPaired(u), 900);
    } catch (err) {
      setState('bad');
      setError(err instanceof ApiError ? err.message : 'Could not reach BarakaBari. Check the connection and try again.');
      setTimeout(() => input.current?.select(), 50);
    }
  }

  return (
    <LoginFrame
      step={state === 'done' ? 'kiosk-done' : 'kiosk'}
      title={state === 'done' ? <T>This device is ready</T> : <T>Set up a kiosk</T>}
      blurb={state === 'done' ? <Bi bn="আপনার সেন্টারের শুরুর পাতা খুলছে।" en="Opening your medical centre’s start screen." /> : scanned
            ? <Bi bn="এই যন্ত্রটি সেন্টারের কিয়স্ক হবে, রোগীরা ব্যবহার করবেন। নিজের ফোনে নয়, সেন্টারের ট্যাবলেটে করুন।" en="This device will become your medical centre’s kiosk, and patients will use it. Do this on the shared tablet, not on your own phone." />
            : <Bi bn="সেন্টারে রোগীদের জন্য রাখা ট্যাবলেট বা কম্পিউটারে করুন। কোডটি সেন্টারের অ্যাডমিন Team পাতায় পাবেন।" en="For a tablet or computer patients share at a medical centre. Your centre’s admin finds the code under Team." />}
    >
      <form className="login-form" onSubmit={(e) => { e.preventDefault(); void pair(code); }}>
        <div className={`pair-code ${state}`}>
          <input
            ref={input} value={code} aria-label={say('Kiosk code, 8 letters and numbers')} autoFocus={!scanned} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
            readOnly={state === 'busy' || state === 'done'} aria-invalid={state === 'bad' || undefined}
            onChange={(e) => { const c = clean(e.target.value); setCode(c); if (state === 'bad') { setState(''); setError(''); } if (c.length === LENGTH) void pair(c); }}
          />
          {Array.from({ length: LENGTH }, (_, i) => <span key={i} aria-hidden="true" data-at={i === Math.min(code.length, LENGTH - 1) || undefined} style={{ '--i': i } as React.CSSProperties}>{code[i] ? <b>{code[i]}</b> : null}</span>)}
        </div>
        {error ? <div className="login-error" role="alert"><p>{say(error)}</p></div> : null}
        {user && scanned && state !== 'done' ? <p className="muted small">{say('You will be signed out of your own account on this device.')}</p> : null}
        <button type="submit" className="btn primary block" disabled={code.length !== LENGTH || state === 'busy' || state === 'done'}>
          {state === 'busy' ? say('Checking the code…') : state === 'done' ? say('Ready') : <T>Make this a kiosk</T>}
        </button>
        {state === 'done' ? null : <div className="login-links"><button type="button" className="link-btn" data-back onClick={onCancel}><T>Sign in with a phone number instead</T></button></div>}
      </form>
    </LoginFrame>
  );
}
