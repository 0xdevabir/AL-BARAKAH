'use client';

import { confirmAction, EmptyState, fmtWhen, haptic, invalidate, LargeTitle, Segmented, SearchField, Sheet, SkeletonList, toast, Icon, plural, useFlip } from '@albarakah/ui';
import { useDeferredValue, useEffect, useState } from 'react';
import { api, useGet } from '@/lib/api';
import { message } from '@/lib/app';

type Role = 'CUSTOMER' | 'DOCTOR' | 'RIDER' | 'PARTNER' | 'ADMIN';
type Mode = 'people' | 'group' | 'emails';
interface Person { id: string; name: string; email: string; phone: string; role: Role }
interface Status { provider: string; from: { email: string; name: string } | null; live: boolean }
interface Sent {
  id: string; subject: string; audience: string; status: 'QUEUED' | 'SENDING' | 'SENT' | 'PARTIAL' | 'FAILED';
  total: number; sent: number; failed: number; createdAt: string; finishedAt: string | null; sender: { name: string } | null;
}
interface Detail extends Sent {
  body: string;
  recipients: { id: string; email: string; name: string; status: 'PENDING' | 'SENT' | 'FAILED'; error: string | null; sentAt: string | null }[];
}

const GROUPS: { role: Role; label: string }[] = [
  { role: 'CUSTOMER', label: 'All customers' },
  { role: 'DOCTOR', label: 'All doctors' },
  { role: 'RIDER', label: 'All riders' },
  { role: 'PARTNER', label: 'All partner staff' },
  { role: 'ADMIN', label: 'All admins' },
];
const ROLE_NAME: Record<Role, string> = { CUSTOMER: 'Customer', DOCTOR: 'Doctor', RIDER: 'Rider', PARTNER: 'Partner', ADMIN: 'Admin' };
const STATUS: Record<Sent['status'], { label: string; tone: string }> = {
  QUEUED: { label: 'Queued', tone: 'warn' },
  SENDING: { label: 'Sending', tone: 'live' },
  SENT: { label: 'Sent', tone: 'ok' },
  PARTIAL: { label: 'Partly sent', tone: 'warn' },
  FAILED: { label: 'Failed', tone: 'bad' },
};

