import { CARE_AREAS, formatTk } from '@albarakah/domain';
import { AREA_HUE, AreaIcon, ChannelIcon, Link } from '@albarakah/ui';
import { BrandLockup } from '@/components/BrandLockup';
import { CategoryIcon } from '@/components/CategoryIcon';
import { DoctorFinder } from '@/components/DoctorFinder';
import { DoctorTile } from '@/components/DoctorTile';
import { HomeTop } from '@/components/HomeTop';
import { SiteFooter } from '@/components/SiteFooter';
import { type Doctor, doctorInArea } from '@/lib/doctors';
import { getJson, type Settings } from '@/lib/server';

export const dynamic = 'force-dynamic';

type Category = { id: string; name: string; slug: string; count?: number };
type Instant = { available: boolean; doctorsOnDuty: number; feePoisha: number; responseMinutes: number };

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

export default async function HomePage() {
  const data = await loadHome();
  const now = Date.now();
  const { doctors, instant, responseMinutes } = data;
  const online = instant?.available ? instant.doctorsOnDuty : 0;
  const soonest = [...doctors]
    .sort((a, b) => (a.nextSlot ? Date.parse(a.nextSlot.start) : Infinity) - (b.nextSlot ? Date.parse(b.nextSlot.start) : Infinity))
    .slice(0, 5);
  const categories = data.categories.filter((c) => c.count === undefined || c.count > 0).slice(0, 12);

  const faq = [
    { q: 'Are the doctors registered?', a: 'Yes. We check every doctor’s number with the Bangladesh Medical & Dental Council before they can see patients, and it is shown on their page.' },
    { q: 'How do I pay?', a: `With bKash, before the call.${instant ? ` Talking to a doctor now costs ${formatTk(instant.feePoisha)}.` : ''} For a booked call you see the doctor’s fee before you pay, and your time is held for 10 minutes while you do.` },
    { q: 'Do I need Zoom or Google Meet?', a: 'No. The call opens in your browser, inside BarakaBari. If you book a call, a Join button appears 10 minutes before it starts. Some doctors can also call you on WhatsApp.' },
    { q: 'Can I cancel or move a call?', a: 'If you asked to talk now, you can cancel until a doctor picks up. A booked call can be moved or cancelled from “My consultations” until shortly before it starts, and our team sends back what you paid.' },
    { q: 'Can I use the prescription at another pharmacy?', a: 'Yes. You can show or print it anywhere. You can also order from us with it for 30 days.' },
    { q: 'What if it is an emergency?', a: 'Don’t wait for a call. Go to the nearest hospital or ring 999.' },
  ];

  return (
    <>
      <HomeTop online={online} feePoisha={instant?.feePoisha ?? 0} responseMinutes={responseMinutes} hotline={data.hotline} />
      <div className="fp">
        {soonest.length ? (
          <section className="fp-sec" aria-labelledby="fp-docs">
            <div className="fp-head">
              <h2 id="fp-docs">Meet your doctors</h2>
              <Link href="/doctors">See all doctors</Link>
            </div>
            <DoctorFinder doctors={doctors} />
            <div className="fp-docs" data-n={Math.min(soonest.length, 3)}>
              {soonest.map((d) => <DoctorTile key={d.id} d={d} fee={d.feePoisha ?? data.bookingFee} now={now} />)}
              <Link href={online ? '/doctors?now=1' : '/doctors'} className="fp-any">
                <span className={`fp-any-ring${online ? ' on' : ''}`} aria-hidden="true"><ChannelIcon c="GOOGLE_MEET" size={34} /></span>
                <strong>Not sure who to see?</strong>
                <span>{online ? 'Tell us what is wrong and the first free doctor will call you.' : 'No doctor is online this minute. Pick a time and we will remind you before the call.'}</span>
                <span className="btn primary">{online ? 'Talk to a doctor now' : 'See free times'}</span>
              </Link>
            </div>
          </section>
        ) : null}

        <section className="fp-sec" aria-labelledby="fp-areas">
          <div className="fp-head"><h2 id="fp-areas">What do you need help with?</h2></div>
          <div className="fp-areas">
            {CARE_AREAS.map((a) => {
              const n = doctors.filter((d) => doctorInArea(d, a.key)).length;
              return (
                <Link key={a.key} href={`/doctors?area=${a.key}`} style={{ '--h': AREA_HUE[a.key] } as React.CSSProperties}>
                  <span className="fp-area-ico"><AreaIcon area={a.key} /></span>
                  <span><strong>{a.label}</strong><small>{n ? `${n} doctor${n === 1 ? '' : 's'}` : a.symptoms.slice(0, 2).join(', ')}</small></span>
                </Link>
              );
            })}
          </div>
        </section>

        <section className="fp-sec" aria-labelledby="fp-pharm">
          <div className="fp-head">
            <h2 id="fp-pharm">From the pharmacy</h2>
            <Link href="/search">Open the pharmacy</Link>
          </div>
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

        <section className="fp-sec fp-faq" aria-labelledby="fp-faq">
          <h2 id="fp-faq">Questions people ask</h2>
          <div>
            {faq.map((f) => <details key={f.q} name="faq"><summary>{f.q}</summary><p>{f.a}</p></details>)}
          </div>
        </section>
      </div>
      <SiteFooter hotline={data.hotline} />
    </>
  );
}
