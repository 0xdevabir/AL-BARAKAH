'use client';

import { formatTk } from '@albarakah/domain';
import { DoctorCard, glide } from '@albarakah/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { type Doctor, freeToday, nextLine } from '@/lib/doctors';
import { openDoctor, openedDoctor } from '@/lib/opened';

/** A doctor patients can open or book. Opening it, the portrait grows into the profile's. */
export function DoctorTile({ d, fee, now }: { d: Doctor; fee: number; now: number }) {
  const router = useRouter();
  const [here] = useState(() => typeof window !== 'undefined' && openedDoctor()?.doctor.id === d.id);
  const href = `/doctors/${d.id}`;
  const open = (to: string) => glide('doctor', () => router.push(to), (el) => openDoctor(d, fee, el));
  return (
    <DoctorCard
      d={d}
      className={here ? 'here' : ''}
      link={(children, cls) => <Link href={href} className={cls} onClick={open(href)}>{children}</Link>}
      footer={(
        <>
          <span className="dc-when">
            {d.nextSlot ? <><small>{freeToday(d, now) ? <i aria-hidden="true" /> : null}Next free</small><strong>{nextLine(d.nextSlot, now)}</strong></> : <small>No free times this week</small>}
          </span>
          {d.nextSlot ? (
            <Link href={`${href}?book=1`} className="btn primary small" onClick={open(`${href}?book=1`)} aria-label={`Book ${d.name}, ${formatTk(fee)}`}>Book {formatTk(fee)}</Link>
          ) : <strong className="price">{formatTk(fee)}</strong>}
        </>
      )}
    />
  );
}
