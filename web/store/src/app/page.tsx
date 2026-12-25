import { CARE_AREAS, formatTk } from '@albarakah/domain';
import { DoctorPhoto } from '@albarakah/ui';
import Link from 'next/link';
import { AREA_HUE, AreaIcon } from '@/components/AreaIcon';
import { CategoryIcon } from '@/components/CategoryIcon';
import { DoctorFinder } from '@/components/DoctorFinder';
import { type Doctor, doctorInArea, freeToday, nextLine } from '@/lib/doctors';
import { telHref } from '@/lib/tel';

export const dynamic = 'force-dynamic';

const API = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

type Category = { id: string; name: string; slug: string; count?: number };
type Settings = { hotlines?: string[]; instantResponseMinutes?: number; doctorBookingFeePoisha?: number };
type Instant = { available: boolean; doctorsOnDuty: number; feePoisha: number; responseMinutes: number };

async function getJson<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(`${API}${path}`, { next: { revalidate: 30 } });
    return res.ok ? ((await res.json()) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function loadHome() {
  const [categories, doctors, settings, instant] = await Promise.all([
    getJson<Category[]>('/categories', []),
    getJson<Doctor[]>('/doctors', []),
    getJson<Settings | null>('/settings/public', null),
    getJson<Instant | null>('/consultations/instant/status', null),
  ]);
  return {
    categories: Array.isArray(categories) ? categories : [],
    doctors: Array.isArray(doctors) ? doctors : [],
    hotline: settings?.hotlines?.[0],
    bookingFee: settings?.doctorBookingFeePoisha ?? 0,
    instant,
    responseMinutes: instant?.responseMinutes ?? settings?.instantResponseMinutes ?? 10,
  };
}

const STEPS = [
  { t: 'Tell us what’s wrong', b: 'Pick a symptom or a doctor. Takes under a minute.', icon: <path d="M4 6h16M4 12h10M4 18h7" /> },
  { t: 'Talk on a call', b: 'A BMDC-registered doctor rings you in the app, with a chat for photos.', icon: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /> },
  { t: 'Get your prescription', b: 'It lands in the app. Order the medicines in one tap, delivered home.', icon: <><path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" /><path d="M14 3v4h4M9 13l2 2 4-4" /></> },
];

const CARE_POINTS = [
  'BMDC-registered doctors only, checked by our team',
  'A private video or audio call, with chat for photos and reports',
  'Digital prescription you can show at any pharmacy',
  'Follow-up calls booked by your doctor',
];

export default async function HomePage() {
  const data = await loadHome();
  const now = Date.now();
  const { doctors, instant } = data;
  const online = instant?.available ? instant.doctorsOnDuty : 0;
  const feeOf = (d: Doctor) => d.feePoisha ?? data.bookingFee;
  const soonest = [...doctors]
    .sort((a, b) => (a.nextSlot ? Date.parse(a.nextSlot.start) : Infinity) - (b.nextSlot ? Date.parse(b.nextSlot.start) : Infinity))
    .slice(0, 10);
  const faces = soonest.slice(0, 5);
  const todayCount = doctors.filter((d) => freeToday(d, now)).length;
  const specialties = new Set(doctors.map((d) => d.specialty)).size;
  const categories = data.categories.filter((c) => c.count === undefined || c.count > 0).slice(0, 12);

  return (
    <div className="dh">
      <section className="dh-hero" aria-label="See a doctor">
        <div className="dh-photo">
          <img
            src="/home/hero-doctor-1800.jpg"
            srcSet="/home/hero-doctor-900.jpg 900w, /home/hero-doctor-1800.jpg 1800w"
            sizes="(min-width: 900px) 1240px, 100vw"
            alt="A doctor in a white coat with a stethoscope"
            width={1800}
            height={1200}
            fetchPriority="high"
            decoding="async"
          />
        </div>
        <div className="dh-scrim" aria-hidden="true" />
        <div className="dh-bg" aria-hidden="true">
          <div className="dh-orb dh-orb-a" />
          <div className="dh-orb dh-orb-b" />
        </div>

        <div className="dh-copy">
          <span className={`dh-live${online ? ' on' : ''}`}>
            <span className="dh-live-dot" aria-hidden="true" />
            {online ? `${online} doctor${online === 1 ? '' : 's'} online now` : todayCount ? `${todayCount} doctor${todayCount === 1 ? '' : 's'} free today` : 'Book a doctor online'}
          </span>
          <h1>
            See a doctor
            <span className="dh-h1-accent"> in minutes.</span>
          </h1>
          <p className="dh-bn" lang="bn">ঘরে বসেই ডাক্তার দেখান</p>
          <p className="dh-lede">
            Verified doctors on call, from home. Your prescription arrives in the app and medicines come to your door.
          </p>

          <DoctorFinder doctors={doctors} />

          <div className="dh-ctas">
            <Link href="/doctors?now=1" className={`dh-now${online ? '' : ' off'}`}>
              <span className="dh-now-bolt" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></svg>
              </span>
              <span className="grow">
                <strong>{online ? 'Talk to a doctor now' : 'Instant consult'}</strong>
                <small>{online ? `Joins in ~${data.responseMinutes} min${instant ? ` · ${formatTk(instant.feePoisha)}` : ''}` : 'Opens when a doctor is online'}</small>
              </span>
            </Link>
            <Link href="/doctors" className="dh-browse">Browse all doctors</Link>
          </div>

          {faces.length ? (
            <Link href="/doctors" className="dh-team">
              <span className="dh-stack" aria-hidden="true">
                {faces.map((d) => <DoctorPhoto key={d.id} d={d} size={34} />)}
              </span>
              <span>
                <strong>{doctors.length} verified doctor{doctors.length === 1 ? '' : 's'}</strong>
                <small>{specialties} specialt{specialties === 1 ? 'y' : 'ies'} · BMDC registered</small>
              </span>
            </Link>
          ) : null}
        </div>

        <div className="dh-art" aria-hidden="true">
          <div className="dh-float dh-float-c">
            <span className="dh-float-ico shield">
              <svg viewBox="0 0 24 24"><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></svg>
            </span>
            <span><strong>BMDC verified</strong><small>Every doctor checked</small></span>
          </div>
          <div className="dh-float dh-float-a">
            <span className="dh-float-ico ok">✓</span>
            <span><strong>Prescription ready</strong><small>Order medicines in one tap</small></span>
          </div>
          <div className="dh-float dh-float-b">
            <span className="dh-float-ico">
              <svg viewBox="0 0 24 24"><path d="M15 10l5-3v10l-5-3M3 7h12v10H3z" /></svg>
            </span>
            <span><strong>{faces[0] ? faces[0].name : 'Your doctor'}</strong><small>joined the call</small></span>
          </div>
        </div>

        <ul className="dh-trust">
          <li>
            <span className="dh-trust-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></svg></span>
            <b>{doctors.length || '—'}</b><span>verified doctors</span>
          </li>
          <li>
            <span className="dh-trust-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 12h4l2-5 4 10 2-5h4" /></svg></span>
            <b>{specialties || '—'}</b><span>specialties</span>
          </li>
          <li>
            <span className="dh-trust-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg></span>
            <b>~{data.responseMinutes} min</b><span>to a doctor</span>
          </li>
          <li>
            <span className="dh-trust-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></svg></span>
            <b>BMDC</b><span>registered only</span>
          </li>
        </ul>
      </section>

      <div className="dh-body">
        <section className="dh-sec" aria-labelledby="dh-areas">
          <div className="dh-sec-head">
            <h2 id="dh-areas">What’s bothering you?</h2>
            <Link href="/doctors">All specialties</Link>
          </div>
          <nav className="area-grid">
            {CARE_AREAS.map((a, i) => {
              const n = doctors.filter((d) => doctorInArea(d, a.key)).length;
              return (
                <Link
                  key={a.key}
                  href={`/doctors?area=${a.key}`}
                  className="area-tile"
                  style={{ '--h': AREA_HUE[a.key], '--i': i } as React.CSSProperties}
                >
                  <span className="area-glyph"><AreaIcon area={a.key} /></span>
                  <strong>{a.label}</strong>
                  <small>{n ? `${n} doctor${n === 1 ? '' : 's'}` : a.hint}</small>
                </Link>
              );
            })}
          </nav>
        </section>

        {soonest.length ? (
          <section className="dh-sec" aria-labelledby="dh-docs">
            <div className="dh-sec-head">
              <h2 id="dh-docs">Doctors available soon</h2>
              <Link href="/doctors">See all {doctors.length}</Link>
            </div>
            <div className="doc-rail">
              {soonest.map((d, i) => (
                <Link key={d.id} href={`/doctors?doctor=${d.id}`} className="doc-mini" style={{ '--i': i } as React.CSSProperties}>
                  <span className="doc-mini-top">
                    <DoctorPhoto d={d} size={58} />
                    {freeToday(d, now) ? <span className="doc-mini-today">Today</span> : null}
                  </span>
                  <strong className="doc-mini-name">{d.name}</strong>
                  <span className="doc-mini-spec">{d.specialty}</span>
                  <span className="doc-mini-meta">
                    {d.rating && d.ratings ? <span>★ {d.rating.toFixed(1)}</span> : null}
                    {d.experienceYears ? <span>{d.experienceYears} yrs</span> : null}
                  </span>
                  <span className="doc-mini-foot">
                    <span className={`doc-mini-when${d.nextSlot ? ' on' : ''}`}>{d.nextSlot ? nextLine(d.nextSlot, now) : 'Fully booked'}</span>
                    <span className="price">{formatTk(feeOf(d))}</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        <section className="dh-sec" aria-labelledby="dh-how">
          <div className="dh-sec-head">
            <h2 id="dh-how">How it works</h2>
          </div>
          <ol className="dh-steps">
            {STEPS.map((s, i) => (
              <li key={s.t} style={{ '--i': i } as React.CSSProperties}>
                <span className="dh-step-ico">
                  <svg viewBox="0 0 24 24" aria-hidden="true">{s.icon}</svg>
                  <b>{i + 1}</b>
                </span>
                <strong>{s.t}</strong>
                <span>{s.b}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="dh-sec dh-care" aria-labelledby="dh-care">
          <figure className="dh-care-photo">
            <img src="/home/telecare-1200.jpg" alt="A doctor writing notes on a laptop, a stethoscope beside it" width={1200} height={800} loading="lazy" decoding="async" />
            <figcaption className="dh-care-badge">
              <span className="dh-float-ico ok">✓</span>
              <span><strong>Prescription in the app</strong><small>Medicines delivered home</small></span>
            </figcaption>
          </figure>
          <div className="dh-care-copy">
            <span className="dh-kicker">Care from home</span>
            <h2 id="dh-care">A real clinic visit, without the waiting room.</h2>
            <p>Your doctor talks to you, writes the prescription in the app and keeps your history in one place, so a follow-up takes one tap.</p>
            <ul className="dh-checks">
              {CARE_POINTS.map((t) => (
                <li key={t}>
                  <span aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
                  {t}
                </li>
              ))}
            </ul>
            <div className="dh-care-ctas">
              <Link href="/doctors" className="btn primary">Find your doctor</Link>
              <Link href="/prescription" className="btn ghost">Upload a prescription</Link>
            </div>
          </div>
        </section>

        <section className="dh-sec dh-pharmacy" aria-labelledby="dh-pharm">
          <div className="dh-sec-head">
            <h2 id="dh-pharm">Pharmacy</h2>
            <Link href="/search">Shop medicines</Link>
          </div>
          <nav className="dh-pharm-tiles">
            <Link href="/prescription" className="dh-pharm-tile">
              <span className="quick-glyph" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" /><path d="M14 3v4h4M9 12h2.5a1.5 1.5 0 0 1 0 3H9v-3Zm0 3v3m2-3 3 3" /></svg>
              </span>
              <strong>Upload a prescription</strong>
              <span>We read it and deliver</span>
            </Link>
            <Link href="/search" className="dh-pharm-tile">
              <span className="quick-glyph" aria-hidden="true">
                <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
              </span>
              <strong>Find a medicine</strong>
              <span>By brand or generic name</span>
            </Link>
            {data.hotline ? (
              <a href={telHref(data.hotline)} className="dh-pharm-tile">
                <span className="quick-glyph" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M5 4h3.5l1.5 4-2 1.3a10.5 10.5 0 0 0 6.7 6.7L16 14l4 1.5V19a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1Z" /></svg>
                </span>
                <strong>Call the hotline</strong>
                <span className="mono">{data.hotline}</span>
              </a>
            ) : (
              <Link href="/orders" className="dh-pharm-tile">
                <span className="quick-glyph" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></svg>
                </span>
                <strong>Your orders</strong>
                <span>Reorder or track a delivery</span>
              </Link>
            )}
          </nav>
          {categories.length ? (
            <nav className="cat-rail" aria-label="Medicine categories">
              {categories.map((c) => (
                <Link key={c.id} href={`/search?category=${c.slug}`} className="cat-tile">
                  <span className="cat-glyph"><CategoryIcon slug={c.slug} /></span>
                  <strong>{c.name}</strong>
                </Link>
              ))}
            </nav>
          ) : null}
        </section>

        <p className="dh-emergency">
          <b>Emergency?</b> Chest pain, trouble breathing or heavy bleeding needs a hospital, not a phone call. Call <a href="tel:999">999</a>.
        </p>
      </div>
    </div>
  );
}
