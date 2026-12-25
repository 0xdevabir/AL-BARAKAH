import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteFooter } from '@/components/SiteFooter';
import { getDoctor, getJson, type Settings } from '@/lib/server';
import { DoctorProfile } from './DoctorProfile';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await getDoctor((await params).id);
  if (!d) return { title: 'Doctor not found' };
  const title = `${d.name}, ${d.specialty}`;
  const description = [`Book a call with ${d.name}`, d.qualifications, d.workplace].filter(Boolean).join('. ') + '.';
  return { title, description, alternates: { canonical: `/doctors/${d.id}` }, openGraph: { title, description, type: 'profile', url: `/doctors/${d.id}` } };
}

export default async function DoctorPage({ params }: Props) {
  const { id } = await params;
  const [doctor, settings] = await Promise.all([getDoctor(id), getJson<Settings | null>('/settings/public', null)]);
  if (!doctor) notFound();
  return (
    <>
      <DoctorProfile doctor={doctor} fee={doctor.feePoisha ?? settings?.doctorBookingFeePoisha ?? 0} />
      <SiteFooter hotline={settings?.hotlines?.[0]} />
    </>
  );
}
