'use client';

import { CARE_AREAS, type CareAreaKey, careArea, formatTk } from '@albarakah/domain';
import { DoctorCard, DoctorProfileView, SearchField, Sheet, SkeletonList } from '@albarakah/ui';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AREA_HUE, AreaIcon } from '@/components/AreaIcon';
import { BookDoctor } from '@/components/BookDoctor';
import { InstantConsult, type Kiosk } from '@/components/InstantConsult';
import { KioskDesk } from '@/components/KioskDesk';
import { useApi, useGet } from '@/lib/api';
import { countdown, type Doctor, doctorHaystack, doctorInArea, freeToday, nextLine } from '@/lib/doctors';

type Sort = 'soonest' | 'rating' | 'fee';
const SORTS: { key: Sort; label: string }[] = [
  { key: 'soonest', label: 'Soonest' },
  { key: 'rating', label: 'Top rated' },
  { key: 'fee', label: 'Lowest fee' },
];

/**
 * The page state lives in the query string (?q=, ?area=, ?doctor=, ?now=1) so links from the home page and
 * shared profiles land in the right place. A query string rather than a route keeps the static mobile export working.
 */
function setParams(next: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(next)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  window.history.replaceState(window.history.state, '', url);
}

const isArea = (v: string | null): v is CareAreaKey => !!v && CARE_AREAS.some((a) => a.key === v);

interface Mine { id: string; startsAt: string; endsAt: string; status: string; doctor: { user: { name: string } } | null }

