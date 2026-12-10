'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useApi } from '@/lib/api';
import { homeFor, isStaffRole } from '@/lib/app';
import { toOwnSite, toSignIn } from '@/lib/portal';

/**
 * In production / is the store's (the edge sends it there), so this page only opens on a dev server:
 * staff land in their own portal, everyone else goes to the one sign-in page or their own site.
 */
export default function StaffHome() {
  const { user, ready } = useApi();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    if (!user) toSignIn();
    else if (!isStaffRole(user.role)) toOwnSite(user.role);
    else if (user.role === 'ADMIN' && !user.mfa) toSignIn('/admin');
    else router.replace(homeFor(user.role));
  }, [ready, user, router]);
  return (
    <div className="boot" aria-busy="true">
      <span className="boot-mark">+</span>
    </div>
  );
}
