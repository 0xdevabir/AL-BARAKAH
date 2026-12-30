'use client';

import { CallAlerts, confirmAction, haptic, LangButton, NavPill, num, say, Sheet, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { Face } from '@/components/Face';
import { api, useApi, useGet } from '@/lib/api';
import { applyBrand, brandName, homeOf, type Me, people, rememberSlug, ROLE_LABEL, showPhone } from '@/lib/brand';
import { pageShown } from '@/lib/motion';
import { toMainSite, toSignIn } from '@/lib/portal';

const MeContext = createContext<Me | null>(null);
/** The signed-in partner staff member and their centre; only rendered inside the shell, so never null there. */
export const useMe = () => useContext(MeContext)!;

const icon = {
  overview: <><path d="M4 11.5 12 4.5l8 7" /><path d="M6 10v9.5h12V10M10 19.5v-5h4v5" /></>,
  more: <><path d="M5 7.5h14M5 12h14M5 16.5h14" /></>,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
};
/** `admin` pages are for the centre's admins. On a phone only `tab` pages fit in the bar; the rest are under More. */
const NAV: { href: string; label: string; icon: React.ReactNode; admin?: boolean; tab?: boolean }[] = [
  { href: '/overview', label: 'Overview', icon: icon.overview, admin: true, tab: true },
  { href: '/desk', label: 'Desk', icon: <path d="M4 5h16v11H4zM9 20h6M12 16v4" />, tab: true },
  { href: '/patients', label: 'Patients', icon: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>, tab: true },
  { href: '/history', label: 'History', icon: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>, tab: true },
  { href: '/reports', label: 'Reports', icon: <path d="M5 20V10M12 20V4M19 20v-7" />, admin: true },
  { href: '/billing', label: 'Billing', icon: <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9.5 8.5h5M9.5 12.5h5" />, admin: true },
  { href: '/team', label: 'Team', icon: <><circle cx="9" cy="9" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 6.5a3 3 0 0 1 0 5.5M17.5 14.5A5 5 0 0 1 20.5 19" /></>, admin: true },
  { href: '/settings', label: 'Settings', icon: icon.settings, admin: true },
];
const Icon = ({ children }: { children: React.ReactNode }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;

/** Every signed-in screen: the partner's colours and logo, its navigation, and who is signed in. */
export function PortalShell({ children }: { children: React.ReactNode }) {
  useLang();
  const { user, ready } = useApi();
  const pathname = usePathname();
  const router = useRouter();
  const { data: me, error } = useGet<Me>(user?.role === 'PARTNER' ? '/partner/me' : null, { staleMs: 60_000, pollMs: 60_000 });

  useEffect(() => {
    if (!ready) return;
    if (!user) toSignIn(`/partner${pathname}`);
    else if (user.role !== 'PARTNER') toMainSite();
  }, [ready, user, pathname]);

  useEffect(() => {
    if (!me) return;
    applyBrand(me.org);
    rememberSlug(me.org.slug);
    document.title = `${brandName(me.org)} doctor desk`;
  }, [me]);

  useEffect(pageShown, [pathname]);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [pathname]);

  async function signOut() {
    const kiosk = me?.user.partnerRole === 'KIOSK';
    if (!(await confirmAction(kiosk
      ? { title: 'Sign this kiosk out?', message: 'Patients cannot use this device until an admin makes a new code for it.', confirm: 'Sign out', destructive: true }
      : { title: 'Sign out?', confirm: 'Sign out' }))) return;
    await api.logout();
    toSignIn();
  }

  if (error) {
    return (
      <main className="auth">
        <section className="auth-card rise">
          <span className="auth-mark" aria-hidden="true">!</span>
          <LangButton />
          <h1>{say('No access')}</h1>
          <p className="muted">{say(error.message)}</p>
          <button type="button" className="btn block" onClick={() => void api.logout().then(() => toSignIn())}>{say('Sign out')}</button>
        </section>
      </main>
    );
  }
  if (!me) return <div className="boot" aria-busy="true"><span className="boot-mark">+</span></div>;

  const role = me.user.partnerRole;
  const admin = role === 'OWNER';
  // A kiosk has one job, so it has no menus to wander into.
  const nav = role === 'KIOSK' ? [] : NAV.filter((n) => admin || !n.admin).map((n) => (n.href === '/patients' ? { ...n, label: people(say(me.org.patientNoun || 'Patient')) } : n));
  const rest = nav.filter((n) => !n.tab);
  const here = (href: string) => (pathname.startsWith(href) ? ('page' as const) : undefined);
  const first = (me.user.name || '?').slice(0, 1).toUpperCase();

  return (
    <MeContext.Provider value={me}>
      <div className="shell">
        <header className="bar">
          <div className="bar-in">
            <Link href={homeOf(role)} className="bar-brand">
              <BrandMark brand={me.org} size={38} />
              <span className="bar-name">
                <strong>{brandName(me.org)}</strong>
                <small>{me.org.tagline || say('Doctor desk')}</small>
              </span>
            </Link>
            {nav.length ? (
              <nav className="bar-nav" aria-label={say('Main')}>
                <NavPill at={pathname} />
                {nav.map((n) => (
                  <Link key={n.href} className={n.href === '/settings' ? 'bar-wide' : undefined} href={n.href} aria-current={here(n.href)}><Icon>{n.icon}</Icon>{say(n.label)}</Link>
                ))}
              </nav>
            ) : null}
            <span className={`bar-live${me.doctorsOnline ? ' on' : ''}`} title={say('Doctors online now')}>
              <i aria-hidden="true" />
              <b aria-hidden="true">{num(me.doctorsOnline)}</b>
              <span>{me.doctorsOnline ? say`${me.doctorsOnline} online` : say('No doctor online')}</span>
            </span>
            <LangButton />
            <button type="button" className="bar-user" onClick={() => setMenu(true)} aria-haspopup="dialog">
              <span className="sr-only">{say`Account of ${me.user.name || ROLE_LABEL[role]}`}</span>
              <span className="bar-avatar" aria-hidden="true">{first}</span>
              <span className="bar-user-text" aria-hidden="true">
                <strong>{me.user.name || me.user.phone}</strong>
                <small>{say(ROLE_LABEL[role])}</small>
              </span>
            </button>
          </div>
        </header>
        <CallAlerts api={api} enabled visitLink={(id) => `/session/${id}`} go={(link) => router.push(link)} />
        {!me.org.isActive ? <p className="paused">{say('This desk is paused by BarakaBari. You can look at past sessions, but cannot send new patients.')}</p> : null}
        <main className="main" key={pathname}>{children}</main>
        {nav.length ? (
          <nav className="tabs" aria-label={say('Main')} style={{ '--n': nav.length - rest.length + (rest.length ? 1 : 0) } as React.CSSProperties}>
            <NavPill at={pathname} />
            {nav.filter((n) => n.tab).map((n) => (
              <Link key={n.href} href={n.href} aria-current={here(n.href)} onClick={() => haptic('light')}><Icon>{n.icon}</Icon><span>{say(n.label)}</span></Link>
            ))}
            {rest.length ? (
              <button type="button" aria-haspopup="dialog" aria-current={rest.some((n) => here(n.href)) ? 'page' : undefined} onClick={() => { haptic('light'); setMenu(true); }}>
                <Icon>{icon.more}</Icon><span>{say('More')}</span>
              </button>
            ) : null}
          </nav>
        ) : null}
        <Sheet open={menu} onClose={() => setMenu(false)} title={me.user.name || say(ROLE_LABEL[role])}>
          <div className="stack me-sheet">
            <div className="me-who">
              <Face name={me.user.name} className="person-face owner" />
              <p><strong>{say(ROLE_LABEL[role])}</strong>{' '}{say`at ${brandName(me.org)}`}{me.user.phone ? <small>{showPhone(me.user.phone)}</small> : null}</p>
            </div>
            {rest.length ? (
              <nav className="me-links" aria-label={say('More pages')}>
                {rest.map((n) => (
                  <Link key={n.href} href={n.href} aria-current={here(n.href)} onClick={() => setMenu(false)}><Icon>{n.icon}</Icon>{say(n.label)}</Link>
                ))}
              </nav>
            ) : null}
            {role === 'KIOSK' ? <p className="muted small">{say`This device is a kiosk: ${people(say(me.org.patientNoun || 'Patient'))} use it to see a doctor. Everything else is on the admin’s own account.`}</p> : null}
            <button type="button" className="btn block danger" onClick={() => void signOut()}>{say('Sign out')}</button>
          </div>
        </Sheet>
        <footer className="foot">
          {me.org.supportPhone ? <span>{say('Help:')}{' '}<b>{me.org.supportPhone}</b></span> : null}
          <span>{say('Powered by')}{' '}<b>BarakaBari</b></span>
        </footer>
      </div>
    </MeContext.Provider>
  );
}
