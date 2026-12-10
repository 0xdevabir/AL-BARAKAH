'use client';

import { CallCard, chooseAction, confirmAction, haptic, invalidate, type Meeting, Sheet, toast } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import { api, useGet } from '@/lib/api';
import { message } from '@/lib/app';
import type { Booking } from '@/lib/doctor';

/** "2026-12-09T16:30" in Dhaka time, for a datetime-local input. */
function localValue(d: Date) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? '00';
  return `${v('year')}-${v('month')}-${v('day')}T${v('hour')}:${v('minute')}`;
}
/** The datetime-local value read as Dhaka time (UTC+6, no daylight saving). */
const fromLocal = (v: string) => new Date(`${v}:00+06:00`);

const MEET_RE = /meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\b/i;
/** The Meet room link found in pasted text, or null. */
export const meetFrom = (v: string) => {
  const m = v.match(MEET_RE);
  return m ? `https://meet.google.com/${m[1]!.toLowerCase()}` : null;
};

/**
 * Creates a brand-new Google Meet in the doctor's own Google account (meet.google.com/new opens a fresh room every
 * time) and binds its link here. When the doctor comes back to this tab, a Meet link they copied is picked up.
 */
export function NewMeet({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    if (!waiting) return;
    const grab = () => {
      void navigator.clipboard?.readText?.().then((t) => {
        const link = meetFrom(t);
        if (link) {
          onChange(link);
          setWaiting(false);
          toast('Meet link added');
        }
      }).catch(() => {});
    };
    window.addEventListener('focus', grab);
    return () => window.removeEventListener('focus', grab);
  }, [waiting, onChange]);

  const ok = !!meetFrom(value);
  return (
    <div className="meet-bind">
      <button type="button" className="btn small primary" onClick={() => { setWaiting(true); window.open('https://meet.google.com/new', '_blank', 'noopener'); }}>
        <span className="gmeet-dot" aria-hidden="true" /> {value ? 'Create another Meet' : 'Create a new Google Meet'}
      </button>
      <input
        className="input"
        inputMode="url"
        placeholder="Paste the link: meet.google.com/abc-defg-hij"
        value={value}
        aria-invalid={!!value && !ok}
        onChange={(e) => onChange(e.target.value)}
        onPaste={(e) => {
          const link = meetFrom(e.clipboardData.getData('text'));
          if (link) { e.preventDefault(); onChange(link); setWaiting(false); }
        }}
      />
      <small className="muted">
        {ok ? 'This room belongs to this call only.' : waiting ? 'In the new tab copy the meeting link (⧉ or the address bar), then come back here.' : 'Opens Google Meet signed in as you; each click makes a new room.'}
      </small>
    </div>
  );
}

/** Bind a newly created Google Meet to a call that is already booked. The patient is told the new link. */
export function BindMeetSheet({ meeting, onClose, onDone }: { meeting: Meeting | null; onClose: () => void; onDone: () => void }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setLink(''), [meeting]);

  async function save() {
    const joinUrl = meetFrom(link);
    if (!meeting || !joinUrl) return toast('Paste a Google Meet link', 'bad');
    setBusy(true);
    try {
      await api.put(`/doctor/meetings/${meeting.id}/link`, { joinUrl });
      haptic('success');
      toast('New Meet linked — the patient has been told');
      onDone();
      onClose();
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={!!meeting} onClose={onClose} title="New Google Meet for this call">
      <div className="stack" style={{ gap: 16 }}>
        <NewMeet value={link} onChange={setLink} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn primary" disabled={busy || !meetFrom(link)} onClick={() => void save()}>{busy ? 'Saving…' : 'Use this Meet'}</button>
        </div>
      </div>
    </Sheet>
  );
}

