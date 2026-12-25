'use client';

import { DURATION_LABEL, SEVERITY_LABEL } from '@albarakah/domain';
import { fmtRelative, fmtTime, fmtWhen, haptic, initials, invalidate, promptText, startRing, Switch, toast, useFlip, usePush } from '@albarakah/ui';
import { useEffect, useRef, useState } from 'react';
import { api, useGet } from '@/lib/api';
import { CHANNEL, type DoctorMe, type LiveEvent, type LiveRequest, type QueueItem } from '@/lib/doctor';
import { useLive } from '@/lib/live';
import { Icon } from './Icon';
import { useVisitDock } from './VisitDock';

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
      toast(accept ? 'Accepted. The patient has been told' : res.reassigned ? 'Passed to another doctor' : 'Declined');
      invalidate('/doctor');
    } catch (err) {
      toast((err as Error).message, 'bad');
      invalidate('/doctor/queue');
    } finally {
      setBusy('');
    }
  }

  const list = useFlip<HTMLUListElement>();

  if (!items.length) return null;
  return (
    <ul className="queue stagger" ref={list}>
      {items.map((q) => {
        const waited = now - new Date(q.waitingSince).getTime();
        const left = Math.ceil((responseMinutes * 60_000 - waited) / 60_000);
        return (
          <li key={q.id} data-k={q.id} className={`queue-card${q.kind === 'INSTANT' ? ' instant' : ''}${q.overdue || (q.kind === 'INSTANT' && left <= 0) ? ' overdue' : ''}`}>
            <span className="pt-avatar" aria-hidden="true">{initials(q.customer.name || 'P')}</span>
            <span className="cell-main">
              <strong>{q.customer.name || 'Patient'}</strong>
              <span className="cell-sub">
                {q.kind === 'INSTANT' ? `${CHANNEL[q.channel]}, now` : `${fmtWhen(q.startsAt)} – ${fmtTime(q.endsAt)}, ${CHANNEL[q.channel]}`}
              </span>
              {q.reason ? <span className="cell-sub">“{q.reason}”</span> : null}
              <span className="queue-tags">
                {q.kind === 'INSTANT' ? (
                  <span className={`chip ${left > 0 ? 'live' : 'bad'}`}><Icon name="bolt" size={14} />{left > 0 ? `Answer within ${left} min` : 'Overdue'}</span>
                ) : (
                  <span className="chip">Paid {fmtRelative(q.waitingSince, now)}</span>
                )}
              </span>
            </span>
            {readOnly ? null : (
              <span className="queue-actions">
                <button type="button" className="btn small" disabled={busy === q.id} onClick={() => void respond(q, false)}>Decline</button>
                <button type="button" className="btn small primary" disabled={busy === q.id} onClick={() => void respond(q, true)}>
                  {busy === q.id ? 'Accepting…' : 'Accept'}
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
 * here, and whoever taps first gets the patient. Notifications ring this device even with the portal closed.
 */
export function DutyCard({ me }: { me: DoctorMe }) {
  const [on, setOn] = useState(me.onDuty);
  const [busy, setBusy] = useState(false);
  const push = usePush(api, true, '/doctor/sw.js', '/doctor/');
  useEffect(() => setOn(me.onDuty), [me.onDuty]);

  async function notify() {
    if (await push.enable()) toast('This device will ring for new patients');
  }

  async function toggle(next: boolean) {
    setBusy(true);
    setOn(next);
    try {
      await api.put('/doctor/duty', { onDuty: next });
      haptic('success');
      invalidate('/doctor');
      // Ask from this tap, so a new patient can ring the device while the portal is in the background or closed.
      if (next && push.state === 'off') await push.enable();
    } catch (err) {
      setOn(!next);

      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`duty-card${on ? ' on' : ''}`}>
      <span className="cell-icon"><Icon name="bolt" size={20} /></span>
      <span className="grow">
        <strong>{on ? 'You are live' : 'You are offline'}</strong>
        <span className="muted small" style={{ display: 'block' }}>
          {on
            ? 'Waiting patients ring here. Tap Pick up and the call starts in this portal.'
            : 'Go live to see patients who want a doctor now. Each session is added to your earnings.'}
        </span>
      </span>
      <Switch label="Live" checked={on} disabled={busy} onChange={(v) => void toggle(v)} />
    {push.state === 'off' || push.state === 'blocked' ? (
      <div className="push-ask">
        <Icon name="bell" size={18} />
        <span className="grow">
          {push.state === 'off'
            ? 'Ring this device even when the portal is closed'
            : 'Notifications are blocked for this site. Allow them in your browser settings to hear about new patients.'}
        </span>
        {push.state === 'off' ? <button type="button" className="btn small" disabled={push.busy} onClick={() => void notify()}>{push.busy ? 'Asking…' : 'Turn on'}</button> : null}
      </div>
    ) : null}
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

/**
 * The live board: patients who want a doctor now. New ones arrive over the event stream and ring until someone picks
 * them up (web push covers a hidden or closed portal); the list is also polled in case the connection drops.
 */
export function LiveBoard({ me }: { me: DoctorMe }) {
  const live = me.onDuty;
  const dock = useVisitDock();
  const ringing = useRef<{ id: string; stop: () => void } | null>(null);
  const hush = (id?: string) => {
    if (id && ringing.current?.id !== id) return;
    ringing.current?.stop();
    ringing.current = null;
  };
  useEffect(() => () => hush(), []);
  const { data } = useGet<{ live: boolean; requests: LiveRequest[] }>('/doctor/requests', { pollMs: live ? 20_000 : 60_000 });
  // The one being picked up. The server tells every doctor it is taken before our own reply arrives, so its card is
  // held here until it has opened into the visit panel.
  const [mine, setMine] = useState<LiveRequest | null>(null);
  const busy = mine?.id;
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const connected = useLive<LiveEvent>(live ? '/doctor/live/ticket' : null, '/doctor/requests', (ev) => {
    if (ev.type === 'request.gone') {
      hush(ev.id);
      setGone((s) => new Set(s).add(ev.id));
    } else if (ev.type === 'request.new') {
      hush();
      const stop = startRing('in');
      ringing.current = { id: ev.id, stop };
      setTimeout(() => hush(ev.id), 20_000);
      setGone((s) => {
        const n = new Set(s);
        n.delete(ev.id);
        return n;
      });
      haptic('warning');
    }
    invalidate('/doctor/requests');
  });

  const rows = (data?.requests ?? []).filter((r) => !gone.has(r.id) && r.id !== busy);
  if (mine) rows.push(mine);
  // Patients their specialty suits first, then anyone widened to all doctors after waiting too long.
  rows.sort((a, b) => Number(b.suits) - Number(a.suits) || a.waitingSince.localeCompare(b.waitingSince));

  async function pickUp(r: LiveRequest, card: Element | null) {
    hush();
    setMine(r);
    try {
      await api.post(`/doctor/requests/${r.id}/claim`);
      haptic('success');
      toast(`You have ${r.patient}. Calling them now`);
      dock.call(r.id, card, () => {
        setGone((s) => new Set(s).add(r.id));
        setMine(null);
      });
      invalidate('/doctor');
    } catch (err) {
      setMine(null);
      toast((err as Error).message, 'bad');
      invalidate('/doctor/requests');
    }
  }

  const list = useFlip<HTMLUListElement>();

  if (!live && !rows.length) return null;
  return (
    <>
      <p className="group-label row between">
        <span>Patients waiting now{rows.length ? <> <b>{rows.length}</b></> : null}</span>
        {live ? <span className={`chip${connected ? ' live' : ' warn'}`}>{connected ? 'Live' : 'Reconnecting…'}</span> : null}
      </p>
      {!rows.length ? <p className="muted small" style={{ margin: '0 0 12px' }}>Nobody is waiting. New patients ring here the moment they ask.</p> : null}
      <ul className="queue stagger" ref={list}>
        {rows.map((r) => {
          const waited = Math.max(0, Math.floor((now - new Date(r.waitingSince).getTime()) / 60_000));
          const t = r.triage;
          return (
            <li key={r.id} data-k={r.id} className={`queue-card instant${r.overdue ? ' overdue' : ''}`}>
              <span className="pt-avatar" aria-hidden="true">{initials(r.patient)}</span>
              <span className="cell-main">
                <strong>{r.patient}{t ? <span className="muted small">, {t.age} y, {t.sex.toLowerCase()}</span> : null}</strong>
                <span className="cell-sub">{r.areaLabel}{t?.symptoms.length ? `: ${t.symptoms.join(', ')}` : ''}</span>
                {t ? <span className="cell-sub">{DURATION_LABEL[t.duration]}, {SEVERITY_LABEL[t.severity]}</span> : null}
                {r.reason && r.reason !== `${r.areaLabel}: ${t?.symptoms.join(', ')}` ? <span className="cell-sub">“{r.reason}”</span> : null}
                <span className="queue-tags">
                  <span className={`chip ${r.overdue ? 'bad' : 'live'}`}><Icon name="bolt" size={14} />Waiting {waited} min</span>
                  {r.organization ? <span className="chip"><Icon name="building" size={14} />{r.organization.name}</span> : null}
                  {t?.redFlags.length ? <span className="chip bad"><Icon name="warn" size={14} />{t.redFlags.join(', ')}</span> : null}
                  {!r.suits ? <span className="chip warn">Outside your specialty, no one else is free</span> : null}
                </span>
              </span>
              <span className="queue-actions">
                <button type="button" className="btn small primary" disabled={!!busy} onClick={(e) => void pickUp(r, e.currentTarget.closest('.queue-card'))}>
                  {busy === r.id ? 'Picking up…' : 'Pick up'}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
