import { Bi, Link } from '@albarakah/ui';
import { BrandLockup } from '@/components/BrandLockup';
import { telHref } from '@/lib/tel';

const LINKS = [
  { title: 'See a doctor', bn: 'ডাক্তার দেখান', items: [['/doctors', 'All doctors', 'সব ডাক্তার'], ['/doctors?now=1', 'Talk to a doctor now', 'এখনই কথা বলুন'], ['/doctors/bookings', 'Your visits', 'আপনার ভিজিট']] },
  { title: 'Pharmacy', bn: 'ওষুধ', items: [['/search', 'Find a medicine', 'ওষুধ খুঁজুন'], ['/prescription', 'Upload a prescription', 'প্রেসক্রিপশন দিন'], ['/orders', 'My orders', 'আমার অর্ডার']] },
  { title: 'Work with us', bn: 'আমাদের সাথে কাজ', items: [['/login', 'Doctor sign in', 'ডাক্তার লগইন'], ['/login', 'Medical centre sign in', 'সেন্টার লগইন'], ['/login', 'Rider sign in', 'রাইডার লগইন']] },
] as const;

/** The end of the public pages. The emergency line sits here so it is on every one of them. */
export function SiteFooter({ hotline }: { hotline?: string }) {
  return (
    <footer className="site-foot">
      <p className="site-999">
        <strong lang="bn">জরুরি অবস্থায় <a href="tel:999">৯৯৯</a> নম্বরে ফোন করুন।</strong> <span lang="bn">বুকে ব্যথা, শ্বাসকষ্ট বা বেশি রক্তপাত হলে এখনই হাসপাতালে যান।</span>
        <small><strong>In an emergency, call 999.</strong> Chest pain, trouble breathing or heavy bleeding needs a hospital straight away, not a phone call.</small>
      </p>
      <div className="site-cols">
        <div className="site-brand">
          <BrandLockup size={32} />
          <p><Bi bn="সারা বাংলাদেশে ভিডিওতে ডাক্তার, দরজায় ওষুধ।" en="Doctors on video and medicines at your door, across Bangladesh." /></p>
          {hotline ? <a href={telHref(hotline)} className="site-hotline"><span lang="bn">ফোন করুন</span> Call us on <b>{hotline}</b></a> : null}
        </div>
        {LINKS.map((g) => (
          <nav key={g.title} aria-label={g.title}>
            <h2><Bi bn={g.bn} en={g.title} /></h2>
            <ul>{g.items.map(([href, label, bn]) => <li key={label}><Link href={href}><Bi bn={bn} en={label} /></Link></li>)}</ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
