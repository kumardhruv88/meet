# 14 — Testing & QA Strategy

The bar: **tested like a real product**. Every merge to `main` passes lint, types, unit, integration, E2E and security checks. Media quality has its own automated tests, because "it works" is not enough for audio and video.

## 1. Test pyramid

| Layer              | Tooling (all free)                                                                                                         | Scope                                                                                             | Gate                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Static             | TypeScript strict, ESLint (typescript-eslint strict, react-hooks, jsx-a11y), Prettier                                      | Everything                                                                                        | CI blocks on any error                                         |
| Unit               | **Vitest**                                                                                                                 | Pure logic: sync engine, permission matrix, room reducer, game rules, protocol schemas, utilities | ≥ 90 % line coverage on `packages/*`, ≥ 80 % on services       |
| Property-based     | **fast-check**                                                                                                             | Sync drift convergence, game invariants, chat ordering/dedupe                                     | Part of unit suite                                             |
| Component          | Vitest + Testing Library + jsdom                                                                                           | UI components, stores, hooks                                                                      | ≥ 75 % on web logic (`apps/web/src/{lib,realtime}`)            |
| Integration (API)  | Vitest + **PGlite** locally / real Postgres + Redis service containers in CI + Supertest                                   | REST endpoints, WS gateway, DB queries, migrations, queues                                        | All endpoints covered (happy + auth + validation + rate limit) |
| Contract           | Shared zod schemas + generated tests                                                                                       | Client/server event compatibility                                                                 | Fails on breaking change                                       |
| E2E                | **Playwright** (Chromium, Firefox, WebKit) with `--use-fake-device-for-media-stream` + `--use-file-for-fake-audio-capture` | Real user journeys across 2–4 browser contexts                                                    | Critical flows (list below) on every PR                        |
| Media quality      | Playwright + WebRTC `getStats()` + audio analysis (§3)                                                                     | Bitrate, stereo, lip-sync, freezes                                                                | Thresholds below                                               |
| Network chaos      | Linux `tc netem` / Toxiproxy in CI containers                                                                              | Loss, jitter, bandwidth caps, disconnects                                                         | Nightly                                                        |
| Load               | **k6** (WS + HTTP), LiveKit `lk load-test` CLI                                                                             | Rooms, chat throughput, SFU capacity                                                              | Before each release                                            |
| Security           | gitleaks, CodeQL, pnpm audit, Trivy, OWASP ZAP baseline                                                                    | Code, deps, images, staging app                                                                   | Block on high/critical                                         |
| Accessibility      | axe-core (Playwright), Lighthouse CI                                                                                       | Every page                                                                                        | 0 serious/critical violations                                  |
| Visual regression  | Playwright screenshots (`toHaveScreenshot`)                                                                                | Design-system components, key screens                                                             | Reviewed diffs                                                 |
| Manual exploratory | Test charters per release                                                                                                  | Real devices, real streaming sites                                                                | Release checklist                                              |

Coverage gates are enforced per area in the root `vitest.config.ts`: `packages/*` and `services/*` at 90 % lines/functions/statements and 85 % branches, web logic at 75 %. Web UI components that wrap media and layout are proven by the Playwright journeys below rather than a unit coverage number.

## 2. Critical E2E journeys (run on every PR)

1. Sign up (magic link via Mailpit API) → create room → copy link.
2. Guest joins via link → lobby → host admits → both see each other's (fake) cams and hear (fake) audio.
3. Paste a YouTube link → both clients load the embed → host plays → viewer's position within 300 ms → host seeks → viewer follows.
4. Chat: send, edit, delete, react, spoiler reveal, reconnect mid-conversation (offline queue flush), no duplicates.
5. Screen share: publish fake display track with stereo test audio → viewer receives 2 audio channels, Opus fmtp contains `stereo=1`, `usedtx=0`.
6. Host controls: mute all, kick, lock room; kicked user can't rejoin.
7. Ludo: 2 players play a seeded game to a known state.
8. Watchlist: add, vote, reorder, start party from item.
9. Accessibility: keyboard-only join and control.

