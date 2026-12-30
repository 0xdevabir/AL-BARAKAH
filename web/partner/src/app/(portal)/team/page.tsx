'use client';

import { confirmAction, fmtDay, haptic, invalidate, say, Sheet, SkeletonList, toast, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { useState } from 'react';
import { Face, Tick } from '@/components/Face';
import { Kiosks } from '@/components/Kiosks';
import { useMe } from '@/components/PortalShell';
import { api, useGet } from '@/lib/api';
import { normalisePhone, ROLE_LABEL, showPhone } from '@/lib/brand';
import type { Member } from '@/lib/team';

type Role = 'OWNER' | 'DESK';
const ACCESS: { value: Role; label: string; can: string }[] = [
  { value: 'DESK', label: 'Desk staff', can: 'Sends patients, looks up records and prints prescriptions.' },
  { value: 'OWNER', label: 'Admin', can: 'Everything at the desk, plus reports, bills, settings, kiosks and this team. Can add other admins.' },
];
const BLANK = { name: '', phone: '', partnerRole: 'DESK' as Role };

function Access({ value, onChange }: { value: Role; onChange: (r: Role) => void }) {
  useLang();
  return (
    <div className="access" role="radiogroup" aria-label={say('What they can do')}>
      {ACCESS.map((a) => (
        <button key={a.value} type="button" role="radio" aria-checked={value === a.value} onClick={() => { haptic('light'); onChange(a.value); }}>
          <strong>{say(a.label)}</strong><small>{say(a.can)}</small><Tick />
        </button>
      ))}
    </div>
  );
}

/** The centre's people and kiosks. Admins add staff, other admins and devices themselves. */
export default function TeamPage() {
  useLang();
  const me = useMe();
  const admin = me.user.partnerRole === 'OWNER';
  const { data: team, pending } = useGet<Member[]>('/partner/team', { staleMs: 30_000 });
  const [f, setF] = useState(BLANK);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<{ name: string; phone: string } | null>(null);
  const [edit, setEdit] = useState<(Member & { partnerRole: Role }) | null>(null);
  const [busy, setBusy] = useState(false);
  const people = team?.filter((m) => m.partnerRole !== 'KIOSK') ?? [];

  async function attempt(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      invalidate('/partner/team');
      haptic('success');
      return true;
    } catch (err) {
      toast((err as Error).message, 'bad');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const phone = normalisePhone(f.phone);
    if (!phone) return toast('Enter an 11-digit mobile number, like 01712 345678', 'bad');
    if (!(await attempt(() => api.post('/partner/team', { ...f, phone })))) return;
    setAdded({ name: f.name.trim(), phone });
    setF(BLANK);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const self = edit.id === me.user.id;
    const ok = await attempt(() => api.patch(`/partner/team/${edit.id}`, { name: edit.name.trim(), ...(self ? {} : { partnerRole: edit.partnerRole }) }));
    if (!ok) return;
    if (self) invalidate('/partner/me');
    toast('Saved');
    setEdit(null);
  }

  async function remove(m: Member) {
    setEdit(null);
    if (!(await confirmAction({ title: say`Remove ${m.name}?`, message: 'They are signed out and can no longer use this desk. Visits they sent stay in the history.', confirm: 'Remove', destructive: true }))) return;
    await attempt(() => api.del(`/partner/team/${m.id}`));
  }

  const close = () => { setAdding(false); setAdded(null); };
  const first = added?.name.split(/\s+/)[0];
  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">{say('Team')}</h1>
          <p className="muted">{say('Everyone here signs in with their own phone and password.')}</p>
        </div>
        {admin ? <button type="button" className="btn primary" onClick={() => setAdding(true)}>{say('Add someone')}</button> : null}
      </div>
      {pending && !team ? <SkeletonList rows={3} /> : null}
      {team ? (
        <ul className="people team-list">
          {people.map((m) => (
            <li key={m.id}>
              <div>
                <Face name={m.name} className={`person-face ${m.partnerRole === 'OWNER' ? 'owner' : ''}`} />
                <span className="grow">
                  <strong>{m.name || showPhone(m.phone)}{m.id === me.user.id ? ` (${say('you')})` : ''}</strong>
                  <small>{showPhone(m.phone)}</small>
                  <small>{say`${ROLE_LABEL[m.partnerRole]} since ${fmtDay(m.createdAt)}`}</small>
                </span>
              </div>
              {admin ? <button type="button" className="person-go" aria-label={say`Edit ${m.name}`} onClick={() => setEdit({ ...m, partnerRole: m.partnerRole as Role })}>{say('Edit')}</button> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {admin && team ? <Kiosks kiosks={team.filter((m) => m.partnerRole === 'KIOSK')} /> : null}
      {!admin ? <p className="muted small">{say('Ask one of your centre’s admins to add or remove people.')}{' '}<Link href="/desk">{say('Back to the desk')}</Link></p> : null}

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={say('Edit')}>
        {edit ? (
          <form className="stack" onSubmit={(e) => void saveEdit(e)}>
            <label className="field">{say('Full name')}<input className="input" required minLength={2} maxLength={80} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoComplete="off" /></label>
            {edit.id === me.user.id
              ? <p className="muted small">{say('Another admin can change your access or remove you.')}</p>
              : <Access value={edit.partnerRole} onChange={(partnerRole) => setEdit({ ...edit, partnerRole })} />}
            <button className="btn primary block" disabled={busy}>{busy ? say('Saving…') : say('Save')}</button>
            {edit.id === me.user.id ? null : <button type="button" className="btn block danger" onClick={() => void remove(edit)}>{say`Remove ${edit.name.split(/\s+/)[0]}`}</button>}
          </form>
        ) : null}
      </Sheet>

      <Sheet open={adding} onClose={close} title={added ? say`${first} is on the team` : say('Add someone')}>
        {added ? (
          <div className="stack team-added">
            <span className="team-hello"><Face name={added.name} /><Tick /></span>
            <p>{say`Tell ${first} how to sign in the first time:`}</p>
            <ol>
              <li>{say('Open')}{' '}<b>{say('barakabari.com/login')}</b>.</li>
              <li>{say('Enter')}{' '}<b>{showPhone(added.phone)}</b>{' '}{say('and the code we text to it.')}</li>
              <li>{say('Choose a password. The portal opens by itself.')}</li>
            </ol>
            <p className="muted small">{say`If this number already has a BarakaBari account, ${first} signs in with that password.`}</p>
            <button type="button" className="btn primary block" onClick={close}>{say('Done')}</button>
          </div>
        ) : (
          <form className="stack" onSubmit={(e) => void add(e)}>
            <label className="field">{say('Full name')}<input className="input" required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" /></label>
            <label className="field">{say('Mobile number')}<input className="input" required type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01712 345678" autoComplete="off" /></label>
            <Access value={f.partnerRole} onChange={(partnerRole) => setF({ ...f, partnerRole })} />
            <button className="btn primary block" disabled={busy}>{busy ? say('Adding…') : say('Add to team')}</button>
          </form>
        )}
      </Sheet>
    </div>
  );
}
