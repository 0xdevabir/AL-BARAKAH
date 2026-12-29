'use client';

import { formatTk } from '@albarakah/domain';
import { Bi, DoctorCard, glide, Link } from '@albarakah/ui';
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
            {d.nextSlot ? <><small>{freeToday(d, now) ? <i aria-hidden="true" /> : null}<Bi line bn="পরের সময়" en="Next free" /></small><strong>{nextLine(d.nextSlot, now)}</strong></> : <small><Bi bn="এই সপ্তাহে সময় নেই" en="No free times this week" /></small>}
          </span>
          {d.nextSlot ? (
            <Link href={`${href}?book=1`} className="btn primary small" onClick={open(`${href}?book=1`)}><span lang="bn">সময় নিন</span><span className="sr-only"> Book</span> {formatTk(fee)}<span className="sr-only">, {d.name}</span></Link>
          ) : <strong className="price">{formatTk(fee)}</strong>}
        </>
      )}
    />
  );
}