## 3. Media quality tests (automated)

| Test                                | Method                                                                                                                            | Pass threshold                                            |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **Stereo preserved**                | Fake capture plays a file with a 440 Hz tone on L and 880 Hz on R; receiver runs FFT on each channel via Web Audio `AnalyserNode` | L/R separation ≥ 20 dB                                    |
| **No speech processing on content** | Inject a music clip; compare received RMS envelope to source                                                                      | No AGC pumping (envelope correlation ≥ 0.95)              |
| **Bitrate**                         | `getStats()` outbound-rtp audio `bytesSent` delta                                                                                 | Content audio ≥ 120 kbps sustained                        |
| **Lip-sync**                        | Fake video with flash frames + audio beeps at the same timestamps; receiver detects both                                          | Offset within ±45 ms                                      |
| **Freeze rate**                     | `freezeCount`, `totalFreezesDuration` under 2 % loss netem                                                                        | < 1 freeze > 200 ms per 5 min                             |
| **Audio concealment**               | `concealedSamples / totalSamplesReceived` under 2 % loss                                                                          | < 0.5 %                                                   |
| **Sync drift**                      | 4 browser contexts, Embed/Direct sync, 10 min with random seeks and netem jitter                                                  | p95 drift < 150 ms, converges < 3 s after seek            |
| **Reconnect**                       | Drop network 5 s, restore                                                                                                         | Media resumes < 3 s, sync re-converges, no duplicate chat |
| **Join time**                       | Click → first remote frame                                                                                                        | p75 < 3 s on CI runner                                    |

## 4. Sync engine verification (unit + simulation)

A deterministic **simulator** (`packages/sync-engine/sim`) models N clients with configurable clock skew (±500 ms), RTT (20–400 ms), jitter, playback start latency and buffering events. It runs thousands of randomized scenarios (fast-check) and asserts:

- drift converges below 150 ms within 5 s with no oscillation (no ping-pong seeking)
- no client seeks more than twice per minute in steady state
- buffering barrier always releases (no deadlock) when clients recover or time out

## 5. Load & capacity targets

| Scenario        | Target                                                      |
| --------------- | ----------------------------------------------------------- |
| WS gateway      | 10k concurrent sockets per node, p95 event fan-out < 100 ms |
| Chat            | 200 msg/s per room burst, 0 loss, 0 duplicates              |
| Room joins      | 50 joins/s sustained                                        |
| SFU (single VM) | 30 rooms × 6 participants with content + cams; CPU < 70 %   |

## 6. Manual release checklist (per release)

- [ ] Sync Mode adapters smoke-tested on each real service with real accounts (Netflix, Prime, Disney+/Hotstar, YouTube, JioCinema)
- [ ] Screen share with tab audio on Chrome/Edge (Windows + macOS), window audio on Windows
- [ ] Desktop app: app-audio capture (VLC, a game), local MKV file
- [ ] Bluetooth headset, wired headphones, laptop speakers (bleed detection)
- [ ] Mobile web: YouTube sync, chat, cams
- [ ] Network: hotel/corporate Wi-Fi (TURN/TLS path), 4G hotspot, Wi-Fi → 4G handover
- [ ] Accessibility: NVDA + VoiceOver pass on join flow and room
- [ ] Go Live to a test Twitch/YouTube channel (doc 17)

## 7. Bug process

- Severity: **S1** (data loss, security, calls broken) is a hotfix within 24 h; **S2** (major feature broken) goes in the next release; **S3/S4** are backlog.
- Every fixed bug gets a regression test at the lowest layer that reproduces it.
- Flaky tests are quarantined within a day and fixed within a week (tracked label).

## 8. Definition of Done (every task)

- [ ] Code + tests (unit/integration/E2E as applicable) merged with CI green
- [ ] No new lint/type errors; coverage not reduced
- [ ] Accessibility checked (axe) for UI changes
- [ ] Docs updated (API/event changes reflected in `packages/protocol` + docs)
- [ ] Feature flag for risky features; telemetry added
- [ ] Reviewed (self-review checklist at minimum for solo work)
