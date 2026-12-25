'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ApiClient } from './api.js';
import { toast } from './feedback.js';

export type PushState = 'loading' | 'unsupported' | 'blocked' | 'off' | 'on';

const supported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const bytes = (b64: string) => {
  const raw = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/**
 * Notifications on this device even when the portal is closed. `worker` is where the portal serves its worker and
 * `scope` the part of the site it covers. Subscribing again on every load keeps the server's copy fresh.
 */
export function usePush(api: ApiClient, enabled: boolean, worker: string, scope: string) {
  const [state, setState] = useState<PushState>('loading');
  const [busy, setBusy] = useState(false);

  const subscribe = useCallback(async () => {
    const reg = await navigator.serviceWorker.register(worker, { scope });
    // A first install has to finish before the browser accepts a subscription.
    const sw = reg.active ?? reg.waiting ?? reg.installing;
    if (sw && sw.state !== 'activated') await new Promise<void>((ok) => {
      sw.addEventListener('statechange', () => sw.state === 'activated' && ok());
      setTimeout(ok, 5000);
    });
    const { publicKey } = await api.get<{ publicKey: string }>('/push/key');
    const key = bytes(publicKey);
    let sub = await reg.pushManager.getSubscription();
    const had = sub?.options.applicationServerKey;
    if (sub && had && String(new Uint8Array(had)) !== String(key)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const { endpoint, keys } = sub.toJSON();
    await api.post('/push/subscribe', { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } });
    setState('on');
  }, [api, worker, scope]);

  useEffect(() => {
    if (!enabled) return;
    if (!supported()) return setState('unsupported');
    if (Notification.permission === 'denied') return setState('blocked');
    let off = false;
    void (async () => {
      const reg = await navigator.serviceWorker.getRegistration(scope).catch(() => undefined);
      const sub = Notification.permission === 'granted' ? await reg?.pushManager.getSubscription() : null;
      if (off) return;
      if (!sub) return setState('off');
      await subscribe().catch(() => !off && setState('off'));
    })();
    return () => {
      off = true;
    };
  }, [enabled, scope, subscribe]);

  const enable = useCallback(async () => {
    if (!supported()) return false;
    setBusy(true);
    try {
      const p = await Notification.requestPermission();
      if (p !== 'granted') {
        setState(p === 'denied' ? 'blocked' : 'off');
        return false;
      }
      await subscribe();
      return true;
    } catch {
      toast('Notifications could not be turned on. Please try again.', 'bad');
      return false;
    } finally {
      setBusy(false);
    }
  }, [subscribe]);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration(scope);
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await api.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => undefined);
        await sub.unsubscribe();
      }
      setState('off');
    } finally {
      setBusy(false);
    }
  }, [api, scope]);

  return { state, busy, enable, disable };
}
