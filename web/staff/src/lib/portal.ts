/**
 * One staff app, served on three domains: admin.<domain>, doctors.<domain> and riders.<domain>. Each domain opens
 * only its own portal, so a doctor's bookmark never lands on admin screens and an admin session stays on its own
 * host (sign-in cookies are per domain). Any other host (localhost, the old staff.<domain>) opens every portal.
 */
export type PortalKey = 'admin' | 'doctor' | 'rider';

export const PORTALS: Record<PortalKey, { sub: string; role: string; title: string; blurb: string; paths: string[] }> = {
  admin: { sub: 'admin', role: 'ADMIN', title: 'Admin sign in', blurb: 'Sign in with your admin phone, then your authenticator code.', paths: ['/admin'] },
  doctor: { sub: 'doctors', role: 'DOCTOR', title: 'Doctor sign in', blurb: 'Sign in with the phone number registered with BarakaBari.', paths: ['/doctor', '/join', '/onboarding'] },
  rider: { sub: 'riders', role: 'RIDER', title: 'Rider sign in', blurb: 'Sign in with your rider phone number to see today’s deliveries.', paths: ['/delivery'] },
};

const ROLE_PORTAL: Record<string, PortalKey> = { ADMIN: 'admin', DOCTOR: 'doctor', RIDER: 'rider' };

/** The portal a host is locked to, or null when it serves all of them. */
export function portalForHost(host: string | null | undefined): PortalKey | null {
  const sub = (host ?? '').toLowerCase().split(':')[0].split('.')[0];
  return (Object.keys(PORTALS) as PortalKey[]).find((k) => PORTALS[k].sub === sub) ?? null;
}

/** The portal a path belongs to, for sending old staff.<domain> links to the right new domain. */
export function portalForPath(path: string): PortalKey {
  return (Object.keys(PORTALS) as PortalKey[]).find((k) => PORTALS[k].paths.some((p) => path === p || path.startsWith(`${p}/`))) ?? 'admin';
}

/** The registrable domain: barakabari.com from admin.barakabari.com. */
export function baseDomain(host: string) {
  const name = host.toLowerCase().split(':')[0];
  const parts = name.split('.');
  return parts.length > 2 ? parts.slice(1).join('.') : name;
}

/** Where a role signs in, from the host the visitor is on now; null when this host already serves it. */
export function portalUrlForRole(role: string, host: string): string | null {
  const key = ROLE_PORTAL[role];
  if (!key) return null;
  const here = portalForHost(host);
  if (!here || here === key) return null;
  return `https://${PORTALS[key].sub}.${baseDomain(host)}`;
}

/** Roles this host signs in. */
export function rolesForHost(host: string): Set<string> {
  const here = portalForHost(host);
  return new Set(here ? [PORTALS[here].role] : ['ADMIN', 'RIDER', 'DOCTOR']);
}
