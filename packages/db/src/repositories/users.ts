import { randomBytes } from 'node:crypto';
import type { Db } from '../client.js';
import { retryOnUniqueViolation } from '../errors.js';
import type { AuthProvider, User } from '../generated/client.js';
import { normalizeEmail, usernameBase, withSuffix } from '../usernames.js';
import type { AuditRepository } from './audit.js';

export type RandomBytes = (bytes: Uint8Array<ArrayBuffer>) => Uint8Array;
const cryptoRandom: RandomBytes = (bytes) => {
  bytes.set(randomBytes(bytes.length));
  return bytes;
};

export interface IdentityInput {
  provider: AuthProvider;
  providerSub: string;
  email?: string | null;
  displayName: string;
  avatarUrl?: string | null;
}

/** Guests expire after this long unless converted (docs/08). */
export const GUEST_TTL_MS = 24 * 60 * 60 * 1000;
const USERNAME_ATTEMPTS = 5;

export class UsersRepository {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditRepository,
    private readonly random: RandomBytes = cryptoRandom,
  ) {}

  findById(id: string): Promise<User | null> {
    return this.db.user.findFirst({ where: { id, deletedAt: null } });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.db.user.findFirst({ where: { email: normalizeEmail(email), deletedAt: null } });
  }

  async findByIdentity(provider: AuthProvider, providerSub: string): Promise<User | null> {
    const identity = await this.db.authIdentity.findUnique({
      where: { provider_providerSub: { provider, providerSub } },
      include: { user: true },
    });
    return identity?.user.deletedAt === null ? identity.user : null;
  }

  /** Guest account with a generated `guest_xxxx` username. */
  createGuest(displayName: string): Promise<User> {
    return retryOnUniqueViolation(
      () =>
        this.db.user.create({
          data: {
            username: withSuffix('guest', this.random, 8),
            displayName: displayName.trim(),
            isGuest: true,
          },
        }),
      USERNAME_ATTEMPTS,
    );
  }

  /**
   * Signs in through an identity: returns its user, links the identity to an
   * existing account with the same verified email, or creates a new account.
   */
  async upsertFromIdentity(input: IdentityInput): Promise<{ user: User; created: boolean }> {
    const existing = await this.findByIdentity(input.provider, input.providerSub);
    if (existing !== null) return { user: existing, created: false };

    const email =
      input.email === undefined || input.email === null ? null : normalizeEmail(input.email);
    const byEmail = email === null ? null : await this.findByEmail(email);
    if (byEmail !== null) {
      await this.db.authIdentity.create({
        data: { userId: byEmail.id, provider: input.provider, providerSub: input.providerSub },
      });
      return { user: byEmail, created: false };
    }

    const base = usernameBase(email?.split('@')[0] ?? input.displayName);
    let attempt = 0;
    const user = await retryOnUniqueViolation(() => {
      attempt++;
      const username = attempt === 1 ? base : withSuffix(base, this.random);
      return this.db.user.create({
        data: {
          username,
          displayName: input.displayName.trim(),
          email,
          avatarUrl: input.avatarUrl ?? null,
          identities: { create: { provider: input.provider, providerSub: input.providerSub } },
        },
      });
    }, USERNAME_ATTEMPTS);
    return { user, created: true };
  }

  /** Soft delete: hides the account, revokes every session, frees the email. */
  async softDelete(id: string, now = new Date()): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { deletedAt: now, email: null },
      });
      await tx.authIdentity.deleteMany({ where: { userId: id } });
      await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record({ action: 'user.deleted', actorId: id }, tx);
    });
  }

  /** Retention job: removes guests older than 24 h that own no rooms. */
  async deleteExpiredGuests(now = new Date()): Promise<number> {
    const { count } = await this.db.user.deleteMany({
      where: {
        isGuest: true,
        createdAt: { lt: new Date(now.getTime() - GUEST_TTL_MS) },
        ownedRooms: { none: {} },
      },
    });
    return count;
  }
}
