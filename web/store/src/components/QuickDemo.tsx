'use client';

import { toast } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useApi } from '@/lib/api';
import { portalHref, portalPath } from '@/lib/portal';

const LABEL: Record<string, string> = { CUSTOMER: 'Customer', RIDER: 'Rider', DOCTOR: 'Doctor', PARTNER: 'Partner', ADMIN: 'Admin' };

/** One-tap sign-in to each demo account the server allows; renders nothing when demo sign-in is off. */
export function QuickDemo() {
  const { api } = useApi();
  const router = useRouter();
  const [roles, setRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ roles: string[] }>('/auth/demo-accounts')
      .then((r) => setRoles((r.roles ?? []).filter((x) => x in LABEL)))
      .catch(() => setRoles([]));
  }, [api]);

  if (!roles.length) return null;

  async function signIn(role: string) {
    setBusy(role);
    try {
      await api.demoLogin(role);
      const portal = portalPath(api.user);
      if (!portal) return router.refresh();
      const to = portalHref(portal);
      if (to.go) window.location.replace(to.href);
      else router.replace('/');
    } catch (err) {
      toast((err as Error).message || 'Demo sign-in is unavailable', 'bad');
      setBusy(null);
    }
  }

  return (
    <div className="stack" style={{ gap: 10, marginTop: 8 }}>
      <p className="group-label">Quick demo sign-in</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
        {roles.map((r) => (
          <button key={r} type="button" className="btn block" disabled={!!busy} onClick={() => void signIn(r)}>
            {busy === r ? 'Signing in…' : `Demo ${LABEL[r]}`}
          </button>
        ))}
      </div>
    </div>
  );
}
