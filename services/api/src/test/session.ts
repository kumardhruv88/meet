import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Db } from '@watchalong/db';
import { AccessTokens } from '../auth/access-tokens.js';

/** Creates a user directly and returns an authenticated request helper for it. */
export async function actAs(app: NestFastifyApplication, db: Db, username: string, guest = false) {
  const user = await db.user.create({ data: { username, displayName: username, isGuest: guest } });
  const token = await app.get(AccessTokens).sign({ sub: user.id, guest });
  const fastify = app.getHttpAdapter().getInstance();
  const call = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT',
    url: string,
    payload?: object,
  ) =>
    fastify.inject({
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
      ...(payload ? { payload } : {}),
    });
  return { user, call, token };
}
