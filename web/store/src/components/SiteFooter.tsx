import { Link } from '@albarakah/ui';
import { BrandLockup } from '@/components/BrandLockup';
import { telHref } from '@/lib/tel';

const LINKS = [
  { title: 'See a doctor', items: [['/doctors', 'All doctors'], ['/doctors?now=1', 'Talk to a doctor now'], ['/doctors/bookings', 'My consultations']] },
  { title: 'Pharmacy', items: [['/search', 'Find a medicine'], ['/prescription', 'Upload a prescription'], ['/orders', 'My orders']] },
  { title: 'Work with us', items: [['/login', 'Doctor sign in'], ['/login', 'Medical centre sign in'], ['/login', 'Rider sign in']] },
] as const;

/** The end of the public pages. The emergency line sits here so it is on every one of them. */
export function SiteFooter({ hotline }: { hotline?: string }) {
  return (
    <footer className="site-foot">
      <p className="site-999">
        <strong>In an emergency, call <a href="tel:999">999</a>.</strong> Chest pain, trouble breathing or heavy bleeding needs a hospital straight away, not a phone call.
      </p>
      <div className="site-cols">
        <div className="site-brand">
          <BrandLockup size={32} />
          <p>Doctors on video and medicines at your door, across Bangladesh.</p>
          {hotline ? <a href={telHref(hotline)} className="site-hotline">Call us on <b>{hotline}</b></a> : null}
        </div>
        {LINKS.map((g) => (
          <nav key={g.title} aria-label={g.title}>
            <h2>{g.title}</h2>
            <ul>{g.items.map(([href, label]) => <li key={label}><Link href={href}>{label}</Link></li>)}</ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
