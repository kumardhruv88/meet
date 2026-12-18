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

CI runs a scaled-down profile (200 sockets, 60 msg/s, 50 joins/s) with the same thresholds: a
hosted runner has 4 vCPUs shared by k6, the API, Postgres, Redis and Toxiproxy, and k6's own
JavaScript VUs skew latency long before the API does. For the full doc 14 targets (10k sockets,
200 msg/s), run the workflow with larger inputs on a self-hosted runner or against staging, with
k6 on a separate machine from the API.

Knobs (k6 `-e`): `API_URL`, `USERS` (path to the seeded tokens), `SOCKETS`,
`ROOM_SIZE`, `CHAT_RATE`, `HOLD_S`, `JOIN_RATE`, `JOIN_USERS`, `DURATION`.

The API must run with `RATE_LIMITS=off` (refused in production), and the seed
needs the same `JWT_PRIVATE_KEY` as the API:

    node services/api/dist/load-seed.js --users 400 > load/users.json
