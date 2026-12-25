'use client';

import { Back, EmptyState, fmtTime, Icon, type IconName, invalidate, Link, SkeletonList } from '@albarakah/ui';
import { useEffect, useMemo, useState } from 'react';
import { api, useApi, useGet } from '@/lib/api';

interface Note { id: string; kind: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }

/** The first matching start of a kind decides its picture and colour. */
const LOOK: [string, IconName, string][] = [
  ['consult.refund', 'wallet', 'green'],
  ['consult.no_doctor', 'calendar', 'red'],
  ['consult.cancelled', 'calendar', 'red'],
  ['consultation.declined', 'calendar', 'red'],
  ['consultation.expired', 'calendar', 'red'],
  ['consultation.accepted', 'video', 'blue'],
  ['consult', 'calendar', 'blue'],
  ['meeting', 'video', 'blue'],
  ['chat', 'chat', 'blue'],
  ['rx', 'rx', 'green'],
  ['medicine', 'pill', 'amber'],
  ['partner', 'receipt', 'amber'],
  ['doctor.payout', 'wallet', 'green'],
];
const look = (kind: string) => LOOK.find(([k]) => kind.startsWith(k)) ?? ['', 'bell', 'blue'] as const;

const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
function dayTitle(key: string) {
  const now = Date.now();
  if (key === dayKey(new Date(now))) return 'Today';
  if (key === dayKey(new Date(now - 86_400_000))) return 'Yesterday';
  return new Date(`${key}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export default function NotificationsPage() {
  const { user, ready } = useApi();
  const { data, error } = useGet<{ items: Note[]; unread: number }>(user ? '/notifications' : null, { staleMs: 0 });
  // Opening the inbox marks everything read, so remember what was new to keep pointing at it.
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!data?.unread) return;
    setFresh((s) => new Set([...s, ...data.items.filter((n) => !n.readAt).map((n) => n.id)]));
    void api.post('/notifications/read', {}).then(() => invalidate('/notifications')).catch(() => undefined);
  }, [data]);

  const days = useMemo(() => {
    const by = new Map<string, Note[]>();
    for (const n of data?.items ?? []) {
      const k = dayKey(new Date(n.createdAt));
      by.set(k, [...(by.get(k) ?? []), n]);
    }
    return [...by];
  }, [data]);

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
      {days.map(([day, notes]) => (
        <section key={day}>
          <h2 className="visit-h">{dayTitle(day)}</h2>
          <ul className="group notes">
            {notes.map((n) => {
              const [, icon, hue] = look(n.kind);
              const inner = (
                <>
                  <span className="row-ic" data-hue={hue}><Icon name={icon} size={19} /></span>
                  <span className="grow">
                    <strong>{n.title}</strong>
                    {n.body ? <span className="note-body">{n.body}</span> : null}
                  </span>
                  <span className="note-when">
                    {fmtTime(n.createdAt)}
                    {fresh.has(n.id) || !n.readAt ? <i><span className="sr-only">New</span></i> : null}
                  </span>
                </>
              );
              return <li key={n.id}>{n.link?.startsWith('/') ? <Link href={n.link}>{inner}</Link> : <div>{inner}</div>}</li>;
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
