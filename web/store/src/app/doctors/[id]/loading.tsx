'use client';

import { Skeleton } from '@albarakah/ui';
import { useParams } from 'next/navigation';
import { openedDoctor } from '@/lib/opened';
import { DoctorProfile } from './DoctorProfile';

/** Opened from a card, the profile is already known, so it is drawn at once while the server's copy arrives. */
export default function Loading() {
  const { id } = useParams<{ id: string }>();
  const known = openedDoctor();
  if (known?.doctor.id === id) return <DoctorProfile doctor={known.doctor} fee={known.fee} />;
  return (
    <div className="page doctor-page" aria-busy="true">
      <div className="dp-view"><div className="dp-grid">
        <div className="dp-side"><Skeleton h={420} r={28} /></div>
        <div className="dp-main"><Skeleton h={40} r={10} w="70%" /><Skeleton h={22} r={8} w="45%" /><Skeleton h={220} r={20} /><Skeleton h={120} r={16} /></div>
      </div></div>
    </div>
  );
}
