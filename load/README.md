# Load and chaos tests

These run on GitHub Actions (`.github/workflows/load.yml`), not on a laptop. Nothing
here needs installing locally. Trigger them from the Actions tab ("Load & chaos" →
Run workflow), or push a change under `load/`.

| Script         | What it checks                                                  | docs/14 §5 target                          |
| -------------- | --------------------------------------------------------------- | ------------------------------------------ |
| `ws-fanout.js` | Open sockets, chat burst, fan-out latency, loss and duplicates  | 10k sockets/node, p95 fan-out < 100 ms     |
|                |                                                                 | chat 200 msg/s, 0 lost, 0 duplicated       |
| `joins.js`     | Room joins at a steady rate (membership, LiveKit token, ticket) | 50 joins/s, p95 < 500 ms                   |
| `chaos.sh`     | Redis and Postgres slowed, cut and stalled through Toxiproxy    | `/ready` goes 503, then recovers by itself |

CI runs a scaled-down size (a hosted runner has 4 cores and shares them with
Postgres and Redis). For the full 10k-socket run, use the workflow inputs on a
larger self-hosted runner or a staging server.

Knobs (k6 `-e`): `API_URL`, `USERS` (path to the seeded tokens), `SOCKETS`,
`ROOM_SIZE`, `CHAT_RATE`, `HOLD_S`, `JOIN_RATE`, `JOIN_USERS`, `DURATION`.

The API must run with `RATE_LIMITS=off` (refused in production), and the seed
needs the same `JWT_PRIVATE_KEY` as the API:

    node services/api/dist/load-seed.js --users 400 > load/users.json
