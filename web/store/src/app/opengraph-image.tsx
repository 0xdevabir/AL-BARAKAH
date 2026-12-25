import { OG_SIZE, ogImage } from '@/lib/og';

export const size = OG_SIZE;
export const contentType = 'image/png';
export const alt = 'BarakaBari: see a doctor without leaving home';

export default function Image() {
  return ogImage({ title: 'See a doctor without leaving home', line: 'Video calls with registered doctors', note: 'Prescriptions and medicines, brought to your door' });
}
