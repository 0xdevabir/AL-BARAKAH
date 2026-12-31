import { Bi, bnNum, ChannelIcon, formatTk, Link, say, useLang } from '@albarakah/ui';
import { telHref } from '@/lib/tel';
import { BrandLockup } from './BrandLockup';
import { Cross } from './Mark';

/**
 * The opening. While the doctors' pictures load, the logo's cross draws itself in the middle of the screen; when they are
 * ready the same cross grows into its place behind them. It is switched on while the page is being read, before the first
 * paint, so nothing flashes; only on a real page load, once per visit, and it never waits longer than two seconds.
 */
const OPENING = `(function(){try{
if(scrollY>0||matchMedia('(prefers-reduced-motion: reduce)').matches||sessionStorage.getItem('bb-opened'))return;
sessionStorage.setItem('bb-opened','1');
var h=document.documentElement,r=document.querySelector('.ht-cross').getBoundingClientRect(),z=function(ms){return new Promise(function(ok){setTimeout(ok,ms)})};
h.style.setProperty('--ox',innerWidth/2-r.left-r.width/2+'px');h.style.setProperty('--oy',innerHeight/2-r.top-r.height/2-26+'px');h.style.setProperty('--os',84/r.width);
h.dataset.open='load';
var ready=Promise.all([].map.call(document.querySelectorAll('.ht-docs img'),function(i){return i.decode().catch(function(){})}));
Promise.all([z(1100),Promise.race([ready,z(2000)])]).then(function(){h.dataset.open='go';return z(2000)}).then(function(){delete h.dataset.open});
}catch(e){delete document.documentElement.dataset.open}})()`;

/** Cut-outs from one studio shoot, so the light on both matches. Widths of the 800, 1400 and 2000 px high files. */
const DOCTORS = { man: [655, 1147, 1638], woman: [525, 919, 1313] } as const;

function Portrait({ who, lazy }: { who: keyof typeof DOCTORS; lazy?: boolean }) {
  const [s, m, l] = DOCTORS[who];
  return (
    <img
      className={`dr-${who}`}
      src={`/home/team-${who}-800.webp`}
      srcSet={`/home/team-${who}-800.webp ${s}w, /home/team-${who}-1400.webp ${m}w, /home/team-${who}-2000.webp ${l}w`}
      sizes={lazy ? '340px' : '(min-width: 900px) 38vw, 60vw'}
      width={m}
      height={1400}
      alt=""
      decoding="async"
      {...(lazy ? { loading: 'lazy' as const } : { fetchPriority: 'high' as const })}
    />
  );
}

export interface HomeTopProps {
  online: number;
  feePoisha: number;
  responseMinutes: number;
  hotline?: string;
}

