'use client';

import { EmptyState, fmtWhen, LargeTitle, SkeletonList, toast, plural } from '@albarakah/ui';
import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { Pager } from '@/components/Pager';
import { useGet } from '@/lib/api';
import { printRx } from '@/lib/doctor';
import type { Rx } from '@/lib/types';

interface Row {
  id: string;
  code: string;
  kind: 'SCHEDULED' | 'INSTANT';
  prescribedAt: string | null;
  startsAt: string;
  prescription: Rx | null;
  patientPhone: string;
  customer: { name: string };
  doctor: { bmdcNo: string; specialty: string; user: { name: string } };
}

const PAGE = 50;

/** Every prescription doctors have written, newest first. A copy of each also lands in the admins' inbox and email. */
export default function PrescriptionsPage() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, pending, stale } = useGet<Row[]>(`/admin/prescriptions?page=${page - 1}`, { staleMs: 30_000, keep: true });

  return (
    <>
      <LargeTitle sub="Written by your doctors after each visit">Prescriptions</LargeTitle>
      {error && !data ? <p className="error">{error.message}</p> : null}
      {pending && !data ? <SkeletonList rows={6} /> : null}
      {data && !data.length ? <EmptyState icon="rx" title={page > 1 ? 'No more prescriptions' : 'No prescriptions yet'} /> : null}

      {data?.length ? (
        <div className={`group pairs${stale ? ' stale' : ''}`}>
          {data.map((r) => {
            const rx = r.prescription;
            const patient = r.customer.name || r.patientPhone;
            return (
              <div key={r.id} className={`rx-cell${open === r.id ? ' open' : ''}`}>
                <button type="button" className="rx-row" aria-expanded={open === r.id} disabled={!rx} onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <span className="cell-main">
                    <strong>{patient} <span className="muted small mono">{r.code}</span></strong>
                    <span className="cell-sub">
                      {r.doctor.user.name}, {r.doctor.specialty}, {fmtWhen(r.prescribedAt ?? r.startsAt)}{r.kind === 'INSTANT' ? ', instant' : ''}
                    </span>
                    {rx ? <span className="cell-sub">{rx.diagnosis ? `${rx.diagnosis}, ` : ''}{plural(rx.items.length, 'medicine')}</span> : null}
                  </span>
                  {rx ? <Icon name="down" size={18} /> : null}
                </button>
                {rx ? (
                  <div className="fold" inert={open !== r.id}><div><div className="rx-sheet">
                    <ol>
                      {rx.items.map((i, n) => (
                        <li key={n}>
                          <strong>{i.medicine}</strong>{i.dose ? ` ${i.dose}` : ''}
                          <span className="muted small" style={{ display: 'block' }}>
                            {[i.frequency, i.days ? plural(i.days, 'day') : '', i.instructions].filter(Boolean).join(', ')}
                          </span>
                        </li>
                      ))}
                    </ol>
                    {rx.advice ? <p className="small"><strong>Advice:</strong> {rx.advice}</p> : null}
                    {rx.followUpDays ? <p className="small muted">Follow up in {plural(rx.followUpDays, 'day')}</p> : null}
                    <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                      <button type="button" className="btn small" onClick={() => { if (!printRx(rx, patient, r.doctor, r.prescribedAt ?? r.startsAt)) toast('Allow pop-ups to print', 'bad'); }}>
                        Print
                      </button>
                    </div>
                  </div></div></div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {data ? <Pager page={page} more={data.length === PAGE} onChange={setPage} back="Newer" on="Older" /> : null}
    </>
  );
}
