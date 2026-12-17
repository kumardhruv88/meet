import { createHash } from 'node:crypto';
import { randomToken } from '../auth/oauth.js';
import type { KeyValueStore } from '../kv.js';

export const TICKET_TTL_SECONDS = 60;

export interface TicketClaims {
  userId: string;
  roomId: string;
  displayName: string;
}

const key = (ticket: string) => `ws:ticket:${createHash('sha256').update(ticket).digest('hex')}`;

/** Single-use, 60 s ticket that authenticates one WebSocket connection (docs/07 §4). */
export async function issueTicket(kv: KeyValueStore, claims: TicketClaims): Promise<string> {
  const ticket = randomToken();
  await kv.set(key(ticket), JSON.stringify(claims), TICKET_TTL_SECONDS);
  return ticket;
}

export async function consumeTicket(
  kv: KeyValueStore,
  ticket: string,
): Promise<TicketClaims | null> {
  const raw = await kv.take(key(ticket));
  return raw === null ? null : (JSON.parse(raw) as TicketClaims);
}
