'use client';

import { fmtDay, fmtTime, initials } from '@albarakah/ui';
import { useMemo } from 'react';
import { useGet } from '@/lib/api';
import { type Booking, type PatientRow, patientOf } from '@/lib/doctor';
import { type CommandItem, CommandPalette, useCommand } from './Command';

const PAGES: CommandItem[] = [
  { id: 'p-today', group: 'Go to', label: 'Today', icon: 'home', href: '/doctor', keys: 'G T' },
  { id: 'p-bookings', group: 'Go to', label: 'Bookings', icon: 'calendar', href: '/doctor/bookings', keys: 'G B' },
  { id: 'p-patients', group: 'Go to', label: 'Patients', icon: 'users', href: '/doctor/patients', keys: 'G P' },
  { id: 'p-insights', group: 'Go to', label: 'Insights', icon: 'chart', href: '/doctor/insights', keys: 'G I' },
  { id: 'p-earnings', group: 'Go to', label: 'Earnings', icon: 'wallet', href: '/doctor/earnings', keys: 'G E' },
  { id: 'p-hours', group: 'Go to', label: 'Working hours', icon: 'clock', href: '/doctor/availability', keys: 'G H' },
  { id: 'p-inbox', group: 'Go to', label: 'Inbox', icon: 'bell', href: '/doctor/inbox' },
  { id: 'p-profile', group: 'Go to', label: 'Profile', icon: 'person', href: '/doctor/profile' },
  { id: 'p-followup', group: 'Go to', label: 'Patients due a follow-up', icon: 'users', href: '/doctor/patients?filter=followup' },
];
const JUMP: Record<string, string> = { t: '/doctor', b: '/doctor/bookings', p: '/doctor/patients', i: '/doctor/insights', e: '/doctor/earnings', h: '/doctor/availability' };

/**
 * The doctor's keyboard: ⌘K finds any patient, booking or page; "G then a letter" jumps between pages.
 * Patients and bookings come from the same cached queries the pages use, so opening it costs nothing.
 */
export function DoctorCommand() {
  const cmd = useCommand(JUMP);
  const { open, q } = cmd;
  const { data: patients } = useGet<PatientRow[]>(open ? '/doctor/patients' : null, { staleMs: 120_000 });
  const { data: upcoming } = useGet<Booking[]>(open ? '/doctor/bookings?scope=upcoming' : null, { staleMs: 60_000 });

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const match = (...f: (string | null | undefined)[]) => !s || f.some((x) => x?.toLowerCase().includes(s));
    const next = (upcoming ?? []).find((b) => new Date(b.endsAt).getTime() >= Date.now());
    const out: CommandItem[] = [];
    if (next && match('next patient', patientOf(next))) {
      out.push({ id: `n-${next.id}`, group: 'Now', label: `Open next visit, ${patientOf(next)}`, sub: `${fmtDay(next.startsAt)} ${fmtTime(next.startsAt)}`, icon: 'phone', href: `/doctor/bookings?id=${next.id}` });
    }
    out.push(...(upcoming ?? []).filter((b) => b.id !== next?.id && match(patientOf(b), b.code, b.reason, b.patientPhone)).slice(0, s ? 6 : 3).map((b): CommandItem => ({
      id: `b-${b.id}`, group: 'Bookings', label: patientOf(b), sub: `${fmtDay(b.startsAt)} ${fmtTime(b.startsAt)}${b.reason ? `, ${b.reason}` : ''}`, icon: 'calendar', href: `/doctor/bookings?id=${b.id}`,
    })));
    if (s) {
      out.push(...(patients ?? []).filter((p) => match(p.name, p.phone, p.lastDiagnosis, p.conditions)).slice(0, 8).map((p): CommandItem => ({
        id: `pt-${p.id}`, group: 'Patients', label: p.name, sub: [p.lastDiagnosis, `${p.visits} visit${p.visits === 1 ? '' : 's'}`, p.phone].filter(Boolean).join(', '), avatar: initials(p.name), href: `/doctor/patients?id=${p.id}`,
      })));
    }
    out.push(...PAGES.filter((p) => match(p.label)));
    return out;
  }, [q, patients, upcoming]);

  return open ? <CommandPalette {...cmd} items={items} placeholder="Search patients, bookings, pages" /> : null;
}
