import { siteUrl } from '@/lib/portal';

export interface PartnerOrg {
  id: string; name: string; code: string; slug: string; contactName: string; contactEmail: string; contactPhone: string;
  ratePoisha: number | null; isActive: boolean; createdAt: string;
  displayName: string; tagline: string; logoUrl: string | null; primaryColor: string; accentColor: string; welcomeText: string;
  supportPhone: string; patientNoun: string; memberIdLabel: string; memberIdRequired: boolean; careAreas: string[];
}

/** Where a centre's staff sign in: the one <site>/login page, which sends them to their desk. On localhost, the store's dev server. */
export function partnerPortalUrl(_slug?: string) {
  const path = '/login';
  if (typeof window === 'undefined') return path;
  const url = siteUrl(path, 3000);
  return url.startsWith('/') ? `${window.location.origin}${url}` : url;
}
