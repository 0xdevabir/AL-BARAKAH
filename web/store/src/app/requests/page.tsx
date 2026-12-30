'use client';

import { Back, fmtRelative, haptic, Icon, invalidate, Link, plural, say, T, toast, useLang } from '@albarakah/ui';
import { useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState } from 'react';
import { Stepper } from '@/components/Stepper';
import { api, useApi, useGet } from '@/lib/api';

interface Request { id: string; name: string; qty: number; note: string | null; status: 'OPEN' | 'SOURCING' | 'FULFILLED' | 'CLOSED'; createdAt: string }

const STEPS = ['OPEN', 'SOURCING', 'FULFILLED'] as const;
const STATUS: Record<Request['status'], { label: string; tone: string; says: string }> = {
  OPEN: { label: 'Received', tone: '', says: 'Our pharmacy is checking suppliers.' },
  SOURCING: { label: 'On order', tone: 'warn', says: 'We found a supplier. We will tell you when it arrives.' },
  FULFILLED: { label: 'In stock now', tone: 'ok', says: 'Ready to order.' },
  CLOSED: { label: 'Closed', tone: 'off', says: 'We could not get this one. Your doctor can suggest another brand.' },
};

function RequestsInner() {
  useLang();
  const params = useSearchParams();
  const { user, ready } = useApi();
  const [name, setName] = useState(params.get('name') ?? '');
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<HTMLHeadingElement>(null);
  const medicineId = params.get('id') ?? undefined;
  const { data: mine } = useGet<Request[]>(user ? '/medicine-requests' : null, { staleMs: 30_000 });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/medicine-requests', { name: name.trim(), qty, ...(medicineId && name === params.get('name') ? { medicineId } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
      haptic('success');
      toast('Request sent. We will let you know when it is in stock.');
      setName('');
      setNote('');
      setQty(1);
      invalidate('/medicine-requests');
      list.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const head = (
    <>
      <Back href="/search"><T>Pharmacy</T></Back>
      <h1 className="title"><T>Request a medicine</T></h1>
      <p className="muted lead"><T>Can’t find it, or it’s out of stock? Our pharmacy will look for it, usually within 1 to 2 days.</T></p>
    </>
  );

  if (ready && !user) {
    return (
      <div className="page stack screen">
        {head}
        <Link className="btn primary block" href={`/login?next=${encodeURIComponent('/requests' + (params.toString() ? `?${params}` : ''))}`}><T>Sign in to ask</T></Link>
      </div>
    );
  }

  return (
    <div className="page stack screen">
      {head}
      <form className="card ask" onSubmit={(e) => void submit(e)}>
        <label className="field"><T>Medicine name and strength</T>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} placeholder={say('e.g. Rivotril 0.5 mg')} />
        </label>
        <div className="ask-qty">
          <span><T>Packs needed</T></span>
          <Stepper min={1} qty={qty} label={say('packs')} onChange={setQty} />
        </div>
        <label className="field"><T>Anything we should know (optional)</T>
          <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={say('e.g. Another brand is fine')} />
        </label>
        {error ? <p className="error" role="alert">{say(error)}</p> : null}
        <button className="btn primary block" type="submit" disabled={busy || name.trim().length < 2}>{busy ? <T>Sending…</T> : <T>Send request</T>}</button>
      </form>
      {mine?.length ? (
        <>
          <h2 className="visit-h" ref={list}><T>Your requests</T></h2>
          <ul className="asked">
            {mine.map((r) => {
              const at = STEPS.indexOf(r.status as 'OPEN');
              const s = STATUS[r.status];
              return (
                <li key={r.id} className="card">
                  <span className="row between">
                    <strong>{r.name}</strong>
                    <span className={`chip ${s.tone}`}><T line>{s.label}</T></span>
                  </span>
                  {at >= 0 ? <span className="order-steps three" aria-hidden="true">{STEPS.map((st, i) => <i key={st} className={i <= at ? 'on' : undefined} />)}</span> : null}
                  <span className="muted small">{say`${s.says} You asked for ${plural(r.qty, 'pack')} ${fmtRelative(r.createdAt)}.`}</span>
                  {r.status === 'FULFILLED' ? <Link className="btn small primary" href={`/search?q=${encodeURIComponent(r.name)}`}><Icon name="search" size={16} /><T>Find it in the pharmacy</T></Link> : null}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}

export default function RequestsPage() {
  return (
    <Suspense fallback={<div className="page muted"><T>Loading…</T></div>}>
      <RequestsInner />
    </Suspense>
  );
}
