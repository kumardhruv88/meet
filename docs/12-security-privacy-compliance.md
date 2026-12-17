# 12 — Security, Privacy & Compliance

## 1. Threat model (STRIDE summary)

| Threat          | Example                                                   | Mitigation                                                                                                                                                           |
| --------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spoofing        | Join a room as someone else; forge WS events              | OIDC/magic link, short-lived ES256 JWTs, single-use WS tickets, LiveKit tokens bound to identity + room                                                              |
| Tampering       | Client sends fake `sync.cmd` or game move                 | Server-authoritative actor; permission matrix check on every command; zod validation                                                                                 |
| Repudiation     | Host denies kicking someone                               | Audit log for all host and moderation actions                                                                                                                        |
| Info disclosure | Room link guessing; seeing card hands; leaked stream keys | 10-char slugs from a 32-char alphabet (~50 bits) + knock/lock options; per-player game views; AES-256-GCM encrypted stream keys, never returned to client after save |
| DoS             | WS floods, room-join storms, TURN abuse                   | Rate limits (Redis), Cloudflare WAF (free), connection caps per IP, TURN credentials time-limited (REST API secret, 1 h TTL)                                         |
| Elevation       | Guest grants self host                                    | Roles only changed via server; LiveKit grants re-issued on role change                                                                                               |
| Zoom-bombing    | Random people joining public links                        | Knock-to-join, waiting room, lock room, remove + ban, regenerate link                                                                                                |

## 2. Authentication & sessions

- Providers: Google, GitHub (free OAuth), email magic link (15 min, single use), guest.
- Access JWT 15 min; refresh tokens rotated on each use, with **reuse detection** (reuse revokes the whole session family).
- Passwordless only: no password storage.
- CSRF: refresh cookie is `SameSite=Lax`; state-changing REST uses the Bearer header (not cookies), so classic CSRF doesn't apply.

## 3. Authorization matrix (room)

| Action                       | Host | Co-host       | Member                             | Guest             |
| ---------------------------- | ---- | ------------- | ---------------------------------- | ----------------- |
| Control playback             | ✅   | ✅            | config (default ✅ in small rooms) | config            |
| Share screen / start content | ✅   | ✅            | config                             | ❌ default        |
| Start game / go live         | ✅   | ✅            | config / ❌                        | ❌                |
| Mute others / kick / ban     | ✅   | ✅ (not host) | ❌                                 | ❌                |
| Change roles, lock, end room | ✅   | ❌            | ❌                                 | ❌                |
| Chat / react                 | ✅   | ✅            | ✅                                 | ✅ (unless muted) |

Implemented as one pure function `can(role, action, roomSettings)`, exhaustively unit-tested (every role × action × setting).

## 4. Transport & data security

- TLS 1.2+ everywhere (Caddy/Cloudflare); HSTS preload.
- WebRTC media: DTLS-SRTP (mandatory in WebRTC). The SFU can technically see media in v1. **Optional E2EE** (LiveKit E2EE via Insertable Streams, SFrame) for private rooms in P2. Not compatible with server-side egress or recording.
- At rest: database disk encryption (provider default), encrypted secrets columns (stream keys), object storage SSE.
- Secrets: GitHub Actions secrets + `.env` never committed; `gitleaks` in CI and pre-commit.

## 5. Application security controls

- Input validation with zod at every boundary (REST, WS, webhooks).
- Output encoding by React; strict **CSP**: `default-src 'self'; frame-src youtube.com player.vimeo.com player.twitch.tv; connect-src 'self' wss://rt… wss://*.livekit…; img-src 'self' data: image.tmdb.org media.tenor.com …`.
- SSRF guard for link unfurling (DNS resolution check against private ranges, re-check after redirects).
- File uploads: content-type sniffing, size limits, image re-encoding (strips EXIF/GPS), separate domain.
- Dependency security: Dependabot, `pnpm audit`, CodeQL (free for public repos), Trivy container scans.
- OWASP ASVS Level 2 as the checklist; OWASP ZAP baseline scan in CI against staging.

## 6. Privacy

- **Data minimization**: no reading of streaming-page content beyond player state and title metadata; no browsing history.
- Extension: requests host permissions **only** for supported domains; privacy policy published; no analytics in the extension's content scripts.
- Analytics: self-hosted/free PostHog with IP anonymization; opt-out; no third-party ad trackers.
- User rights: export (JSON of profile, lists, own messages), delete account (30-day hard delete), cookie consent where required.

## 7. Compliance

| Regulation              | What we do                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GDPR** (EU/UK)        | Lawful basis (contract/consent), DPA with processors, RoPA, DSAR flow, EU data region option                                                      |
| **India DPDP Act 2023** | Consent notices, data principal rights, grievance officer, Indian region storage for Indian users by default                                      |
| **COPPA / age**         | 13+ (16+ in EU states that require it); age gate at signup; no targeted ads                                                                       |
| **Copyright**           | No DRM circumvention (doc 03); DMCA/IT Rules notice-and-takedown for public rooms and uploads; repeat-infringer policy                            |
| **Gambling**            | Card games use chips only: no purchase, no cash-out, no prizes                                                                                    |
| **Accessibility**       | WCAG 2.2 AA (EU Accessibility Act 2025)                                                                                                           |
| **Platform ToS**        | Extension store policies (Chrome Web Store, AMO, Safari); streaming-service ToS legal review per adapter; Twitch/YouTube/Kick ToS for restreaming |
