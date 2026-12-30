'use client';

import { Bi, CallAlerts, haptic, LangButton, Link, NavPill, num, plural, say, useLang, usePageMotion, useRouter, useScrollChrome } from '@albarakah/ui';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BrandLockup } from '@/components/BrandLockup';
import { SearchBox } from '@/components/SearchBox';
import { api, useApi, useGet } from '@/lib/api';
import { portalHref, portalPath } from '@/lib/portal';
import { telHref, usePublicSettings } from '@/lib/settings';
import { useCart } from '@/lib/useCart';

/** Doctors come first; the pharmacy is one tab. `match` lists the routes that light a tab up. */
const tabs = [
  {
    href: '/',
    label: 'Home',
    bn: 'হোম',
    match: ['/'],
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-8.5Z" />
      </svg>
    ),
  },
  {
    href: '/doctors',
    label: 'Doctors',
    bn: 'ডাক্তার',
    match: ['/doctors'],
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 3v5a4 4 0 0 0 8 0V3" />
        <path d="M10 12v2.5a5 5 0 0 0 10 0V13" />
        <circle cx="20" cy="11" r="2" />
      </svg>
    ),
  },
  {
    href: '/doctors/bookings',
    label: 'Visits',
    bn: 'ভিজিট',
    match: ['/doctors/bookings'],
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
      </svg>
    ),
  },
  {
    href: '/search',
    label: 'Pharmacy',
    bn: 'ওষুধ',
    match: ['/search', '/medicine', '/prescription', '/cart', '/orders', '/requests'],
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="8" width="16" height="13" rx="2" />
        <path d="M8 8V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v3M12 11.5v6M9 14.5h6" />
      </svg>
    ),
  },
  {
    href: '/account',
    label: 'Account',
    bn: 'আমার',
    match: ['/account', '/notifications'],
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="9" r="3.5" />
        <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" />
      </svg>
    ),
  },
];

/** The tab whose route matches the path most specifically ("/doctors/bookings" beats "/doctors"). */
function tabFor(pathname: string) {
  let best = -1;
  let len = -1;
  tabs.forEach((tab, i) => {
    for (const m of tab.match) {
      const hit = m === '/' ? pathname === '/' : pathname === m || pathname.startsWith(`${m}/`);
      if (hit && m.length > len) {
        best = i;
        len = m.length;
      }
    }
  });
  return best;
}