export function HomeTop({ online, feePoisha, responseMinutes, hotline }: HomeTopProps) {
  useLang();
  const talk = online ? '/doctors?now=1' : '/doctors';
  const tiles = [
    { key: 'book', bn: 'সময় বুক করুন', en: 'Book a time', href: '/doctors', art: <CalendarArt /> },
    { key: 'rx', bn: 'আমার প্রেসক্রিপশন', en: 'My prescriptions', href: '/doctors/bookings', art: <RxArt /> },
    { key: 'ride', bn: 'ওষুধ অর্ডার করুন', en: 'Order medicines', href: '/search', art: <RideArt /> },
    { key: 'photo', bn: 'প্রেসক্রিপশনের ছবি পাঠান', en: 'Send a photo of a prescription', href: '/prescription', art: <PhotoArt /> },
    ...(hotline ? [{ key: 'centre', bn: 'কাছের সেন্টারে যান', en: 'Call to find a medical centre', href: telHref(hotline), art: <CentreArt /> }] : []),
  ];

  return (
    <div className="ht">
      <section className="ht-hero" aria-labelledby="fp-title">
        <div className="ht-aura" aria-hidden="true"><Cross /></div>
        <Cross className="ht-cross" />
        <div className="ht-docs" role="img" aria-label={say('Two smiling doctors in white coats')}>
          <Portrait who="man" /><Portrait who="woman" />
        </div>
        <span className="ht-floor" aria-hidden="true" />
        <span className="ht-load" aria-hidden="true">BarakaBari</span>
        <div className="ht-in">
          <div className="ht-copy">
            <div className="ht-brand"><BrandLockup size={30} tone="light" /></div>
            <h1 id="fp-title"><Bi bn={<>ঘরে বসেই <br />ডাক্তার দেখান</>} en="See a doctor from home" /></h1>
            <p className="ht-lead"><Bi bn="ফোন বা কম্পিউটার থেকেই ভিডিওতে কথা বলুন নিবন্ধিত ডাক্তারের সঙ্গে।" en="Talk to a registered doctor on video, from your phone or computer." /></p>
            {online ? <p className="ht-live"><Bi bn={`${bnNum(online)} জন ডাক্তার অনলাইনে, ${bnNum(responseMinutes)} মিনিটের মধ্যে কল`} en={`${online} online, usually with you within ${responseMinutes} minutes`} /></p> : null}
          </div>
          <div className="ht-go">
            <Link href={talk} className="ht-main">
              <ChannelIcon c="GOOGLE_MEET" size={28} />
              {online ? <Bi bn="এখনই কথা বলুন" en="Talk to a doctor now" /> : <Bi bn="ডাক্তারের সময় নিন" en="Book a doctor" />}
              {online ? <b>{formatTk(feePoisha)}</b> : null}
            </Link>
            <Link href="/search" className="ht-second"><Bi bn="ওষুধ অর্ডার করুন" en="Order medicines" /></Link>
            <a href="#services" className="ht-down" aria-label={say('See our services')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5.500 12.500 12 19l6.500-6.500" /></svg>
            </a>
          </div>
          <ol className="ht-way">
            <li><i><ChannelIcon c="GOOGLE_MEET" size={26} /></i><Bi bn="ভিডিওতে ডাক্তার" en="Talk on video" /></li>
            <li><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.500h8.500L19 8v12.500H6ZM14 3.500V8.500h5M9.500 13h6M9.500 16.500h4" /></svg></i><Bi bn="ফোনেই প্রেসক্রিপশন" en="Prescription on your phone" /></li>
            <li><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11 12 4l8 7v9.500H4ZM12 11v6M9 14h6" /></svg></i><Bi bn="দরজায় ওষুধ" en="Medicines at your door" /></li>
          </ol>
        </div>
        <script dangerouslySetInnerHTML={{ __html: OPENING }} />
      </section>

      <section className="ht-board" id="services" aria-labelledby="ht-services">
        <h2 id="ht-services"><Bi bn="ডাক্তার থেকে ওষুধ, সব এক জায়গায়" en="From the doctor to the medicines, all in one place" /></h2>
        <ul className="ht-tiles">
          <li className="tl-call">
            <Link href={talk} className="tl">
              <span className="tl-copy">
                <strong>{online ? <Bi bn="এখনই ডাক্তার দেখান" en="Talk to a doctor now" /> : <Bi bn="ভিডিওতে ডাক্তার দেখান" en="See a doctor on video" />}</strong>
                <span className="tl-note">
                  {online
                    ? <Bi bn={`${bnNum(online)} জন ডাক্তার অনলাইনে, ${bnNum(responseMinutes)} মিনিটের মধ্যে কল`} en={`${online} online, usually with you within ${responseMinutes} minutes`} />
                    : <Bi bn="আলাদা কোনো অ্যাপ লাগবে না" en="No other app needed" />}
                </span>
              </span>
              <span className="tl-doc" aria-hidden="true">
                <Portrait who="woman" lazy />
                <span className="tl-keys">
                  <i><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3" /></svg></i>
                  <i><ChannelIcon c="GOOGLE_MEET" size={24} /></i>
                  <i className="end"><svg viewBox="0 0 24 24"><path d="M3.500 14.500c-.9-1-.9-2.600.1-3.500a12.500 12.500 0 0 1 16.800 0c1 .9 1 2.500.1 3.500l-1 1c-.5.5-1.300.6-1.900.2l-2.200-1.300a1.300 1.300 0 0 1-.6-1.400l.2-1.400a10 10 0 0 0-6 0l.2 1.400c.1.500-.1 1.100-.6 1.400l-2.200 1.300c-.6.4-1.400.3-1.900-.2l-1-1Z" /></svg></i>
                </span>
              </span>
            </Link>
          </li>
          {tiles.map((t) => {
            const inside = <><span className="tl-copy"><strong><Bi bn={t.bn} en={t.en} /></strong></span><span className="tl-art" aria-hidden="true">{t.art}</span></>;
            return (
              <li key={t.key} className={`tl-${t.key}`}>
                {t.href.startsWith('tel:') ? <a href={t.href} className="tl">{inside}</a> : <Link href={t.href} className="tl">{inside}</Link>}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function CalendarArt() {
  return (
    <svg viewBox="0 0 120 120">
      <rect x="12" y="20" width="96" height="90" rx="14" fill="#fff" />
      <path d="M12 46V34a14 14 0 0 1 14-14h68a14 14 0 0 1 14 14v12Z" fill="#d8392b" />
      <path d="M36 10v20M84 10v20" stroke="#17324a" strokeWidth="8" strokeLinecap="round" />
      {[0, 1, 2, 3].flatMap((c) => [0, 1, 2].map((r) => <circle key={`${c}${r}`} cx={30 + c * 20} cy={60 + r * 17} r="5" fill="#c9d8e4" />))}
      <circle cx="70" cy="77" r="17" fill="#0b63c1" /><path d="m62 77 6 6 11-12" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RxArt() {
  return (
    <svg viewBox="0 0 120 120">
      <path d="M22 8h54l24 24v80H22Z" fill="#fff" /><path d="M76 8v24h24Z" fill="#c9e6d9" />
      <text x="32" y="52" fontSize="36" fontFamily="Georgia, serif" fill="#0b6b4b">℞</text>
      <path d="M34 66h50M34 80h38" stroke="#c9d8e4" strokeWidth="7" strokeLinecap="round" />
      <path d="M50 100c4-10 8-10 8-3s4 4 7-1 6 0 9 1 8-2 14-3" fill="none" stroke="#0b63c1" strokeWidth="3.500" strokeLinecap="round" />
    </svg>
  );
}

function RideArt() {
  return (
    <svg viewBox="0 0 130 120">
      <rect x="6" y="26" width="42" height="38" rx="5" fill="#0b6b4b" /><path d="M27 35v20M17 45h20" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
      <circle cx="30" cy="92" r="18" fill="#17324a" /><circle cx="30" cy="92" r="7" fill="#fff" />
      <circle cx="104" cy="92" r="18" fill="#17324a" /><circle cx="104" cy="92" r="7" fill="#fff" />
      <path d="M10 82c2-14 14-16 38-16h16l8 14h12L78 34h14" fill="none" stroke="#d8392b" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m92 36 12 52" stroke="#17324a" strokeWidth="7" strokeLinecap="round" /><circle cx="97" cy="42" r="7" fill="#fff" />
    </svg>
  );
}

function PhotoArt() {
  return (
    <svg viewBox="0 0 120 120">
      <rect x="30" y="6" width="62" height="70" rx="6" fill="#fff" transform="rotate(8 60 40)" /><path d="M48 26h34M46 38h26" stroke="#c9d8e4" strokeWidth="6" strokeLinecap="round" transform="rotate(8 60 40)" />
      <path d="M10 56a10 10 0 0 1 10-10h16l8-11h32l8 11h16a10 10 0 0 1 10 10v46a10 10 0 0 1-10 10H20a10 10 0 0 1-10-10Z" fill="#17324a" />
      <circle cx="60" cy="78" r="23" fill="#fff" /><circle cx="60" cy="78" r="15" fill="#0b63c1" /><circle cx="54" cy="72" r="5" fill="#fff" /><circle cx="96" cy="59" r="4.500" fill="#ffc02e" />
    </svg>
  );
}

function CentreArt() {
  return (
    <svg viewBox="0 0 130 120">
      <path d="M8 112V52h114v60Z" fill="#fff" /><path d="M34 112V22h62v90Z" fill="#dbeaf7" />
      <path d="M65 32v24M53 44h24" stroke="#d8392b" strokeWidth="9" strokeLinecap="round" />
      <path d="M54 112V80h22v32Z" fill="#0b63c1" /><path d="M16 66h10v12H16ZM16 88h10v12H16ZM104 66h10v12h-10ZM104 88h10v12h-10Z" fill="#8fc3ee" />
      <path d="M0 114h130" stroke="#17324a" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}
