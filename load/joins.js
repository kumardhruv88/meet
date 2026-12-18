/* global __ENV */
// Room joins at a steady JOIN_RATE per second (docs/14 §5: 50 joins/s with
// p95 < 500 ms and no errors). Each join is a membership check, a LiveKit
// token and a realtime ticket, so it exercises Postgres, Redis and signing.
import { check } from 'k6';
import { ROOM_SIZE, TOKENS, call, makeRooms } from './lib.js';

const JOIN_RATE = Number(__ENV.JOIN_RATE || 50);
const USERS = Math.min(Number(__ENV.JOIN_USERS || 200), TOKENS.length);

export const options = {
  setupTimeout: '5m',
  scenarios: {
    joins: {
      executor: 'constant-arrival-rate',
      rate: JOIN_RATE,
      timeUnit: '1s',
      duration: __ENV.DURATION || '60s',
      preAllocatedVUs: JOIN_RATE * 2,
      maxVUs: JOIN_RATE * 6,
    },
  },
  thresholds: {
    'http_req_duration{name:POST /join}': ['p(95)<500'],
    'http_req_failed{name:POST /join}': ['rate<0.001'],
    checks: ['rate>0.999'],
  },
};

export function setup() {
  return { slugs: makeRooms(USERS) };
}

export default function ({ slugs }) {
  // Rejoining is idempotent, so the same members can join over and over.
  const i = Math.floor(Math.random() * USERS);
  const slug = slugs[Math.floor(i / ROOM_SIZE)];
  const res = call('POST', `/v1/rooms/${slug}/join`, TOKENS[i], undefined, 'POST /join');
  check(res, {
    'joined with a ticket': (r) => r.status === 200 && r.json('ws.ticket') !== undefined,
  });
}
