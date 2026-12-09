'use client';

import { CallCard, EmptyState, fmtDay, fmtTime, LargeTitle, type Meeting, SearchField, Segmented, SkeletonList, statusLabel, statusTone } from '@albarakah/ui';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { BookingSheet } from '@/components/Consult';
import { Icon } from '@/components/Icon';
import { api, useGet } from '@/lib/api';
import { type Booking, canClose, CHANNEL, patientOf } from '@/lib/doctor';

export default function DoctorBookings() {
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim().toLowerCase());
  const { data, pending } = useGet<Booking[]>(`/doctor/bookings?scope=${scope}`, { pollMs: scope === 'upcoming' ? 60_000 : undefined });
  const { data: calls } = useGet<Meeting[]>('/doctor/meetings', { staleMs: 30_000, pollMs: 60_000 });
  const { data: unread } = useGet<{ byConsultation: Record<string, number> }>('/chat/unread', { staleMs: 20_000, pollMs: 60_000 });
  const [open, setOpen] = useState<Booking | null>(null);

  // Inbox links and call alerts open a booking straight from the address: /doctor/bookings?id=…
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) return;
    void api.get<Booking>(`/doctor/bookings/${id}`).then(setOpen).catch(() => undefined);
  }, []);

  const groups = useMemo(() => {
    const m = new Map<string, Booking[]>();
    for (const b of data ?? []) {
      if (query && !`${patientOf(b)} ${b.organization?.name ?? ''} ${b.code} ${b.patientPhone} ${b.reason ?? ''} ${b.prescription?.diagnosis ?? ''}`.toLowerCase().includes(query)) continue;
      const k = fmtDay(b.startsAt);
      m.set(k, [...(m.get(k) ?? []), b]);
    }
    return [...m];
  }, [data, query]);
  const toClose = scope === 'upcoming' ? (data ?? []).filter((b) => new Date(b.endsAt).getTime() < Date.now()).length : 0;
  const nextCalls = (calls ?? []).slice(0, 3);

  return (
    <>
      <LargeTitle>Bookings</LargeTitle>
      {scope === 'upcoming' && nextCalls.length ? (
        <section className="stack" style={{ gap: 8, marginBottom: 18 }}>
          <p className="group-label" style={{ margin: '0 2px' }}>Upcoming video calls</p>
          {nextCalls.map((m) => <CallCard key={m.id} m={m} />)}
        </section>
      ) : null}
      <div className="stack">
        <Segmented label="Bookings" value={scope} onChange={setScope} options={[{ value: 'upcoming', label: 'Upcoming', badge: toClose || undefined }, { value: 'past', label: 'Past' }]} />
        <SearchField value={q} onChange={setQ} placeholder="Patient, phone, diagnosis" />
      </div>
      {toClose ? <p className="notice" style={{ marginTop: 12 }}>{toClose} finished {toClose === 1 ? 'visit needs' : 'visits need'} closing — complete or mark no-show.</p> : null}
      {pending ? <SkeletonList rows={5} /> : null}
      {data && !groups.length ? <EmptyState icon="📅" title={query ? 'No matches' : scope === 'upcoming' ? 'No upcoming bookings' : 'No past visits yet'} /> : null}
      {groups.map(([day, rows]) => (
        <section key={day}>
          <p className="group-label">{day}</p>
          <div className="group cv">
            {rows.map((b) => {
              const msgs = unread?.byConsultation[b.id] ?? 0;
              return (
                <button key={b.id} className="press" onClick={() => setOpen(b)}>
                  <span className="cell-icon"><Icon name={b.channel === 'WHATSAPP' ? 'phone' : 'video'} size={18} /></span>
                  <span className="cell-main">
                    <strong>{fmtTime(b.startsAt)} · {patientOf(b)}</strong>
                    <span className="cell-sub">{b.prescription?.diagnosis || b.reason || CHANNEL[b.channel]} · {b.code}{b.nextCall && b.status !== 'CONFIRMED' ? ` · follow-up ${fmtDay(b.nextCall.startsAt)}` : ''}</span>
                  </span>
                  {msgs ? <span className="chip live">{msgs} new message{msgs === 1 ? '' : 's'}</span> : null}
                  {b.status === 'CONFIRMED' && canClose(b) && new Date(b.endsAt).getTime() < Date.now() ? (
                    <span className="chip warn">To close</span>
                  ) : (
                    <span className={`chip ${statusTone(b.status)}`}>{statusLabel(b.status)}</span>
                  )}
                  <span className="chev" />
                </button>
              );
            })}
          </div>
        </section>
      ))}
      <BookingSheet booking={open} onClose={() => setOpen(null)} />
    </>
  );
}
