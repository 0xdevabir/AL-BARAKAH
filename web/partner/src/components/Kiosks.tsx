'use client';

import { chooseAction, confirmAction, fmtDay, invalidate, KioskCode, type KioskIssued, promptText, say, Sheet, toast, useLang } from '@albarakah/ui';
import { useState } from 'react';
import { api, useGet } from '@/lib/api';
import { since } from '@/lib/brand';
import type { Member } from '@/lib/team';

const Tablet = () => <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M10.5 17.5h3" /></svg>;

function lastUsed(at?: string | null) {
  if (!at) return say('Signed in');
  const minutes = (Date.now() - new Date(at).getTime()) / 60_000;
  if (minutes < 3) return say('Signed in, in use now');
  return minutes < 1440 ? say`Signed in, last used ${since(at)} ago` : say`Signed in, last used ${fmtDay(at)}`;
}

/** The centre's shared devices, with what each one is doing and the code that signs a device in. For admins. */
export function Kiosks({ kiosks }: { kiosks: Member[] }) {
  useLang();
  const [name, setName] = useState<string | null>(null);
  const [issued, setIssued] = useState<(KioskIssued & { seen: string | null }) | null>(null);
  const [busy, setBusy] = useState(false);
  // While a code is on screen, look for the device that used it.
  const { data: team } = useGet<Member[]>(issued ? '/partner/team' : null, { staleMs: 0, pollMs: 2500 });
  const k = team?.find((m) => m.id === issued?.kiosk.id);
  const paired = !!issued && !!k?.signedIn && !k.codeOpen && k.lastSeenAt !== issued.seen;

  const refresh = () => { invalidate('/partner/team'); invalidate('/partner/overview'); };
  async function attempt(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      refresh();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }
  const code = (m: { id: string; lastSeenAt?: string | null }) =>
    attempt(async () => setIssued({ ...(await api.post<KioskIssued>(`/partner/kiosks/${m.id}/code`, {})), seen: m.lastSeenAt ?? null }));
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      setIssued({ ...(await api.post<KioskIssued>('/partner/kiosks', { name: (name ?? '').trim() })), seen: null });
      setName(null);
    });
  };

  async function more(m: Member) {
    const pick = await chooseAction(m.name, [{ value: 'code', label: m.signedIn ? say('Move to another device') : say('Get a sign-in code') }, { value: 'rename', label: say('Rename') }, { value: 'remove', label: say('Remove'), destructive: true }]);
    if (pick === 'code') return code(m);
    if (pick === 'rename') {
      const next = await promptText({ title: 'Rename this kiosk', placeholder: 'Reception tablet', initial: m.name, confirm: 'Rename' });
      if (next?.trim()) return attempt(() => api.patch(`/partner/team/${m.id}`, { name: next.trim() }));
    }
    if (pick === 'remove' && await confirmAction({ title: say`Remove ${m.name}?`, message: 'The device is signed out straight away. Visits made on it stay in the history.', confirm: 'Remove', destructive: true })) {
      return attempt(() => api.del(`/partner/team/${m.id}`));
    }
  }

  const close = () => { setName(null); setIssued(null); refresh(); };
  return (
    <section>
      <h2 className="group-title">{say('Kiosks')}{' '}<small>{say`Shared devices ${kiosks.length ? '' : say('patients use themselves')}`}</small></h2>
      <ul className="kiosks">
        {kiosks.map((m) => (
          <li key={m.id} className={m.signedIn ? 'on' : ''}>
            <span className="kiosk-screen"><Tablet /></span>
            <span className="grow">
              <strong>{m.name}</strong>
              <small>{m.signedIn ? (lastUsed(m.lastSeenAt)) : say('Not signed in on a device')}</small>
            </span>
            {m.signedIn ? null : <button type="button" className="person-go" disabled={busy} onClick={() => void code(m)}>{say('Get code')}</button>}
            <button type="button" className="dots" aria-label={say`Options for ${m.name}`} onClick={() => void more(m)}><i /><i /><i /></button>
          </li>
        ))}
        <li className="kiosk-add">
          <button type="button" onClick={() => setName('')}><span className="kiosk-screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12" /></svg></span>{say('Add a kiosk')}</button>
        </li>
      </ul>

      <Sheet open={name !== null || !!issued} onClose={close} title={paired ? say('All set') : issued ? say`Sign in ${issued.kiosk.name}` : say('Add a kiosk')}>
        {issued ? <KioskCode key={issued.kiosk.id} issued={issued} paired={paired} onNew={() => void code({ id: issued.kiosk.id, lastSeenAt: k?.lastSeenAt ?? issued.seen })} onDone={close} /> : (
          <form className="stack" onSubmit={add}>
            <p className="muted">{say('A tablet or computer that patients use to see a doctor. It opens only that screen: no records, bills or settings.')}</p>
            <label className="field">{say('Name')}<input className="input" required minLength={2} maxLength={40} placeholder={say('Reception tablet')} value={name ?? ''} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
            <button className="btn primary block" disabled={busy}>{busy ? say('Making the code…') : say('Get its sign-in code')}</button>
          </form>
        )}
      </Sheet>
    </section>
  );
}
