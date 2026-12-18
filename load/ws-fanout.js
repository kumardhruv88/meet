/* global __ENV, __VU */
// Realtime gateway: SOCKETS open sockets in rooms of ROOM_SIZE, a chat burst
// of CHAT_RATE msg/s spread over the senders, and fan-out latency measured
// from the sender's clock to every receiver (one machine, so clocks agree).
//
// docs/14 §5 targets on one API node: 10k sockets with p95 fan-out < 100 ms;
// chat 200 msg/s with no loss and no duplicates. CI runs a smaller SOCKETS.
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { setInterval, setTimeout, clearInterval } from 'k6/timers';
import { WebSocket } from 'k6/websockets';
import { ROOM_SIZE, TOKENS, call, makeRooms } from './lib.js';

const SOCKETS = Math.min(Number(__ENV.SOCKETS || 400), TOKENS.length);
const CHAT_RATE = Number(__ENV.CHAT_RATE || 200);
const HOLD_S = Number(__ENV.HOLD_S || 60);
// The gateway allows 10 chat messages per 10 s per socket; timers jitter, so
// each sender stays at one per 1.1 s and the rate comes from more senders.
const MIN_GAP_MS = 1100;
const SENDERS = Math.min(SOCKETS, Math.max(1, Math.ceil((CHAT_RATE * MIN_GAP_MS) / 1000)));
const SEND_EVERY_MS = Math.max(MIN_GAP_MS, Math.round((SENDERS / CHAT_RATE) * 1000));

const fanout = new Trend('chat_fanout_ms', true);
const connected = new Rate('ws_connected');
const lost = new Counter('chat_lost');
const dupes = new Counter('chat_duplicates');
const nacks = new Counter('chat_nacks');
const delivered = new Counter('chat_delivered');

export const options = {
  setupTimeout: '5m',
  scenarios: {
    sockets: {
      executor: 'per-vu-iterations',
      vus: SOCKETS,
      iterations: 1,
      maxDuration: `${HOLD_S + 120}s`,
    },
  },
  thresholds: {
    ws_connected: ['rate>0.99'],
    chat_fanout_ms: ['p(95)<100'],
    chat_lost: ['count==0'],
    chat_duplicates: ['count==0'],
    chat_nacks: ['count==0'],
  },
};

export function setup() {
  return { slugs: makeRooms(SOCKETS) };
}

export default function ({ slugs }) {
  const index = __VU - 1;
  const token = TOKENS[index];
  const slug = slugs[Math.floor(index / ROOM_SIZE)];
  const ticket = call('POST', `/v1/rooms/${slug}/ticket`, token, undefined, 'POST /ticket');
  if (!check(ticket, { 'ticket issued': (r) => r.status === 201 || r.status === 200 })) {
    connected.add(false);
    return;
  }
  const { url, ticket: value } = ticket.json();
  const ws = new WebSocket(`${url}?ticket=${encodeURIComponent(value)}`);
  const lastSeq = {};
  let seq = 0;
  let sender = null;

  ws.onopen = () => connected.add(true);
  ws.onerror = () => connected.add(false);
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.t === 'room.snapshot' && index < SENDERS && sender === null) {
      // Stagger senders so the burst is smooth, not 200 messages at once.
      setTimeout(() => {
        sender = setInterval(() => {
          seq += 1;
          const clientId = `${__VU}-${seq}`;
          ws.send(
            JSON.stringify({
              t: 'chat.send',
              id: clientId,
              d: { clientId, text: `${Date.now()}|${__VU}|${seq}` },
            }),
          );
        }, SEND_EVERY_MS);
      }, Math.random() * SEND_EVERY_MS);
    } else if (msg.t === 'ack' && !msg.d.ok) {
      nacks.add(1);
    } else if (msg.t === 'chat.message') {
      const [sentAt, from, n] = msg.d.text.split('|').map(Number);
      if (!Number.isFinite(n) || from === __VU) return;
      fanout.add(Date.now() - sentAt);
      delivered.add(1);
      const last = lastSeq[from] || 0;
      if (n <= last) dupes.add(1);
      else {
        if (last > 0 && n > last + 1) lost.add(n - last - 1);
        lastSeq[from] = n;
      }
    }
  };

  setTimeout(() => {
    if (sender !== null) clearInterval(sender);
    // Let the last messages land before closing.
    setTimeout(() => ws.close(), 3000);
  }, HOLD_S * 1000);
}
