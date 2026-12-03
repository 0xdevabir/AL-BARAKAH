import { type NextRequest, NextResponse } from 'next/server';
import { baseDomain, PORTALS, portalForHost, portalForPath } from '@/lib/portal';

const SHARED = ['/login', '/'];

/** Keeps each staff domain inside its own portal and moves the old staff.<domain> links to the new ones. */
export function middleware(req: NextRequest) {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '';
  const path = req.nextUrl.pathname;
  const name = host.split(':')[0].toLowerCase();

  if (name.startsWith('staff.')) {
    const to = new URL(`${path}${req.nextUrl.search}`, `https://${PORTALS[portalForPath(path)].sub}.${baseDomain(name)}`);
    return NextResponse.redirect(to, 308);
  }

  const portal = portalForHost(name);
  if (!portal) return NextResponse.next();
  const allowed = SHARED.includes(path) || PORTALS[portal].paths.some((p) => path === p || path.startsWith(`${p}/`));
  if (allowed) return NextResponse.next();
  // Behind the proxies the app itself sees plain http; send the visitor back on the scheme they used.
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  return NextResponse.redirect(new URL('/', `${proto}://${host}`), 307);
}

export const config = {
  // Pages only: Next's assets, fonts and icons pass straight through.
  matcher: ['/((?!_next/|fonts/|favicon|.*\\.[a-z0-9]+$).*)'],
};
