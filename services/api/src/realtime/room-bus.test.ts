import { describe, expect, it } from 'vitest';
import { memoryRoomBus, REPLAY_LIMIT, type BusMessage } from './room-bus.js';

describe('memoryRoomBus', () => {
  it('counts connections per user for presence', async () => {
    const bus = memoryRoomBus();
    expect(await bus.presenceJoin('r', 'u', 'Asha')).toBe(true);
    expect(await bus.presenceJoin('r', 'u', 'Asha')).toBe(false); // second tab
    await bus.presenceStatus('r', 'u', 'away');
    await bus.presenceStatus('r', 'ghost', 'away');
    expect(await bus.participants('r')).toEqual([
      { participantId: 'u', displayName: 'Asha', status: 'away' },
    ]);
    expect(await bus.presenceLeave('r', 'u')).toBe(false);
    expect(await bus.presenceLeave('r', 'u')).toBe(true);
    expect(await bus.presenceLeave('r', 'u')).toBe(false);
    expect(await bus.participants('r')).toEqual([]);
    await bus.close();
  });

  it('sequences, keeps a bounded log and replays only what it still has', async () => {
    let t = 0;
    const bus = memoryRoomBus(() => ++t);
    const seen: BusMessage[] = [];
    const off = bus.onMessage((m) => seen.push(m));
    for (let i = 0; i < REPLAY_LIMIT + 5; i++)
      await bus.publish('r', { t: 'room.lobby', d: { pending: i } });
    expect(await bus.currentSeq('r')).toBe(REPLAY_LIMIT + 5);
    expect(seen).toHaveLength(REPLAY_LIMIT + 5);
    expect(await bus.replay('r', 0)).toBeNull(); // the oldest events are gone
    expect(await bus.replay('r', REPLAY_LIMIT + 9)).toBeNull(); // from the future
    expect((await bus.replay('r', REPLAY_LIMIT + 3))?.map((m) => m.seq)).toEqual([
      REPLAY_LIMIT + 4,
      REPLAY_LIMIT + 5,
    ]);
    expect(await bus.replay('empty', 0)).toEqual([]);
    off();
    await bus.kick('r', 'u');
    expect(seen).toHaveLength(REPLAY_LIMIT + 5);
  });

  it('serializes work per room even when a task fails', async () => {
    const bus = memoryRoomBus();
    const order: string[] = [];
    const first = bus.withLock('r', async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('a');
      throw new Error('boom');
    });
    const second = bus.withLock('r', () => {
      order.push('b');
      return Promise.resolve('ok');
    });
    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBe('ok');
    expect(order).toEqual(['a', 'b']);
  });
});
