'use client';

import { T, toast, usePush } from '@albarakah/ui';
import { api, useApi } from '@/lib/api';

/** Offers to ring this device for calls and messages from the doctor. Shows nothing once it is on, or where it can't work. */
export function PushAsk({ text, className = 'notice row' }: { text: string; className?: string }) {
  const { user } = useApi();
  const push = usePush(api, !!user, '/sw.js', '/');
  if (push.state !== 'off') return null;
  return (
    <div className={className} style={{ gap: 10 }}>
      <span className="grow">{text}</span>
      <button type="button" className="btn small primary" disabled={push.busy} onClick={() => void push.enable().then((ok) => ok && toast('This device will ring'))}><T>Turn on</T></button>
    </div>
  );
}
