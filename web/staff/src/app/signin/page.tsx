'use client';

import { useEffect } from 'react';
import { toSignIn } from '@/lib/portal';

/**
 * Old address of the admin's authenticator step. Everyone, admins included, now signs in on the one /login
 * page (which also asks admins for their code), so this only forwards there, keeping where to go afterwards.
 */
export default function OldSignInPage() {
  useEffect(() => {
    const next = new URLSearchParams(window.location.search).get('next');
    toSignIn(next && /^\/admin(\/|\?|$)/.test(next) ? next : '/admin');
  }, []);
  return (
    <div className="boot" aria-busy="true">
      <span className="boot-mark">+</span>
    </div>
  );
}