/** Schedule or move a call. Both sides are notified now, reminded 10 minutes before, and alerted when it starts. */
export function ScheduleSheet({ open, onClose, booking, meeting }: { open: boolean; onClose: () => void; booking: Pick<Booking, 'id' | 'status'>; meeting?: Meeting }) {
  const followUp = booking.status !== 'CONFIRMED';
  const [when, setWhen] = useState('');
  const [mins, setMins] = useState(20);
  const [agenda, setAgenda] = useState('');
  const [room, setRoom] = useState<'NEW_MEET' | 'MINE'>('NEW_MEET');
  const [meet, setMeet] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const start = meeting ? new Date(meeting.startsAt) : new Date(Math.ceil((Date.now() + (followUp ? 7 * 86_400_000 : 10 * 60_000)) / 900_000) * 900_000);
    setWhen(localValue(start));
    setMins(meeting ? Math.round((new Date(meeting.endsAt).getTime() - new Date(meeting.startsAt).getTime()) / 60_000) : 20);
    setAgenda('');
    setMeet('');
  }, [open, meeting, followUp]);

  async function save(now = false) {
    const startsAt = now ? new Date() : fromLocal(when);
    if (Number.isNaN(startsAt.getTime())) return toast('Pick a date and time', 'bad');
    const joinUrl = !meeting && room === 'NEW_MEET' ? meetFrom(meet) : null;
    if (!meeting && room === 'NEW_MEET' && !joinUrl) return toast('Create a new Google Meet and paste its link, or use your own room', 'bad');
    setBusy(true);
    try {
      if (meeting) {
        await api.patch(`/doctor/meetings/${meeting.id}`, { startsAt: startsAt.toISOString(), durationMinutes: mins });
        toast('Call moved — the patient has been told');
      } else {
        const m = await api.post<Meeting>(`/doctor/bookings/${booking.id}/meetings`, { startsAt: startsAt.toISOString(), durationMinutes: mins, agenda: agenda.trim(), ...(joinUrl ? { joinUrl } : {}) });
        if (now) {
          await api.post(`/doctor/meetings/${m.id}/start`);
          window.open(m.joinUrl, '_blank', 'noopener');
        }
        toast(now ? 'Call started — the patient is being alerted' : 'Call booked — the patient has been told');
      }
      haptic('success');
      invalidate(`/doctor/bookings/${booking.id}/meetings`);
      invalidate('/doctor');
      invalidate('/me/meetings');
      onClose();
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={meeting ? 'Move the call' : followUp ? 'Book a follow-up call' : 'Schedule the video call'}>
      <div className="stack" style={{ gap: 16 }}>
        <div className="schedule-grid">
          <label className="field span">
            <span>Date and time <span className="muted small">(Dhaka)</span></span>
            <input className="input" type="datetime-local" value={when} min={localValue(new Date())} onChange={(e) => setWhen(e.target.value)} />
          </label>
          <div className="field span">
            <span>Length</span>
            <div className="duration-row">
              {[10, 15, 20, 30, 45].map((m) => (
                <button key={m} type="button" className={`chip${mins === m ? ' live' : ' off'}`} aria-pressed={mins === m} onClick={() => setMins(m)}>{m} min</button>
              ))}
            </div>
          </div>
          {meeting ? null : (
            <>
              <div className="field span">
                <span>Meeting room</span>
                <div className="provider-pick">
                  <button type="button" aria-pressed={room === 'NEW_MEET'} onClick={() => setRoom('NEW_MEET')}>
                    <strong>New Google Meet</strong>
                    <small>A fresh, unique room for this call</small>
                  </button>
                  <button type="button" aria-pressed={room === 'MINE'} onClick={() => setRoom('MINE')}>
                    <strong>My room</strong>
                    <small>Your saved Meet link, or a private video room</small>
                  </button>
                </div>
                {room === 'NEW_MEET' ? <NewMeet value={meet} onChange={setMeet} /> : null}
              </div>
              <label className="field span">
                <span>Note for the patient <span className="muted small">(optional)</span></span>
                <textarea className="input" rows={2} maxLength={500} value={agenda} placeholder="e.g. Bring your blood test report" onChange={(e) => setAgenda(e.target.value)} />
              </label>
            </>
          )}
        </div>
        <p className="muted small" style={{ margin: 0 }}>You and the patient get it in the app{meeting ? '' : ' and the patient by SMS'}, a reminder 10 minutes before, and a “join now” alert when it starts.</p>
        <div className="row wrap" style={{ gap: 8, justifyContent: 'flex-end' }}>
          {meeting ? null : <button type="button" className="btn care" disabled={busy} onClick={() => void save(true)}>Start a call now</button>}
          <button type="button" className="btn primary" disabled={busy || !when} onClick={() => void save()}>{busy ? 'Saving…' : meeting ? 'Move call' : 'Book call'}</button>
        </div>
      </div>
    </Sheet>
  );
}

