'use client';

import { clearQueries, confirmAction, haptic, initials, NavPill, Link, Sheet, useRouter, usePageMotion, useScrollChrome } from '@albarakah/ui';
import { usePathname } from 'next/navigation';
import { Fragment, useEffect, useState } from 'react';
import { useApi } from '@/lib/api';
import { homeFor, isStaffRole } from '@/lib/app';
import { toOwnSite, toSignIn } from '@/lib/portal';
import { Icon, type IconName } from './Icon';

export interface Tab {
  href: string;
  label: string;
  icon: IconName;
  badge?: number;
  /** Heading this one sits under when there are many. */
  group?: string;
}

const ROLE_NAME = { ADMIN: 'Admin', RIDER: 'Rider', DOCTOR: 'Doctor' } as const;
const MOBILE_TABS = 4;

/**
 * The staff chrome: a translucent sidebar on wide screens, an iOS tab bar on phones.
 * It also guards the role, so a rider can never land on an admin screen.
 */
export function Portal({ role, tabs, children }: { role: keyof typeof ROLE_NAME; tabs: Tab[]; children: React.ReactNode }) {
  const { api, user, ready } = useApi();
  const router = useRouter();
  const pathname = usePathname();
  const [more, setMore] = useState(false);
  const allowed = !!user && user.role === role && (role !== 'ADMIN' || !!user.mfa);
  useScrollChrome();
  usePageMotion();

  useEffect(() => {
    document.documentElement.dataset.compact = '0';
  }, [pathname]);

  useEffect(() => {
    if (!ready || allowed) return;
    // Signed out, or an admin without the second factor → the one sign-in page; wrong role → its own home.
    if (!user) toSignIn(pathname);
    else if (user.role === 'ADMIN' && !user.mfa) toSignIn(pathname);
    else if (!isStaffRole(user.role)) toOwnSite(user.role);
    else router.replace(homeFor(user.role));
  }, [ready, allowed, router, user, pathname]);

  // Warm the next screens so tab switches feel instant.
  useEffect(() => {
    if (allowed) tabs.forEach((t) => router.prefetch(t.href));
  }, [allowed, router, tabs]);

  if (!ready || !allowed) {
    return (
      <div className="boot" aria-busy="true">
        <span className="boot-mark">+</span>
      </div>
    );
  }

  const isOn = (href: string) => (href === tabs[0]!.href ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  const primary = tabs.length > MOBILE_TABS + 1 ? tabs.slice(0, MOBILE_TABS) : tabs;
  const overflow = tabs.length > MOBILE_TABS + 1 ? tabs.slice(MOBILE_TABS) : [];
  const overflowOn = overflow.some((t) => isOn(t.href));
  const lensAt = overflowOn ? primary.length : primary.findIndex((t) => isOn(t.href));

  async function signOut() {
    if (!(await confirmAction({ title: 'Sign out?', message: 'You will need your phone to sign in again.', confirm: 'Sign out', destructive: true }))) return;
    await api.logout();
    clearQueries();
    toSignIn();
  }

  const groups = [...new Set(overflow.map((t) => t.group ?? ''))];
  const count = (n?: number) => (n ? <span className="badge">{n > 99 ? '99+' : n}</span> : null);

  return (
    <div className="portal">
      <aside className="side" aria-label={`${ROLE_NAME[role]} navigation`}>
        <Link href={tabs[0]!.href} className="side-brand">
          <span className="mark" aria-hidden="true">+</span>
          <span>
            BarakaBari
            <small>{ROLE_NAME[role]}</small>
          </span>
        </Link>
        <nav>
          <NavPill at={pathname} />
          {tabs.map((t, i) => (
            <Fragment key={t.href}>
              {t.group && t.group !== tabs[i - 1]?.group ? <p className="side-group">{t.group}</p> : null}
              <Link href={t.href} className="side-link" aria-current={isOn(t.href) ? 'page' : undefined}>
                <Icon name={t.icon} size={20} />
                <span className="grow">{t.label}</span>
                {count(t.badge)}
              </Link>
            </Fragment>
          ))}
        </nav>
        <button type="button" className="side-user" onClick={() => void signOut()}>
          <span className="avatar">{initials(user.name)}</span>
          <span className="grow">
            <strong>{user.name}</strong>
            <span className="muted small">Sign out</span>
          </span>
          <Icon name="logout" size={18} />
        </button>
      </aside>

      <main className="portal-main">
        <div className="screen" key={pathname}>
          {children}
        </div>
      </main>

      <div className="statusbar" aria-hidden="true" />
      <nav
        className="tabbar glass"
        aria-label={`${ROLE_NAME[role]} tabs`}
        style={{ '--n': primary.length + (overflow.length ? 1 : 0), '--i': Math.max(0, lensAt) } as React.CSSProperties}
      >
        <span className="tab-lens" data-on={lensAt >= 0} aria-hidden="true" />
        {primary.map((t) => (
          <Link key={t.href} href={t.href} className="tab" aria-current={isOn(t.href) ? 'page' : undefined} onClick={() => haptic('light')}>
            <span className="tab-icon">
              <Icon name={t.icon} />
              {count(t.badge)}
            </span>
            <span className="tab-label">{t.label}</span>
          </Link>
        ))}
        {overflow.length ? (
          <button type="button" className="tab" aria-current={overflowOn ? 'page' : undefined} aria-haspopup="dialog" onClick={() => { haptic('light'); setMore(true); }}>
            <span className="tab-icon">
              <Icon name="list" />
              {overflow.some((t) => t.badge) ? <span className="badge dot" /> : null}
            </span>
            <span className="tab-label">More</span>
          </button>
        ) : null}
      </nav>

      <Sheet open={more} onClose={() => setMore(false)} title="More">
        <nav className="more" aria-label="More screens">
          {groups.map((g) => (
            <section key={g}>
              {g ? <h3>{g}</h3> : null}
              <div className="more-grid">
                {overflow.filter((t) => (t.group ?? '') === g).map((t) => (
                  <Link key={t.href} href={t.href} aria-current={isOn(t.href) ? 'page' : undefined} onClick={() => { haptic('light'); setMore(false); }}>
                    <Icon name={t.icon} size={24} />
                    <span>{t.label}</span>
                    {count(t.badge)}
                  </Link>
                ))}
              </div>
            </section>
          ))}
          <button type="button" className="btn block danger" onClick={() => { setMore(false); void signOut(); }}><Icon name="logout" size={18} /> Sign out</button>
        </nav>
      </Sheet>
    </div>
  );
}
