'use client';

import { CallAlerts, confirmAction, haptic } from '@albarakah/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { api, useApi, useGet } from '@/lib/api';
import { applyBrand, brandName, type Me, rememberSlug } from '@/lib/brand';
import { pageShown } from '@/lib/motion';
import { toMainSite, toSignIn } from '@/lib/portal';

const MeContext = createContext<Me | null>(null);
/** The signed-in partner staff member and their centre; only rendered inside the shell, so never null there. */
export const useMe = () => useContext(MeContext)!;

const NAV = [
  { href: '/desk', label: 'Desk', icon: <path d="M4 5h16v11H4zM9 20h6M12 16v4" />, owner: false },
  { href: '/patients', label: 'Patients', icon: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>, owner: false },
  { href: '/history', label: 'History', icon: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>, owner: false },
  { href: '/reports', label: 'Reports', icon: <path d="M5 20V10M12 20V4M19 20v-7" />, owner: true },
  { href: '/billing', label: 'Billing', icon: <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9.5 8.5h5M9.5 12.5h5" />, owner: true },
  { href: '/team', label: 'Team', icon: <><circle cx="9" cy="9" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 6.5a3 3 0 0 1 0 5.5M17.5 14.5A5 5 0 0 1 20.5 19" /></>, owner: true },
];

/** Every signed-in screen: the partner's colours and logo, its navigation, and who is signed in. */
export function PortalShell({ children }: { children: React.ReactNode }) {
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
    document.title = `${brandName(me.org)} · Doctor desk`;
  }, [me]);

  useEffect(pageShown, [pathname]);

  async function signOut() {
    if (!(await confirmAction({ title: 'Sign out of the desk?', confirm: 'Sign out' }))) return;
    await api.logout();
    toSignIn();
  }

  if (error) {
    return (
      <main className="auth">
        <section className="auth-card rise">
          <span className="auth-mark" aria-hidden="true">!</span>
          <h1>No access</h1>
          <p className="muted">{error.message}</p>
          <button type="button" className="btn block" onClick={() => void api.logout().then(() => toSignIn())}>Sign out</button>
        </section>
      </main>
    );
  }
  if (!me) return <div className="boot" aria-busy="true"><span className="boot-mark">+</span></div>;

  const owner = me.user.partnerRole === 'OWNER';
  const nav = NAV.filter((n) => owner || !n.owner).map((n) => (n.href === '/patients' ? { ...n, label: `${me.org.patientNoun || 'Patient'}s` } : n));

  return (
    <MeContext.Provider value={me}>
      <div className="shell">
        <header className="bar">
          <div className="bar-in">
            <Link href="/desk" className="bar-brand">
              <BrandMark brand={me.org} size={38} />
              <span className="bar-name">
                <strong>{brandName(me.org)}</strong>
                <small>{me.org.tagline || 'Doctor desk'}</small>
              </span>
            </Link>
            <nav className="bar-nav" aria-label="Main">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} aria-current={pathname.startsWith(n.href) ? 'page' : undefined}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">{n.icon}</svg>
                  {n.label}
                </Link>
              ))}
            </nav>
            <span className={`bar-live${me.doctorsOnline ? ' on' : ''}`} title="Doctors online now">
              <i aria-hidden="true" />
              {me.doctorsOnline ? `${me.doctorsOnline} online` : 'No doctor online'}
            </span>
            <button type="button" className="bar-user" onClick={() => void signOut()} aria-label={`Signed in as ${me.user.name}. Sign out`}>
              <span className="bar-avatar">{(me.user.name || '?').slice(0, 1).toUpperCase()}</span>
              <span className="bar-user-text">
                <strong>{me.user.name || me.user.phone}</strong>
                <small>{owner ? 'Owner' : 'Desk'} · Sign out</small>
              </span>
            </button>
          </div>
        </header>
        <CallAlerts api={api} enabled visitLink={(id) => `/session/${id}`} go={(link) => router.push(link)} />
        {!me.org.isActive ? <p className="paused">This desk is paused by BarakaBari. You can look at past sessions, but cannot send new patients.</p> : null}
        <main className="main" key={pathname}>{children}</main>
        <nav className="tabs" aria-label="Main" style={{ '--n': nav.length } as React.CSSProperties}>
          {nav.map((n) => (
            <Link key={n.href} href={n.href} aria-current={pathname.startsWith(n.href) ? 'page' : undefined} onClick={() => haptic('light')}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{n.icon}</svg>
              <span>{n.label}</span>
            </Link>
          ))}
        </nav>
        <footer className="foot">
          {me.org.supportPhone ? <span>Help: <b>{me.org.supportPhone}</b></span> : null}
          <span>Powered by <b>BarakaBari</b></span>
        </footer>
      </div>
    </MeContext.Provider>
  );
}
