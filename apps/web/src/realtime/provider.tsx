'use client';

import type { ClientPayload } from '@watchalong/protocol';
import { createContext, use, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import {
  RealtimeClient,
  RealtimeError,
  type AckedEvent,
  type RealtimeClientOptions,
  type TransientEvent,
  type Ticket,
} from './client';
import {
  applyServerMessage,
  createRealtimeStores,
  type RealtimeStores,
  type RoomState,
  type SyncState,
} from './stores';
import type { ChatState } from './chat-store';

/** Stable functions that talk to whichever client is currently connected. */
export interface RealtimeCommands {
  send: <T extends AckedEvent>(t: T, d: ClientPayload<T>) => Promise<void>;
  notify: <T extends TransientEvent>(t: T, d: ClientPayload<T>) => boolean;
}

interface RealtimeContextValue {
  commands: RealtimeCommands;
  stores: RealtimeStores;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

/**
 * Connects the room's realtime channel for as long as it is mounted and pipes
 * every event into the room and sync stores. Reports `away` while the tab is
 * hidden so others can see who is actually watching.
 */
export function RealtimeProvider({
  myId = null,
  initialTicket,
  getTicket,
  createSocket,
  children,
}: {
  /** The signed-in user's id. */
  myId?: string | null;
  initialTicket: Ticket;
  getTicket: () => Promise<Ticket>;
  createSocket?: RealtimeClientOptions['createSocket'];
  children: ReactNode;
}) {
  const [stores] = useState(() => createRealtimeStores(myId));
  const clientRef = useRef<RealtimeClient | null>(null);
  // The join ticket is single-use: only the first client may try it.
  const ticketRef = useRef<Ticket | undefined>(initialTicket);

  useEffect(() => {
    const ticket = ticketRef.current;
    ticketRef.current = undefined;
    const next = new RealtimeClient({
      initialTicket: ticket,
      getTicket,
      ...(createSocket === undefined ? {} : { createSocket }),
    });
    const offMessage = next.subscribe((message) => {
      applyServerMessage(stores, message);
      if (message.t === 'clock.pong') stores.sync.setState({ clock: next.clock.estimate });
    });
    const offStatus = next.onStatus((connection) => {
      stores.room.setState({ connection });
    });

    const report = () => {
      next
        .send('presence.update', { status: document.hidden ? 'away' : 'active' })
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', report);
    clientRef.current = next;
    next.start();
    if (document.hidden) report();
    return () => {
      clientRef.current = null;
      document.removeEventListener('visibilitychange', report);
      offMessage();
      offStatus();
      next.close();
    };
  }, [stores, getTicket, createSocket]);

  const value = useMemo<RealtimeContextValue>(
    () => ({
      stores,
      commands: {
        send: (t, d) =>
          clientRef.current?.send(t, d) ??
          Promise.reject(new RealtimeError('CLOSED', 'Not connected to the room.')),
        notify: (t, d) => clientRef.current?.notify(t, d) ?? false,
      },
    }),
    [stores],
  );
  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

function useRealtimeContext(): RealtimeContextValue {
  const value = use(RealtimeContext);
  if (value === null) throw new Error('Realtime hooks need a <RealtimeProvider>');
  return value;
}

/** Commands for the room channel; stable across renders and reconnects. */
export function useRealtime(): RealtimeCommands {
  return useRealtimeContext().commands;
}

/** Selects from the room store; re-renders only when the selected value changes. */
export function useRoomState<T>(selector: (state: RoomState) => T): T {
  return useStore(useRealtimeContext().stores.room, selector);
}

export function useSyncState<T>(selector: (state: SyncState) => T): T {
  return useStore(useRealtimeContext().stores.sync, selector);
}

export function useChatState<T>(selector: (state: ChatState) => T): T {
  return useStore(useRealtimeContext().stores.chat, selector);
}

/** The stores themselves, for actions that update them outside React (optimistic sends). */
export function useRealtimeStores(): RealtimeStores {
  return useRealtimeContext().stores;
}
