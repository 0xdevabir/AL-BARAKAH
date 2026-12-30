import { lang, say } from '@albarakah/ui';
/** A medical partner as the portal paints it: everything here is set by BarakaBari admins. */
export interface Brand {
  id: string; name: string; code: string; slug: string; isActive: boolean;
  displayName: string; tagline: string; logoUrl: string | null; primaryColor: string; accentColor: string;
  welcomeText: string; supportPhone: string; patientNoun: string; memberIdLabel: string; memberIdRequired: boolean; careAreas: string[];
}

/** OWNER runs the centre's portal (shown as "Admin"), DESK sends patients, KIOSK is a shared device patients use themselves. */
export type PartnerRole = 'OWNER' | 'DESK' | 'KIOSK';
export const ROLE_LABEL: Record<PartnerRole, string> = { OWNER: 'Admin', DESK: 'Desk staff', KIOSK: 'Kiosk' };
/** Where each of them starts. */
export const homeOf = (role: PartnerRole) => (role === 'OWNER' ? '/overview' : '/desk');

export interface Me {
  user: { id: string; name: string; phone: string; partnerRole: PartnerRole };
  org: Brand;
  careAreas: string[];
  doctorsOnline: number;
  responseMinutes: number;
}

export const brandName = (b: Pick<Brand, 'displayName' | 'name'>) => b.displayName || b.name;

/** Paints the whole portal in the partner's colours: every themed surface reads these variables. */
export function applyBrand(b: Pick<Brand, 'primaryColor' | 'accentColor'> | null) {
  const root = document.documentElement;
  if (!b) {
    root.style.removeProperty('--brand');
    root.style.removeProperty('--brand-2');
    return;
  }
  root.style.setProperty('--brand', b.primaryColor);
  root.style.setProperty('--brand-2', b.accentColor);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', b.primaryColor);
}

const LAST = 'partner:last-slug';
export const rememberSlug = (slug: string) => { try { localStorage.setItem(LAST, slug); } catch { /* private mode */ } };
export const lastSlug = () => { try { return localStorage.getItem(LAST); } catch { return null; } };

/** 01712345678 → +8801712345678, or null. */
export function normalisePhone(raw: string) {
  const d = raw.replace(/\D/g, '');
  if (/^01[3-9]\d{8}$/.test(d)) return `+88${d}`;
  if (/^8801[3-9]\d{8}$/.test(d)) return `+${d}`;
  return null;
}

/** +8801712345678 → 01712 345678, the way people here say it. */
export const showPhone = (p: string) => p.replace(/^\+88(\d{5})(\d{6})$/, '$1 $2');

export interface SessionRow {
  id: string; code: string; status: string; createdAt: string; startsAt: string; endsAt: string; acceptedAt: string | null;
  specialty: string | null; patientName: string | null; memberId: string | null; reason: string | null; feePoisha: number;
  areaLabel: string; doctor: string | null; doctorSpecialty: string | null; doctorPhoto: string | null; sentBy: string;
}

export type Stage = 'waiting' | 'live' | 'done' | 'missed' | 'cancelled';
/** Where a session is, from the desk's point of view. */
export function stageOf(s: { status: string; acceptedAt: string | null }): Stage {
  if (s.status === 'CONFIRMED') return s.acceptedAt ? 'live' : 'waiting';
  if (s.status === 'COMPLETED') return 'done';
  if (s.status === 'NO_SHOW') return 'missed';
  return 'cancelled';
}
export const STAGE_LABEL: Record<Stage, string> = {
  waiting: 'Waiting for a doctor', live: 'With the doctor', done: 'Seen', missed: 'Missed the call', cancelled: 'Cancelled',
};

/** "4 min", "1 h 12 min". */
export function since(from: string | number, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - new Date(from).getTime()) / 60_000));
  if (m < 60) return say`${m} min`;
  return say`${Math.floor(m / 60)} h ${m % 60} min`;
}

/** The store, for links back to BarakaBari: the same site in production, its dev server locally. */
export function mainSite() {
  if (typeof window === 'undefined') return '/';
  const { protocol, hostname } = window.location;
  if (hostname === 'localhost' || /^[\d.]+$/.test(hostname)) return `${protocol}//${hostname}:3000`;
  return '/';
}

/** "Students" from "Student". Bangla uses one word for both. */
export const people = (noun: string) => (lang() === 'bn' ? noun : `${noun}s`);
