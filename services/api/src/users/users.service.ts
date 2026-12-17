import { Inject, Injectable } from '@nestjs/common';
import { USERNAME_PATTERN, isUniqueViolation, type Db, type User } from '@watchalong/db';
import { z } from 'zod';
import { publicUser, type PublicUser } from '../auth/auth.service.js';
import { fail } from '../common/http.js';
import { DB } from '../tokens.js';

export const PLATFORMS = [
  'netflix',
  'prime',
  'disney',
  'hotstar',
  'youtube',
  'jiocinema',
  'sonyliv',
  'zee5',
  'apple',
  'crunchyroll',
  'other',
] as const;

export const UpdateProfile = z
  .object({
    displayName: z.string().trim().min(1).max(50),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(USERNAME_PATTERN, '3–20 lowercase letters, digits or _'),
    avatarUrl: z
      .url({ protocol: /^https$/ })
      .max(500)
      .nullable(),
    region: z.string().regex(/^[A-Z]{2}$/, 'ISO country code, e.g. IN'),
    platforms: z
      .array(z.enum(PLATFORMS))
      .max(PLATFORMS.length)
      .transform((p) => [...new Set(p)]),
    settings: z
      .record(z.string(), z.json())
      .refine((s) => JSON.stringify(s).length <= 8_000, 'too large'),
  })
  .partial()
  .strict();
export type UpdateProfile = z.output<typeof UpdateProfile>;

export interface Profile extends PublicUser {
  email: string | null;
  region: string;
  platforms: string[];
  settings: unknown;
  createdAt: Date;
}

export const profile = (user: User): Profile => ({
  ...publicUser(user),
  email: user.email,
  region: user.region,
  platforms: user.platforms,
  settings: user.settings,
  createdAt: user.createdAt,
});

/** Drops undefined keys (exactOptionalPropertyTypes-friendly partial updates). */
export function definedOnly<T extends Record<string, unknown>>(
  value: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

/** Users blocked by, or blocking, `userId`. */
export async function blockedIds(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db.friendship.findMany({
    where: { status: 'blocked', OR: [{ userLowId: userId }, { userHighId: userId }] },
    select: { userLowId: true, userHighId: true },
  });
  return new Set(rows.map((r) => (r.userLowId === userId ? r.userHighId : r.userLowId)));
}

@Injectable()
export class UsersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async me(userId: string): Promise<Profile> {
    const user = await this.db.user.findFirst({ where: { id: userId, deletedAt: null } });
    if (user === null) fail('UNAUTHENTICATED');
    return profile(user);
  }

  async update(userId: string, changes: UpdateProfile): Promise<Profile> {
    try {
      const user = await this.db.user.update({
        where: { id: userId },
        data: definedOnly({ ...changes, settings: changes.settings }),
      });
      return profile(user);
    } catch (error) {
      if (isUniqueViolation(error)) fail('CONFLICT', 'That username is taken.');
      throw error;
    }
  }

  /** Public profile; hidden (404) across a block in either direction. */
  async byUsername(viewerId: string, username: string): Promise<PublicUser> {
    const user = await this.db.user.findFirst({
      where: { username: username.toLowerCase(), deletedAt: null },
    });
    if (user === null || (await blockedIds(this.db, viewerId)).has(user.id)) fail('NOT_FOUND');
    return publicUser(user);
  }
}
