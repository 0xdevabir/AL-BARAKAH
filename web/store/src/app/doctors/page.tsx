'use client';

import { CARE_AREAS, type CareAreaKey, careArea, findAreas, searchText } from '@albarakah/domain';
import { AREA_HUE, AreaIcon, Bi, Icon, Link, num, say, SearchField, Skeleton, T, useLang } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { DoctorTile } from '@/components/DoctorTile';
import { InstantConsult } from '@/components/InstantConsult';
import { SiteFooter } from '@/components/SiteFooter';
import { useApi, useGet } from '@/lib/api';
import { countdown, type Doctor, doctorHaystack, doctorInArea, freeToday } from '@/lib/doctors';

type Sort = 'soonest' | 'rating' | 'fee';
const SORTS: { key: Sort; label: string; bn: string }[] = [
  { key: 'soonest', label: 'Soonest', bn: 'আগে পাব' },
  { key: 'rating', label: 'Top rated', bn: 'সেরা' },
  { key: 'fee', label: 'Lowest fee', bn: 'কম ফি' },
];

/**
 * The search lives in the query string (?q=, ?area=, ?now=1), so links from the home page land in the right place.
 * A doctor's own page is /doctors/<id>.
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
  useLang();
  const router = useRouter();
  const { user } = useApi();
  const { data: doctors, pending, error } = useGet<Doctor[]>('/doctors', { staleMs: 60_000 });
  const { data: settings } = useGet<{ doctorBookingFeePoisha?: number; hotlines?: string[] }>('/settings/public', { staleMs: 600_000 });
  const { data: mine } = useGet<Mine[]>(user ? '/consultations' : null, { staleMs: 60_000 });
  const [q, setQ] = useState('');
  const [area, setAreaRaw] = useState<CareAreaKey | null>(null);
  const [today, setToday] = useState(false);
  const [sort, setSort] = useState<Sort>('soonest');
  const [talkNow, setTalkNow] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Arrive with the search the patient started elsewhere.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    // Links shared before doctors had their own page.
    const old = p.get('doctor');
    if (old) return router.replace(`/doctors/${encodeURIComponent(old)}`);
    const a = p.get('area');
    if (isArea(a)) setAreaRaw(a);
    if (p.get('q')) setQ(p.get('q')!);
    if (p.get('now') === '1') setTalkNow(true);
  }, [router]);

  const setArea = (a: CareAreaKey | null) => {
    setAreaRaw(a);
    setParams({ area: a });
  };
  const feeOf = (d: Doctor) => d.feePoisha ?? settings?.doctorBookingFeePoisha ?? 0;

  // Only the care areas someone on the panel actually covers become filter chips.
  const areas = useMemo(
    () => CARE_AREAS.map((a) => ({ ...a, n: (doctors ?? []).filter((d) => doctorInArea(d, a.key)).length })).filter((a) => a.n > 0 || a.key === area),
    [doctors, area],
  );

  const list = useMemo(() => {
    const needle = searchText(q.trim());
    // A symptom typed in the box ("fever", "rash") also finds doctors for that care area.
    const symptomAreas = findAreas(needle);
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

  const areaInfo = area ? careArea(area) : null;
  const filtered = !!(q.trim() || area || today);
  // Re-key the list on every filter change so the cards glide in again.
  const listKey = `${q.trim()}|${area}|${today}|${sort}`;

  return (
    <>
    <div className="page stack doctors-page">
      <header className="doc-head">
        <h1><Bi bn="আপনার ডাক্তার খুঁজুন" en="Find your doctor" /></h1>
        <p><Bi bn="সুবিধামতো সময় নিন, অথবা এখনই কথা বলুন। সব ডাক্তার বিএমডিসি নিবন্ধিত।" en="Book a video call, or talk to whoever is free right now. Every doctor is checked against the BMDC register." /></p>
      </header>

      {upcoming ? (
        <Link href={`/doctors/bookings/${upcoming.id}`} className="doc-upnext">
          <span className="doc-upnext-dot" aria-hidden="true" />
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="small" style={{ display: 'block', opacity: 0.8 }}><Bi line bn="আপনার পরের ভিজিট" en="Your next visit" /></span>
            <strong className="ellipsis" style={{ display: 'block' }}>{upcoming.doctor?.user.name ?? <T>Finding your doctor…</T>}</strong>
          </span>
          <span className="doc-upnext-when">{new Date(upcoming.startsAt).getTime() <= now ? say('Join now') : say`in ${countdown(new Date(upcoming.startsAt).getTime() - now)}`}</span>
        </Link>
      ) : null}

      <InstantConsult autoStart={talkNow} area={area} />

      <div className="doc-filters">
        <SearchField value={q} onChange={(v) => { setQ(v); setParams({ q: v.trim() || null }); }} placeholder={say('Doctor or problem, such as fever')} />
        {areas.length ? (
          <div className="area-chips" role="toolbar" aria-label={say('Filter by care area')}>
            <button type="button" className={`area-chip${!area ? ' on' : ''}`} aria-pressed={!area} onClick={() => setArea(null)}>
              <Bi line bn="সব" en="All" />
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
                <Bi bn={a.bn} en={a.label} />
                {a.n ? <span className="area-chip-n">{num(a.n)}</span> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="doc-toolbar" hidden={(doctors?.length ?? 0) < 2}>
        <span className="doc-count" aria-live="polite">
          {doctors ? <><b>{num(list.length)}</b> {say(list.length === 1 ? 'doctor' : 'doctors')}</> : ' '}
        </span>
        <button type="button" className={`doc-today${today ? ' on' : ''}`} aria-pressed={today} onClick={() => setToday(!today)}>
          <span className="doc-today-dot" aria-hidden="true" /> <Bi line bn="আজ ফ্রি" en="Free today" />
        </button>
        <div className="doc-sort" role="radiogroup" aria-label={say('Sort')} style={{ '--i': SORTS.findIndex((s) => s.key === sort) } as React.CSSProperties}>
          <span className="doc-sort-thumb" aria-hidden="true" />
          {SORTS.map((s) => (
            <button key={s.key} type="button" role="radio" aria-checked={sort === s.key} onClick={() => setSort(s.key)}><Bi bn={s.bn} en={s.label} /></button>
          ))}
        </div>
      </div>

      {error ? <p className="error">{say(error.message)}</p> : null}
      {pending && !doctors ? <div className="doc-list" aria-busy="true">{[0, 1, 2].map((i) => <Skeleton key={i} h={220} r={24} />)}</div> : null}

      {doctors && !list.length ? (
        <div className="doc-empty">
          <span className="doc-empty-ico" aria-hidden="true">
            {area ? <AreaIcon area={area} /> : <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>}
          </span>
          <strong>{doctors.length ? <Bi bn="এমন ডাক্তার পাওয়া যায়নি" en="No doctor matches" /> : <Bi bn="এখনো কোনো ডাক্তার নেই" en="No doctors listed yet" />}</strong>
          <p>
            {areaInfo
              ? say`No ${areaInfo.specialty.toLowerCase()} doctor matches right now, but a general doctor online can still see you and refer you on.`
              : today ? say('Nobody has a free slot left today. Try another day, or talk to a doctor who is online now.') : say('Try a different name, specialty or symptom.')}
          </p>
          <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            {filtered ? <button type="button" className="btn small" onClick={() => { setQ(''); setArea(null); setToday(false); setParams({ q: null }); }}><Bi line bn="সব মুছুন" en="Clear filters" /></button> : null}
            <button type="button" className="btn small primary" onClick={() => { window.scrollTo({ top: 0, behavior: 'smooth' }); setTalkNow(true); }}><Bi line bn="এখনই কথা বলুন" en="Talk to a doctor now" /></button>
          </div>
        </div>
      ) : null}

      <div className="doc-list" key={listKey}>
        {list.map((d) => <DoctorTile key={d.id} d={d} fee={feeOf(d)} now={now} />)}
      </div>

      <Link className="doc-mine" href="/doctors/bookings">
        <span className="quick-glyph" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" /><path d="M14 3v4h4M9 13l2 2 4-4" /></svg>
        </span>
        <span className="grow">
          <strong><Bi bn="আমার ভিজিট ও প্রেসক্রিপশন" en="My visits and prescriptions" /></strong>
        </span>
        <span aria-hidden="true" className="doc-mine-arrow"><Icon name="next" size={20} /></span>
      </Link>

    </div>
    <SiteFooter hotline={settings?.hotlines?.[0]} />
    </>
  );
}
