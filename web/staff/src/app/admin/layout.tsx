'use client';

import { AdminCommand } from '@/components/AdminCommand';
import { useUnread } from '@/components/Inbox';
import { Portal, type Tab } from '@/components/Portal';
import { useApi, useGet } from '@/lib/api';
import type { Counts } from '@/lib/types';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = useApi();
  const isAdmin = user?.role === 'ADMIN' && !!user.mfa;
  const { data: counts } = useGet<Counts>(isAdmin ? '/admin/orders/counts' : null, { pollMs: 30_000 });
  const unread = useUnread(isAdmin);

  const tabs: Tab[] = [
    { href: '/admin', label: 'Dashboard', icon: 'chart' },
    { href: '/admin/orders', label: 'Orders', icon: 'bag', badge: counts?.counts.PLACED },
    { href: '/admin/deliveries', label: 'Deliveries', icon: 'bike' },
    { href: '/admin/inbox', label: 'Inbox', icon: 'bell', badge: unread },
    { group: 'Shop', href: '/admin/medicines', label: 'Catalog', icon: 'pill' },
    { group: 'Shop', href: '/admin/customers', label: 'Customers', icon: 'person' },
    { group: 'Shop', href: '/admin/zones', label: 'Zones', icon: 'map2' },
    { group: 'Doctors', href: '/admin/consultations', label: 'Consultations', icon: 'stetho' },
    { group: 'Doctors', href: '/admin/prescriptions', label: 'Prescriptions', icon: 'rx' },
    { group: 'Doctors', href: '/admin/partners', label: 'Partners', icon: 'building' },
    { group: 'Money', href: '/admin/finance', label: 'Finance', icon: 'trend' },
    { group: 'Money', href: '/admin/invoices', label: 'Partner bills', icon: 'receipt' },
    { group: 'Money', href: '/admin/payouts', label: 'Doctor payouts', icon: 'wallet' },
    { group: 'Office', href: '/admin/people', label: 'Team', icon: 'users' },
    { group: 'Office', href: '/admin/mail', label: 'Mail', icon: 'mail' },
    { group: 'Office', href: '/admin/settings', label: 'Settings', icon: 'gear' },
    { group: 'Office', href: '/admin/audit', label: 'Audit log', icon: 'shield' },
  ];

  return (
    <>
      <Portal role="ADMIN" tabs={tabs}>{children}</Portal>
      {isAdmin ? <AdminCommand tabs={tabs} /> : null}
    </>
  );
}
