import type { MetadataRoute } from 'next';
import type { Doctor } from '@/lib/doctors';
import { getJson, SITE } from '@/lib/server';

// Asked for when a search engine calls, because the doctors are not known while the site is being built.
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const doctors = await getJson<Doctor[]>('/doctors', []);
  return [
    { url: SITE, changeFrequency: 'daily', priority: 1 },
    { url: `${SITE}/doctors`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE}/search`, changeFrequency: 'weekly', priority: 0.6 },
    ...doctors.map((d) => ({ url: `${SITE}/doctors/${d.id}`, changeFrequency: 'weekly' as const, priority: 0.8 })),
  ];
}
