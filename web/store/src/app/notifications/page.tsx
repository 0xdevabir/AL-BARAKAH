'use client';

import { Back, EmptyState, invalidate, Link, type Note, NoteDays, say, SkeletonList, T, useLang } from '@albarakah/ui';
import { api, useApi, useGet } from '@/lib/api';

export default function NotificationsPage() {
  useLang();
  const { user, ready } = useApi();
  const { data, error } = useGet<{ items: Note[]; unread: number }>(user ? '/notifications' : null, { staleMs: 0 });
  const seen = () => void api.post('/notifications/read', {}).then(() => invalidate('/notifications')).catch(() => undefined);

  return (
    <div className="page stack screen">
      <Back href="/account"><T>Account</T></Back>
      <h1 className="title"><T>Notifications</T></h1>
      {ready && !user ? (
        <EmptyState icon="bell" title={<T>Sign in to see your notifications</T>} action={<Link className="btn primary" href="/login?next=/notifications"><T>Sign in</T></Link>} />
      ) : null}
      {error && !data ? <p className="error" role="alert">{say(error.message)}</p> : null}
      {!data && !error && (!ready || user) ? <SkeletonList rows={4} /> : null}
      {data && !data.items.length ? <EmptyState icon="bell" title={<T>Nothing yet</T>}><T>Visits, prescriptions and replies to your requests appear here.</T></EmptyState> : null}
      {data ? <NoteDays items={data.items} onSeen={seen} /> : null}
    </div>
  );
}
