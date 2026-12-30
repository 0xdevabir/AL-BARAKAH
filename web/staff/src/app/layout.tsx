import { ActionSheetHost, NativeShell, Toaster } from '@albarakah/ui';
import { EnglishOnly } from '../components/EnglishOnly';
import type { Metadata, Viewport } from 'next';
import 'leaflet/dist/leaflet.css';
import '@albarakah/ui/styles.css';
import './staff.css';

export const metadata: Metadata = {
  title: 'BarakaBari Staff',
  description: 'Admin, rider, and doctor portals.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#e4eff8',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-lang="en" suppressHydrationWarning>{/* The Android app writes its notch sizes on this element before React starts. */}
      <body>
        <EnglishOnly />
        {children}
        <Toaster />
        <ActionSheetHost />
        <NativeShell />
      </body>
    </html>
  );
}
