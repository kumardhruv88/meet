import type { z } from 'zod';
import {
  Envelope,
  clientEvents,
  serverEvents,
  type ClientMessage,
  type ServerMessage,
} from './events.js';
import { fieldErrors, problem, type ProblemDetails } from './problem.js';

/** Maximum size of one WebSocket text frame we accept (UTF-16 code units). */
export const MAX_MESSAGE_LENGTH = 64 * 1024;

export type DecodeResult<M> =
  | { readonly ok: true; readonly message: M }
  | { readonly ok: false; readonly error: ProblemDetails; readonly id?: string };

type Registry = Readonly<Record<string, z.ZodType>>;

function decodeWith<M>(raw: string, registry: Registry): DecodeResult<M> {
  if (raw.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: problem('PAYLOAD_TOO_LARGE', {
        detail: `messages are limited to ${MAX_MESSAGE_LENGTH} characters`,
      }),
    };
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: problem('BAD_MESSAGE', { detail: 'message is not valid JSON' }) };
  }

  const envelope = Envelope.safeParse(json);
  if (!envelope.success) {
    return {
      ok: false,
      error: problem('BAD_MESSAGE', {
        detail: 'invalid envelope',
        errors: fieldErrors(envelope.error),
      }),
    };
  }
  const { t, id } = envelope.data;
  const withId = id === undefined ? {} : { id };

  const schema = Object.hasOwn(registry, t) ? registry[t] : undefined;
  if (schema === undefined) {
    return {
      ok: false,
      ...withId,
      error: problem('BAD_MESSAGE', { detail: `unknown event type "${t}"` }),
    };
  }

  const payload = schema.safeParse(envelope.data.d);
  if (!payload.success) {
    const errors = fieldErrors(payload.error).map((e) => ({
      ...e,
      path: e.path === '(root)' ? 'd' : `d.${e.path}`,
    }));
    return {
      ok: false,
      ...withId,
      error: problem('VALIDATION_FAILED', { detail: `invalid "${t}" payload`, errors }),
    };
  }

  return { ok: true, message: { ...envelope.data, d: payload.data } as M };
}

/** Validates a raw client→server frame (used by the realtime gateway). */
export function decodeClientMessage(raw: string): DecodeResult<ClientMessage> {
  return decodeWith<ClientMessage>(raw, clientEvents);
}

/** Validates a raw server→client frame (used by clients). */
export function decodeServerMessage(raw: string): DecodeResult<ServerMessage> {
  return decodeWith<ServerMessage>(raw, serverEvents);
}

/** Serialises a message after validating it, so we never send what we would reject. */
export function encodeClientMessage(message: ClientMessage): string {
  clientEvents[message.t].parse(message.d);
  return JSON.stringify(message);
}

export function encodeServerMessage(message: ServerMessage): string {
  serverEvents[message.t].parse(message.d);
  return JSON.stringify(message);
}
