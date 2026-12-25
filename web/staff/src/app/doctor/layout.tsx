'use client';

import { CallAlerts, useRouter } from '@albarakah/ui';
import { useEffect } from 'react';
import { DoctorCommand } from '@/components/DoctorCommand';
import { useDutyHeartbeat } from '@/components/DoctorQueue';
import { useUnread } from '@/components/Inbox';
import { Portal, type Tab } from '@/components/Portal';
import { useVisitDock, VisitDockProvider } from '@/components/VisitDock';
import { api, useApi, useGet } from '@/lib/api';
import type { DoctorMe, DoctorSummary } from '@/lib/doctor';

/** Calls and new messages from patients. Answering opens the visit panel, wherever the doctor is in the portal. */
function PatientAlerts() {
  const router = useRouter();
  const dock = useVisitDock();
  return (
    <CallAlerts
      api={api}
      enabled
      onOpenChat={(id) => router.push(`/doctor/bookings?id=${id}&chat=1`)}
      visitLink={(id) => `/doctor/bookings?id=${id}`}
      go={(link) => {
        const id = new URLSearchParams(link.split('?')[1] ?? '').get('id');
        if (id) dock.open(id);
        else router.push(link);
      }}
    />
  );
}

export default function DoctorLayout({ children }: { children: React.ReactNode }) {
  const { user } = useApi();
  const router = useRouter();
  const isDoctor = user?.role === 'DOCTOR';
  const { data: s } = useGet<DoctorSummary>(isDoctor ? '/doctor/summary' : null, { pollMs: 120_000 });
  const { data: me } = useGet<DoctorMe>(isDoctor ? '/doctor/me' : null);
  const { data: chats } = useGet<{ total: number }>(isDoctor ? '/chat/unread' : null, { staleMs: 30_000, pollMs: 90_000 });
  useDutyHeartbeat(me);
  const unread = useUnread(isDoctor);
  // An invited doctor finishes setup before they see the working portal.
  useEffect(() => {
    if (me && !me.onboardedAt) router.replace('/onboarding');
  }, [me, router]);
  const tabs: Tab[] = [
    { href: '/doctor', label: 'Today', icon: 'home', badge: s?.pending || undefined },
    { href: '/doctor/bookings', label: 'Bookings', icon: 'calendar', badge: (s?.openToday ?? 0) + (chats?.total ?? 0) || undefined },
    { href: '/doctor/patients', label: 'Patients', icon: 'users' },
    { href: '/doctor/inbox', label: 'Inbox', icon: 'bell', badge: unread },
    { href: '/doctor/insights', label: 'Insights', icon: 'chart' },
    { href: '/doctor/earnings', label: 'Earnings', icon: 'wallet' },
    { href: '/doctor/availability', label: 'Hours', icon: 'clock', badge: s && !s.hasAvailability ? 1 : undefined },
    { href: '/doctor/profile', label: 'Profile', icon: 'person' },
  ];
  const ready = !!me?.onboardedAt;
  return (
    <Portal role="DOCTOR" tabs={tabs}>
      {ready ? (
        <VisitDockProvider>
          {/* The page may still be loading when the portal opens; on its own in a fragment it needs no key. */}
          <>{children}</>
          <DoctorCommand />
          {isDoctor ? <PatientAlerts /> : null}
        </VisitDockProvider>
      ) : me ? null : children}
    </Portal>
  );
}
