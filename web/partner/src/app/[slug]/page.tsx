'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useApi } from '@/lib/api';
import { toMainSite, toSignIn } from '@/lib/portal';

/**
 * The old per-centre sign-in address (<site>/partner/<slug>), still printed in earlier welcome messages.
 * Everyone now signs in on the one /login page; the desk shows the centre's own colours and logo after that.
 */
export default function OldPartnerSignIn() {
  const { user, ready } = useApi();
  const router = useRouter();

  useEffect(() => {
    if (!ready) return;
    if (!user) toSignIn();
    else if (user.role === 'PARTNER') router.replace('/desk');
    else toMainSite();
  }, [ready, user, router]);

  return <div className="boot" aria-busy="true"><span className="boot-mark">+</span></div>;
}
