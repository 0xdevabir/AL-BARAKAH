'use client';

import { formatTk } from '@albarakah/domain';
import { initials, plural, statusLabel } from '@albarakah/ui';
import { useEffect, useMemo, useState } from 'react';
import { useGet } from '@/lib/api';
import type { PartnerOrg } from '@/lib/partner';
import type { AdminOrderRow } from '@/lib/types';
import { type CommandItem, CommandPalette, useCommand } from './Command';
import type { Tab } from './Portal';

interface CustomerRow { id: string; name: string; phone: string; orders: number }
interface MedRow { id: string; name: string; strength: string; genericName: string; pricePoisha: number; stock: number }

/** "G then a letter", shown beside each page in the search window. */
const JUMP: Record<string, string> = {
  d: '/admin', o: '/admin/orders', l: '/admin/deliveries', i: '/admin/inbox', c: '/admin/medicines', u: '/admin/customers', z: '/admin/zones',
  v: '/admin/consultations', r: '/admin/prescriptions', p: '/admin/partners', f: '/admin/finance', b: '/admin/invoices', y: '/admin/payouts',
  t: '/admin/people', m: '/admin/mail', s: '/admin/settings', a: '/admin/audit',
};
const KEY_OF = Object.fromEntries(Object.entries(JUMP).map(([k, href]) => [href, `G ${k.toUpperCase()}`]));

const DO: (CommandItem & { also?: string })[] = [
  { id: 'd-new', group: 'Do', label: 'Check new orders', also: 'placed confirm prescription', icon: 'bag', href: '/admin/orders?status=PLACED' },
  { id: 'd-late', group: 'Do', label: 'See late orders', also: 'delayed overdue', icon: 'clock', href: '/admin/orders?late=1' },
  { id: 'd-med', group: 'Do', label: 'Add a medicine', also: 'new product catalog', icon: 'plus', href: '/admin/medicines?new=1' },
  { id: 'd-low', group: 'Do', label: 'Restock what is running low', also: 'low stock', icon: 'pill', href: '/admin/medicines?filter=low' },
  { id: 'd-partner', group: 'Do', label: 'Add a partner centre', also: 'new organization', icon: 'building', href: '/admin/partners/new' },
];

/** The office's search: any page, order, customer, medicine or partner, from wherever the admin is. */
export function AdminCommand({ tabs }: { tabs: Tab[] }) {
  const cmd = useCommand(JUMP);
  const s = cmd.q.trim().toLowerCase();
  // Ask the server once the typing pauses, not on every letter.
  const [asked, setAsked] = useState('');
  useEffect(() => {
    if (!cmd.open) return setAsked('');
    const t = setTimeout(() => setAsked(s), 180);
    return () => clearTimeout(t);
  }, [s, cmd.open]);

  const find = cmd.open && asked.length > 1 ? encodeURIComponent(asked) : null;
  const orders = useGet<AdminOrderRow[]>(find && `/admin/orders?q=${find}&page=1`, { staleMs: 15_000 });
  const people = useGet<CustomerRow[]>(find && `/admin/customers?q=${find}&page=1`, { staleMs: 30_000 });
  const meds = useGet<MedRow[]>(find && `/admin/medicines?q=${find}`, { staleMs: 30_000 });
  const partners = useGet<PartnerOrg[]>(cmd.open ? '/admin/organizations' : null, { staleMs: 300_000 });

  const items = useMemo(() => {
    const match = (...f: (string | null | undefined)[]) => !s || f.some((x) => x?.toLowerCase().includes(s));
    const pages = tabs.filter((t) => match(t.label, t.group)).map((t): CommandItem => ({
      id: `p-${t.href}`, group: 'Go to', label: t.label, icon: t.icon, href: t.href, keys: KEY_OF[t.href], sub: t.badge ? `${t.badge} waiting` : undefined,
    }));
    const todo = DO.filter((d) => match(d.label, d.also));
    if (!s) return [...todo, ...pages];
    // Pages and jobs are known at once, so they come first and never move under the cursor.
    return [
      ...pages.slice(0, 5), ...todo,
      ...(orders.data ?? []).slice(0, 5).map((o): CommandItem => ({
        id: `o-${o.id}`, group: 'Orders', label: o.code, sub: `${o.customer.name}, ${statusLabel(o.status).toLowerCase()}, ${formatTk(o.totalPoisha)}`, icon: 'bag', href: `/admin/orders?open=${o.id}`,
      })),
      ...(people.data ?? []).slice(0, 5).map((c): CommandItem => ({
        id: `c-${c.id}`, group: 'Customers', label: c.name || c.phone, sub: `${c.phone}, ${plural(c.orders, 'order')}`, avatar: initials(c.name || '?'), href: `/admin/customers?q=${encodeURIComponent(c.phone)}&open=${c.id}`,
      })),
      ...(meds.data ?? []).slice(0, 5).map((m): CommandItem => ({
        id: `m-${m.id}`, group: 'Catalog', label: `${m.name} ${m.strength}`.trim(), sub: `${m.genericName}, ${formatTk(m.pricePoisha)}, ${m.stock ? `${m.stock} in stock` : 'sold out'}`, icon: 'pill', href: `/admin/medicines?q=${encodeURIComponent(m.name)}&open=${m.id}`,
      })),
      ...(partners.data ?? []).filter((o) => match(o.name, o.displayName)).slice(0, 5).map((o): CommandItem => ({
        id: `g-${o.id}`, group: 'Partners', label: o.displayName || o.name, icon: 'building', href: `/admin/partners?open=${o.id}`,
      })),
    ];
  }, [s, tabs, orders.data, people.data, meds.data, partners.data]);

  if (!cmd.open) return null;
  const busy = s.length > 1 && (asked !== s || orders.pending || people.pending || meds.pending);
  return <CommandPalette {...cmd} items={items} busy={busy} placeholder="Search orders, customers, medicines, pages" />;
}
