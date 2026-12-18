'use client';

import { useCallback, useEffect, useState } from 'react';
import { keyBytes, pushSupported, type PushState } from '../../lib/push';
import { useSession } from '../../lib/session';

/** Party reminders on this device: state plus turn on / turn off. */
export function usePush() {
  const { request } = useSession();
  const [state, setState] = useState<PushState>('loading');
  const [key, setKey] = useState<string | null>(null);

  useEffect(() => {
    const run = { live: true };
    const set = (next: PushState) => {
      if (run.live) setState(next);
    };
    void (async () => {
      await Promise.resolve();
      if (!pushSupported()) {
        set('unsupported');
        return;
      }
      try {
        const status = await request<{ publicKey: string | null }>('/v1/push');
        if (run.live) setKey(status.publicKey);
        if (status.publicKey === null) {
          set('off');
          return;
        }
        if (Notification.permission === 'denied') {
          set('denied');
          return;
        }
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        const sub = await reg?.pushManager.getSubscription();
        set(sub === null || sub === undefined ? 'available' : 'subscribed');
      } catch {
        set('off');
      }
    })();
    return () => {
      run.live = false;
    };
  }, [request]);

  const enable = useCallback(async () => {
    if (key === null) return;
    setState('loading');
    try {
      if ((await Notification.requestPermission()) !== 'granted') {
        setState('denied');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(key),
        }));
      await request('/v1/push/subscriptions', { method: 'POST', body: sub.toJSON() });
      setState('subscribed');
    } catch {
      setState('available');
    }
  }, [key, request]);

  const disable = useCallback(async () => {
    setState('loading');
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      if (sub !== null && sub !== undefined) {
        await request(`/v1/push/subscriptions?endpoint=${encodeURIComponent(sub.endpoint)}`, {
          method: 'DELETE',
        });
        await sub.unsubscribe();
      }
    } finally {
      setState('available');
    }
  }, [request]);

  return { state, enable, disable };
}
