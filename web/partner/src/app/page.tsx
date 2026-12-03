'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useApi } from '@/lib/api';
import { lastSlug, mainSite } from '@/lib/brand';

/**
 * partners.<domain>: signed-in staff go to their desk; a device that has signed in before goes to its centre's
 * branded sign-in; anyone else types their centre's portal address.
 */
export default function PartnerHome() {
  const { user, ready } = useApi();
  const router = useRouter();
  const [slug, setSlug] = useState('');
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!ready) return;
    if (user?.role === 'PARTNER') return router.replace('/desk');
    const last = lastSlug();
    if (last) return router.replace(`/${last}`);
    setChecked(true);
  }, [ready, user, router]);

  if (!checked) return <div className="boot" aria-busy="true"><span className="boot-mark">+</span></div>;

  return (
    <main className="auth">
      <div className="auth-art" aria-hidden="true">
        <span className="auth-orb a" /><span className="auth-orb b" />
      </div>
      <section className="auth-card rise">
        <span className="auth-mark" aria-hidden="true">+</span>
        <p className="eyebrow">BarakaBari for medical centres</p>
        <h1>Your doctor desk</h1>
        <p className="muted">Enter your centre&rsquo;s portal address. You&rsquo;ll find it in the welcome message from BarakaBari.</p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const s = slug.trim().toLowerCase().replace(/^.*\//, '');
            if (s) router.push(`/${s}`);
          }}
        >
          <label className="field">
            Portal address
            <span className="slug-input">
              <span>partners/</span>
              <input className="input mono" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="diu" autoFocus autoCapitalize="none" autoCorrect="off" />
            </span>
          </label>
          <button className="btn primary block" disabled={!slug.trim()}>Continue</button>
        </form>
        <p className="muted small center">Want a desk for your centre? <a href={`${mainSite()}`}>Contact BarakaBari</a></p>
      </section>
    </main>
  );
}
