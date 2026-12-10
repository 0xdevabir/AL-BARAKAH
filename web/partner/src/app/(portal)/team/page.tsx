'use client';

import { confirmAction, fmtDay, invalidate, Segmented, SkeletonList, toast } from '@albarakah/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useMe } from '@/components/PortalShell';
import { api, useGet } from '@/lib/api';
import { normalisePhone } from '@/lib/brand';

interface Member { id: string; name: string; phone: string; partnerRole: 'OWNER' | 'DESK'; isActive: boolean; createdAt: string }

/** The people who use this desk. Owners add desk staff themselves; each signs in with their own phone. */
export default function TeamPage() {
  const me = useMe();
  const owner = me.user.partnerRole === 'OWNER';
  const { data: team, pending } = useGet<Member[]>('/partner/team', { staleMs: 30_000 });
  const [f, setF] = useState({ name: '', phone: '', partnerRole: 'DESK' as Member['partnerRole'] });
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const phone = normalisePhone(f.phone);
    if (!phone) return toast('Enter a Bangladeshi mobile number', 'bad');
    setBusy(true);
    try {
      await api.post('/partner/team', { ...f, phone });
      invalidate('/partner/team');
      toast(`${f.name} can now sign in at barakabari.com/login`);
      setF({ name: '', phone: '', partnerRole: 'DESK' });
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

  return (
    <div className="page stack">
      <div>
        <h1 className="h1">Team</h1>
        <p className="muted">Everyone signs in with their own phone and password at <span className="mono">barakabari.com/login</span>.</p>
      </div>
      {pending && !team ? <SkeletonList rows={3} /> : null}
      {team ? (
        <ul className="team">
          {team.map((m, i) => (
            <li key={m.id} style={{ animationDelay: `${i * 40}ms` }}>
              <span className="ticket-avatar">{(m.name || '?').slice(0, 1).toUpperCase()}</span>
              <span className="grow" style={{ minWidth: 0 }}>
                <strong>{m.name}{m.id === me.user.id ? <small> (you)</small> : null}</strong>
                <small className="mono">{m.phone} · since {fmtDay(m.createdAt)}</small>
              </span>
              <span className={`role-chip ${m.partnerRole === 'OWNER' ? 'owner' : ''}`}>{m.partnerRole === 'OWNER' ? 'Owner' : 'Desk'}</span>
              {owner && m.id !== me.user.id ? <button type="button" className="btn small ghost danger" onClick={() => void remove(m)}>Remove</button> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {owner ? (
        <form className="card-soft stack" onSubmit={(e) => void add(e)}>
          <h3>Add someone</h3>
          <div className="np-two">
            <label className="field">Name<input className="input" required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nurse Fatema" /></label>
            <label className="field">Phone<input className="input" required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01712 345678" /></label>
          </div>
          <div className="field">
            Access
            <Segmented label="Access" value={f.partnerRole} onChange={(v) => setF({ ...f, partnerRole: v })} options={[{ value: 'DESK', label: 'Desk · send patients' }, { value: 'OWNER', label: 'Owner · also team & reports' }]} />
          </div>
          <button className="btn primary brand-btn" disabled={busy}>{busy ? 'Adding…' : 'Add to team'}</button>
        </form>
      ) : <p className="muted small">Ask your centre&rsquo;s owner to add or remove people. <Link href="/desk">Back to the desk</Link></p>}
    </div>
  );
}
