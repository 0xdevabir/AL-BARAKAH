'use client';

import { confirmAction, fmtDay, haptic, invalidate, Sheet, SkeletonList, toast } from '@albarakah/ui';
import Link from 'next/link';
import { useState } from 'react';
import { Face, Tick } from '@/components/Face';
import { useMe } from '@/components/PortalShell';
import { api, useGet } from '@/lib/api';
import { normalisePhone, showPhone } from '@/lib/brand';

interface Member { id: string; name: string; phone: string; partnerRole: 'OWNER' | 'DESK'; isActive: boolean; createdAt: string }

const ACCESS: { value: Member['partnerRole']; label: string; can: string }[] = [
  { value: 'DESK', label: 'Desk', can: 'Sends patients, looks up records and prints prescriptions.' },
  { value: 'OWNER', label: 'Owner', can: 'Everything at the desk, plus reports, bills and this team.' },
];
const BLANK = { name: '', phone: '', partnerRole: 'DESK' as Member['partnerRole'] };

/** The people who use this desk. Owners add desk staff themselves; each signs in with their own phone. */
export default function TeamPage() {
  const me = useMe();
  const owner = me.user.partnerRole === 'OWNER';
  const { data: team, pending } = useGet<Member[]>('/partner/team', { staleMs: 30_000 });
  const [f, setF] = useState(BLANK);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<{ name: string; phone: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const phone = normalisePhone(f.phone);
    if (!phone) return toast('Enter an 11-digit mobile number, like 01712 345678', 'bad');
    setBusy(true);
    try {
      await api.post('/partner/team', { ...f, phone });
      invalidate('/partner/team');
      haptic('success');
      setAdded({ name: f.name.trim(), phone });
      setF(BLANK);
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function remove(m: Member) {
    if (!(await confirmAction({ title: `Remove ${m.name}?`, message: 'They are signed out and can no longer use this desk. Sessions they sent stay in the history.', confirm: 'Remove', destructive: true }))) return;
    try {
      await api.del(`/partner/team/${m.id}`);
      invalidate('/partner/team');
    } catch (err) {
      toast((err as Error).message, 'bad');
    }
  }

  const close = () => { setAdding(false); setAdded(null); };
  const first = added?.name.split(/\s+/)[0];
  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">Team</h1>
          <p className="muted">Everyone here signs in with their own phone and password.</p>
        </div>
        {owner ? <button type="button" className="btn primary" onClick={() => setAdding(true)}>Add someone</button> : null}
      </div>
      {pending && !team ? <SkeletonList rows={3} /> : null}
      {team ? (
        <ul className="people team-list">
          {team.map((m) => (
            <li key={m.id}>
              <div>
                <Face name={m.name} className={`person-face ${m.partnerRole === 'OWNER' ? 'owner' : ''}`} />
                <span className="grow">
                  <strong>{m.name || showPhone(m.phone)}{m.id === me.user.id ? ' (you)' : ''}</strong>
                  <small>{showPhone(m.phone)}</small>
                  <small>{m.partnerRole === 'OWNER' ? 'Owner' : 'Desk'} since {fmtDay(m.createdAt)}</small>
                </span>
              </div>
              {owner && m.id !== me.user.id ? <button type="button" className="person-go danger" aria-label={`Remove ${m.name}`} onClick={() => void remove(m)}>Remove</button> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!owner ? <p className="muted small">Ask your centre&rsquo;s owner to add or remove people. <Link href="/desk">Back to the desk</Link></p> : null}

      <Sheet open={adding} onClose={close} title={added ? `${first} is on the team` : 'Add someone'}>
        {added ? (
          <div className="stack team-added">
            <span className="team-hello"><Face name={added.name} /><Tick /></span>
            <p>Tell {first} how to sign in the first time:</p>
            <ol>
              <li>Open <b>barakabari.com/login</b> and choose <b>Create account</b>.</li>
              <li>Enter <b>{showPhone(added.phone)}</b> and the code we text to it.</li>
              <li>Choose a password. The desk opens by itself.</li>
            </ol>
            <p className="muted small">If this number already has a BarakaBari account, {first} signs in with that password.</p>
            <button type="button" className="btn primary block" onClick={close}>Done</button>
          </div>
        ) : (
          <form className="stack" onSubmit={(e) => void add(e)}>
            <label className="field">Full name<input className="input" required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" /></label>
            <label className="field">Mobile number<input className="input" required type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01712 345678" autoComplete="off" /></label>
            <div className="access" role="radiogroup" aria-label="What they can do">
              {ACCESS.map((a) => (
                <button key={a.value} type="button" role="radio" aria-checked={f.partnerRole === a.value} onClick={() => { haptic('light'); setF({ ...f, partnerRole: a.value }); }}>
                  <strong>{a.label}</strong><small>{a.can}</small><Tick />
                </button>
              ))}
            </div>
            <button className="btn primary block" disabled={busy}>{busy ? 'Adding…' : 'Add to team'}</button>
          </form>
        )}
      </Sheet>
    </div>
  );
}
