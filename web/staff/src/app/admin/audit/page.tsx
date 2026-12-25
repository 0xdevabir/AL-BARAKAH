'use client';

import { Chips, EmptyState, fmtTime, fmtWhen, Icon, LargeTitle, SkeletonList } from '@albarakah/ui';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { message } from '@/lib/app';
import { type AuditEntry, auditFacts, auditIcon, auditSentence } from '@/lib/audit';

/** Each filter is a list of the action names it covers. */
const FILTERS = [
  { value: '', label: 'Everything' },
  { value: 'order,prescription', label: 'Orders' },
  { value: 'payment,rider,expense,doctor.payout,doctor.ledger,partner.invoice', label: 'Money' },
  { value: 'medicine,batch', label: 'Catalog and stock' },
  { value: 'doctor,consultation,meeting,rx', label: 'Doctors and visits' },
  { value: 'organization,partner', label: 'Partners' },
  { value: 'staff', label: 'Team' },
  { value: 'settings,mail', label: 'Settings and mail' },
];
const DHAKA = { timeZone: 'Asia/Dhaka' } as const;
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', DHAKA);
function dayName(key: string) {
  if (key === dayKey(new Date().toISOString())) return 'Today';
  if (key === dayKey(new Date(Date.now() - 86_400_000).toISOString())) return 'Yesterday';
  return new Date(`${key}T12:00:00+06:00`).toLocaleDateString('en-GB', { ...DHAKA, weekday: 'long', day: 'numeric', month: 'long' });
}
const ROLE: Record<string, string> = { ADMIN: 'admin', RIDER: 'rider', DOCTOR: 'doctor', PARTNER: 'partner', CUSTOMER: 'patient' };

export default function AuditPage() {
  const [action, setAction] = useState('');
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef('');

  async function load(before?: string) {
    asked.current = action;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (action) qs.set('action', action);
      if (before) qs.set('before', before);
      const r = await api.get<{ items: AuditEntry[]; next: string | null }>(`/admin/audit?${qs}`);
      // A slow answer to an earlier filter must not replace the current one.
      if (asked.current !== action) return;
      setItems((prev) => (before && prev ? [...prev, ...r.items] : r.items));
      setNext(r.next);
      setError(null);
    } catch (err) {
      if (asked.current === action) setError(message(err));
    } finally {
      if (asked.current === action) setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);

  const days = new Map<string, AuditEntry[]>();
  for (const e of items ?? []) {
    const k = dayKey(e.createdAt);
    days.set(k, [...(days.get(k) ?? []), e]);
  }

  return (
    <>
      <LargeTitle sub="Who changed what, and when. Nobody can edit this list.">Audit log</LargeTitle>
      <Chips label="Show" value={action} onChange={setAction} options={FILTERS} />
      {error ? <p className="error">{error}</p> : null}
      {!items && loading ? <SkeletonList rows={8} /> : null}
      {items && !items.length ? <EmptyState icon="shield" title="Nothing recorded here yet" /> : null}
      {items?.length ? (
        <div key={items[0]!.id + action} className={`tab-in audit${loading && !next ? ' stale' : ''}`}>
          {[...days].map(([day, entries]) => (
            <section key={day}>
              <h2 className="notes-day">{dayName(day)}</h2>
              <div className="group cv">
                {entries.map((e) => <Row key={e.id} e={e} />)}
              </div>
            </section>
          ))}
        </div>
      ) : null}
      {next ? (
        <button className="btn block" style={{ marginTop: 14 }} disabled={loading} onClick={() => void load(next)}>
          {loading ? 'Loading…' : 'Show older'}
        </button>
      ) : null}
    </>
  );
}

function Row({ e }: { e: AuditEntry }) {
  const [open, setOpen] = useState(false);
  const facts = auditFacts(e);
  return (
    <div className={`audit-row${open ? ' open' : ''}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="cell-icon"><Icon name={auditIcon(e)} size={17} /></span>
        <span className="cell-main">
          <strong>{auditSentence(e)}</strong>
          <span className="cell-sub">{e.actor ? `${e.actor.name}, ${ROLE[e.actor.role] ?? e.actor.role.toLowerCase()}` : 'Done by the system'}</span>
        </span>
        <time className="muted small tnum" dateTime={e.createdAt}>{fmtTime(e.createdAt)}</time>
        <Icon name="down" size={15} />
      </button>
      <div className="fold" inert={!open}>
        <div>
          <dl className="kv">
            <dt>When</dt><dd>{fmtWhen(e.createdAt)}</dd>
            {e.actor?.phone ? <><dt>Phone</dt><dd>{e.actor.phone}</dd></> : null}
            {facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}
            {e.entityId ? <><dt>Record number</dt><dd className="mono">{e.entityId}</dd></> : null}
          </dl>
        </div>
      </div>
    </div>
  );
}
