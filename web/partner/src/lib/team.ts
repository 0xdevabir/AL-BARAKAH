import type { PartnerRole } from './brand';

/** One account at the centre. A kiosk has no phone; it is signed in on a device or it is not. */
export interface Member {
  id: string; name: string; phone: string; partnerRole: PartnerRole; isActive: boolean; createdAt: string;
  signedIn?: boolean; lastSeenAt?: string | null; codeOpen?: boolean;
}
