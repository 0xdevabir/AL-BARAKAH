'use client';

import '@albarakah/ui/styles.css';
import { Crashed } from '@albarakah/ui';

/** Only used when the frame around every page breaks, so it brings its own page. */
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <html lang="en"><body><title>BarakaBari</title><Crashed {...props} /></body></html>;
}
