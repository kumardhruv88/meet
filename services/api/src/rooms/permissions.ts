import type { RoomRole } from '@watchalong/db';

/** Room permission matrix (docs/12): who may do what, by role. */
export const ROOM_PERMISSIONS = {
  'room.update': ['host', 'cohost'],
  'room.lock': ['host', 'cohost'],
  'room.delete': ['host'],
  'member.admit': ['host', 'cohost'],
  'member.remove': ['host', 'cohost'],
  'member.mute': ['host', 'cohost'],
  'member.setRole': ['host'],
  'media.screenShare': ['host', 'cohost', 'member'],
  /** Schedule watch parties for the room. */
  'party.schedule': ['host', 'cohost', 'member'],
  /** Delete anyone's chat message (authors can always delete their own). */
  'message.deleteAny': ['host', 'cohost'],
} as const satisfies Record<string, readonly RoomRole[]>;

export type RoomAction = keyof typeof ROOM_PERMISSIONS;

const RANK: Record<RoomRole, number> = { host: 3, cohost: 2, member: 1, guest: 0 };

export function can(role: RoomRole | null | undefined, action: RoomAction): boolean {
  return (
    role !== null &&
    role !== undefined &&
    (ROOM_PERMISSIONS[action] as readonly RoomRole[]).includes(role)
  );
}

/** Moderation only works downwards: a cohost cannot kick another cohost or the host. */
export function outranks(actor: RoomRole, target: RoomRole): boolean {
  return RANK[actor] > RANK[target];
}
