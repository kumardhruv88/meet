import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { PushRepository, type Db, type PushTarget } from '@watchalong/db';
import * as webpushModule from 'web-push';
import { DB, ENV } from '../tokens.js';

export interface PushPayload {
  title: string;
  body: string;
  /** Opened when the notification is clicked (an app path like `/r/abc-defg-hij`). */
  url: string;
  /** Same-tag notifications replace each other instead of stacking. */
  tag?: string;
}

/** CommonJS module: Node puts it on `default`, some loaders spread it (both handled). */
export const webpush: typeof webpushModule =
  (webpushModule as typeof webpushModule & { default?: typeof webpushModule }).default ??
  webpushModule;

/** Messages to a sleeping phone are kept by the push service for up to an hour. */
const TTL_SECONDS = 60 * 60;

/**
 * Web Push (docs/07 §7) with VAPID: no third-party account, the browser's own
 * push service (FCM, Mozilla, Apple) delivers. Off when no keys are configured.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly subs: PushRepository;
  readonly enabled: boolean;

  constructor(
    @Inject(DB) db: Db,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.subs = new PushRepository(db);
    this.enabled = env.VAPID_PUBLIC_KEY !== undefined && env.VAPID_PRIVATE_KEY !== undefined;
  }

  publicKey(): string | null {
    return this.enabled ? (this.env.VAPID_PUBLIC_KEY ?? null) : null;
  }

  subscribe(userId: string, target: PushTarget): Promise<void> {
    return this.subs.save(userId, target);
  }

  unsubscribe(userId: string, endpoint: string): Promise<void> {
    return this.subs.remove(userId, endpoint);
  }

  async subscribed(userId: string): Promise<boolean> {
    return (await this.subs.count(userId)) > 0;
  }

  /** Sends to every browser of these users; returns how many deliveries succeeded. */
  async notify(userIds: string[], payload: PushPayload): Promise<number> {
    if (!this.enabled) return 0;
    const targets = await this.subs.forUsers([...new Set(userIds)]);
    const body = JSON.stringify(payload);
    let sent = 0;
    await Promise.all(
      targets.map(async (target) => {
        try {
          await this.deliver(target, body);
          sent += 1;
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) await this.subs.forget(target.endpoint);
          else this.logger.warn({ err: error, status }, 'Push delivery failed');
        }
      }),
    );
    return sent;
  }

  /** One encrypted delivery (separate so tests can observe it without a push service). */
  protected async deliver(target: PushTarget, body: string): Promise<void> {
    await webpush.sendNotification(target, body, {
      TTL: TTL_SECONDS,
      urgency: 'high',
      vapidDetails: {
        subject: this.env.VAPID_SUBJECT,
        publicKey: this.env.VAPID_PUBLIC_KEY ?? '',
        privateKey: this.env.VAPID_PRIVATE_KEY ?? '',
      },
    });
  }
}
