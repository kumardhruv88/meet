import type { Ticket } from '@watchalong/realtime-client';
import {
  EXT_SOURCE,
  PAGE_SOURCE,
  type BgRequest,
  type RoomInfo,
  type TicketRequest,
} from '../messages';

/**
 * Runs on the WatchAlong app only. The call page talks to it with
 * `window.postMessage`; it passes room tickets to the background and asks the
 * page for new ones when the connection needs to come back.
 */

type PageMessage =
  | { source: typeof PAGE_SOURCE; type: 'hello' }
  | { source: typeof PAGE_SOURCE; type: 'connect'; room: RoomInfo; me: string; ticket: Ticket }
  | { source: typeof PAGE_SOURCE; type: 'disconnect' }
  | { source: typeof PAGE_SOURCE; type: 'ticket'; id: string; ticket: Ticket | null };

const version = chrome.runtime.getManifest().version;
const waiting = new Map<string, (ticket: Ticket | null) => void>();

function toPage(message: Record<string, unknown>): void {
  window.postMessage({ source: EXT_SOURCE, ...message }, window.location.origin);
}

function toBackground(message: BgRequest): void {
  chrome.runtime.sendMessage(message).catch(() => undefined);
}

document.documentElement.dataset.watchalongExtension = version;
toPage({ type: 'ready', version });

window.addEventListener('message', (event: MessageEvent<PageMessage | null>) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const msg = event.data;
  if (msg?.source !== PAGE_SOURCE) return;
  switch (msg.type) {
    case 'hello':
      toPage({ type: 'ready', version });
      return;
    case 'connect':
      toBackground({ type: 'connect', room: msg.room, me: msg.me, ticket: msg.ticket });
      return;
    case 'disconnect':
      toBackground({ type: 'disconnect' });
      return;
    case 'ticket':
      waiting.get(msg.id)?.(msg.ticket);
      waiting.delete(msg.id);
      return;
  }
});

chrome.runtime.onMessage.addListener((msg: Partial<TicketRequest>, _sender, reply) => {
  if (msg.type !== 'need-ticket' || msg.slug === undefined) return false;
  const id = crypto.randomUUID();
  const timer = setTimeout(() => {
    waiting.delete(id);
    reply(null);
  }, 10_000);
  waiting.set(id, (ticket) => {
    clearTimeout(timer);
    reply(ticket);
  });
  toPage({ type: 'need-ticket', id, slug: msg.slug });
  return true;
});
