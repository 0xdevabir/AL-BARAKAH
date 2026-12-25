'use client';

import { Back, EmptyState, fmtRelative, invalidate, Link, SkeletonList } from '@albarakah/ui';
import { useEffect } from 'react';
import { api, useApi, useGet } from '@/lib/api';

interface Note { id: string; kind: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }

export default function NotificationsPage() {
  const { user, ready } = useApi();
  const { data, error } = useGet<{ items: Note[]; unread: number }>(user ? '/notifications' : null, { staleMs: 0 });

  // Opening the inbox counts as reading it, which also clears the badge in the top bar.
  useEffect(() => {
    if (!data?.unread) return;
    void api.post('/notifications/read', {}).then(() => invalidate('/notifications')).catch(() => undefined);
  }, [data?.unread]);

  return (
    <div className="page stack">
      <Back href="/account">Account</Back>
      <h1 className="title">Notifications</h1>
      {ready && !user ? (
        <EmptyState icon="bell" title="Sign in to see your notifications" action={<Link className="btn primary" href="/login?next=/notifications">Sign in</Link>} />
      ) : null}
      {error && !data ? <p className="error" role="alert">{error.message}</p> : null}
      {!data && !error && (!ready || user) ? <SkeletonList rows={4} /> : null}
      {data && !data.items.length ? <EmptyState icon="bell" title="Nothing yet">Order updates, prescriptions and replies to your requests appear here.</EmptyState> : null}
      {data?.items.length ? (
        <ul className="group note-list">
          {data.items.map((n) => {
            const inner = (
              <>
                <span className={`note-dot${n.readAt ? '' : ' on'}`} aria-hidden="true" />
                <span className="grow">
                  <strong>{n.title}</strong>
                  {n.body ? <span className="muted small note-body">{n.body}</span> : null}
                  <span className="muted small">{fmtRelative(n.createdAt)}</span>
                </span>
              </>
            );
            return <li key={n.id}>{n.link?.startsWith('/') ? <Link href={n.link}>{inner}</Link> : <div>{inner}</div>}</li>;
          })}
        </ul>
      ) : null}
    </div>
  );
}
