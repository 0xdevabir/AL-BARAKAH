'use client';

import { invalidate, T, useEventStream } from '@albarakah/ui';
import { useEffect } from 'react';
import { api } from './api';

/**
 * Live updates for one screen. `key` is the data they are about: it is asked for again once the line is open, because
 * something may have changed between loading the page and that moment.
 */
export function useLive<T = { orderId: string; status: string }>(ticketPath: string | null, key: string, onMessage: (data: T) => void) {
  const connected = useEventStream<T>(api, ticketPath, onMessage);
  useEffect(() => {
    if (connected) invalidate(key);
  }, [connected, key]);
  return connected;
}
