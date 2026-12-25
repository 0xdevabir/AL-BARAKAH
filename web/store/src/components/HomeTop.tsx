import { formatTk } from '@albarakah/domain';
import { ChannelIcon, Link } from '@albarakah/ui';
import { telHref } from '@/lib/tel';
import { BrandLockup } from './BrandLockup';
import { Mark } from './Mark';

/**
 * The opening: three bands of colour fill the screen, then shrink into the three doctors' panels.
 * It runs while the page is being read, before the first paint, so nothing flashes; and only on a real page load,
 * once per visit, never when someone comes back to Home from another screen. It measures where each panel rests
 * so the bands can move with transforms alone.
 */
const OPENING = `(function(){try{
if(scrollY>0||matchMedia('(prefers-reduced-motion: reduce)').matches||sessionStorage.getItem('bb-opened'))return;
sessionStorage.setItem('bb-opened','1');
var h=document.documentElement,W=h.clientWidth,H=innerHeight;
document.querySelectorAll('.ht-ground').forEach(function(e,i){var r=e.getBoundingClientRect(),s=e.style;
s.setProperty('--x',(W*(2*i+1)/6-r.left-r.width/2)+'px');s.setProperty('--y',(H/2-r.top-r.height/2)+'px');
s.setProperty('--sx',(W/3+2)/r.width);s.setProperty('--sy',(H+140)/r.height)});
h.dataset.open='';
var end=function(){delete h.dataset.open};
addEventListener('animationend',function(e){if(e.animationName.indexOf('op-')===0&&!document.getAnimations().some(function(a){return a.playState==='running'&&(a.animationName||'').indexOf('op-')===0}))end()});setTimeout(end,6000);
}catch(e){}})()`;

const DOCTORS = [
  { n: 1, w: [652, 1141], size: [1141, 1400] },
  { n: 2, w: [530, 927], size: [927, 1400] },
  { n: 3, w: [572, 1001], size: [1001, 1400] },
] as const;

