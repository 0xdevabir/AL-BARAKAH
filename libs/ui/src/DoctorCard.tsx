'use client';

import { say, num } from './lang.js';
import { useLang } from './LangButton.js';
import { type ReactNode, useState } from 'react';
import { initials } from './format.js';

export type DoctorChannel = 'GOOGLE_MEET' | 'WHATSAPP';

/** The public face of a doctor: what the store shows and what a doctor previews of themselves. */
export interface DoctorPublic {
  id: string;
  name: string;
  specialty: string;
  bmdcNo: string;
  channels: DoctorChannel[];
  bio?: string | null;
  photoUrl?: string | null;
  qualifications?: string | null;
  experienceYears?: number | null;
  workplace?: string | null;
  languages?: string[] | null;
  consultations?: number;
  /** Average patient rating out of 5, and how many patients rated. */
  rating?: number | null;
  ratings?: number;
  /** How many patients gave 1, 2, 3, 4 and 5 stars. */
  stars?: number[];
}

export const DOCTOR_CHANNEL: Record<DoctorChannel, { label: string; short: string; hint: string }> = {
  GOOGLE_MEET: { label: 'Video call', short: 'Video', hint: 'See and talk to the doctor here, no other app needed' },
  WHATSAPP: { label: 'WhatsApp call', short: 'WhatsApp', hint: 'The doctor calls your number' },
};

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** How a visit happens: on video, by a phone call from the doctor, or with whoever is free right now. */
export function ChannelIcon({ c, size = 20 }: { c: DoctorChannel | 'IN_APP'; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="ch-icon" {...line}>
      {c === 'GOOGLE_MEET' ? <><rect x="2.5" y="6" width="13" height="12" rx="3.2" /><path d="m15.5 10.6 4.6-2.9a.9.9 0 0 1 1.4.8v7a.9.9 0 0 1-1.4.8l-4.6-2.9" /></>
        : c === 'WHATSAPP' ? <path d="M7 3.8h2.1c.5 0 .9.3 1 .8l.7 2.9c.1.4 0 .8-.3 1L9 9.9a12 12 0 0 0 5.1 5.1l1.4-1.5c.2-.3.6-.4 1-.3l2.9.7c.5.1.8.5.8 1V17c0 1.700-1.400 3.200-3.100 3.100C10 19.700 4.300 14 3.900 6.900 3.800 5.200 5.300 3.800 7 3.800Z" />
          : <path d="M13.2 2.800 5.200 13.300c-.3.400 0 .9.4.9h5.200l-1 7 8-10.500c.3-.4 0-.9-.4-.9h-5.200l1-7Z" />}
    </svg>
  );
}

export const VerifiedIcon = ({ size = 15 }: { size?: number }) => (
  <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true"><circle cx="8" cy="8" r="8" fill="currentColor" /><path d="M4.6 8.2l2.2 2.2 4.6-4.6" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const StarIcon = ({ size = 14 }: { size?: number }) => (
  <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" className="star-icon"><path fill="currentColor" d="M7.200 1.300a.9.9 0 0 1 1.600 0l1.700 3.500 3.900.6c.7.1 1 1 .5 1.500l-2.800 2.700.7 3.800c.1.700-.7 1.300-1.300.9L8 12.500l-3.500 1.800c-.6.4-1.400-.2-1.300-.9l.7-3.800L1.100 6.900c-.5-.5-.2-1.400.5-1.500l3.900-.6 1.700-3.500Z" /></svg>
);

