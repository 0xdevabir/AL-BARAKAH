import { siteUrl } from '@/lib/portal';

export interface PartnerOrg {
  id: string; name: string; code: string; slug: string; contactName: string; contactEmail: string; contactPhone: string;
  ratePoisha: number | null; isActive: boolean; createdAt: string;
  displayName: string; tagline: string; logoUrl: string | null; primaryColor: string; accentColor: string; welcomeText: string;
  supportPhone: string; patientNoun: string; memberIdLabel: string; memberIdRequired: boolean; careAreas: string[];
}

/** <site>/partner/<slug>, the centre's branded sign-in; on localhost the partner app's dev server. */
export function partnerPortalUrl(slug: string) {
  const path = `/partner/${slug}`;
  if (typeof window === 'undefined') return path;
  const url = siteUrl(path, 3002);
  return url.startsWith('/') ? `${window.location.origin}${url}` : url;
}
