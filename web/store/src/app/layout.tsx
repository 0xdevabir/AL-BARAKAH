import { ActionSheetHost, LANG_SCRIPT, NativeShell, Toaster } from '@albarakah/ui';
import type { Metadata, Viewport } from 'next';
import 'leaflet/dist/leaflet.css';
import '@albarakah/ui/styles.css';
import './store.css';
import './front.css';
import './home.css';
import '@albarakah/ui/bangla.css';
import './bangla.css';
import './visit.css';
import './order.css';
import './account.css';
import { Shell } from '@/components/Shell';
import { SITE } from '@/lib/server';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'BarakaBari: see a doctor without leaving home', template: '%s | BarakaBari' },
  description: 'Talk to a registered doctor by video, get your prescription, and have the medicines brought to your door in Bangladesh.',
  icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, apple: '/app-icon' },
  appleWebApp: { capable: true, title: 'BarakaBari', statusBarStyle: 'default' },
  openGraph: { siteName: 'BarakaBari', type: 'website', locale: 'bn_BD', alternateLocale: 'en_BD' },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#e4eff8',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn" data-lang="bn" suppressHydrationWarning>{/* The Android app writes its notch sizes on this element before React starts. */}
      <head><script dangerouslySetInnerHTML={{ __html: LANG_SCRIPT }} /><link rel="preload" href="/fonts/anek-bangla.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /></head>
      <body>
        <Shell>{children}</Shell>
        <Toaster />
        <ActionSheetHost />
        <NativeShell />
      </body>
    </html>
  );
}
