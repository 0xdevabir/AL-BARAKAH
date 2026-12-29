import { CARE_AREAS, formatTk } from '@albarakah/domain';
import { AREA_HUE, AreaIcon, Bi, bnNum, ChannelIcon, Link } from '@albarakah/ui';
import { CATEGORY_BN } from '@/lib/categories';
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
    { bn: 'ডাক্তাররা কি নিবন্ধিত?', abn: 'হ্যাঁ। রোগী দেখার আগে প্রত্যেক ডাক্তারের বিএমডিসি নম্বর আমরা যাচাই করি। নম্বরটি ডাক্তারের পাতায় দেওয়া থাকে।', q: 'Are the doctors registered?', a: 'Yes. We check every doctor’s number with the Bangladesh Medical & Dental Council before they can see patients, and it is shown on their page.' },
    { bn: 'টাকা দেব কীভাবে?', abn: `কলের আগে বিকাশে।${instant ? ` এখনই কথা বলতে লাগে ${formatTk(instant.feePoisha)}।` : ''} সময় বুক করলে আগে ফি দেখবেন, তারপর টাকা দেবেন। ততক্ষণ সময়টি ১০ মিনিট আপনার জন্য রাখা থাকে।`, q: 'How do I pay?', a: `With bKash, before the call.${instant ? ` Talking to a doctor now costs ${formatTk(instant.feePoisha)}.` : ''} For a booked call you see the doctor’s fee before you pay, and your time is held for 10 minutes while you do.` },
    { bn: 'জুম বা গুগল মিট লাগবে?', abn: 'না। কল এখানেই, বারাকাবাড়ির ভেতরে খোলে। বুক করা কলের ১০ মিনিট আগে যোগ দেওয়ার বোতাম আসে। কিছু ডাক্তার হোয়াটসঅ্যাপেও কল করেন।', q: 'Do I need Zoom or Google Meet?', a: 'No. The call opens in your browser, inside BarakaBari. If you book a call, a Join button appears 10 minutes before it starts. Some doctors can also call you on WhatsApp.' },
    { bn: 'কল বাতিল বা সময় বদলানো যাবে?', abn: 'এখনই কথা বলতে চাইলে ডাক্তার ধরার আগ পর্যন্ত বাতিল করা যায়। বুক করা কল শুরুর একটু আগ পর্যন্ত “ভিজিট” পাতা থেকে বদলানো বা বাতিল করা যায়, আর টাকা ফেরত পাঠানো হয়।', q: 'Can I cancel or move a call?', a: 'If you asked to talk now, you can cancel until a doctor picks up. A booked call can be moved or cancelled from “Your visits” until shortly before it starts, and our team sends back what you paid.' },
    { bn: 'প্রেসক্রিপশন কি অন্য দোকানে চলবে?', abn: 'হ্যাঁ। যেকোনো দোকানে দেখাতে বা ছাপিয়ে নিতে পারবেন। চাইলে ৩০ দিন পর্যন্ত এটা দিয়ে আমাদের কাছেও অর্ডার করতে পারবেন।', q: 'Can I use the prescription at another pharmacy?', a: 'Yes. You can show or print it anywhere. You can also order from us with it for 30 days.' },
    { bn: 'জরুরি অবস্থা হলে?', abn: 'কলের জন্য অপেক্ষা করবেন না। কাছের হাসপাতালে যান বা ৯৯৯ নম্বরে ফোন করুন।', q: 'What if it is an emergency?', a: 'Don’t wait for a call. Go to the nearest hospital or ring 999.' },
  ];

  return (
    <>
      <HomeTop online={online} feePoisha={instant?.feePoisha ?? 0} responseMinutes={responseMinutes} hotline={data.hotline} />
      <div className="fp">
        {soonest.length ? (
          <section className="fp-sec" aria-labelledby="fp-docs">
            <div className="fp-head">
              <h2 id="fp-docs"><Bi bn="আপনার ডাক্তারদের চিনুন" en="Meet your doctors" /></h2>
              <Link href="/doctors"><Bi line bn="সব ডাক্তার" en="See all doctors" /></Link>
            </div>
            <DoctorFinder doctors={doctors} />
            <div className="fp-docs" data-n={Math.min(soonest.length, 3)}>
              {soonest.map((d) => <DoctorTile key={d.id} d={d} fee={d.feePoisha ?? data.bookingFee} now={now} />)}
              <Link href={online ? '/doctors?now=1' : '/doctors'} className="fp-any">
                <span className={`fp-any-ring${online ? ' on' : ''}`} aria-hidden="true"><ChannelIcon c="GOOGLE_MEET" size={34} /></span>
                <strong><Bi bn="কোন ডাক্তার দেখাবেন বুঝতে পারছেন না?" en="Not sure who to see?" /></strong>
                <span>{online ? <Bi bn="সমস্যাটা বলুন, যিনি আগে ফ্রি হবেন তিনিই কল করবেন।" en="Tell us what is wrong and the first free doctor will call you." /> : <Bi bn="এই মুহূর্তে কেউ অনলাইনে নেই। একটা সময় বেছে নিন, কলের আগে মনে করিয়ে দেব।" en="No doctor is online this minute. Pick a time and we will remind you before the call." />}</span>
                <span className="btn primary">{online ? <Bi bn="এখনই কথা বলুন" en="Talk to a doctor now" /> : <Bi bn="ফাঁকা সময় দেখুন" en="See free times" />}</span>
              </Link>
            </div>
          </section>
        ) : null}

        <section className="fp-sec" aria-labelledby="fp-areas">
          <div className="fp-head"><h2 id="fp-areas"><Bi bn="কী সমস্যা হচ্ছে?" en="What do you need help with?" /></h2></div>
          <div className="fp-areas">
            {CARE_AREAS.map((a) => {
              const n = doctors.filter((d) => doctorInArea(d, a.key)).length;
              return (
                <Link key={a.key} href={`/doctors?area=${a.key}`} style={{ '--h': AREA_HUE[a.key] } as React.CSSProperties}>
                  <span className="fp-area-ico"><AreaIcon area={a.key} /></span>
                  <span className="fp-area-say"><strong><Bi bn={a.bn} en={a.label} /></strong>{n ? <small><span lang="bn">{bnNum(n)} জন ডাক্তার</span></small> : null}</span>
                </Link>
              );
            })}
          </div>
        </section>

        <section className="fp-sec fp-shop" aria-labelledby="fp-pharm">
          <div className="fp-head">
            <h2 id="fp-pharm"><Bi bn="ঘরে বসে ওষুধ নিন" en="Medicines brought to your door" /></h2>
            <Link href="/search"><Bi line bn="ফার্মেসি খুলুন" en="Open the pharmacy" /></Link>
          </div>
          {categories.length ? (
            <nav className="cat-rail" aria-label="Medicine categories">
              {categories.map((c) => (
                <Link key={c.id} href={`/search?category=${c.slug}`} className="cat-tile">
                  <span className="cat-glyph"><CategoryIcon slug={c.slug} /></span>
                  <strong>{CATEGORY_BN[c.slug] ? <Bi bn={CATEGORY_BN[c.slug]} en={c.name} /> : c.name}</strong>
                </Link>
              ))}
            </nav>
          ) : null}
        </section>

        <section className="fp-sec fp-faq" aria-labelledby="fp-faq">
          <h2 id="fp-faq"><Bi bn="সবাই যা জানতে চান" en="Questions people ask" /></h2>
          <div>
            {faq.map((f) => <details key={f.q} name="faq"><summary><Bi bn={f.bn} en={f.q} /></summary><p lang="bn">{f.abn}</p><p>{f.a}</p></details>)}
          </div>
        </section>
      </div>
      <SiteFooter hotline={data.hotline} />
    </>
  );
}
