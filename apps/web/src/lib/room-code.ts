import { RoomSlug } from '@watchalong/protocol';

/** Pulls `abc-defg-hij` out of a pasted code, "ABC DEFG HIJ", or a full invite link. */
export function extractRoomSlug(input: string): string | null {
  const compact = input.trim().toLowerCase();
  const fromLink = /([a-z0-9]{3})-([a-z0-9]{4})-([a-z0-9]{3})(?![a-z0-9])/.exec(compact);
  const candidate = fromLink
    ? `${fromLink[1] ?? ''}-${fromLink[2] ?? ''}-${fromLink[3] ?? ''}`
    : compact.replace(/[^a-z0-9]/g, '').replace(/^(.{3})(.{4})(.{3})$/, '$1-$2-$3');
  return RoomSlug.safeParse(candidate).success ? candidate : null;
}
