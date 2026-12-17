import type { ClientMessage, ServerMessage } from '@watchalong/protocol';
import type { SocketLike } from '../realtime/client';

/** An in-memory WebSocket the test drives as if it were the server. */
export class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly sent: ClientMessage[] = [];
  closedWith: number | null = null;

  constructor(readonly url: string) {}

  send(data: string): void {
    if (this.closedWith !== null) throw new Error('socket is closed');
    this.sent.push(JSON.parse(data) as ClientMessage);
  }

  close(code = 1000): void {
    this.closedWith ??= code;
  }

  // ---- server side ----

  open(): void {
    this.onopen?.();
  }

  push(message: ServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  pushRaw(data: unknown): void {
    this.onmessage?.({ data });
  }

  /** The server (or the network) closes the connection. */
  drop(code = 1006): void {
    this.closedWith ??= code;
    this.onerror?.();
    this.onclose?.({ code });
  }

  get ticket(): string | null {
    return new URL(this.url).searchParams.get('ticket');
  }

  sentOf<T extends ClientMessage['t']>(t: T): Extract<ClientMessage, { t: T }>[] {
    return this.sent.filter((m): m is Extract<ClientMessage, { t: T }> => m.t === t);
  }

  ack(id: string, ok = true): void {
    this.push({ t: 'ack', d: ok ? { id, ok } : { id, ok, error: forbidden } });
  }
}

const forbidden = {
  type: 'https://watchalong.app/problems/forbidden',
  title: 'Not allowed',
  status: 403,
  code: 'FORBIDDEN' as const,
};

/** Collects every socket a client opens. */
export function socketFactory() {
  const sockets: FakeSocket[] = [];
  return {
    sockets,
    create: (url: string) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    get last(): FakeSocket {
      const socket = sockets.at(-1);
      if (socket === undefined) throw new Error('no socket opened yet');
      return socket;
    },
  };
}

export const snapshot = (
  seq: number,
  participants: { participantId: string; displayName: string; status?: 'active' | 'away' }[] = [],
  lobbyPending = 0,
  playback: Extract<ServerMessage, { t: 'room.snapshot' }>['d']['playback'] = null,
): ServerMessage => ({
  t: 'room.snapshot',
  d: {
    seq,
    playback,
    participants: participants.map((p) => ({ status: 'active', ...p })),
    lobbyPending,
  },
});

export const joined = (seq: number, id = `u${String(seq)}`): ServerMessage => ({
  t: 'presence.join',
  seq,
  d: { participantId: id, displayName: id },
});
