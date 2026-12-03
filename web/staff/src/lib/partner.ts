import { baseDomain } from '@/lib/portal';

export interface PartnerOrg {
  id: string; name: string; code: string; slug: string; contactName: string; contactEmail: string; contactPhone: string;
  ratePoisha: number | null; isActive: boolean; createdAt: string;
  displayName: string; tagline: string; logoUrl: string | null; primaryColor: string; accentColor: string; welcomeText: string;
  supportPhone: string; patientNoun: string; memberIdLabel: string; memberIdRequired: boolean; careAreas: string[];
}

/** partners.<domain>/<slug>; on localhost the partner app's dev server. */
export function partnerPortalUrl(slug: string) {
  if (typeof window === 'undefined') return `/${slug}`;
  const { hostname } = window.location;
  if (hostname === 'localhost' || /^[\d.]+$/.test(hostname)) return `http://${hostname}:3002/${slug}`;
  return `https://partners.${baseDomain(hostname)}/${slug}`;
}