/** The calls on one booking, with start, move and cancel. */
export function BookingCalls({ b }: { b: Pick<Booking, 'id' | 'status'> }) {
  const key = `/doctor/bookings/${b.id}/meetings`;
  const { data: calls } = useGet<Meeting[]>(key, { staleMs: 20_000, pollMs: 60_000 });
  const [sheet, setSheet] = useState<{ meeting?: Meeting } | null>(null);
  const [bind, setBind] = useState<Meeting | null>(null);
  const open = (calls ?? []).filter((m) => m.status === 'SCHEDULED' || m.status === 'LIVE');
  const now = Date.now();

  async function act(m: Meeting, what: 'start' | 'cancel' | 'end') {
    if (what === 'cancel' && !(await confirmAction({ title: 'Cancel this call?', message: 'The patient is told straight away.', confirm: 'Cancel call', destructive: true }))) return;
    try {
      if (what === 'cancel') await api.del(`/doctor/meetings/${m.id}`);
      else await api.post(`/doctor/meetings/${m.id}/${what}`);
      if (what === 'start') window.open(m.joinUrl, '_blank', 'noopener');
      invalidate(key);
      invalidate('/me/meetings');
      toast(what === 'start' ? 'The patient is being alerted to join' : what === 'end' ? 'Call ended' : 'Call cancelled');
    } catch (err) {
      toast(message(err), 'bad');
    }
  }

  if (b.status === 'NO_SHOW' && !open.length) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row between">
        <strong className="small">Video calls</strong>
        <button type="button" className="btn small" onClick={() => setSheet({})}>{b.status === 'CONFIRMED' ? 'Schedule call' : 'Book follow-up call'}</button>
      </div>
      {open.map((m) => {
        const live = m.status === 'LIVE' || new Date(m.startsAt).getTime() <= now;
        return (
          <CallCard
            key={m.id}
            m={m}
            now={now}
            actions={
              <span className="row" style={{ gap: 4 }}>
                {live
                  ? <a className="btn small care" href={m.joinUrl} target="_blank" rel="noreferrer">Join</a>
                  : <button type="button" className="btn small primary" onClick={() => void act(m, 'start')}>Start now</button>}
                <button type="button" className="btn small ghost" aria-label="More" onClick={async () => {
                  const pick = await chooseAction('Call', [
                    ...(live ? [{ label: 'End call', value: 'end' }] : [{ label: 'Move', value: 'move' }]),
                    { label: 'New Google Meet', value: 'meet' },
                    { label: 'Copy Meet link', value: 'copy' },
                    { label: 'Cancel call', value: 'cancel', destructive: true },
                  ]);
                  if (pick === 'move') setSheet({ meeting: m });
                  else if (pick === 'meet') setBind(m);
                  else if (pick === 'copy') void navigator.clipboard?.writeText(m.joinUrl).then(() => toast('Link copied'));
                  else if (pick === 'cancel' || pick === 'end') void act(m, pick);
                }}>•••</button>
              </span>
            }
          />
        );
      })}
      {!open.length ? <p className="muted small" style={{ margin: 0 }}>{b.status === 'CONFIRMED' ? 'No call booked yet. Schedule one and the patient is reminded to join.' : 'Need to see the patient again? Book a follow-up call.'}</p> : null}
      <ScheduleSheet open={!!sheet} onClose={() => setSheet(null)} booking={b} meeting={sheet?.meeting} />
      <BindMeetSheet meeting={bind} onClose={() => setBind(null)} onDone={() => { invalidate(key); invalidate('/me/meetings'); }} />
    </div>
  );
}