function Portrait({ n, lazy }: { n: 1 | 2 | 3; lazy?: boolean }) {
  const d = DOCTORS[n - 1]!;
  return (
    <img
      src={`/home/doctor-${n}-800.webp`}
      srcSet={`/home/doctor-${n}-800.webp ${d.w[0]}w, /home/doctor-${n}-1400.webp ${d.w[1]}w`}
      sizes="(min-width: 900px) 480px, 280px"
      width={d.size[0]}
      height={d.size[1]}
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
  const services = [
    {
      key: 'call', title: 'Talk to a doctor now',
      text: online ? `${online} online, usually with you within ${responseMinutes} minutes.` : 'Video, inside BarakaBari. No other app needed.',
      href: online ? '/doctors?now=1' : '/doctors', go: online ? 'Start a video call' : 'See who is free', art: <CallArt />,
    },
    { key: 'book', title: 'Or book a time', text: 'Pick the doctor, the day and the hour.', href: '/doctors', go: 'Choose a doctor', art: <BookArt /> },
    { key: 'rx', title: 'Your prescription, in the app', text: 'It arrives after the call and works at any pharmacy.', href: '/doctors/bookings', go: 'My consultations', art: <RxArt /> },
    { key: 'photo', title: 'Have one on paper?', text: 'Send a photo. We read it and check it with you.', href: '/prescription', go: 'Send a photo', art: <PhotoArt /> },
    { key: 'ride', title: 'Medicines at your door', text: 'Order in a few taps and follow it until it arrives.', href: '/search', go: 'Order medicines', art: <RideArt /> },
    {
      key: 'centre', title: 'Rather go in person?', text: 'Our partner medical centres have a screen where a doctor can see you.',
      href: hotline ? telHref(hotline) : null, go: 'Call to find a centre', art: <CentreArt />,
    },
  ];

  return (
    <div className="ht">
      <section className="ht-hero" aria-labelledby="fp-title">
        <div className="ht-in">
          <div className="ht-copy">
            <div className="ht-brand"><BrandLockup size={30} /></div>
            <h1 id="fp-title">See a doctor from home</h1>
          </div>
          <div className="ht-docs" role="img" aria-label="Three doctors in white coats">
            {DOCTORS.map((d) => (
              <div key={d.n} className="ht-doc">
                <span className="ht-ground" suppressHydrationWarning />
                <span className="ht-clip"><Portrait n={d.n} /></span>
              </div>
            ))}
          </div>
          <div className="ht-go">
            <Link href={online ? '/doctors?now=1' : '/doctors'} className="ht-main">
              <ChannelIcon c="GOOGLE_MEET" size={24} />
              <strong>{online ? 'Talk to a doctor now' : 'Book a doctor'}</strong>
              {online ? <b>{formatTk(feePoisha)}</b> : null}
            </Link>
            <a href="#services" className="ht-down" aria-label="See our services">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5.500 12.500 12 19l6.500-6.500" /></svg>
            </a>
          </div>
        </div>
        <span className="ht-mark" aria-hidden="true"><Mark size={150} /></span>
        <script dangerouslySetInnerHTML={{ __html: OPENING }} />
      </section>

      <section className="ht-sheet" id="services" aria-labelledby="ht-services">
        <h2 id="ht-services">From the first call to the medicines</h2>
        <ol className="ht-cards">
          {services.map((s, i) => (
            <li key={s.key} style={{ '--i': i } as React.CSSProperties}>
              <article className={`sv sv-${s.key}`}>
                <div className="sv-copy">
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                  {!s.href ? null : s.href.startsWith('tel:')
                    ? <a href={s.href} className="sv-go">{s.go}</a>
                    : <Link href={s.href} className="sv-go">{s.go}</Link>}
                </div>
                <div className="sv-art" aria-hidden="true">{s.art}</div>
              </article>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/* Each picture is a small piece of the real screen. Scrolling plays it: the call connects, a time is chosen, the prescription writes itself. */

function CallArt() {
  return (
    <>
      <span className="a-ring" /><span className="a-ring" /><span className="a-ring" />
      <Portrait n={2} lazy />
      <span className="a-keys">
        <i><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3" /></svg></i>
        <i><ChannelIcon c="GOOGLE_MEET" size={24} /></i>
        <i className="end"><svg viewBox="0 0 24 24"><path d="M3.500 14.500c-.9-1-.9-2.600.1-3.500a12.500 12.500 0 0 1 16.800 0c1 .9 1 2.500.1 3.500l-1 1c-.5.5-1.300.6-1.900.2l-2.200-1.300a1.300 1.300 0 0 1-.6-1.400l.2-1.400a10 10 0 0 0-6 0l.2 1.400c.1.500-.1 1.100-.6 1.400l-2.200 1.300c-.6.4-1.400.3-1.900-.2l-1-1Z" /></svg></i>
      </span>
    </>
  );
}

function BookArt() {
  const days = [['Sat', 12], ['Sun', 13], ['Mon', 14], ['Tue', 15]];
  const times = ['6:00', '6:20', '6:40', '7:00', '7:20', '7:40', '8:00', '8:20', '8:40', '9:00', '9:20', '9:40'];
  return (
    <div className="a-book">
      <div className="a-days">{days.map(([d, n], i) => <span key={d} className={i === 1 ? 'on' : undefined}><small>{d}</small><b>{n}</b></span>)}</div>
      <div className="a-times">{times.map((t) => <span key={t}>{t}{t === '7:20' ? <em>{t}</em> : null}</span>)}</div>
    </div>
  );
}

function RxArt() {
  return (
    <div className="a-rx">
      <span className="a-rx-mark">℞</span>
      {[82, 58, 74, 46, 66].map((w, i) => <i key={i} style={{ width: `${w}%` }} />)}
      <svg viewBox="0 0 120 40" className="a-sign"><path pathLength={1} d="M4 28c10-22 16-22 14-6s6 10 12-2 8-4 8 4 8 6 12-4 8 0 10 4 12 4 18-4 16-6 36-8" /></svg>
      <span className="a-tick"><svg viewBox="0 0 24 24"><path d="m5 12.500 4.500 4.500L19 7.500" /></svg></span>
    </div>
  );
}

function PhotoArt() {
  return (
    <div className="a-cam">
      <div className="a-paper"><b>℞</b>{[70, 88, 60, 78, 40].map((w, i) => <i key={i} style={{ width: `${w}%` }} />)}</div>
      <span className="a-scan" />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path vectorEffect="non-scaling-stroke" d="M2 16V8q0-6 6-6h12M80 2h12q6 0 6 6v8M98 84v8q0 6-6 6H80M20 98H8q-6 0-6-6v-8" /></svg>
    </div>
  );
}

function RideArt() {
  const road = 'M30 250C30 170 120 210 130 140S60 70 150 60s120 60 150 20 20-50 50-50';
  return (
    <svg viewBox="0 0 380 290" className="a-ride">
      <g className="a-blocks"><rect x="10" y="20" width="90" height="70" rx="16" /><rect x="180" y="110" width="110" height="80" rx="16" /><rect x="60" y="225" width="150" height="60" rx="16" /><rect x="315" y="110" width="70" height="120" rx="16" /></g>
      <path d={road} className="a-road" />
      <path d={road} pathLength={1} className="a-gone" />
      <g transform="translate(350 30)"><circle r="17" fill="#fff" /><path d="M-7 1 0-7l7 8v6h-14Z" fill="#0b5f57" /></g>
      <g className="a-bike" style={{ offsetPath: `path('${road}')` }}><circle r="20" fill="#fff" /><circle r="14" fill="#0b63c1" /><path d="M-6 0h12M0-6V6" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></g>
    </svg>
  );
}

function CentreArt() {
  return (
    <div className="a-centre">
      <div className="a-screen"><Portrait n={1} lazy /></div>
      <span className="a-stand" />
    </div>
  );
}
