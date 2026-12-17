import type { PublicUser } from '../../lib/api';

export type RoomRole = 'host' | 'cohost' | 'member' | 'guest';

/** `GET /v1/rooms` row (RoomView in the API). */
export interface RoomSummary {
  id: string;
  slug: string;
  name: string;
  type: 'instant' | 'persistent';
  access: 'link' | 'invite' | 'knock';
  locked: boolean;
  ownerId: string;
  createdAt: string;
  myRole: RoomRole | null;
}

export interface FriendLists {
  friends: PublicUser[];
  incoming: PublicUser[];
  outgoing: PublicUser[];
  blocked: PublicUser[];
}
