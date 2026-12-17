import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joined, snapshot, socketFactory } from '../test/fake-socket';
import { RealtimeProvider, useRealtime, useRoomState, useSyncState } from './provider';

const ticket = { url: 'ws://api.test/v1/ws', ticket: 'join' };

function Probe() {
  const status = useRoomState((s) => s.connection.status);
  const people = useRoomState((s) => Object.keys(s.participants).join(','));
  const lobby = useRoomState((s) => s.lobbyPending);
  const clock = useSyncState((s) => s.clock);
  const { send, notify } = useRealtime();
  return (
    <div>
      <p data-testid="status">{status}</p>
      <p data-testid="people">{people}</p>
      <p data-testid="lobby">{lobby}</p>
      <p data-testid="rtt">{clock === null ? '-' : String(clock.rtt)}</p>
      <button
        type="button"
        onClick={() => {
          send('sync.cmd', { op: 'pause' }).catch(() => undefined);
          notify('sync.report', {
            mediaId: 'yt:dQw4w9WgXcQ',
            position: 0,
            rate: 1,
            buffering: false,
            adPlaying: false,
          });
        }}
      >
        pause
      </button>
    </div>
  );
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  setHidden(false);
});

describe('RealtimeProvider', () => {
  it('connects, feeds the stores and sends commands and presence', () => {
    const factory = socketFactory();
    const getTicket = vi.fn(() => Promise.resolve({ ...ticket, ticket: 'fresh' }));
    const { unmount } = render(
      <RealtimeProvider initialTicket={ticket} getTicket={getTicket} createSocket={factory.create}>
        <Probe />
      </RealtimeProvider>,
    );
    const socket = factory.last;
    expect(socket.ticket).toBe('join');
    expect(screen.getByTestId('status').textContent).toBe('connecting');

    act(() => {
      socket.open();
      socket.push(snapshot(1, [{ participantId: 'a', displayName: 'Asha' }], 1));
      socket.push(joined(2, 'b'));
    });
    expect(screen.getByTestId('status').textContent).toBe('open');
    expect(screen.getByTestId('people').textContent).toBe('a,b');
    expect(screen.getByTestId('lobby').textContent).toBe('1');

    const t0 = socket.sentOf('clock.ping')[0]?.d.t0 ?? 0;
    act(() => {
      socket.push({ t: 'clock.pong', d: { t0, ts: t0 } });
    });
    expect(screen.getByTestId('rtt').textContent).not.toBe('-');

    act(() => {
      screen.getByRole('button', { name: 'pause' }).click();
    });
    expect(socket.sentOf('sync.cmd')).toHaveLength(1);
    expect(socket.sentOf('sync.report')).toHaveLength(1);

    act(() => {
      setHidden(true);
    });
    expect(socket.sentOf('presence.update').map((m) => m.d.status)).toEqual(['away']);

    unmount();
    expect(socket.closedWith).toBe(1000);
  });

  it('reports away on connect when the tab starts hidden, and fails commands after unmount', async () => {
    setHidden(true);
    const factory = socketFactory();
    const grabbed: { current: ReturnType<typeof useRealtime> | null } = { current: null };
    function Grab() {
      const commands = useRealtime();
      useEffect(() => {
        grabbed.current = commands;
      }, [commands]);
      return null;
    }
    const { unmount } = render(
      <RealtimeProvider
        initialTicket={ticket}
        getTicket={() => Promise.resolve(ticket)}
        createSocket={factory.create}
      >
        <Grab />
      </RealtimeProvider>,
    );
    act(() => {
      factory.last.open();
      factory.last.push(snapshot(0));
    });
    expect(factory.last.sentOf('presence.update').map((m) => m.d.status)).toEqual(['away']);
    unmount();
    const after = grabbed.current;
    await expect(after?.send('sync.cmd', { op: 'pause' })).rejects.toMatchObject({
      code: 'CLOSED',
    });
    expect(
      after?.notify('sync.report', {
        mediaId: 'yt:dQw4w9WgXcQ',
        position: 0,
        rate: 1,
        buffering: false,
        adPlaying: false,
      }),
    ).toBe(false);
  });

  it('hooks need the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow(/RealtimeProvider/);
  });
});
