'use client';

import { EmptyState, invalidate, LargeTitle, type Note, NoteDays, SkeletonList } from '@albarakah/ui';
import { api, useGet } from '@/lib/api';

export interface Inbox { items: Note[]; unread: number }

/** Unread count for a tab badge. */
export function useUnread(enabled: boolean) {
  const { data } = useGet<Inbox>(enabled ? '/notifications' : null, { pollMs: 60_000 });
  return data?.unread || undefined;
}

/** Prescription copies, requests and alerts sent to this staff member. Opening the inbox marks it read. */
export function InboxPage({ empty }: { empty: string }) {
  const { data, error, pending } = useGet<Inbox>('/notifications', { staleMs: 0 });
  const seen = () => void api.post('/notifications/read', {}).then(() => invalidate('/notifications')).catch(() => undefined);

  return (
    <>
      <LargeTitle sub="Prescription copies, requests and alerts">Inbox</LargeTitle>
      {error && !data ? <p className="error">{error.message}</p> : null}
      {pending && !data ? <SkeletonList rows={5} /> : null}
      {data && !data.items.length ? <EmptyState icon="bell" title="Nothing yet">{empty}</EmptyState> : null}
      {data ? <NoteDays items={data.items} onSeen={seen} /> : null}
    </>
  );
}
