'use client';

import { Bi, bnNum, fmtPart, fmtTime, haptic, Link, say, Sheet, Switch, T, toast, useLang, usePush } from '@albarakah/ui';
import { DOSE_PARTS, type DosePart, dosesByPart, type DoseSlot, dosesOn, type DoseTimes } from '@albarakah/domain';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, useApi, useGet } from '@/lib/api';
import { dhakaDay } from '@/lib/doctors';
import type { RxItem } from './RxPad';

interface Plan { writtenAt: string; endsAt: string | null; remind: boolean; times: DoseTimes; taken: string[] }
const DAY = 86_400_000;
const NAME: Record<DosePart, string> = { MORNING: 'Morning', NOON: 'Noon', EVENING: 'Evening', NIGHT: 'Night' };
const BN_OF: Record<DosePart, string> = { MORNING: 'সকালের', NOON: 'দুপুরের', EVENING: 'সন্ধ্যার', NIGHT: 'রাতের' };
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromClock = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Every medicine with a set time, day by day: what to take, a tick when it is taken, and reminders if they are wanted. */
export function MedicinePlan({ id, items, now }: { id: string; items: RxItem[]; now: number }) {
  useLang();
  const { user } = useApi();
  const { data } = useGet<Plan>(`/consultations/${id}/plan`, { staleMs: 60_000 });
  // What is on screen moves first; the server's copy follows.
  const [edit, setEdit] = useState<Pick<Plan, 'remind' | 'times'> | null>(null);
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [timing, setTiming] = useState(false);
  const push = usePush(api, !!user, '/sw.js', '/');
  const strip = useRef<HTMLDivElement>(null);
  const remind = edit?.remind ?? data?.remind ?? false;
  const times = edit?.times ?? data?.times;

  const days = useMemo(() => {
    if (!data?.endsAt || !times) return [];
    const written = new Date(data.writtenAt);
    const out: { key: string; date: Date; slots: DoseSlot[] }[] = [];
    for (let t = written.getTime(); t < new Date(data.endsAt).getTime() + DAY; t += DAY) {
      const slots = dosesOn(items, written, new Date(t), times);
      if (slots.length) out.push({ key: dhakaDay(t), date: new Date(t), slots });
    }
    return out;
  }, [data?.endsAt, data?.writtenAt, items, times]);

  const today = dhakaDay(now);
  const day = days.find((d) => d.key === (picked ?? today)) ?? (days.length && today > days.at(-1)!.key ? days.at(-1) : days[0]);
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && strip.current) strip.current.scrollTo({ left: el.offsetLeft - strip.current.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' });
  }, [day?.key]);

  if (!data || !times || !day) return null;
  const has = (key: string) => marks[key] ?? data.taken.includes(key);
  const all = days.flatMap((d) => d.slots);
  const over = all.at(-1)!.at.getTime() + DAY / 2 < now;
  const todays = days.find((d) => d.key === today)?.slots ?? [];
  const missed = todays.findLast((s) => s.at.getTime() <= now && !has(s.key));
  const next = all.find((s) => s.at.getTime() > now && !has(s.key));
  const untimed = items.filter((i) => !dosesByPart(i.frequency).length);
  const used = DOSE_PARTS.filter((p) => items.some((i) => dosesByPart(i.frequency).some((d) => d.part === p)));
  const dayWord = (k: string) => (k === today ? 'today' : k === dhakaDay(now + DAY) ? 'tomorrow' : `on ${fmtPart(days.find((d) => d.key === k)!.date, { weekday: 'long' })}`);
  const doneN = all.filter((s) => has(s.key)).length;
  const lineBn = over
    ? `কোর্স শেষ। ${bnNum(all.length)}টির মধ্যে ${bnNum(doneN)}টি খেয়েছেন।`
    : missed ? `${BN_OF[missed.part]} ওষুধ খাওয়ার সময় পার হয়েছে। খেয়ে থাকলে টিক দিন।`
      : next ? `এরপর ${BN_OF[next.part]} ওষুধ।` : 'সব ওষুধ খাওয়া হয়েছে।';
  const line = over
    ? `Course finished. You ticked ${all.filter((s) => has(s.key)).length} of ${all.length} doses.`
    : missed ? `Your ${NAME[missed.part].toLowerCase()} medicines were due at ${fmtTime(missed.at)}. Tick them once taken.`
      : next ? `Next: ${NAME[next.part].toLowerCase()} medicines, ${dayWord(next.key.slice(0, 10))} at ${fmtTime(next.at)}.` : 'Every dose is ticked off.';

  async function tick(key: string) {
    const taken = !has(key);
    haptic(taken ? 'success' : 'light');
    setMarks((m) => ({ ...m, [key]: taken }));
    try {
      await api.post(`/consultations/${id}/plan/taken`, { key, taken });
    } catch (e) {
      setMarks((m) => ({ ...m, [key]: !taken }));
      toast((e as Error).message, 'bad');
    }
  }
  async function save(change: Partial<Pick<Plan, 'remind' | 'times'>>) {
    const before = { remind, times: times! };
    const body = { ...before, ...change };
    setEdit(body);
    try {
      await api.put(`/consultations/${id}/plan`, body);
      return true;
    } catch (e) {
      setEdit(before);
      toast((e as Error).message, 'bad');
      return false;
    }
  }
  async function setRemind(on: boolean) {
    haptic();
    // Asked for here, in the tap itself, because phones only allow the question then.
    if (on && push.state === 'off') await push.enable();
    if (await save({ remind: on })) toast(on ? 'Reminders are on' : 'Reminders are off');
  }

  return (
    <section className="plan" id="plan" aria-labelledby="plan-title">
      <header className="plan-head">
        <h2 id="plan-title"><T>Your medicines</T></h2>
        <p role="status"><Bi bn={lineBn} en={line} /></p>
      </header>
      {days.length > 1 ? (
        <div className="plan-days" role="tablist" aria-label={say('Day')} ref={strip}>
          {days.map((d) => {
            const done = d.slots.filter((s) => has(s.key)).length;
            return (
              <button key={d.key} type="button" role="tab" aria-selected={d.key === day.key} className={d.key === today ? 'today' : undefined} onClick={() => { haptic(); setPicked(d.key); }}>
                <span className="sr-only">{say`${fmtPart(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${done} of ${d.slots.length} taken`}</span>
                <small aria-hidden="true">{fmtPart(d.date, { weekday: 'short' })}</small>
                <span className={`plan-ring${done === d.slots.length ? ' full' : ''}`} aria-hidden="true">
                  <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19.5" /><circle cx="22" cy="22" r="19.5" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - done / d.slots.length} /></svg>
                  <b>{fmtPart(d.date, { day: 'numeric' })}</b>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
      <ul className="plan-slots" key={day.key}>
        {day.slots.map((s) => {
          const on = has(s.key);
          const early = s.key.slice(0, 10) > today;
          return (
            <li key={s.key}>
              <button type="button" role="checkbox" aria-checked={on} disabled={early} className={`plan-slot${s.key === missed?.key ? ' due' : ''}`} onClick={() => void tick(s.key)}>
                <span className="plan-tick" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5.5 12.5 4.3 4.3 8.7-9.3" /></svg></span>
                <span className="plan-what">
                  <span className="plan-when"><strong><T line>{NAME[s.part]}</T></strong><time dateTime={s.at.toISOString()}>{fmtTime(s.at)}</time></span>
                  {s.doses.map((d, n) => (
                    <span className="plan-dose" key={n}>{d.medicine} {d.dose}<small>{say`Take ${d.amount}`}{d.instructions ? `, ${say(d.instructions.toLowerCase())}` : ''}</small></span>
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {untimed.length ? (
        <div className="plan-loose">
          {untimed.map((i, n) => <p key={n}><b>{i.medicine} {i.dose}</b> {[i.frequency, i.instructions].filter(Boolean).map((x) => say(x.toLowerCase())).join(', ')}</p>)}
        </div>
      ) : null}
      {over ? null : (
        <div className="plan-remind">
          <div className="row between">
            <span>
              <strong><T>Remind me at these times</T></strong>
              <small>
                {!remind || push.state === 'on' || push.state === 'loading' ? say('The reminder never names your medicines.')
                  : <>{say('This device can’t show notifications, so reminders wait in your')}{' '}<Link href="/notifications">{say('inbox')}</Link>.</>}
              </small>
            </span>
            <Switch checked={remind} label={say('Remind me at these times')} disabled={push.busy} onChange={(v) => void setRemind(v)} />
          </div>
          <button type="button" className="btn small" onClick={() => setTiming(true)}><T>Change times</T></button>
        </div>
      )}
      <p className="plan-foot"><T>Made from your prescription. If your doctor told you something different, follow your doctor.</T></p>
      {timing ? <Times times={times} used={used} onClose={() => setTiming(false)} onSave={async (t) => { if (await save({ times: t })) { setTiming(false); toast('Times changed'); } }} /> : null}
    </section>
  );
}

function Times({ times, used, onClose, onSave }: { times: DoseTimes; used: DosePart[]; onClose: () => void; onSave: (t: DoseTimes) => Promise<void> }) {
  useLang();
  const [v, setV] = useState(() => Object.fromEntries(used.map((p) => [p, toClock(times[p])])) as Record<DosePart, string>);
  const [busy, setBusy] = useState(false);
  const mins = used.map((p) => (v[p] ? fromClock(v[p]) : NaN));
  const wrong = mins.some(Number.isNaN) ? say('Set every time.') : mins.some((m, i) => i > 0 && m <= mins[i - 1]!) ? say('Each time must be later than the one before it.') : null;

  async function save() {
    // Parts of the day this prescription doesn't use are kept in order around the ones it does.
    const out = { ...times };
    used.forEach((p, i) => { out[p] = mins[i]!; });
    DOSE_PARTS.forEach((p, i) => {
      if (used.includes(p)) return;
      const after = i ? out[DOSE_PARTS[i - 1]!] : -1;
      const later = DOSE_PARTS.slice(i + 1).findIndex((q) => used.includes(q));
      const before = later < 0 ? 1440 : out[DOSE_PARTS[i + 1 + later]!];
      const room = later < 0 ? DOSE_PARTS.length - i : later + 1;
      if (out[p] <= after || out[p] >= before - (room - 1)) out[p] = after + Math.max(1, Math.floor((before - after) / (room + 1)));
    });
    setBusy(true);
    await onSave(out);
    setBusy(false);
  }
  return (
    <Sheet open onClose={onClose} title={say('When you take them')} heading={<T>When you take them</T>}>
      <div className="stack">
        <div className="group">
          {used.map((p) => (
            <label key={p} className="plan-time"><span className="grow"><T line>{NAME[p]}</T></span><input type="time" value={v[p]} onChange={(e) => setV((o) => ({ ...o, [p]: e.target.value }))} /></label>
          ))}
        </div>
        {wrong ? <p className="error" role="alert">{wrong}</p> : null}
        <button type="button" className="btn primary block" disabled={!!wrong || busy} onClick={() => void save()}><T>Save times</T></button>
      </div>
    </Sheet>
  );
}