/** "a@b.com, c@d.com\ne@f.com" → the addresses, lower-cased and de-duplicated. */
const parseEmails = (raw: string) => [...new Set(raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export default function MailPage() {
  const [composing, setComposing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = useFlip<HTMLDivElement>();
  const { data: status } = useGet<Status>('/admin/mail/status', { staleMs: 300_000 });
  const { data: history, pending } = useGet<{ items: Sent[]; next: string | null }>('/admin/mail', { pollMs: 8_000 });

  return (
    <>
      <LargeTitle sub="Email customers, doctors, riders and partners from BarakaBari" action={<button className="btn primary small" onClick={() => setComposing(true)}>New email</button>}>
        Mail
      </LargeTitle>

      {status && !status.live ? (
        <p className="notice warn">Email isn’t connected yet, so nothing you send here reaches anyone. Ask whoever runs the server to connect an email provider.</p>
      ) : status?.from ? (
        <p className="muted small" style={{ margin: '0 0 12px' }}>Sent through {status.provider === 'brevo' ? 'Brevo' : status.provider.toUpperCase()} from <span className="mono">{status.from.name} &lt;{status.from.email}&gt;</span></p>
      ) : null}

      {pending && !history ? <SkeletonList rows={6} /> : null}
      {history && !history.items.length ? (
        <EmptyState icon="mail" title="No emails sent yet" action={<button className="btn primary" onClick={() => setComposing(true)}>Write the first one</button>}>
          Write once and send it to one person, a group, or any address.
        </EmptyState>
      ) : null}
      {history?.items.length ? (
        <div ref={list} className="group flip pairs">
          {history.items.map((m) => (
            <button key={m.id} data-k={m.id} className="chev" onClick={() => setOpen(m.id)}>
              <span className="cell-main">
                <strong>{m.subject}</strong>
                <span className="cell-sub">
                  {m.audience}, {m.status === 'SENDING' || m.status === 'QUEUED' ? `${m.sent} of ${m.total} sent` : `${m.sent} sent${m.failed ? `, ${m.failed} failed` : ''}`}
                  {', '}{fmtWhen(m.createdAt)}{m.sender ? `, ${m.sender.name}` : ''}
                </span>
              </span>
              <span key={m.status} className={`chip swap ${STATUS[m.status].tone}`}>{STATUS[m.status].label}</span>
            </button>
          ))}
        </div>
      ) : null}

      <Sheet open={composing} onClose={() => setComposing(false)} title="New email" dismissible={false}>
        {composing ? <Compose onDone={(id) => { setComposing(false); setOpen(id); }} onCancel={() => setComposing(false)} /> : null}
      </Sheet>
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Email">
        {open ? <MessageDetail id={open} row={history?.items.find((m) => m.id === open)} /> : null}
      </Sheet>
    </>
  );
}

function Compose({ onDone, onCancel }: { onDone: (id: string) => void; onCancel: () => void }) {
  const [mode, setMode] = useState<Mode>('people');
  const [picked, setPicked] = useState<Person[]>([]);
  const [group, setGroup] = useState<Role>('CUSTOMER');
  const [emails, setEmails] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: counts } = useGet<Record<Role, number>>('/admin/mail/audience', { staleMs: 60_000 });

  const typed = parseEmails(emails);
  const badEmail = typed.find((e) => !looksLikeEmail(e));
  const count = mode === 'people' ? picked.length : mode === 'group' ? (counts?.[group] ?? 0) : typed.length;
  const canSend = !busy && subject.trim() !== '' && body.trim() !== '' && count > 0 && !(mode === 'emails' && badEmail);

  async function send() {
    const who = mode === 'group' ? `${GROUPS.find((g) => g.role === group)!.label.toLowerCase()} (${count})` : plural(count, 'recipient');
    if (!(await confirmAction({ title: 'Send this email?', message: `“${subject.trim()}” goes to ${who}. Each person gets their own copy.`, confirm: 'Send' }))) return;
    setBusy(true);
    setError(null);
    try {
      const to =
        mode === 'people' ? { kind: 'users', ids: picked.map((p) => p.id) }
        : mode === 'group' ? { kind: 'role', role: group }
        : { kind: 'emails', emails: typed };
      const r = await api.post<{ id: string; total: number }>('/admin/mail', { subject, body, to });
      haptic('success');
      toast(`Sending to ${r.total} ${r.total === 1 ? 'person' : 'people'}`);
      invalidate('/admin/mail');
      onDone(r.id);
    } catch (err) {
      haptic('warning');
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (canSend) void send(); }}>
      <Segmented
        label="Send to"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'people', label: 'People' },
          { value: 'group', label: 'Group' },
          { value: 'emails', label: 'Addresses' },
        ]}
      />

      {mode === 'people' ? <PeoplePicker picked={picked} onChange={setPicked} /> : null}

      {mode === 'group' ? (
        <div className="group">
          {GROUPS.map((g) => (
            <label key={g.role} className="press row between" style={{ cursor: 'pointer' }}>
              <span className="row" style={{ gap: 10 }}>
                <input type="radio" name="group" checked={group === g.role} onChange={() => setGroup(g.role)} />
                <span>{g.label}</span>
              </span>
              <span className="muted small">{counts ? `${counts[g.role]} with email` : '…'}</span>
            </label>
          ))}
        </div>
      ) : null}

      {mode === 'emails' ? (
        <label className="field">
          Email addresses
          <textarea className="input" rows={3} placeholder="name@example.com, another@example.com" value={emails} onChange={(e) => setEmails(e.target.value)} />
          <span className={`muted small${badEmail ? ' error' : ''}`}>
            {badEmail ? `“${badEmail}” is not an email address.` : 'Separate with commas or new lines. Each address gets its own copy.'}
          </span>
        </label>
      ) : null}

      <label className="field">
        Subject
        <input className="input" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Your order is on its way" />
      </label>
      <label className="field">
        Message
        <textarea className="input" rows={10} maxLength={20_000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'Hi {{name}},\n\n…\n\nBarakaBari'} />
        <span className="muted small">Plain text. Blank lines start a new paragraph, links become clickable, and {'{{name}}'} becomes each person’s name.</span>
      </label>

      {error ? <p className="error" role="alert">{error}</p> : null}

      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn grow" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="btn primary grow" disabled={!canSend}>
          {busy ? 'Sending…' : count ? `Send to ${count}` : 'Send'}
        </button>
      </div>
    </form>
  );
}

