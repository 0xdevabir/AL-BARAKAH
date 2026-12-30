'use client';

import { CallPanel, ChatPanel, say, Skeleton, useCall, useLang, useQuery } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import { BrandLockup } from '@/components/BrandLockup';
import { Glyph } from '@/components/Glyph';
import { api } from '@/lib/api';

interface Peek { code: string; open: boolean; peer: { name: string; specialty: string | null; photoUrl: string | null } }

/**
 * What the QR code in a centre's chat opens on the patient's own phone: the same conversation, their camera, and the
 * doctor's call. No sign-in. The key sits after the # so it never reaches a server log.
 */
export default function PhoneChat() {
  useLang();
  const [link, setLink] = useState<{ id: string; t: string } | null | 'bad'>(null);
  useEffect(() => {
    const read = () => {
      const h = location.hash.slice(1);
      const dot = h.indexOf('.');
      setLink(dot > 0 && h.length > dot + 1 ? { id: h.slice(0, dot), t: h.slice(dot + 1) } : 'bad');
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  if (link === 'bad') return <Closed text={say('This link is incomplete. Scan the code on the screen again.')} />;
  return link ? <Conversation key={link.id} id={link.id} t={link.t} /> : <div className="page stack"><Skeleton h={320} r={20} /></div>;
}

function Closed({ text }: { text: string }) {
  useLang();
  return (
    <div className="page stack" style={{ paddingTop: 48 }}>
      <BrandLockup size={30} />
      <div className="empty"><span className="empty-icon" aria-hidden="true"><Glyph name="chat" size={26} /></span><strong className="empty-title">{say('This chat can’t be opened')}</strong><p>{text}</p></div>
    </div>
  );
}

function Conversation({ id, t }: { id: string; t: string }) {
  useLang();
  // Same key as the chat below, so the page and the panel share one request.
  const key = `/guest/chat/${id}?t=${encodeURIComponent(t)}`;
  const { data, error } = useQuery<Peek>(key, () => api.get<Peek>(key), { staleMs: 5_000 });
  const call = useCall(api, data?.open ? id : null, t);
  if (error && !data) return <Closed text={say(error.message)} />;
  return (
    <div className="phone-chat">
      <header className="phone-chat-head"><BrandLockup size={24} />{data ? <span className="muted small mono">{data.code}</span> : null}</header>
      {data ? <CallPanel call={call} consultationId={id} peerName={data.peer.name} peerPhoto={data.peer.photoUrl} canCall={false} size="bar" immersive idleText={say('If the doctor calls, answer it here')} /> : <Skeleton h={64} r={18} />}
      <div className="phone-chat-body"><ChatPanel api={api} consultationId={id} guest={t} /></div>
    </div>
  );
}
