'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import type { Rx } from './types';

export const EMPTY_ITEM = { medicine: '', dose: '', frequency: '1+0+1', days: 5, instructions: 'After meal' };
export const EMPTY_RX: Rx = { diagnosis: '', items: [{ ...EMPTY_ITEM }], advice: '', followUpDays: 0 };

export interface VisitDraft {
  rx: Rx;
  notes: string;
  /** Last keystroke kept on this device. */
  localAt: number | null;
  /** Last copy the server confirmed, so another device or a closed laptop loses nothing. */
  serverAt: string | null;
  saving: boolean;
  offline: boolean;
}

const KEY = (id: string) => `rx-draft:${id}`;
const store = new Map<string, VisitDraft>();
const subs = new Map<string, Set<() => void>>();
const timers = new Map<string, { local?: ReturnType<typeof setTimeout>; server?: ReturnType<typeof setTimeout> }>();
const fetched = new Set<string>();

function emit(id: string) {
  subs.get(id)?.forEach((f) => f());
}

function read(id: string): VisitDraft {
  let d = store.get(id);
  if (d) return d;
  let local: { rx?: Rx; notes?: string } | null = null;
  try {
    local = JSON.parse(localStorage.getItem(KEY(id)) ?? 'null');
  } catch {
    /* storage blocked */
  }
  d = { rx: local?.rx ?? EMPTY_RX, notes: local?.notes ?? '', localAt: local ? Date.now() : null, serverAt: null, saving: false, offline: false };
  store.set(id, d);
  return d;
}

function set(id: string, patch: Partial<VisitDraft>) {
  store.set(id, { ...read(id), ...patch });
  emit(id);
}

/** Pulls the server copy once, when this device has nothing newer (a second device, or a cleared browser). */
async function pull(id: string) {
  if (fetched.has(id)) return;
  fetched.add(id);
  try {
    const s = await api.get<{ notes: string; rx: Rx | null; savedAt: string | null }>(`/doctor/bookings/${id}/draft`);
    const cur = read(id);
    if (cur.localAt) return set(id, { serverAt: s.savedAt });
    set(id, {
      rx: s.rx ? { ...EMPTY_RX, ...s.rx, items: s.rx.items?.length ? s.rx.items : [{ ...EMPTY_ITEM }] } : cur.rx,
      notes: s.notes || cur.notes,
      serverAt: s.savedAt,
    });
  } catch {
    /* offline: the local copy carries on */
  }
}

function persist(id: string) {
  const t = timers.get(id) ?? {};
  clearTimeout(t.local);
  clearTimeout(t.server);
  t.local = setTimeout(() => {
    const d = read(id);
    try {
      localStorage.setItem(KEY(id), JSON.stringify({ rx: d.rx, notes: d.notes }));
    } catch {
      /* storage blocked */
    }
  }, 300);
  t.server = setTimeout(() => void push(id), 1500);
  timers.set(id, t);
}

async function push(id: string) {
  const d = read(id);
  set(id, { saving: true });
  try {
    const r = await api.put<{ savedAt: string }>(`/doctor/bookings/${id}/draft`, { notes: d.notes, rx: d.rx });
    set(id, { saving: false, offline: false, serverAt: r.savedAt });
  } catch {
    set(id, { saving: false, offline: true });
  }
}

export function useVisitDraft(id: string) {
  const d = useSyncExternalStore(
    (cb) => {
      let s = subs.get(id);
      if (!s) subs.set(id, (s = new Set()));
      s.add(cb);
      return () => s!.delete(cb);
    },
    () => read(id),
    () => read(id),
  );
  useEffect(() => void pull(id), [id]);
  return {
    ...d,
    setRx(next: Rx | ((prev: Rx) => Rx)) {
      const rx = typeof next === 'function' ? next(read(id).rx) : next;
      set(id, { rx, localAt: Date.now() });
      persist(id);
    },
    setNotes(notes: string) {
      set(id, { notes, localAt: Date.now() });
      persist(id);
    },
    /** Saves now, e.g. before the doctor closes the visit. */
    flush: () => push(id),
  };
}

/** After the visit is completed the draft has done its job on this device. */
export function clearDraft(id: string) {
  const t = timers.get(id);
  clearTimeout(t?.local);
  clearTimeout(t?.server);
  try {
    localStorage.removeItem(KEY(id));
  } catch {
    /* storage blocked */
  }
  store.delete(id);
  fetched.delete(id);
  emit(id);
}

export function savedLabel(d: Pick<VisitDraft, 'saving' | 'offline' | 'serverAt' | 'localAt'>) {
  if (d.saving) return { text: 'Saving…', ok: false };
  if (d.offline) return { text: 'Saved on this device · will sync when online', ok: false };
  if (d.serverAt) return { text: `✓ Saved ${new Date(d.serverAt).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}`, ok: true };
  return { text: d.localAt ? '✓ Saved on this device' : '', ok: !!d.localAt };
}
