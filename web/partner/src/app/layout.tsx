import { ActionSheetHost, Toaster } from '@albarakah/ui';
import type { Metadata, Viewport } from 'next';
import '@albarakah/ui/styles.css';
import './partner.css';
import './kiosk.css';
import './centre.css';
import './admin.css';

export const metadata: Metadata = {
  title: 'Doctor desk · BarakaBari partners',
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
    <html lang="en">
      <body>
        {children}
        <Toaster />
        <ActionSheetHost />
      </body>
    </html>
  );
}
