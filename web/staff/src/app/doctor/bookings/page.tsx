'use client';

import { CallCard, EmptyState, fmtDay, fmtTime, LargeTitle, Link, type Meeting, SearchField, Segmented, SkeletonList, statusLabel, statusTone, useFlip } from '@albarakah/ui';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { BookingSheet } from '@/components/Consult';
import { Icon } from '@/components/Icon';
import { api, useGet } from '@/lib/api';
import { downloadCsv } from '@/lib/app';
import { type Booking, canClose, CHANNEL, patientOf } from '@/lib/doctor';

type Show = 'all' | 'toclose' | 'instant' | 'rx' | 'noshow' | 'messages';

export default function DoctorBookingsPage() {
  return (
    <Suspense fallback={<SkeletonList rows={5} />}>
      <DoctorBookings />
    </Suspense>
  );
}

/** One day's rows. They close ranks when a filter or a finished visit takes one away. */
function DayRows({ children }: { children: React.ReactNode }) {
  return <div className="group cv flip" ref={useFlip<HTMLDivElement>()}>{children}</div>;
}

function DoctorBookings() {
  const params = useSearchParams();
  const router = useRouter();
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const [show, setShow] = useState<Show>('all');
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim().toLowerCase());
  const { data, pending } = useGet<Booking[]>(`/doctor/bookings?scope=${scope}`, { pollMs: scope === 'upcoming' ? 60_000 : undefined });
  const { data: calls } = useGet<Meeting[]>('/doctor/meetings', { staleMs: 30_000, pollMs: 60_000 });
  const { data: unread } = useGet<{ byConsultation: Record<string, number> }>('/chat/unread', { staleMs: 20_000, pollMs: 60_000 });
  const [open, setOpen] = useState<Booking | null>(null);

  // Inbox links, call alerts and the ⌘K search open a booking straight from the address: /doctor/bookings?id=…
  const id = params.get('id');
  useEffect(() => {
    if (!id) return;
    void api.get<Booking>(`/doctor/bookings/${id}`).then(setOpen).catch(() => undefined);
  }, [id]);

  const now = Date.now();
  const isToClose = (b: Booking) => b.status === 'CONFIRMED' && canClose(b) && new Date(b.endsAt).getTime() < now;
  const shows: { value: Show; label: string; n: number }[] = useMemo(() => {
    const rows = data ?? [];
    const list: { value: Show; label: string; n: number }[] = [
      { value: 'all', label: 'All', n: rows.length },
      { value: 'messages', label: 'Unread messages', n: rows.filter((b) => unread?.byConsultation[b.id]).length },
      { value: 'instant', label: 'Instant', n: rows.filter((b) => b.kind === 'INSTANT').length },
    ];
    if (scope === 'upcoming') list.splice(1, 0, { value: 'toclose', label: 'To close', n: rows.filter(isToClose).length });
    else list.push({ value: 'rx', label: 'With ℞', n: rows.filter((b) => b.prescription?.items.length).length }, { value: 'noshow', label: 'No-shows', n: rows.filter((b) => b.status === 'NO_SHOW').length });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, unread, scope]);

  const filtered = useMemo(() => (data ?? []).filter((b) => {
    if (show === 'toclose' && !isToClose(b)) return false;
    if (show === 'instant' && b.kind !== 'INSTANT') return false;
    if (show === 'rx' && !b.prescription?.items.length) return false;
    if (show === 'noshow' && b.status !== 'NO_SHOW') return false;
    if (show === 'messages' && !unread?.byConsultation[b.id]) return false;
    return !query || `${patientOf(b)} ${b.organization?.name ?? ''} ${b.code} ${b.patientPhone} ${b.reason ?? ''} ${b.prescription?.diagnosis ?? ''}`.toLowerCase().includes(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [data, query, show, unread]);
  const groups = useMemo(() => {
    const m = new Map<string, Booking[]>();
    for (const b of filtered) {
      const k = fmtDay(b.startsAt);
      m.set(k, [...(m.get(k) ?? []), b]);
    }
    return [...m];
  }, [filtered]);
  const toClose = scope === 'upcoming' ? (data ?? []).filter((b) => new Date(b.endsAt).getTime() < now).length : 0;
  const nextCalls = (calls ?? []).slice(0, 3);

  function exportCsv() {
    downloadCsv(`bookings-${scope}`, [
      ['Code', 'Date', 'Time', 'Patient', 'Phone', 'Kind', 'Channel', 'Status', 'Reason', 'Diagnosis', 'Medicines', 'Follow-up days'],
      ...filtered.map((b) => [
        b.code, fmtDay(b.startsAt), fmtTime(b.startsAt), patientOf(b), b.patientPhone, b.kind === 'INSTANT' ? 'Instant' : 'Scheduled', CHANNEL[b.channel], statusLabel(b.status),
        b.reason ?? '', b.prescription?.diagnosis ?? '', b.prescription?.items.map((i) => `${i.medicine} ${i.dose}`.trim()).join('; ') ?? '', b.prescription?.followUpDays || '',
      ]),
    ]);
  }

  return (
    <>
      <LargeTitle action={filtered.length ? <button type="button" className="btn small ghost" onClick={exportCsv}>Export CSV</button> : undefined}>Bookings</LargeTitle>
      {scope === 'upcoming' && nextCalls.length ? (
        <section className="stack" style={{ gap: 8, marginBottom: 18 }}>
          <p className="group-label" style={{ margin: '0 2px' }}>Upcoming calls</p>
          {nextCalls.map((m) => <CallCard key={m.id} m={m} />)}
        </section>
      ) : null}
      <div className="stack">
        <Segmented
          label="Bookings"
          value={scope}
          onChange={(v) => {
            setScope(v);
            setShow('all');
          }}
          options={[{ value: 'upcoming', label: 'Upcoming', badge: toClose || undefined }, { value: 'past', label: 'Past' }]}
        />
        {data?.length ? <SearchField value={q} onChange={setQ} placeholder="Patient, phone, code, diagnosis" /> : null}
        {data?.length ? <div className="hscroll chips-row" role="tablist" aria-label="Show">
          {shows.filter((s) => s.value === 'all' || s.n).map((s) => (
            <button key={s.value} type="button" role="tab" aria-selected={show === s.value} className={`chip${show === s.value ? ' live' : ''}`} onClick={() => setShow(s.value)}>
              {s.label} <b>{s.n}</b>
            </button>
          ))}
        </div> : null}
      </div>
      {toClose && show !== 'toclose' ? (
        <button type="button" className="notice row press" style={{ gap: 10, marginTop: 12, width: '100%', textAlign: 'left' }} onClick={() => setShow('toclose')}>
          <Icon name="doc" size={18} />
          <span className="grow">{toClose} finished {toClose === 1 ? 'visit needs' : 'visits need'} closing. Complete or mark a no-show.</span> <Icon name="next" size={16} />
        </button>
      ) : null}
      {pending ? <SkeletonList rows={5} /> : null}
      <div key={scope} className="day-pane" style={{ '--way': scope === 'past' ? 1 : -1 } as React.CSSProperties}>
      {data && !groups.length ? (
        query || show !== 'all' ? (
          <EmptyState icon="search" title="No matches" action={<button type="button" className="btn small" onClick={() => { setQ(''); setShow('all'); }}>Show all bookings</button>}>
            {query ? 'Try part of the name, phone number or booking code.' : 'No booking fits this filter.'}
          </EmptyState>
        ) : scope === 'upcoming' ? (
          <EmptyState icon="calendar" title="No upcoming bookings" action={<Link href="/doctor/availability" className="btn small">Check your hours</Link>}>
            Patients can book any free time in your weekly hours.
          </EmptyState>
        ) : (
          <EmptyState icon="calendar" title="No past visits yet">Visits you complete are kept here with their prescriptions.</EmptyState>
        )
      ) : null}
      {groups.map(([day, rows]) => (
        <section key={day}>
          <p className="group-label">{day} <b>{rows.length}</b></p>
          <DayRows>
            {rows.map((b) => {
              const msgs = unread?.byConsultation[b.id] ?? 0;
              return (
                <button key={b.id} data-k={b.id} className="press" onClick={() => setOpen(b)}>
                  <span className="cell-time">{fmtTime(b.startsAt)}</span>
                  <span className="cell-main">
                    <strong>{patientOf(b)}</strong>
                    <span className="cell-sub">{b.prescription?.diagnosis || b.reason || CHANNEL[b.channel]}, {b.code}{b.nextCall && b.status !== 'CONFIRMED' ? `, follow-up ${fmtDay(b.nextCall.startsAt)}` : ''}</span>
                  </span>
                  <span className="row-tags">
                  {b.kind === 'INSTANT' ? <span className="chip">Instant</span> : null}
                  {msgs ? <span className="chip live">{msgs} new message{msgs === 1 ? '' : 's'}</span> : null}
                  {isToClose(b) ? (
                    <span className="chip warn">To close</span>
                  ) : (
                    <span className={`chip ${statusTone(b.status)}`}>{statusLabel(b.status)}</span>
                  )}
                  </span>
                  <span className="chev" />
                </button>
              );
            })}
          </DayRows>
        </section>
      ))}
      </div>
      <BookingSheet
        booking={open}
        onClose={() => {
          setOpen(null);
          if (id) router.replace('/doctor/bookings', { scroll: false });
        }}
      />
    </>
  );
}
