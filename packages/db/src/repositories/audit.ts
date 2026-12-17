import type { AuditLog } from '../generated/client.js';
import type { Db } from '../client.js';

/** Known audit actions; free-form strings are rejected at compile time. */
export type AuditAction =
  | 'room.created'
  | 'room.archived'
  | 'room.locked'
  | 'room.unlocked'
  | 'member.role_changed'
  | 'member.banned'
  | 'member.unbanned'
  | 'member.chat_muted'
  | 'message.reports_resolved'
  | 'user.deleted';

export interface AuditEntry {
  action: AuditAction;
  actorId?: string | null;
  roomId?: string | null;
  data?: AuditData;
}

export type AuditJson = string | number | boolean | null | readonly AuditJson[] | AuditData;
/** JSON payload of an audit entry. */
export interface AuditData {
  readonly [key: string]: AuditJson;
}
/** The main client or a transaction client (`db.$transaction(async (tx) => ...)`). */
type Writer = Pick<Db, 'auditLog'>;

export class AuditRepository {
  constructor(private readonly db: Db) {}

  /** Records an entry; pass a transaction client to commit it with the change it describes. */
  record(entry: AuditEntry, tx: Writer = this.db): Promise<AuditLog> {
    return tx.auditLog.create({
      data: {
        action: entry.action,
        actorId: entry.actorId ?? null,
        roomId: entry.roomId ?? null,
        data: entry.data ?? {},
      },
    });
  }

  /** Newest first; page with `before` = the oldest `at` already shown. */
  listForRoom(
    roomId: string,
    options: { limit?: number; before?: Date } = {},
  ): Promise<AuditLog[]> {
    return this.db.auditLog.findMany({
      where: { roomId, ...(options.before === undefined ? {} : { at: { lt: options.before } }) },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(options.limit ?? 50, 1), 200),
    });
  }

  /** Retention job: deletes entries older than `cutoff` (docs/08 §4: 1 year). */
  async deleteOlderThan(cutoff: Date): Promise<number> {
    const { count } = await this.db.auditLog.deleteMany({ where: { at: { lt: cutoff } } });
    return count;
  }
}
