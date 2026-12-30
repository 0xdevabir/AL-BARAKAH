'use client';

import { Icon, Link, say, T, useLang } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AddressPicks, TimePicks, useDelivery } from '@/components/Delivery';
import { RxUpload, useRxUpload } from '@/components/RxUpload';
import { api, useApi } from '@/lib/api';
import { telHref, usePublicSettings } from '@/lib/settings';

/**
 * Order straight from a prescription photo: the pharmacy reads it, fills the order and calls
 * to confirm the price before packing. Payment is cash on delivery because the total is not known yet.
 */
export default function PrescriptionOrderPage() {
  useLang();
  const router = useRouter();
  const { user, ready } = useApi();
  const settings = usePublicSettings();
  const up = useRxUpload();
  const d = useDelivery(ready && !!user);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  async function place() {
    setBusy(true);
    setError('');
    try {
      const order = await api.post<{ id: string }>('/orders', {
        idempotencyKey,
        ...d.body,
        paymentMethod: 'COD',
        prescriptionKey: up.key,
        items: [],
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      router.replace(`/orders/${order.id}?placed=1`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const hotline = settings?.hotlines?.[0];
  const canPlace = !!up.key && !!d.address && d.timeOk && !busy;

  if (ready && !user) {
    return (
      <div className="page stack">
        <h1 className="title"><T>Order by prescription</T></h1>
        <section className="rx-hero">
          <span className="rx-glyph" aria-hidden="true"><Icon name="rx" size={34} /></span>
          <h2><T>Snap your prescription, we do the rest</T></h2>
          <p className="muted"><T>Our pharmacist reads it, packs every medicine and calls you with the price. Pay when it arrives.</T></p>
          <Link className="btn primary" href="/login?next=/prescription"><T>Sign in to upload</T></Link>
        </section>
      </div>
    );
  }

  return (
    <div className="page stack">
      <h1 className="title"><T>Order by prescription</T></h1>
      <p className="muted"><T>Upload a clear photo. A pharmacist fills the order and calls you to confirm before packing. Cash on delivery.</T></p>

      <RxUpload up={up} />

      <h2 className="section-title"><T>Deliver to</T></h2>
      {d.error ? <p className="error" role="alert">{d.error}</p> : null}
      <AddressPicks d={d} />

      <h2 className="section-title"><T>When</T></h2>
      <TimePicks d={d} />

      <label className="field">
        <span><T>Notes for the pharmacist</T></span>
        <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder={say('e.g. only the first page, 7 days of each')} />
      </label>

      {hotline ? (
        <p className="muted small">
          {say('Prefer to talk? Call')}{' '}<a href={telHref(hotline)}>{hotline}</a>.
        </p>
      ) : null}

      {error ? <p className="error" role="alert">{say(error)}</p> : null}

      <div className="dock">
        <span className="grow muted small"><T>We confirm the price by phone. You pay cash on delivery.</T></span>
        <button className="btn primary" type="button" disabled={!canPlace} onClick={() => void place()}>
          {busy ? <T>Sending…</T> : <T>Send order</T>}
        </button>
      </div>
    </div>
  );
}
