import type { MetadataRoute } from 'next';

/** Lets people put BarakaBari on their home screen, where it opens like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'BarakaBari',
    short_name: 'BarakaBari',
    description: 'See a doctor by video, get your prescription and have the medicines delivered.',
    id: '/',
    start_url: '/',
    display: 'standalone',
    background_color: '#eef2f3',
    theme_color: '#e4eff8',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/app-icon', type: 'image/png', sizes: '512x512', purpose: 'any' },
      { src: '/app-icon', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Doctors', url: '/doctors' },
      { name: 'My consultations', url: '/doctors/bookings' },
      { name: 'Order medicine', url: '/search' },
    ],
  };
}
