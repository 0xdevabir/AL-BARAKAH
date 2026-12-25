'use client';

import { Back, EmptyState, invalidate, Link, type Note, NoteDays, SkeletonList } from '@albarakah/ui';
import { api, useApi, useGet } from '@/lib/api';

export default function NotificationsPage() {
  const { user, ready } = useApi();
  const { data, error } = useGet<{ items: Note[]; unread: number }>(user ? '/notifications' : null, { staleMs: 0 });
  const seen = () => void api.post('/notifications/read', {}).then(() => invalidate('/notifications')).catch(() => undefined);

  return (
    <div className="page stack screen">
      <Back href="/account">Account</Back>
      <h1 className="title">Notifications</h1>
      {ready && !user ? (
        <EmptyState icon="bell" title="Sign in to see your notifications" action={<Link className="btn primary" href="/login?next=/notifications">Sign in</Link>} />
      ) : null}
      {error && !data ? <p className="error" role="alert">{error.message}</p> : null}
      {!data && !error && (!ready || user) ? <SkeletonList rows={4} /> : null}
      {data && !data.items.length ? <EmptyState icon="bell" title="Nothing yet">Visits, prescriptions and replies to your requests appear here.</EmptyState> : null}
      {data ? <NoteDays items={data.items} onSeen={seen} /> : null}
    </div>
  );
}
