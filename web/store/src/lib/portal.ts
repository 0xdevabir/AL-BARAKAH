/**
 * One site, one sign-in. Every account signs in at /login and lands in its own system: customers stay in the
 * store, staff and partners move to their portal on the same domain (/admin, /doctor, /delivery, /partner).
 */
const PORTAL: Record<string, { home: string; paths: string[] }> = {
  ADMIN: { home: '/admin', paths: ['/admin'] },
  DOCTOR: { home: '/doctor', paths: ['/doctor', '/onboarding', '/join'] },
  RIDER: { home: '/delivery', paths: ['/delivery'] },
  PARTNER: { home: '/partner/desk', paths: ['/partner'] },
};

/** Where a signed-in account belongs, or null for customers (the store is theirs). */
export function portalPath(user: { role: string; mfa?: boolean } | null | undefined, next?: string | null): string | null {
  const p = user ? PORTAL[user.role] : undefined;
  if (!p) return null;
  // Admins finish their authenticator step on this same /login page first.
  if (user!.role === 'ADMIN' && !user!.mfa) return next && within(next, p.paths) ? `/login?next=${encodeURIComponent(next)}` : '/login';
  return next && within(next, p.paths) ? next : p.home;
}

/** A page that belongs to one of the portals, not the store (so the store's router cannot open it). */
export const isPortalPath = (path: string) => Object.values(PORTAL).some((p) => within(path, p.paths)) || within(path, ['/signin']);

const within = (path: string, prefixes: string[]) => prefixes.some((x) => path === x || path.startsWith(`${x}/`) || path.startsWith(`${x}?`));

const base = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/**
 * The address of a portal page, and whether this window can go there itself. In production the portals share
 * this domain; on a dev machine they are the staff (3001) and partner (3002) dev servers, which share the
 * localhost cookie. The Android app is a static store bundle, so it links out to the website instead.
 */
export function portalHref(path: string): { href: string; go: boolean } {
  // The sign-in page (where admins also enter their authenticator code) is the store's own.
  if (path.startsWith('/login')) return { href: path, go: true };
  if (base.startsWith('/')) return { href: path, go: true };
  if (typeof window !== 'undefined' && window.location.protocol === 'http:') {
    const port = path.startsWith('/partner') ? 3002 : 3001;
    return { href: `http://${window.location.hostname}:${port}${path}`, go: true };
  }
  return { href: new URL(path, base).toString(), go: false };
}
