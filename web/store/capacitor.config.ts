import type { CapacitorConfig } from '@capacitor/cli';

// The app is a native shell around the live store. The Next store has server-rendered
// dynamic pages (/medicine/[slug], /orders/[id], ...), so it can't be exported into the APK;
// loading the site also means web releases reach the app without a new APK.
// Override for staging or a LAN test: MOBILE_APP_URL=http://192.168.1.10:3000 pnpm cap sync android
const url = process.env.MOBILE_APP_URL ?? 'https://barakabari.com';

const config: CapacitorConfig = {
  appId: 'com.barakabari.app',
  appName: 'BarakaBari',
  // Only holds the offline page shown when the site can't be reached.
  webDir: 'mobile-shell',
  server: {
    url,
    cleartext: url.startsWith('http://'),
    errorPath: 'offline.html',
    // bKash's page opens inside the app and comes back to it. Outside, it would return to a browser where nobody is
    // signed in. A mask matches only addresses with as many parts as itself.
    allowNavigation: ['*.bkash.com', '*.*.bkash.com', '*.bka.sh', '*.*.bka.sh'],
  },
  android: { allowMixedContent: false, backgroundColor: '#E4EFF8' },
  // The site is light whatever the phone's own theme, so the clock and battery always need dark ink.
  plugins: { SystemBars: { style: 'LIGHT', initialViewportFitValueHint: 'cover' } },
};

export default config;
