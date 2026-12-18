/* global __ENV, open */
// Shared helpers for the k6 scripts. Plain JS: k6 runs it, not Node.
import http from 'k6/http';
import { SharedArray } from 'k6/data';

export const API = (__ENV.API_URL || 'http://localhost:4000').replace(/\/$/, '');
export const ROOM_SIZE = Number(__ENV.ROOM_SIZE || 20);

/** Access tokens from `node dist/load-seed.js` (one user each). */
export const TOKENS = new SharedArray(
  'tokens',
  () => JSON.parse(open(__ENV.USERS || './users.json')).tokens,
);

export const auth = (token) => ({
  headers: { authorization: `Bearer ${token}` },
  tags: {},
});

export function call(method, path, token, body, name) {
  const params = auth(token);
  params.tags.name = name || path;
  // The API rejects an empty body sent as JSON, so only label real bodies.
  if (body !== undefined) params.headers['content-type'] = 'application/json';
  return http.request(
    method,
    `${API}${path}`,
    body === undefined ? null : JSON.stringify(body),
    params,
  );
}

/**
 * Groups the seeded users into rooms of ROOM_SIZE: the first of each group
 * creates the room, everyone joins. Returns one slug per room.
 */
export function makeRooms(userCount) {
  const slugs = [];
  for (let start = 0; start + 1 < userCount; start += ROOM_SIZE) {
    const created = call(
      'POST',
      '/v1/rooms',
      TOKENS[start],
      { name: `Load ${start / ROOM_SIZE}`, settings: { maxParticipants: 50 } },
      'POST /v1/rooms',
    );
    if (created.status !== 201) throw new Error(`room create ${created.status}: ${created.body}`);
    const slug = created.json('slug');
    const end = Math.min(userCount, start + ROOM_SIZE);
    const joins = [];
    for (let i = start; i < end; i++) {
      joins.push(['POST', `${API}/v1/rooms/${slug}/join`, null, auth(TOKENS[i])]);
    }
    for (const res of http.batch(joins)) {
      if (res.status !== 200) throw new Error(`join ${res.status}: ${res.body}`);
    }
    slugs.push(slug);
  }
  return slugs;
}
