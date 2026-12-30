'use client';

import { Bi, Icon, type IconName, say, toast, useLang } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import { useApi } from '@/lib/api';

const LABEL: Record<string, { en: string; bn: string; icon: IconName }> = {
  CUSTOMER: { en: 'Customer', bn: 'রোগী', icon: 'person' },
  DOCTOR: { en: 'Doctor', bn: 'ডাক্তার', icon: 'stetho' },
  RIDER: { en: 'Rider', bn: 'রাইডার', icon: 'bike' },
  PARTNER: { en: 'Partner', bn: 'সেন্টার', icon: 'building' },
  KIOSK: { en: 'Kiosk', bn: 'কিয়স্ক', icon: 'mobile' },
  ADMIN: { en: 'Admin', bn: 'অ্যাডমিন', icon: 'lock' },
};

/** One-tap sign-in to each demo account the server allows; renders nothing when demo sign-in is off. */
export function QuickDemo() {
  useLang();
  const { api } = useApi();
  const [roles, setRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ roles: string[] }>('/auth/demo-accounts')
      .then((r) => setRoles(Object.keys(LABEL).filter((x) => r.roles?.includes(x))))
      .catch(() => setRoles([]));
  }, [api]);

  if (!roles.length) return null;

  async function signIn(role: string) {
    setBusy(role);
    try {
      // The page around these buttons sends a signed-in person on; a second redirect from here would cancel it.
      await api.demoLogin(role);
    } catch (err) {
      toast((err as Error).message || 'Demo sign-in is unavailable', 'bad');
      setBusy(null);
    }
  }

  return (
    <section className="qd" aria-labelledby="qd-h">
      <h2 id="qd-h"><Bi line bn="পরীক্ষার জন্য এক চাপে" en="Test accounts, one tap" /></h2>
      <div className="qd-roles">
        {roles.map((r) => (
          <button key={r} type="button" className="qd-role" data-role={r} disabled={!!busy} aria-busy={busy === r || undefined} aria-label={say`Demo ${LABEL[r]!.en}`} onClick={() => void signIn(r)}>
            <span aria-hidden="true"><Icon name={LABEL[r]!.icon} size={22} /></span>
            <Bi bn={LABEL[r]!.bn} en={LABEL[r]!.en} />
          </button>
        ))}
      </div>
    </section>
  );
}