export default function DoctorsPage() {
  const { user } = useApi();
  const { data: doctors, pending, error } = useGet<Doctor[]>('/doctors', { staleMs: 60_000 });
  const { data: settings } = useGet<{ doctorBookingFeePoisha?: number }>('/settings/public', { staleMs: 600_000 });
  const { data: mine } = useGet<Mine[]>(user ? '/consultations' : null, { staleMs: 60_000 });
  // A partner medical centre's desk account sees its kiosk instead of the public booking page.
  const { data: kioskInfo } = useGet<{ kiosk: Kiosk | null }>(user ? '/kiosk/me' : null, { staleMs: 300_000 });
  const [q, setQ] = useState('');
  const [area, setAreaRaw] = useState<CareAreaKey | null>(null);
  const [today, setToday] = useState(false);
  const [sort, setSort] = useState<Sort>('soonest');
  const [talkNow, setTalkNow] = useState(false);
  const [selected, setSelectedRaw] = useState<Doctor | null>(null);
  const [mode, setMode] = useState<'profile' | 'book'>('profile');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Arrive with the search the patient started elsewhere.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const a = p.get('area');
    if (isArea(a)) setAreaRaw(a);
    if (p.get('q')) setQ(p.get('q')!);
    if (p.get('now') === '1') setTalkNow(true);
  }, []);

  const open = (d: Doctor | null, m: 'profile' | 'book' = 'profile') => {
    setSelectedRaw(d);
    setMode(m);
    setParams({ doctor: d?.id ?? null });
  };
  const setArea = (a: CareAreaKey | null) => {
    setAreaRaw(a);
    setParams({ area: a });
  };
  // Deep link: open the shared doctor once the list has loaded.
  useEffect(() => {
    if (!doctors) return;
    const id = new URLSearchParams(window.location.search).get('doctor');
    const d = id ? doctors.find((x) => x.id === id) : undefined;
    if (d) {
      setSelectedRaw(d);
      setMode('profile');
    }
  }, [doctors]);

  const feeOf = (d: Doctor) => d.feePoisha ?? settings?.doctorBookingFeePoisha ?? 0;

  // Only the care areas someone on the panel actually covers become filter chips.
  const areas = useMemo(
    () => CARE_AREAS.map((a) => ({ ...a, n: (doctors ?? []).filter((d) => doctorInArea(d, a.key)).length })).filter((a) => a.n > 0 || a.key === area),
    [doctors, area],
  );

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // A symptom typed in the box ("fever", "rash") also finds doctors for that care area.
    const symptomAreas = needle.length >= 3
      ? CARE_AREAS.filter((a) => a.symptoms.some((s) => s.toLowerCase().includes(needle)) || a.label.toLowerCase().includes(needle)).map((a) => a.key)
      : [];
    const rows = (doctors ?? []).filter(
      (d) => (!area || doctorInArea(d, area))
        && (!today || freeToday(d, now))
        && (!needle || doctorHaystack(d).includes(needle) || symptomAreas.some((k) => doctorInArea(d, k))),
    );
    const at = (d: Doctor) => (d.nextSlot ? Date.parse(d.nextSlot.start) : Infinity);
    const stars = (d: Doctor) => (d.rating && d.ratings ? d.rating : 0);
    return rows.sort((a, b) => {
      if (sort === 'fee') return feeOf(a) - feeOf(b) || at(a) - at(b);
      if (sort === 'rating') return stars(b) - stars(a) || (b.ratings ?? 0) - (a.ratings ?? 0) || at(a) - at(b);
      return at(a) - at(b);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctors, q, area, today, sort, settings, now]);

  const upcoming = mine
    ?.filter((b) => b.status === 'CONFIRMED' && new Date(b.endsAt).getTime() > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];

  if (kioskInfo?.kiosk) return <KioskDesk kiosk={kioskInfo.kiosk} />;

  const areaInfo = area ? careArea(area) : null;
  const filtered = !!(q.trim() || area || today);
  // Re-key the list on every filter change so the cards glide in again.
  const listKey = `${q.trim()}|${area}|${today}|${sort}`;

  return (
    <div className="page stack screen doc-page">
      <header className="doc-head">
        <span className="doc-eyebrow">
          <span className="dot" aria-hidden="true" /> BMDC-verified doctors
        </span>
        <h1 className="title">Find your doctor</h1>
        <p className="muted">Talk to a doctor right now, or book a specialist at a time that suits you. Your prescription comes straight to the app.</p>
      </header>

      {upcoming ? (
        <Link href={`/doctors/bookings/${upcoming.id}`} className="doc-upnext">
          <span className="doc-upnext-dot" aria-hidden="true" />
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="small" style={{ display: 'block', opacity: 0.8 }}>Your next consultation</span>
            <strong className="ellipsis" style={{ display: 'block' }}>{upcoming.doctor?.user.name ?? 'Finding your doctor…'}</strong>
          </span>
          <span className="doc-upnext-when">{new Date(upcoming.startsAt).getTime() <= now ? 'Join now' : `in ${countdown(new Date(upcoming.startsAt).getTime() - now)}`}</span>
        </Link>
      ) : null}

      <InstantConsult autoStart={talkNow} area={area} />

      <div className="doc-filters">
        <SearchField value={q} onChange={(v) => { setQ(v); setParams({ q: v.trim() || null }); }} placeholder="Doctor, specialty or symptom" />
        {areas.length ? (
          <div className="area-chips" role="toolbar" aria-label="Filter by care area">
            <button type="button" className={`area-chip${!area ? ' on' : ''}`} aria-pressed={!area} onClick={() => setArea(null)}>
              All
            </button>
            {areas.map((a) => (
              <button
                key={a.key}
                type="button"
                aria-pressed={area === a.key}
                className={`area-chip${area === a.key ? ' on' : ''}`}
                style={{ '--h': AREA_HUE[a.key] } as React.CSSProperties}
                onClick={() => setArea(area === a.key ? null : a.key)}
              >
                <AreaIcon area={a.key} />
                {a.label}
                {a.n ? <span className="area-chip-n">{a.n}</span> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="doc-toolbar">
        <span className="doc-count" aria-live="polite">
          {doctors ? <><b>{list.length}</b> doctor{list.length === 1 ? '' : 's'}{areaInfo ? ` for ${areaInfo.label.toLowerCase()}` : ''}</> : ' '}
        </span>
        <button type="button" className={`doc-today${today ? ' on' : ''}`} aria-pressed={today} onClick={() => setToday(!today)}>
          <span className="doc-today-dot" aria-hidden="true" /> Free today
        </button>
        <div className="doc-sort" role="radiogroup" aria-label="Sort" style={{ '--i': SORTS.findIndex((s) => s.key === sort) } as React.CSSProperties}>
          <span className="doc-sort-thumb" aria-hidden="true" />
          {SORTS.map((s) => (
            <button key={s.key} type="button" role="radio" aria-checked={sort === s.key} onClick={() => setSort(s.key)}>{s.label}</button>
          ))}
        </div>
      </div>

      {error ? <p className="error">{error.message}</p> : null}
      {pending && !doctors ? <SkeletonList rows={3} /> : null}

      {doctors && !list.length ? (
        <div className="doc-empty">
          <span className="doc-empty-ico" aria-hidden="true">
            {area ? <AreaIcon area={area} /> : <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>}
          </span>
          <strong>{doctors.length ? 'No doctor matches yet' : 'No doctors listed yet'}</strong>
          <p>
            {areaInfo
              ? `No ${areaInfo.specialty.toLowerCase()} doctor matches right now, but a general doctor online can still see you and refer you on.`
              : today ? 'Nobody has a free slot left today. Try another day, or talk to a doctor who is online now.' : 'Try a different name, specialty or symptom.'}
          </p>
          <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            {filtered ? <button type="button" className="btn small" onClick={() => { setQ(''); setArea(null); setToday(false); setParams({ q: null }); }}>Clear filters</button> : null}
            <button type="button" className="btn small primary" onClick={() => { window.scrollTo({ top: 0, behavior: 'smooth' }); setTalkNow(true); }}>Talk to a doctor now</button>
          </div>
        </div>
      ) : null}

      <div className="doc-list" key={listKey}>
        {list.map((d) => {
          const isToday = freeToday(d, now);
          return (
            <DoctorCard
              key={d.id}
              d={d}
              className={`doc-anim${isToday ? ' is-today' : ''}`}
              onOpen={() => open(d)}
              footer={(
                <>
                  <span className="grow" style={{ minWidth: 0 }}>
                    {d.nextSlot ? (
                      <>
                        <span className={`doc-next on${isToday ? ' today' : ''}`}>{isToday ? 'Available today' : 'Next free'}</span>
                        <strong className="ellipsis" style={{ display: 'block' }}>{nextLine(d.nextSlot, now)}</strong>
                      </>
                    ) : (
                      <span className="doc-next">No free times this week</span>
                    )}
                  </span>
                  <span className="price">{formatTk(feeOf(d))}</span>
                  <button type="button" className="btn primary small doc-book" disabled={!d.nextSlot} onClick={() => open(d, 'book')}>Book</button>
                </>
              )}
            />
          );
        })}
      </div>

      <Link className="doc-mine" href="/doctors/bookings">
        <span className="quick-glyph" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" /><path d="M14 3v4h4M9 13l2 2 4-4" /></svg>
        </span>
        <span className="grow">
          <strong>My consultations &amp; prescriptions</strong>
          <small>Join calls, read prescriptions, order medicines</small>
        </span>
        <span aria-hidden="true" className="doc-mine-arrow">›</span>
      </Link>

      <Sheet open={!!selected} onClose={() => open(null)} title={mode === 'book' ? 'Book a consultation' : 'Doctor profile'}>
        {selected && mode === 'profile' ? (
          <DoctorProfileView
            d={selected}
            action={(
              <div className="stack" style={{ gap: 10 }}>
                <div className="row between">
                  <span className="grow" style={{ minWidth: 0 }}>
                    <span className="doc-next on">{selected.nextSlot ? 'Next free' : 'Consultation fee'}</span>
                    <strong className="ellipsis" style={{ display: 'block' }}>{selected.nextSlot ? nextLine(selected.nextSlot, now) : 'No free times this week'}</strong>
                  </span>
                  <span className="price">{formatTk(feeOf(selected))}</span>
                </div>
                <button type="button" className="btn primary block" disabled={!selected.nextSlot} onClick={() => setMode('book')}>
                  {selected.nextSlot ? 'Choose a time' : 'Fully booked this week'}
                </button>
              </div>
            )}
          />
        ) : null}
        {selected && mode === 'book' ? <BookDoctor key={selected.id} doctor={selected} fee={feeOf(selected)} /> : null}
      </Sheet>
    </div>
  );
}
