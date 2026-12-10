'use client';

import { CallAlerts } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { DoctorCommand } from '@/components/DoctorCommand';
import { useDutyHeartbeat } from '@/components/DoctorQueue';
import { useUnread } from '@/components/Inbox';
import { Portal, type Tab } from '@/components/Portal';
import { VisitDockProvider } from '@/components/VisitDock';
import { api, useApi, useGet } from '@/lib/api';
import type { DoctorMe, DoctorSummary } from '@/lib/doctor';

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
    { href: '/doctor/bookings', label: 'Bookings', icon: 'calendar', badge: (s?.today ?? 0) + (chats?.total ?? 0) || undefined },
    { href: '/doctor/patients', label: 'Patients', icon: 'users' },
    { href: '/doctor/inbox', label: 'Inbox', icon: 'list', badge: unread },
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
          {children}
          <DoctorCommand />
          <CallAlerts api={api} enabled={isDoctor} onOpenChat={(id) => router.push(`/doctor/bookings?id=${id}&chat=1`)} />
        </VisitDockProvider>
      ) : me ? null : children}
    </Portal>
  );
}
