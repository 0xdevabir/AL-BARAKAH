'use client';

import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { useEffect, useMemo, useState } from 'react';
import { fmtPart, fmtTime } from './format.js';
import { Icon, type IconName } from './Icon.js';
import { Link } from './nav.js';

export interface Note { id: string; kind: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }

/** The first matching start of a kind decides its picture and colour. */
const LOOK: [string, IconName, string][] = [
  ['consult.refund', 'wallet', 'green'],
  ['consult.request', 'stetho', 'amber'],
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
  if (key === dayKey(new Date(now))) return say('Today');
  if (key === dayKey(new Date(now - 86_400_000))) return say('Yesterday');
  return fmtPart(`${key}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Notifications by day. `onSeen` marks them read; what was new stays marked while the page is open. */
export function NoteDays({ items, onSeen }: { items: Note[]; onSeen: () => void }) {
  useLang();
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const unread = items.filter((n) => !n.readAt).map((n) => n.id);
    if (!unread.length) return;
    setFresh((s) => new Set([...s, ...unread]));
    onSeen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const days = useMemo(() => {
    const by = new Map<string, Note[]>();
    for (const n of items) {
      const k = dayKey(new Date(n.createdAt));
      by.set(k, [...(by.get(k) ?? []), n]);
    }
    return [...by];
  }, [items]);

  return days.map(([day, notes]) => (
    <section key={day}>
      <h2 className="notes-day">{dayTitle(day)}</h2>
      <ul className="group notes">
        {notes.map((n) => {
          const [, icon, hue] = look(n.kind);
          const inner = (
            <>
              <span className="row-ic" data-hue={hue}><Icon name={icon} size={19} /></span>
              <span className="grow">
                <strong>{say(n.title)}</strong>
                {n.body ? <span className="note-body">{say(n.body)}</span> : null}
              </span>
              <span className="note-when">
                {fmtTime(n.createdAt)}
                {fresh.has(n.id) || !n.readAt ? <i><span className="sr-only">{say('New')}</span></i> : null}
              </span>
            </>
          );
          return <li key={n.id}>{n.link?.startsWith('/') ? <Link href={n.link}>{inner}</Link> : <div>{inner}</div>}</li>;
        })}
      </ul>
    </section>
  ));
}
