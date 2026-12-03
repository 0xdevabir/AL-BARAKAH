'use client';

import { CARE_AREAS, type CareAreaKey } from '@albarakah/domain';
import { DoctorPhoto } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AreaIcon } from '@/components/AreaIcon';
import { type Doctor, doctorHaystack, doctorInArea, nextLine } from '@/lib/doctors';

const HINTS = ['fever', 'skin rash', 'child doctor', 'gastric pain', 'blood pressure', 'anxiety', 'eye problem'];

type Hit =
  | { kind: 'area'; key: CareAreaKey; label: string; sub: string; href: string }
  | { kind: 'doctor'; d: Doctor; href: string };

/**
 * The search a patient starts from: type a symptom, a specialty or a doctor's name. Symptoms map to the
 * right kind of doctor (the same care areas the instant desk routes by), names jump to the profile.
 */
export function DoctorFinder({ doctors, autoFocus = false }: { doctors: Doctor[]; autoFocus?: boolean }) {
  const router = useRouter();
  const listId = useId();
  const box = useRef<HTMLFormElement>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [hint, setHint] = useState(0);
  const term = q.trim().toLowerCase();

  // A rotating example in the placeholder shows what can be typed.
  useEffect(() => {
    if (q) return;
    const t = setInterval(() => setHint((h) => (h + 1) % HINTS.length), 2600);
    return () => clearInterval(t);
  }, [q]);

  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const hits = useMemo<Hit[]>(() => {
    if (term.length < 2) return [];
    const areas = CARE_AREAS.filter((a) =>
      `${a.label} ${a.hint} ${a.specialty} ${a.symptoms.join(' ')}`.toLowerCase().includes(term),
    ).slice(0, 3);
    const docs = doctors.filter((d) => doctorHaystack(d).includes(term)).slice(0, 4);
    return [
      ...areas.map((a): Hit => {
        const n = doctors.filter((d) => doctorInArea(d, a.key)).length;
        return {
          kind: 'area', key: a.key, label: a.label, href: `/doctors?area=${a.key}`,
          sub: n ? `${n} ${a.specialty} doctor${n === 1 ? '' : 's'}` : `${a.specialty} · a doctor can see you now`,
        };
      }),
      ...docs.map((d): Hit => ({ kind: 'doctor', d, href: `/doctors?doctor=${d.id}` })),
    ];
  }, [term, doctors]);

  useEffect(() => setActive(-1), [term]);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <form
      ref={box}
      className="finder"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const hit = hits[active];
        if (hit) return go(hit.href);
        go(term ? `/doctors?q=${encodeURIComponent(q.trim())}` : '/doctors');
      }}
    >
      <div className="finder-field">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="finder-glass">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4 4" />
        </svg>
        <input
          type="search"
          value={q}
          autoFocus={autoFocus}
          aria-label="Search doctors, specialties or symptoms"
          aria-expanded={open && hits.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          role="combobox"
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(hits.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(-1, i - 1));
            } else if (e.key === 'Escape') setOpen(false);
          }}
        />
        {!q ? (
          <span className="finder-ph" aria-hidden="true">
            Search <span key={hint} className="finder-ph-word">“{HINTS[hint]}”</span>
          </span>
        ) : null}
        <button type="submit" className="finder-go" aria-label="Find doctors">
          <span>Find</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </div>

      {open && term.length >= 2 ? (
        <ul className="finder-list" id={listId} role="listbox">
          {hits.length ? (
            hits.map((h, i) => (
              <li key={h.kind === 'area' ? h.key : h.d.id} role="option" aria-selected={i === active}>
                <button type="button" className={i === active ? 'on' : undefined} onMouseEnter={() => setActive(i)} onClick={() => go(h.href)}>
                  {h.kind === 'area' ? (
                    <>
                      <span className="finder-ico"><AreaIcon area={h.key} /></span>
                      <span className="grow">
                        <strong>{h.label}</strong>
                        <small>{h.sub}</small>
                      </span>
                    </>
                  ) : (
                    <>
                      <DoctorPhoto d={h.d} size={40} />
                      <span className="grow">
                        <strong>{h.d.name}</strong>
                        <small>{h.d.specialty}{h.d.nextSlot ? ` · free ${nextLine(h.d.nextSlot)}` : ''}</small>
                      </span>
                    </>
                  )}
                  <span className="finder-arrow" aria-hidden="true">›</span>
                </button>
              </li>
            ))
          ) : (
            <li className="finder-none">
              No exact match. Press <b>Find</b> to search all doctors, or start an instant consult.
            </li>
          )}
        </ul>
      ) : null}
    </form>
  );
}
