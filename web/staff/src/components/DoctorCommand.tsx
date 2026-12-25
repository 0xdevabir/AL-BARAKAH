'use client';

import { fmtDay, fmtTime, initials, useRouter } from '@albarakah/ui';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGet } from '@/lib/api';
import { type Booking, type PatientRow, patientOf } from '@/lib/doctor';
import { Icon, type IconName } from './Icon';

const OPEN_EVENT = 'doctor:command';
/** Opens the palette from a button; the keyboard shortcut is ⌘K / Ctrl+K. */
export const openCommand = () => window.dispatchEvent(new Event(OPEN_EVENT));

interface Item { id: string; group: string; label: string; sub?: string; icon?: IconName; avatar?: string; href: string; keys?: string }

const PAGES: Item[] = [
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

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * The doctor's keyboard: ⌘K finds any patient, booking or page; "G then a letter" jumps between pages.
 * Patients and bookings come from the same cached queries the pages use, so opening it costs nothing.
 */
export function DoctorCommand() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const { data: patients } = useGet<PatientRow[]>(open ? '/doctor/patients' : null, { staleMs: 120_000 });
  const { data: upcoming } = useGet<Booking[]>(open ? '/doctor/bookings?scope=upcoming' : null, { staleMs: 60_000 });

  useEffect(() => {
    let g = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        setOpen(true);
      } else if (e.key.toLowerCase() === 'g') g = Date.now();
      else if (Date.now() - g < 1200 && JUMP[e.key.toLowerCase()]) {
        g = 0;
        router.push(JUMP[e.key.toLowerCase()]!);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [router]);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setAt(0);
    requestAnimationFrame(() => input.current?.focus());
  }, [open]);
  useEffect(() => setOpen(false), [pathname]);

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const match = (...f: (string | null | undefined)[]) => !s || f.some((x) => x?.toLowerCase().includes(s));
    const next = (upcoming ?? []).find((b) => new Date(b.endsAt).getTime() >= Date.now());
    const out: Item[] = [];
    if (next && match('next patient', patientOf(next))) {
      out.push({ id: `n-${next.id}`, group: 'Now', label: `Open next visit, ${patientOf(next)}`, sub: `${fmtDay(next.startsAt)} ${fmtTime(next.startsAt)}`, icon: 'phone', href: `/doctor/bookings?id=${next.id}` });
    }
    out.push(...(upcoming ?? []).filter((b) => b.id !== next?.id && match(patientOf(b), b.code, b.reason, b.patientPhone)).slice(0, s ? 6 : 3).map((b): Item => ({
      id: `b-${b.id}`, group: 'Bookings', label: patientOf(b), sub: `${fmtDay(b.startsAt)} ${fmtTime(b.startsAt)}${b.reason ? `, ${b.reason}` : ''}`, icon: 'calendar', href: `/doctor/bookings?id=${b.id}`,
    })));
    if (s) {
      out.push(...(patients ?? []).filter((p) => match(p.name, p.phone, p.lastDiagnosis, p.conditions)).slice(0, 8).map((p): Item => ({
        id: `pt-${p.id}`, group: 'Patients', label: p.name, sub: [p.lastDiagnosis, `${p.visits} visit${p.visits === 1 ? '' : 's'}`, p.phone].filter(Boolean).join(', '), avatar: initials(p.name), href: `/doctor/patients?id=${p.id}`,
      })));
    }
    out.push(...PAGES.filter((p) => match(p.label)));
    return out;
  }, [q, patients, upcoming]);

  useEffect(() => setAt((a) => Math.min(a, Math.max(0, items.length - 1))), [items.length]);

  function go(it?: Item) {
    if (!it) return;
    setOpen(false);
    router.push(it.href);
  }

  if (!open) return null;
  let lastGroup = '';
  return (
    <div className="cmdk-scrim" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="Search and jump">
        <label className="cmdk-input">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            ref={input}
            value={q}
            placeholder="Search patients, bookings, pages…"
            aria-controls="cmdk-list"
            aria-activedescendant={items[at] ? `cmdk-${items[at]!.id}` : undefined}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => (a + 1) % Math.max(1, items.length)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => (a - 1 + items.length) % Math.max(1, items.length)); }
              else if (e.key === 'Enter') { e.preventDefault(); go(items[at]); }
              else if (e.key === 'Escape') setOpen(false);
            }}
          />
          <kbd>esc</kbd>
        </label>
        <ul id="cmdk-list" role="listbox" className="cmdk-list">
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <li key={it.id} role="presentation">
                {head ? <p className="cmdk-group">{head}</p> : null}
                <button
                  id={`cmdk-${it.id}`}
                  type="button"
                  role="option"
                  aria-selected={i === at}
                  className="cmdk-item"
                  onMouseMove={() => setAt(i)}
                  onClick={() => go(it)}
                >
                  {it.avatar ? <span className="avatar small" aria-hidden="true">{it.avatar}</span> : <Icon name={it.icon ?? 'list'} size={18} />}
                  <span className="grow">
                    <strong>{it.label}</strong>
                    {it.sub ? <span className="muted small"> {it.sub}</span> : null}
                  </span>
                  {it.keys ? <kbd>{it.keys}</kbd> : null}
                </button>
              </li>
            );
          })}
          {!items.length ? <li className="muted small cmdk-empty">No matches for “{q}”</li> : null}
        </ul>
        <p className="cmdk-foot muted small"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>↵</kbd> open · <kbd>/</kbd> or <kbd>⌘K</kbd> search anywhere · <kbd>G</kbd> then a letter to jump</p>
      </div>
    </div>
  );
}
