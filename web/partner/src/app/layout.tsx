import { ActionSheetHost, NativeShell, Toaster } from '@albarakah/ui';
import type { Metadata, Viewport } from 'next';
import '@albarakah/ui/styles.css';
import '@albarakah/ui/bangla.css';
import './partner.css';
import './kiosk.css';
import './centre.css';
import './admin.css';

export const metadata: Metadata = {
  title: 'BarakaBari partner desk',
  description: 'Send patients to a verified doctor on a call from your medical centre.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0b7ac4',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>{/* The Android app writes its notch sizes on this element before React starts. */}
      <body>
        {children}
        <Toaster />
        <ActionSheetHost />
        <NativeShell />
      </body>
    </html>
  );
}
