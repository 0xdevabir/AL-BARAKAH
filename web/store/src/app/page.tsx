import { CARE_AREAS, formatTk } from '@albarakah/domain';
import { AREA_HUE, AreaIcon, ChannelIcon } from '@albarakah/ui';
import Link from 'next/link';
import { BrandLockup } from '@/components/BrandLockup';
import { CategoryIcon } from '@/components/CategoryIcon';
import { DoctorFinder } from '@/components/DoctorFinder';
import { DoctorTile } from '@/components/DoctorTile';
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

/** The picture beside the headline, dressed as the call a patient gets: it rings, connects, and the prescription arrives. */
function CallScene() {
  return (
    <div className="fp-call" role="img" aria-label="A doctor on a BarakaBari video call. When the call ends, the prescription appears.">
      <img src="/home/hero-doctor-1800.jpg" srcSet="/home/hero-doctor-900.jpg 900w, /home/hero-doctor-1800.jpg 1800w" sizes="(min-width: 900px) 900px, 660px" alt="" width={1800} height={1200} fetchPriority="high" />
      <div className="fp-call-name" aria-hidden="true">
        <strong>Your doctor</strong>
        <span className="fp-say"><i>Calling you…</i><i>On the call</i></span>
      </div>
      <div className="fp-rx" aria-hidden="true">
        <span className="fp-rx-mark">℞</span>
        <span className="fp-rx-title"><strong>Your prescription is ready</strong><small>Order the medicines in one tap</small></span>
        <span className="fp-rx-tick"><svg viewBox="0 0 24 24"><path d="m5 12.500 4.500 4.500L19 7.500" /></svg></span>
      </div>
      <div className="fp-keys" aria-hidden="true">
        <span><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3" /></svg></span>
        <span><ChannelIcon c="GOOGLE_MEET" size={24} /></span>
        <span className="end"><svg viewBox="0 0 24 24"><path d="M3.500 14.500c-.9-1-.9-2.600.1-3.500a12.500 12.500 0 0 1 16.800 0c1 .9 1 2.500.1 3.500l-1 1c-.5.5-1.300.6-1.900.2l-2.200-1.300a1.300 1.300 0 0 1-.6-1.400l.2-1.400a10 10 0 0 0-6 0l.2 1.400c.1.500-.1 1.100-.6 1.400l-2.200 1.300c-.6.4-1.400.3-1.900-.2l-1-1Z" /></svg></span>
      </div>
    </div>
  );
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

  const steps = [
    { t: 'Say what is wrong', b: 'Choose a doctor and a time, or answer a few questions and the first free doctor takes you.' },
    { t: 'Talk on a video call', b: 'The doctor rings you here in BarakaBari. You can send photos and reports in the chat while you talk.' },
    { t: 'Get your prescription', b: 'It appears in the app when the call ends. Show it at any pharmacy, or have the medicines brought to your door.' },
  ];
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
      <div className="fp">
        <div className="fp-brand"><BrandLockup size={30} /></div>
        <section className="fp-hero" aria-labelledby="fp-title">
          <div className="fp-copy">
            <h1 id="fp-title">See a doctor without leaving home</h1>
            <p>A registered doctor calls you by video, writes your prescription, and we bring the medicines to your door.</p>
            <DoctorFinder doctors={doctors} />
            <div className="fp-ctas">
              {online ? (
                <Link href="/doctors?now=1" className="fp-now">
                  <span className="fp-now-ico"><ChannelIcon c="GOOGLE_MEET" size={24} /></span>
                  <span><strong>Talk to a doctor now</strong><small>{online} online, usually within {responseMinutes} minutes</small></span>
                  <b>{formatTk(instant?.feePoisha ?? 0)}</b>
                </Link>
              ) : (
                <Link href="/doctors" className="fp-now">
                  <span className="fp-now-ico"><ChannelIcon c="GOOGLE_MEET" size={24} /></span>
                  <span><strong>Book a doctor</strong><small>Choose a time that suits you</small></span>
                </Link>
              )}
            </div>
          </div>
          <CallScene />
        </section>

        {soonest.length ? (
          <section className="fp-sec" aria-labelledby="fp-docs">
            <div className="fp-head">
              <h2 id="fp-docs">Meet your doctors</h2>
              <Link href="/doctors">See all doctors</Link>
            </div>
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

        <section className="fp-sec fp-how" aria-labelledby="fp-how">
          <img src="/home/telecare-1200.jpg" alt="A doctor typing notes on a laptop with a stethoscope beside it" width={1200} height={800} loading="lazy" decoding="async" />
          <div>
            <h2 id="fp-how">How a visit works</h2>
            <ol>{steps.map((s) => <li key={s.t}><div><strong>{s.t}</strong><p>{s.b}</p></div></li>)}</ol>
          </div>
        </section>

        <section className="fp-sec" aria-labelledby="fp-pharm">
          <div className="fp-head">
            <h2 id="fp-pharm">Medicines, brought to you</h2>
            <Link href="/search">Open the pharmacy</Link>
          </div>
          <nav className="fp-pharm" aria-label="Pharmacy">
            <Link href="/prescription" className="lead">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.500A1.500 1.500 0 0 1 5.500 7H8l1.300-2h5.400L16 7h2.500A1.500 1.500 0 0 1 20 8.500v9a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17.500v-9Z" /><circle cx="12" cy="12.800" r="3.300" /></svg>
              <span><strong>Send a photo of your prescription</strong><small>We read it, check it with you and deliver</small></span>
            </Link>
            <Link href="/search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.500" /><path d="m16 16 4 4" /></svg>
              <span><strong>Find a medicine</strong><small>By brand or generic name</small></span>
            </Link>
            <Link href="/orders">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.500 12 3l8 4.500v9L12 21l-8-4.500v-9Z" /><path d="M4 7.500 12 12l8-4.500M12 12v9" /></svg>
              <span><strong>Track or reorder</strong><small>Your past orders in one place</small></span>
            </Link>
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
