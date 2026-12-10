/**
 * Every portal lives on the one site: the store at /, admins at /admin, doctors at /doctor, riders at /delivery
 * and partners at /partner. Everyone signs in at the store's /login, which sends each account to its portal.
 * Admins enter their authenticator code on that same page; this app's old /signin only forwards there.
 */
const base = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Another app's page on this site; on a dev machine, that app's dev server (they share the localhost cookie). */
export function siteUrl(path: string, devPort: number) {
  if (base.startsWith('/') || typeof window === 'undefined') return path;
  return `${window.location.protocol}//${window.location.hostname}:${devPort}${path}`;
}

/** Leave for the one sign-in page, coming back to `next` afterwards. */
export function toSignIn(next?: string) {
  window.location.replace(siteUrl(next ? `/login?next=${encodeURIComponent(next)}` : '/login', 3000));
}

/** Leave this app for the store (customers) or the partner desk (partners). */
export function toOwnSite(role: string) {
  window.location.replace(role === 'PARTNER' ? siteUrl('/partner/desk', 3002) : siteUrl('/', 3000));
}
