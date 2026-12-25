'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useApi, useGet } from '@/lib/api';
import { homeOf, type Me } from '@/lib/brand';
import { toMainSite, toSignIn } from '@/lib/portal';

/** <site>/partner: an admin starts at the centre's overview, desk staff and kiosks at the desk; everyone else signs in on the one /login page first. */
export default function PartnerHome() {
  const { user, ready } = useApi();
  const router = useRouter();
  const { data: me, error } = useGet<Me>(user?.role === 'PARTNER' ? '/partner/me' : null, { staleMs: 60_000 });

  useEffect(() => {
    if (!ready) return;
    if (!user) toSignIn();
    else if (user.role !== 'PARTNER') toMainSite();
    // The desk's own screen explains why an account has no access.
    else if (me || error) router.replace(me ? homeOf(me.user.partnerRole) : '/desk');
  }, [ready, user, me, error, router]);

  return <div className="boot" aria-busy="true"><span className="boot-mark">+</span></div>;
}