function PeoplePicker({ picked, onChange }: { picked: Person[]; onChange: (p: Person[]) => void }) {
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q.trim());
  const { data: found, pending } = useGet<Person[]>(`/admin/mail/people${dq ? `?q=${encodeURIComponent(dq)}` : ''}`, { staleMs: 30_000 });
  const ids = new Set(picked.map((p) => p.id));

  return (
    <div className="stack" style={{ gap: 8 }}>
      {picked.length ? (
        <div className="row wrap" style={{ gap: 6 }}>
          {picked.map((p) => (
            <button key={p.id} type="button" className="chip ok" onClick={() => onChange(picked.filter((x) => x.id !== p.id))} aria-label={`Remove ${p.name || p.email}`}>
              {p.name || p.email} <Icon name="close" size={12} />
            </button>
          ))}
        </div>
      ) : null}
      <SearchField value={q} onChange={setQ} placeholder="Find by name, phone or email" />
      {pending && !found ? <SkeletonList rows={3} /> : null}
      {found && !found.length ? <p className="muted small">Nobody with an email address matches. Only people who added an email can be picked.</p> : null}
      {found?.length ? (
        <div className="group" style={{ maxHeight: 260, overflowY: 'auto' }}>
          {found.map((p) => (
            <label key={p.id} className="press row between" style={{ cursor: 'pointer' }}>
              <span className="row" style={{ gap: 10, minWidth: 0 }}>
                <input type="checkbox" checked={ids.has(p.id)} onChange={(e) => onChange(e.target.checked ? [...picked, p] : picked.filter((x) => x.id !== p.id))} />
                <span className="cell-main">
                  <strong>{p.name || 'No name'}</strong>
                  <span className="cell-sub">{p.email}, {p.phone}</span>
                </span>
              </span>
              <span className="chip off">{ROLE_NAME[p.role]}</span>
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function MailHead({ m }: { m: Sent }) {
  return (
    <>
      <div>
        <strong style={{ fontSize: '1.15rem' }}>{m.subject}</strong>
        <p className="muted small" style={{ margin: '4px 0 0' }}>
          {m.audience}, {fmtWhen(m.createdAt)}{m.sender ? `, by ${m.sender.name}` : ''}
        </p>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        <span key={m.status} className={`chip swap ${STATUS[m.status].tone}`}>{STATUS[m.status].label}</span>
        <span className="chip ok">{m.sent} sent</span>
        {m.failed ? <span className="chip bad">{m.failed} failed</span> : null}
        {m.status === 'QUEUED' || m.status === 'SENDING' ? <span className="chip off">{m.total - m.sent - m.failed} waiting</span> : null}
      </div>
    </>
  );
}

function MessageDetail({ id, row }: { id: string; row?: Sent }) {
  const working = (s?: string) => s === 'QUEUED' || s === 'SENDING';
  const [poll, setPoll] = useState(true);
  const { data: m, error } = useGet<Detail>(`/admin/mail/${id}`, poll ? { pollMs: 4_000 } : undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (m) setPoll(working(m.status));
  }, [m]);

  if (!m) return <div className="stack">{row ? <MailHead m={row} /> : null}{error ? <p className="error">{error.message}</p> : <SkeletonList rows={4} />}</div>;

  async function retry() {
    setBusy(true);
    try {
      const r = await api.post<{ requeued: number }>(`/admin/mail/${id}/retry`, {});
      toast(`Trying ${r.requeued} again`);
      setPoll(true);
      invalidate(`/admin/mail/${id}`);
      invalidate('/admin/mail');
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <MailHead m={m} />
      {m.failed && !working(m.status) ? (
        <button className="btn small" disabled={busy} onClick={() => void retry()}>{busy ? 'Please wait…' : `Retry ${m.failed} failed`}</button>
      ) : null}
      <pre className="group" style={{ whiteSpace: 'pre-wrap', font: 'inherit', padding: 14, margin: 0 }}>{m.body}</pre>
      <p className="group-label" style={{ margin: '8px 0 0' }}>Recipients{m.total > m.recipients.length ? ` (first ${m.recipients.length} of ${m.total})` : ''}</p>
      <div className="group cv">
        {m.recipients.map((r) => (
          <div key={r.id}>
            <span className="cell-main">
              <strong>{r.name || r.email}</strong>
              <span className="cell-sub">{r.name ? r.email : ''}{r.error ? `${r.name ? ', ' : ''}${r.error}` : ''}</span>
            </span>
            <span className={`chip ${r.status === 'SENT' ? 'ok' : r.status === 'FAILED' ? 'bad' : 'off'}`}>
              {r.status === 'SENT' ? 'Sent' : r.status === 'FAILED' ? 'Failed' : 'Waiting'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
