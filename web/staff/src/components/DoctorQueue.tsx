'use client';

import { DURATION_LABEL, SEVERITY_LABEL } from '@albarakah/domain';
import { ApiError, fmtRelative, fmtTime, fmtWhen, haptic, initials, invalidate, promptText, Switch, toast } from '@albarakah/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, useGet } from '@/lib/api';
import { CHANNEL, type DoctorMe, type LiveEvent, type LiveRequest, type QueueItem } from '@/lib/doctor';
import { useLive } from '@/lib/live';
import { Icon } from './Icon';

/**
 * Paid consultations waiting for the doctor's yes or no. Instant calls come first and carry a
 * countdown, because the patient was promised a doctor within a few minutes.
 * Admins see the same list read-only.
 */
export function QueueList({ items, responseMinutes = 10, readOnly }: { items: QueueItem[]; responseMinutes?: number; readOnly?: boolean }) {
  const [busy, setBusy] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  async function respond(q: QueueItem, accept: boolean) {
    let reason: string | undefined;
    if (!accept) {
      const r = await promptText({
        title: 'Decline this patient?',
        message: q.kind === 'INSTANT' ? 'The call goes to the next doctor on duty.' : 'The patient is told you are unavailable and the team arranges their refund.',
        confirm: 'Decline',
        placeholder: 'Reason (optional)',
        destructive: true,
      });
      if (r === null) return;
      reason = r.trim() || undefined;
    }
    setBusy(q.id);
    try {
      const res = await api.post<{ ok: true; reassigned?: boolean }>(`/doctor/bookings/${q.id}/respond`, { accept, ...(reason ? { reason } : {}) });
      haptic(accept ? 'success' : 'warning');
      toast(accept ? 'Accepted — the patient has been told' : res.reassigned ? 'Passed to another doctor' : 'Declined');
      invalidate('/doctor');
    } catch (err) {
      toast((err as Error).message, 'bad');
      invalidate('/doctor/queue');
    } finally {
      setBusy('');
    }
  }

  if (!items.length) return null;
  return (
    <ul className="queue stagger">
      {items.map((q) => {
        const waited = now - new Date(q.waitingSince).getTime();
        const left = Math.ceil((responseMinutes * 60_000 - waited) / 60_000);
        return (
          <li key={q.id} className={`queue-card${q.kind === 'INSTANT' ? ' instant' : ''}${q.overdue || (q.kind === 'INSTANT' && left <= 0) ? ' overdue' : ''}`}>
            <span className="pt-avatar" aria-hidden="true">{initials(q.customer.name || 'P')}</span>
            <span className="cell-main">
              <strong>{q.customer.name || 'Patient'}</strong>
              <span className="cell-sub">
                {q.kind === 'INSTANT' ? `${CHANNEL[q.channel]} · now` : `${fmtWhen(q.startsAt)} – ${fmtTime(q.endsAt)} · ${CHANNEL[q.channel]}`}
              </span>
              {q.reason ? <span className="cell-sub">“{q.reason}”</span> : null}
              <span className="queue-tags">
                {q.kind === 'INSTANT' ? (
                  <span className={`chip ${left > 0 ? 'live' : 'bad'}`}>{left > 0 ? `⚡ Answer within ${left} min` : '⚡ Overdue'}</span>
                ) : (
                  <span className="chip">Paid {fmtRelative(q.waitingSince, now)}</span>
                )}
              </span>
            </span>
            {readOnly ? null : (
              <span className="queue-actions">
                <button type="button" className="btn small" disabled={busy === q.id} onClick={() => void respond(q, false)}>Decline</button>
                <button type="button" className="btn small primary" disabled={busy === q.id} onClick={() => void respond(q, true)}>
                  {busy === q.id ? '…' : 'Accept'}
                </button>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Going live puts the doctor on the "see a doctor now" board: every waiting patient their specialty suits rings
 * here, and whoever taps first takes the call on their own Meet room. The flag lapses if the portal is closed.
 */
export function DutyCard({ me }: { me: DoctorMe }) {
  const [on, setOn] = useState(me.onDuty);
  const [busy, setBusy] = useState(false);
  const [needsMeet, setNeedsMeet] = useState(false);
  useEffect(() => setOn(me.onDuty), [me.onDuty]);

  async function toggle(next: boolean) {
    setBusy(true);
    setOn(next);
    try {
      await api.put('/doctor/duty', { onDuty: next });
      haptic('success');
      // Ask once, from a tap, so new patients can ring while the doctor works in another tab.
      if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission().catch(() => undefined);
      invalidate('/doctor');
    } catch (err) {
      setOn(!next);
      if (err instanceof ApiError && err.code === 'MEET_REQUIRED') setNeedsMeet(true);
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`duty-card${on ? ' on' : ''}`}>
      <span className="cell-icon"><Icon name="bolt" size={20} /></span>
      <span className="grow">
        <strong>{on ? 'Live — patients can reach you now' : 'Offline for instant patients'}</strong>
        <span className="muted small" style={{ display: 'block' }}>
          {on
            ? 'Keep this tab open. Waiting patients ring below; tap Pick up and your Meet room opens.'
            : me.meetLink ? 'Go live to see patients who want a doctor now. Each session is added to your earnings.' : 'Add your always-open Google Meet link in Profile to go live.'}
        </span>
        {needsMeet || (!on && !me.meetLink) ? <Link href="/doctor/profile" className="small" style={{ display: 'block', marginTop: 4 }}>Add Meet link in Profile ›</Link> : null}
      </span>
      <Switch label="Live" checked={on} disabled={busy} onChange={(v) => void toggle(v)} />
    </div>
  );
}

/** Keeps a live doctor's flag alive while any doctor screen is open (the server forgets it after 30 minutes). */
export function useDutyHeartbeat(me: DoctorMe | undefined) {
  const active = !!me?.onDuty;
  useEffect(() => {
    if (!active) return;
    const beat = () => void api.put('/doctor/duty', { onDuty: true }).catch(() => undefined);
    const t = setInterval(beat, 10 * 60_000);
    // A laptop waking from sleep may have missed beats; refresh straight away.
    const wake = () => document.visibilityState === 'visible' && beat();
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [active]);
}

/** A short two-tone ring, made on the fly so there is no audio file to load. Browsers allow it after any tap. */
function ring() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 660].forEach((hz, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.22);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.22 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.22 + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.22);
      o.stop(ctx.currentTime + i * 0.22 + 0.21);
    });
    setTimeout(() => void ctx.close(), 800);
  } catch {
    /* audio blocked */
  }
}

/**
 * The live board: patients who want a doctor now. New ones arrive over the event stream (with a ring and, when the
 * tab is hidden, a desktop notification); the list is also polled as a safety net for dropped connections.
 */
export function LiveBoard({ me }: { me: DoctorMe }) {
  const live = me.onDuty;
  const { data } = useGet<{ live: boolean; requests: LiveRequest[] }>('/doctor/requests', { pollMs: live ? 20_000 : 60_000 });
  const [busy, setBusy] = useState('');
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const connected = useLive<LiveEvent>(live ? '/doctor/live/ticket' : null, (ev) => {
    if (ev.type === 'request.gone') {
      setGone((s) => new Set(s).add(ev.id));
    } else if (ev.type === 'request.new') {
      ring();
      haptic('warning');
      if (document.visibilityState !== 'visible' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const n = new Notification('A patient is waiting', { body: 'Open the portal to pick them up.', tag: `req-${ev.id}` });
          n.onclick = () => {
            window.focus();
            n.close();
          };
        } catch {
          /* notifications unsupported here */
        }
      }
    }
    invalidate('/doctor/requests');
  });

  const rows = (data?.requests ?? []).filter((r) => !gone.has(r.id));
  // Patients their specialty suits first, then anyone widened to all doctors after waiting too long.
  rows.sort((a, b) => Number(b.suits) - Number(a.suits) || a.waitingSince.localeCompare(b.waitingSince));

  async function pickUp(r: LiveRequest) {
    // Open the tab inside the tap, or the browser treats the later redirect as a pop-up and blocks it.
    const tab = window.open('', '_blank');
    setBusy(r.id);
    try {
      const res = await api.post<{ joinUrl: string | null }>(`/doctor/requests/${r.id}/claim`);
      haptic('success');
      toast(`You have ${r.patient} — your Meet room is opening`);
      if (res.joinUrl && tab) tab.location.href = res.joinUrl;
      else tab?.close();
      setGone((s) => new Set(s).add(r.id));
      invalidate('/doctor');
    } catch (err) {
      tab?.close();
      toast((err as Error).message, 'bad');
      invalidate('/doctor/requests');
    } finally {
      setBusy('');
    }
  }

  if (!live && !rows.length) return null;
  return (
    <>
      <p className="group-label row between">
        <span>Patients waiting now{rows.length ? ` · ${rows.length}` : ''}</span>
        {live ? <span className={`chip${connected ? ' live' : ' warn'}`}>{connected ? '● Live' : 'Reconnecting…'}</span> : null}
      </p>
      {!rows.length ? <p className="muted small" style={{ margin: '0 0 12px' }}>Nobody is waiting. New patients ring here the moment they ask.</p> : null}
      <ul className="queue stagger">
        {rows.map((r) => {
          const waited = Math.max(0, Math.floor((now - new Date(r.waitingSince).getTime()) / 60_000));
          const t = r.triage;
          return (
            <li key={r.id} className={`queue-card instant${r.overdue ? ' overdue' : ''}`}>
              <span className="pt-avatar" aria-hidden="true">{initials(r.patient)}</span>
              <span className="cell-main">
                <strong>{r.patient}{t ? <span className="muted small"> · {t.age} y, {t.sex.toLowerCase()}</span> : null}</strong>
                <span className="cell-sub">{r.areaLabel}{t?.symptoms.length ? ` — ${t.symptoms.join(', ')}` : ''}</span>
                {t ? <span className="cell-sub">{DURATION_LABEL[t.duration]} · {SEVERITY_LABEL[t.severity]}</span> : null}
                {r.reason ? <span className="cell-sub">“{r.reason}”</span> : null}
                <span className="queue-tags">
                  <span className={`chip ${r.overdue ? 'bad' : 'live'}`}>⚡ Waiting {waited} min</span>
                  {r.organization ? <span className="chip">🏫 {r.organization.name}</span> : null}
                  {t?.redFlags.length ? <span className="chip bad">⚠ {t.redFlags.join(', ')}</span> : null}
                  {!r.suits ? <span className="chip warn">Outside your specialty — no one else free</span> : null}
                </span>
              </span>
              <span className="queue-actions">
                <button type="button" className="btn small primary" disabled={!!busy} onClick={() => void pickUp(r)}>
                  {busy === r.id ? '…' : 'Pick up'}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
