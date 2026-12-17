'use client';

import type { ClientPayload } from '@watchalong/protocol';
import { createContext, use, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import {
  RealtimeClient,
  RealtimeError,
  type AckedEvent,
  type RealtimeClientOptions,
  type Ticket,
} from './client';
import {
  applyServerMessage,
  createRealtimeStores,
  type RealtimeStores,
  type RoomState,
  type SyncState,
} from './stores';

/** Stable functions that talk to whichever client is currently connected. */
export interface RealtimeCommands {
  send: <T extends AckedEvent>(t: T, d: ClientPayload<T>) => Promise<void>;
  notify: (t: 'sync.report', d: ClientPayload<'sync.report'>) => boolean;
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
  initialTicket,
  getTicket,
  createSocket,
  children,
}: {
  initialTicket: Ticket;
  getTicket: () => Promise<Ticket>;
  createSocket?: RealtimeClientOptions['createSocket'];
  children: ReactNode;
}) {
  const [stores] = useState(createRealtimeStores);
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
