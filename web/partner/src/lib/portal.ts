/**
 * Every account signs in on the one /login page of the site, which sends partner staff back to their desk.
 * In production that page shares this domain; on a dev machine it is the store's dev server (port 3000).
 */
const base = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

function storeUrl(path: string) {
  if (base.startsWith('/')) return path;
  return `${window.location.protocol}//${window.location.hostname}:3000${path}`;
}

/** Leave for the one sign-in page; afterwards come back to `next` (a /partner/... address). */
export function toSignIn(next = '/partner/desk') {
  window.location.replace(storeUrl(`/login?next=${encodeURIComponent(next)}`));
}

/** Not a partner account: go to the main site, which sends every other role to its own home. */
export function toMainSite() {
  window.location.replace(storeUrl('/'));
}
