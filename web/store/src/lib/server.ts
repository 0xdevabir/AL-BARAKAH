import { T } from '@albarakah/ui';
import { cache } from 'react';
import type { Doctor } from './doctors';

/** Reads for pages drawn on the server. The browser uses `lib/api`. */
const API = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export const SITE = 'https://barakabari.com';

export interface Settings { hotlines?: string[]; instantResponseMinutes?: number; doctorBookingFeePoisha?: number }

/** A page still opens when one of its reads fails; that part is simply left out. */
export async function getJson<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(`${API}${path}`, { next: { revalidate: 30 } });
    return res.ok ? ((await res.json()) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** `null` means there is no such doctor. Any other failure is an error, so an outage never tells search engines a doctor has gone. */
export const getDoctor = cache(async (id: string): Promise<Doctor | null> => {
  const res = await fetch(`${API}/doctors/${encodeURIComponent(id)}`, { next: { revalidate: 30 } });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Doctor could not be loaded (${res.status})`);
  return (await res.json()) as Doctor;
});