export function Shell({ children }: { children: React.ReactNode }) {
  useLang();
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useApi();
  useScrollChrome();
  // Staff and partners have their own portal on this site; the login page sends them itself (it honours ?next).
  const portal = portalPath(user);
  useEffect(() => {
    if (!portal || pathname === '/login') return;
    if (portal.startsWith('/login')) return router.replace(portal);
    const to = portalHref(portal);
    if (to.go) window.location.replace(to.href);
  }, [portal, pathname, router]);
  const { count } = useCart();
  const hotline = usePublicSettings()?.hotlines?.[0];
  const unread = useGet<{ unread: number }>(user ? '/notifications' : null, { staleMs: 30_000, pollMs: 60_000 }).data?.unread ?? 0;
  const [farDown, setFarDown] = useState(false);

  // The quick-scroll button appears once the customer is a couple of screens down a long list.
  useEffect(() => {
    const onScroll = () => setFarDown(window.scrollY > window.innerHeight * 1.5);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  // /r is the prescription a kiosk patient opens from a QR code: just the page, no app chrome.
  const hideBar = pathname.startsWith('/login') || pathname.startsWith('/checkout') || pathname === '/r' || pathname === '/c';
  const showCart = !hideBar && count > 0 && !pathname.startsWith('/cart') && !pathname.startsWith('/orders/');
  const activeIndex = tabFor(pathname);
  const atTab = !hideBar && tabs.some((tab) => tab.href === pathname);
  // Doctor screens carry their own doctor search, so the medicine search stays out of the way there.
  const showMedSearch = pathname !== '/' && !pathname.startsWith('/doctors') && !pathname.startsWith('/search');

  usePageMotion();

  // Every new screen starts with the full tab bar showing.
  useEffect(() => {
    document.documentElement.dataset.compact = '0';
  }, [pathname]);

  // Staff and partner accounts work in their own portal, not the patient app.
  if (portal && pathname !== '/login') return <PortalElsewhere path={portal} />;

  return (
    <div className={`shell${hideBar ? ' bare' : ''}`}>
      <div className="statusbar" aria-hidden="true" />
      {!hideBar && (
        <header className="topbar">
          <div className="topbar-in">
            <Link href="/" className="topbar-brand" aria-label={say('BarakaBari home')}>
              <BrandLockup size={30} />
            </Link>
            <div className="topbar-search">{showMedSearch && <SearchBox />}</div>
            <nav className="topbar-nav" aria-label={say('Main')}>
              <NavPill at={pathname} />
              {hotline ? (
                <a className="topbar-hotline" href={telHref(hotline)} aria-label={say`Call hotline ${hotline}`}>
                  <PhoneIcon />
                  <span className="mono">{hotline}</span>
                </a>
              ) : null}
              {user ? (
                <Link href="/notifications" className="topbar-bell" aria-label={unread ? say`${unread} unread notifications` : say('Notifications')} aria-current={pathname.startsWith('/notifications') ? 'page' : undefined}>
                  <BellIcon />
                  {unread ? <span className="bell-dot mono">{num(unread > 9 ? '9+' : unread)}</span> : null}
                </Link>
              ) : null}
              {tabs
                .filter((tab) => tab.href !== '/')
                .map((tab) => (
                  <Link key={tab.href} href={tab.href} aria-current={tabs[activeIndex] === tab ? 'page' : undefined}>
                    {tab.icon}
                    <Bi bn={tab.bn} en={tab.label} />
                  </Link>
                ))}
              <Link href="/cart" className="topbar-cart" aria-current={pathname.startsWith('/cart') ? 'page' : undefined}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 8h14l-1.2 11.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9L5 8Z" />
                  <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
                </svg>
                <Bi bn="ব্যাগ" en="Cart" />
                {count > 0 && (
                  <span className="topbar-count mono" key={count}>
                    {num(count)}
                  </span>
                )}
              </Link>
              <LangButton />
            </nav>
          </div>
        </header>
      )}
      <main className="shell-main">
        <div className="screen" key={pathname}>
          {/* The other language is one tap away on every screen; the bell and the phone only where a tab starts. */}
          <div className={`corner${hideBar ? ' always' : ''}`}>
            <LangButton className="glass" />
            {atTab && user ? (
              <Link href="/notifications" className="corner-btn glass" aria-label={unread ? say`${unread} unread notifications` : say('Notifications')}>
                <BellIcon />
                {unread ? <span className="bell-dot mono">{num(unread > 9 ? '9+' : unread)}</span> : null}
              </Link>
            ) : null}
            {atTab && hotline ? (
              <a className="corner-btn glass" href={telHref(hotline)} aria-label={say`Call hotline ${hotline}`}>
                <PhoneIcon />
              </a>
            ) : null}
          </div>
          {children}
        </div>
      </main>
      {/* Rings when the doctor calls, and drops a banner 10 minutes before a booked call. */}
      <CallAlerts
        api={api}
        enabled={!!user && !portal}
        onOpenChat={(id) => router.push(`/doctors/bookings/${id}?chat=1`)}
        visitLink={(id) => `/doctors/bookings/${id}`}
        go={(link) => router.push(link)}
      />
      {!hideBar && farDown ? (
        <div className="fabs">
          <button type="button" className="fab glass" aria-label={say('Back to top')} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>
          </button>
        </div>
      ) : null}
      {!hideBar && (
        <div className="chrome">
          {showCart && (
            <Link className="cart-dock glass" href="/cart">
              <span className="cart-dock-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M5 8h14l-1.2 11.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9L5 8Z" />
                  <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
                </svg>
                <span className="cart-dock-count mono" key={count}>
                  {num(count)}
                </span>
              </span>
              <span className="grow">
                <strong><Bi line bn="ব্যাগ" en="Cart" /></strong>
                <span className="muted small">
                  {plural(count, 'medicine')}
                </span>
              </span>
              <span className="cart-dock-go"><Bi line bn="দেখুন" en="View" /></span>
            </Link>
          )}
          <nav
            className="tabbar glass"
            aria-label={say('Primary')}
            style={{ '--n': tabs.length, '--i': Math.max(0, activeIndex) } as React.CSSProperties}
          >
            <span className="tab-lens" data-on={activeIndex >= 0} aria-hidden="true" />
            {tabs.map((tab, i) => {
              const active = i === activeIndex;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  data-active={active}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    if (active) window.scrollTo({ top: 0, behavior: 'smooth' });
                    else haptic('light');
                  }}
                >
                  {tab.icon}
                  <span className="tab-label"><Bi line bn={tab.bn} en={tab.label} /></span>
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </div>
  );
}

/** Shown while a staff or partner account moves to its portal; the Android app links out to the website instead. */
function PortalElsewhere({ path }: { path: string }) {
  useLang();
  const to = portalHref(path);
  if (to.go) {
    return (
      <div className="page stack screen" aria-busy="true" style={{ minHeight: '100dvh', justifyContent: 'center', alignItems: 'center' }}>
        <BrandLockup size={34} />
      </div>
    );
  }
  return (
    <div className="page stack screen" style={{ minHeight: '100dvh', justifyContent: 'center', textAlign: 'center', alignItems: 'center' }}>
      <BrandLockup size={34} />
      <h1 className="title" style={{ margin: '12px 0 0' }}>{say('Your portal is on the website')}</h1>
      <p className="muted" style={{ maxWidth: '38ch' }}>{say('This number belongs to a BarakaBari team or partner account. Open the website to continue to your portal.')}</p>
      <a className="btn primary" href={to.href}>{say('Open my portal')}</a>
      <button type="button" className="btn ghost small" onClick={() => void signOutHere()}>{say('Sign out here')}</button>
    </div>
  );
}

async function signOutHere() {
  const { api } = await import('@/lib/api');
  await api.logout();
  window.location.href = '/';
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 4h3.5l1.5 4-2 1.3a10.5 10.5 0 0 0 6.7 6.7L16 14l4 1.5V19a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1Z" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </svg>
  );
}
