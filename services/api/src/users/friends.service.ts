import { Inject, Injectable } from '@nestjs/common';
import type { Db, Friendship, User } from '@watchalong/db';
import { publicUser, type PublicUser } from '../auth/auth.service.js';
import { fail } from '../common/http.js';
import { DB } from '../tokens.js';

/** The pair in canonical order (matches the friendships_ordered_pair CHECK). */
export function pair(a: string, b: string): { userLowId: string; userHighId: string } {
  return a < b ? { userLowId: a, userHighId: b } : { userLowId: b, userHighId: a };
}

export interface FriendLists {
  friends: PublicUser[];
  incoming: PublicUser[];
  outgoing: PublicUser[];
  blocked: PublicUser[];
}

export type RequestOutcome = 'requested' | 'accepted' | 'already-friends' | 'already-requested';

@Injectable()
export class FriendsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(me: string): Promise<FriendLists> {
    const rows = await this.db.friendship.findMany({
      where: { OR: [{ userLowId: me }, { userHighId: me }] },
      include: { userLow: true, userHigh: true },
      orderBy: { createdAt: 'desc' },
    });
    const lists: FriendLists = { friends: [], incoming: [], outgoing: [], blocked: [] };
    for (const row of rows) {
      const other: User = row.userLowId === me ? row.userHigh : row.userLow;
      if (other.deletedAt !== null) continue;
      const mine = row.requesterId === me;
      if (row.status === 'accepted') lists.friends.push(publicUser(other));
      else if (row.status === 'pending')
        (mine ? lists.outgoing : lists.incoming).push(publicUser(other));
      else if (mine) lists.blocked.push(publicUser(other));
    }
    return lists;
  }

  async request(me: string, username: string): Promise<RequestOutcome> {
    const target = await this.db.user.findFirst({
      where: { username: username.toLowerCase(), deletedAt: null },
    });
    if (target === null || target.id === me) fail('NOT_FOUND', 'No such user.');
    if (target.isGuest) fail('FORBIDDEN', 'Guests cannot be added as friends.');
    const existing = await this.find(me, target.id);
    if (existing === null) {
      await this.db.friendship.create({
        data: { ...pair(me, target.id), requesterId: me, status: 'pending' },
      });
      return 'requested';
    }
    if (existing.status === 'blocked') fail('NOT_FOUND', 'No such user.');
    if (existing.status === 'accepted') return 'already-friends';
    if (existing.requesterId === me) return 'already-requested';
    await this.accept(me, target.id);
    return 'accepted';
  }

  async accept(me: string, otherId: string): Promise<void> {
    const row = await this.find(me, otherId);
    if (row?.status !== 'pending' || row.requesterId === me)
      fail('NOT_FOUND', 'No pending request from this user.');
    await this.db.friendship.update({
      where: { id: row.id },
      data: { status: 'accepted', respondedAt: new Date() },
    });
  }

  /** Declines an incoming request, cancels an outgoing one, or unfriends. */
  async remove(me: string, otherId: string): Promise<void> {
    const row = await this.find(me, otherId);
    if (row === null || row.status === 'blocked') fail('NOT_FOUND');
    await this.db.friendship.delete({ where: { id: row.id } });
  }

  async block(me: string, otherId: string): Promise<void> {
    if (otherId === me) fail('BAD_MESSAGE', 'You cannot block yourself.');
    const other = await this.db.user.findUnique({ where: { id: otherId } });
    if (other === null) fail('NOT_FOUND');
    const row = await this.find(me, otherId);
    if (row?.status === 'blocked') return; // already blocked (by either side): keep the original blocker
    await this.db.friendship.upsert({
      where: { userLowId_userHighId: pair(me, otherId) },
      create: { ...pair(me, otherId), requesterId: me, status: 'blocked' },
      update: { requesterId: me, status: 'blocked', respondedAt: new Date() },
    });
  }

  async unblock(me: string, otherId: string): Promise<void> {
    const row = await this.find(me, otherId);
    if (row?.status !== 'blocked' || row.requesterId !== me) fail('NOT_FOUND');
    await this.db.friendship.delete({ where: { id: row.id } });
  }

  private find(a: string, b: string): Promise<Friendship | null> {
    return this.db.friendship.findUnique({ where: { userLowId_userHighId: pair(a, b) } });
  }
}
