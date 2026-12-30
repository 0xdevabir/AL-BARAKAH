'use client';

import { T } from './Bi.js';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * A tiny stale-while-revalidate cache. Screens render cached data instantly on return,
 * refetch quietly in the background, and share one request when several mount together.
 */
interface Entry<T = unknown> {
  data?: T;
  error?: Error;
  at: number;
  inflight?: Promise<T>;
  /** Something changed while the request was on its way, so its answer may already be old. */
  again?: boolean;
  loading: boolean;
}

const store = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
let EMPTY: Entry = { at: 0, loading: false };
/** Each "stale" mark is a new number below zero, so a screen notices the second one as well as the first. */
let stale = 0;

function notify(key: string) {
  listeners.get(key)?.forEach((l) => l());
}

function entry(key: string): Entry {
  return store.get(key) ?? EMPTY;
}

function set(key: string, patch: Partial<Entry>) {
  store.set(key, { ...entry(key), ...patch });
  notify(key);
}

/** Shares a request already on its way. `fresh` asks once more after it, for callers who have just changed something. */
export function load<T>(key: string, fetcher: () => Promise<T>, fresh = false): Promise<T> {
  const cur = entry(key);
  if (cur.inflight) {
    if (fresh) cur.again = true;
    return cur.inflight as Promise<T>;
  }
  // After a sign-out the answer belongs to someone who has left, so it is not kept.
  const mine = () => store.get(key)?.inflight === p;
  const p: Promise<T> = (async () => {
    // Lets `p` be stored before the first answer can arrive.
    await null;
    try {
      let data: T;
      do {
        if (mine()) entry(key).again = false;
        data = await fetcher();
      } while (mine() && entry(key).again);
      if (mine()) set(key, { data, error: undefined, at: Date.now(), inflight: undefined, loading: false });
      return data;
    } catch (err) {
      if (mine()) set(key, { error: err as Error, inflight: undefined, loading: false });
      throw err;
    }
  })();
  set(key, { inflight: p, again: false, loading: true });
  return p;
}

/** Marks matching keys stale and refetches any that are on screen. */
export function invalidate(prefix: string) {
  for (const [key, e] of store) {
    if (key.startsWith(prefix)) {
      store.set(key, { ...e, at: --stale, again: !!e.inflight });
      notify(key);
    }
  }
}

/** Optimistic local edit: changes what is on screen now, before the server answers. */
export function mutate<T>(key: string, update: (prev: T | undefined) => T) {
  set(key, { data: update(entry(key).data as T | undefined) });
}

export function clearQueries() {
  store.clear();
  EMPTY = { at: --stale, loading: false };
  for (const key of listeners.keys()) notify(key);
}

export interface QueryResult<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
  /** True only on the very first load, when nothing is cached to show. */
  pending: boolean;
  /** With `keep`: what is shown belongs to the previous key. */
  stale: boolean;
  refetch: () => Promise<T | undefined>;
}

export function useQuery<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  /** `keep`: while another key loads for the first time, go on showing what the last one gave (`stale` is true meanwhile). */
  { staleMs = 15_000, pollMs, keep }: { staleMs?: number; pollMs?: number; keep?: boolean } = {},
): QueryResult<T> {
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;

  const subscribe = useCallback(
    (cb: () => void) => {
      if (!key) return () => undefined;
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(cb);
      return () => set!.delete(cb);
    },
    [key],
  );
  const snap = useSyncExternalStore(subscribe, () => (key ? entry(key) : EMPTY), () => EMPTY);

  const get = useCallback(async (fresh: boolean) => {
    if (!key) return undefined;
    try {
      return await load(key, () => fetchRef.current(), fresh);
    } catch {
      return undefined;
    }
  }, [key]);
  const refetch = useCallback(() => get(true), [get]);
  const held = useRef<T | undefined>(undefined);
  if (snap.data !== undefined) held.current = snap.data as T;
  const stale = !!keep && !!key && snap.data === undefined && !snap.error && held.current !== undefined;

  // Fetch when missing or stale, including after invalidate() drops `at` to 0.
  useEffect(() => {
    if (!key) return;
    const e = entry(key);
    if (!e.inflight && Date.now() - e.at > staleMs) void get(false);
  }, [key, snap.at, staleMs, get]);

  useEffect(() => {
    if (!key) return;
    const onFocus = () => {
      if (document.visibilityState === 'visible' && Date.now() - entry(key).at > staleMs) void get(false);
    };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('online', onFocus);
    const t = pollMs ? setInterval(() => document.visibilityState === 'visible' && void get(false), pollMs) : undefined;
    return () => {
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('online', onFocus);
      if (t) clearInterval(t);
    };
  }, [key, staleMs, pollMs, get]);

  return {
    data: stale ? held.current : (snap.data as T | undefined),
    error: snap.error,
    loading: snap.loading,
    pending: snap.data === undefined && !snap.error && !stale,
    stale,
    refetch,
  };
}
