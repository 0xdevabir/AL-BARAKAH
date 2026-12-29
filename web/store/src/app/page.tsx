import { type Category, Home, type HomeData, type Instant } from '@/components/Home';
import type { Doctor } from '@/lib/doctors';
import { getJson, type Settings } from '@/lib/server';

export const dynamic = 'force-dynamic';

async function loadHome(): Promise<HomeData> {
  const [categories, doctors, settings, instant] = await Promise.all([
    getJson<Category[]>('/categories', []),
    getJson<Doctor[]>('/doctors', []),
    getJson<Settings | null>('/settings/public', null),
    getJson<Instant | null>('/consultations/instant/status', null),
  ]);
  return {
    categories: Array.isArray(categories) ? categories : [],
    doctors: Array.isArray(doctors) ? doctors : [],
    hotline: settings?.hotlines?.[0],
    bookingFee: settings?.doctorBookingFeePoisha ?? 0,
    instant,
    responseMinutes: instant?.responseMinutes ?? settings?.instantResponseMinutes ?? 10,
  };
}

export default async function HomePage() {
  return <Home data={await loadHome()} now={Date.now()} />;
}