/** A score out of five, drawn. */
export function Stars({ n, size = 14 }: { n: number; size?: number }) {
  useLang();
  return (
    <span className="stars-row" role="img" aria-label={say`${n} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= n ? 'on' : undefined}><StarIcon size={size} /></span>)}
    </span>
  );
}

/** An average with its star: "4.8 (12)". */
export function Rating({ value, count }: { value: number; count?: number }) {
  useLang();
  return (
    <span className="rating" role="img" aria-label={say`Rated ${value.toFixed(1)} out of 5${count ? say` by ${count}` : ''}`}>
      <StarIcon size={14} />{num(value.toFixed(1))}{count ? <small>({num(count)})</small> : null}
    </span>
  );
}

/** A stable colour per doctor, from a set far enough apart that neighbours in a list do not look alike. */
const HUES = [212, 176, 262, 334, 24, 146, 194, 44];
export function doctorHue(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return HUES[h % HUES.length]!;
}

/** "Dr. Ayesha Rahman" → "AR" (the title is not an initial). */
const docInitials = (name: string) => initials(name.replace(/^Dr\.?\s*/i, ''));

/** Photo when there is one (and it loads), soft-coloured initials otherwise. */
export function DoctorPhoto({ d, size = 56, ring = false }: { d: Pick<DoctorPublic, 'id' | 'name' | 'photoUrl'>; size?: number; ring?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  const h = doctorHue(d.id || d.name);
  const style = { width: size, height: size, fontSize: size * 0.36 };
  const cls = `dc-photo${ring ? ' ring' : ''}`;
  if (d.photoUrl && broken !== d.photoUrl) {
    return (
      <span className={cls} style={style} aria-hidden="true">
        <img src={d.photoUrl} alt="" loading="lazy" decoding="async" onError={() => setBroken(d.photoUrl ?? null)} />
      </span>
    );
  }
  return (
    <span className={cls} style={{ ...style, background: `hsl(${h} 42% 88%)`, color: `hsl(${h} 45% 26%)` }} aria-hidden="true">
      {docInitials(d.name || '?')}
    </span>
  );
}

/**
 * The tall picture of a doctor (3:4). Without a photo it draws a white coat with the doctor's initials where the
 * face would be: a portrait still to be filled, never somebody else's face. It fills whatever box it is put in.
 */
export function DoctorPortrait({ d, className = '', eager = false }: { d: Pick<DoctorPublic, 'id' | 'name' | 'photoUrl'>; className?: string; eager?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  const h = doctorHue(d.id || d.name);
  const cls = `dr-portrait ${className}`;
  if (d.photoUrl && broken !== d.photoUrl) {
    return (
      <span className={cls} aria-hidden="true">
        <img src={d.photoUrl} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setBroken(d.photoUrl ?? null)} />
      </span>
    );
  }
  const c = (sat: number, light: number) => `hsl(${h} ${sat}% ${light}%)`;
  const id = `dr-${h}`;
  return (
    <span className={cls} aria-hidden="true">
      <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id={`${id}-wall`} x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stopColor={c(38, 92)} /><stop offset="1" stopColor={c(34, 78)} /></linearGradient>
          <linearGradient id={`${id}-coat`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor={c(24, 95)} /></linearGradient>
        </defs>
        <rect width="300" height="400" fill={`url(#${id}-wall)`} />
        <text x="150" y="196" textAnchor="middle" fontSize="104" fontWeight="650" letterSpacing="-3" fill={c(42, 30)}>{docInitials(d.name || '?')}</text>
        <path d="M112 262c12-10 64-10 76 0l-8 34-30 60-30-60Z" fill={c(34, 46)} />
        <path d="m126 260 24 34 24-34" fill="none" stroke={c(34, 36)} strokeWidth="3" strokeLinejoin="round" />
        <path d="M112 260C70 274 26 282 8 318c-8 18-8 50-8 82h300c0-32 0-64-8-82-18-36-62-44-104-58l-38 96Z" fill={`url(#${id}-coat)`} />
        <g fill="#fff" stroke={c(22, 80)} strokeWidth="2" strokeLinejoin="round">
          <path d="m112 260-16 44 18 8-6 14 42 58v-28Z" /><path d="m188 260 16 44-18 8 6 14-42 58v-28Z" />
        </g>
        <path d="M150 384v16M226 352h34v26h-34z" fill="none" stroke={c(22, 82)} strokeWidth="2" strokeLinejoin="round" />
        <path d="M236 340v20" stroke={c(42, 42)} strokeWidth="5" strokeLinecap="round" />
        <g fill="none" stroke={c(30, 26)} strokeWidth="6" strokeLinecap="round">
          <path d="M108 256c-16 30-24 62-22 90m0 0c-8 8-12 16-12 26m12-26c8 8 12 16 12 26" /><path d="M192 256c16 30 24 56 22 84" />
        </g>
        <circle cx="213" cy="350" r="13" fill={c(14, 88)} stroke={c(30, 26)} strokeWidth="5" />
      </svg>
    </span>
  );
}

const years = (n: number) => say`${n} year${n === 1 ? '' : 's'}`;

function Verified({ d }: { d: DoctorPublic }) {
  useLang();
  return <span className="dc-verified" title={say('We checked this number with the Bangladesh Medical & Dental Council')}><VerifiedIcon />{' '}BMDC {d.bmdcNo}</span>;
}

/**
 * The doctor card in the store list. `link` wraps the picture and text, so the app can use its own link; `footer`
 * carries the booking row. Without them the same card is a doctor's "how patients see you" preview.
 */
export function DoctorCard({ d, link, footer, className = '' }: { d: DoctorPublic; link?: (children: ReactNode, className: string) => ReactNode; footer?: ReactNode; className?: string }) {
  useLang();
  const head = (
    <>
      <DoctorPortrait d={d} />
      <span className="dc-body">
        <strong className="dc-name">{d.name || say('Your name')}</strong>
        <span className="dc-spec">{say(d.specialty)}</span>
        {d.qualifications ? <span className="dc-qual">{d.qualifications}</span> : null}
        {d.workplace ? <span className="dc-work">{d.workplace}</span> : null}
        {(d.rating && d.ratings) || d.experienceYears ? (
          <span className="dc-facts">
            {d.rating && d.ratings ? <span className="dc-rating" aria-label={say`Rated ${num(d.rating.toFixed(1))} out of 5 by ${d.ratings} patients`}><StarIcon /> {d.rating.toFixed(1)} <small>({d.ratings})</small></span> : null}
            {d.experienceYears ? <span>{say`${years(d.experienceYears)} of practice`}</span> : null}
          </span>
        ) : null}
        <Verified d={d} />
      </span>
    </>
  );
  return (
    <article className={`dc-card ${className}`}>
      {link ? link(head, 'dc-head') : <div className="dc-head">{head}</div>}
      {footer ? <div className="dc-foot">{footer}</div> : null}
    </article>
  );
}

/** The full profile a patient reads before booking. `children` is the booking area, right under the doctor's name. */
export function DoctorProfileView({ d, heading: H = 'h2', share, children }: { d: DoctorPublic; heading?: 'h1' | 'h2'; share?: ReactNode; children?: ReactNode }) {
  useLang();
  const facts = [
    ['Works at', d.workplace],
    ['Experience', d.experienceYears ? years(d.experienceYears) : null],
    ['Speaks', d.languages?.length ? d.languages.map((l) => say(l)).join(', ') : null],
    ['Calls completed here', d.consultations ? num(d.consultations) : null],
  ].filter((f): f is [string, string] => !!f[1]);
  const most = Math.max(1, ...(d.stars ?? []));
  return (
    <div className="dp-view">
      <div className="dp-grid">
        <div className="dp-side"><DoctorPortrait d={d} className="dp-portrait" eager />{share}</div>
        <div className="dp-main">
          <header className="dp-head">
            <H className="dp-name">{d.name || say('Your name')}</H>
            <span className="dc-spec">{say(d.specialty)}</span>
            {d.qualifications ? <span className="dc-qual">{d.qualifications}</span> : null}
            <span className="dp-trust">
              <Verified d={d} />
              {d.rating && d.ratings ? <span className="dc-rating"><StarIcon /> {d.rating.toFixed(1)} <small>{say`from ${d.ratings} patient${d.ratings === 1 ? '' : 's'}`}</small></span> : null}
            </span>
          </header>
          {children}
          {d.bio ? <section className="dp-sec"><h3>{say('About')}</h3><p>{d.bio}</p></section> : null}
          {facts.length ? (
            <dl className="dp-facts">
              {facts.map(([k, v]) => <div key={k}><dt>{say(k)}</dt><dd>{v}</dd></div>)}
            </dl>
          ) : null}
          <section className="dp-sec">
            <h3>{say('Ways to talk')}</h3>
            <ul className="dp-channels">
              {d.channels.filter((c) => DOCTOR_CHANNEL[c]).map((c) => (
                <li key={c}><ChannelIcon c={c} size={24} /><span><strong>{say(DOCTOR_CHANNEL[c].label)}</strong><small>{say(DOCTOR_CHANNEL[c].hint)}</small></span></li>
              ))}
            </ul>
          </section>
          {d.stars && d.ratings ? (
            <section className="dp-sec">
              <h3>{say('How patients rated their calls')}</h3>
              <ul className="dp-stars">
                {[5, 4, 3, 2, 1].map((n) => {
                  const count = d.stars?.[n - 1] ?? 0;
                  return (
                    <li key={n} aria-label={say`${n} star${n === 1 ? '' : 's'}: ${count}`}>
                      <span>{num(n)} <StarIcon size={12} /></span>
                      <i><b style={{ width: `${(count / most) * 100}%` }} /></i>
                      <span>{num(count)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
