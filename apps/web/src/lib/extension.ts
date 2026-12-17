'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * Talks to the WatchAlong browser extension (apps/extension) through its
 * bridge script on this page. The call tab hands the extension single-use
 * room tickets, so streaming tabs can join the room without ever seeing the
 * user's session.
 */

const PAGE_SOURCE = 'watchalong-app';
const EXT_SOURCE = 'watchalong-ext';

/** Where people get the extension (a store listing, or the docs to load it unpacked). */
const configuredUrl = process.env.NEXT_PUBLIC_EXTENSION_URL;
export const EXTENSION_URL =
  configuredUrl !== undefined && configuredUrl !== ''
    ? configuredUrl
    : 'https://github.com/kumardhruv88/meet/tree/main/apps/extension';

interface Ticket {
  url: string;
  ticket: string;
}

type ExtMessage =
  | { source: typeof EXT_SOURCE; type: 'ready'; version: string }
  | { source: typeof EXT_SOURCE; type: 'need-ticket'; id: string; slug: string };

let version: string | null = null;
const listeners = new Set<() => void>();

function toExtension(message: Record<string, unknown>): void {
  window.postMessage({ source: PAGE_SOURCE, ...message }, window.location.origin);
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('message', onReady);
    toExtension({ type: 'hello' });
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('message', onReady);
  };
}

function onReady(event: MessageEvent<ExtMessage | null>): void {
  if (event.source !== window || event.data?.source !== EXT_SOURCE || event.data.type !== 'ready')
    return;
  if (version === event.data.version) return;
  version = event.data.version;
  for (const listener of listeners) listener();
}

function readVersion(): string | null {
  return version ?? document.documentElement.dataset.watchalongExtension ?? null;
}

/** The installed extension's version, or null. */
export function useExtension(): string | null {
  return useSyncExternalStore(subscribe, readVersion, () => null);
}

/**
 * While this call is open, the extension is in the room too: it gets a first
 * ticket now and asks for fresh ones whenever it reconnects.
 */
export function useExtensionLink({
  slug,
  title,
  me,
  getTicket,
}: {
  slug: string;
  title: string;
  me: string | null;
  getTicket: () => Promise<Ticket>;
}): void {
  const installed = useExtension() !== null;

  useEffect(() => {
    if (!installed || me === null) return;
    let live = true;
    const onMessage = (event: MessageEvent<ExtMessage | null>) => {
      const msg = event.data;
      if (event.source !== window || msg?.source !== EXT_SOURCE || msg.type !== 'need-ticket')
        return;
      if (msg.slug !== slug) return;
      getTicket().then(
        (ticket) => {
          toExtension({ type: 'ticket', id: msg.id, ticket });
        },
        () => {
          toExtension({ type: 'ticket', id: msg.id, ticket: null });
        },
      );
    };
    window.addEventListener('message', onMessage);
    getTicket().then(
      (ticket) => {
        if (live)
          toExtension({
            type: 'connect',
            room: { slug, title, url: window.location.href },
            me,
            ticket,
          });
      },
      () => undefined,
    );
    return () => {
      live = false;
      window.removeEventListener('message', onMessage);
      toExtension({ type: 'disconnect' });
    };
  }, [installed, me, slug, title, getTicket]);
}
