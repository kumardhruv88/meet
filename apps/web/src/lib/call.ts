/** Pure call-room rules shared by the call UI (mirrors the API permission matrix). */

export type Role = 'host' | 'cohost' | 'member' | 'guest';

const RANK: Record<Role, number> = { host: 3, cohost: 2, member: 1, guest: 0 };
const ROLES = new Set<string>(Object.keys(RANK));

export const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && ROLES.has(value);

/** Role from a LiveKit participant's metadata (`{"role":"host"}`), guest when unreadable. */
export function roleFromMetadata(metadata: string | undefined): Role {
  if (metadata === undefined || metadata === '') return 'guest';
  try {
    const role = (JSON.parse(metadata) as { role?: unknown }).role;
    return isRole(role) ? role : 'guest';
  } catch {
    return 'guest';
  }
}

export const canModerate = (role: Role | null) => role === 'host' || role === 'cohost';
export const canSetRoles = (role: Role | null) => role === 'host';
/** Moderation only works downwards: a cohost cannot act on another cohost or the host. */
export const outranks = (actor: Role | null, target: Role) =>
  actor !== null && RANK[actor] > RANK[target];

/** Columns for an even grid of `count` tiles on a wide or narrow stage. */
export function gridColumns(count: number, narrow: boolean): number {
  if (count <= 1) return 1;
  if (narrow) return count <= 4 ? 1 : 2;
  if (count <= 4) return 2;
  if (count <= 9) return 3;
  return 4;
}

/** Elapsed call time as m:ss or h:mm:ss. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${s}` : `${String(m)}:${s}`;
}
