import { notFound } from 'next/navigation';
import { OG_SIZE, ogImage } from '@/lib/og';
import { getDoctor } from '@/lib/server';

export const size = OG_SIZE;
export const contentType = 'image/png';
export const alt = 'Doctor on BarakaBari';

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const d = await getDoctor((await params).id);
  if (!d) notFound();
  const initials = d.name.replace(/^(dr|prof)\.?\s+/i, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return ogImage({ title: d.name, line: d.specialty, note: [d.qualifications, d.workplace].filter(Boolean).join(', ') || 'Book a video call', photo: await photoData(d.photoUrl), initials });
}

/** The picture is drawn here only when it is a type the drawing tool reads; anything else falls back to initials. */
async function photoData(url: string | null | undefined): Promise<string | null> {
  if (!url || !/^https?:/.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000), next: { revalidate: 3600 } });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !/^image\/(jpe?g|png)/.test(type)) return null;
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}
