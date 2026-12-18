# 21 · Security and accessibility audit (step 8.3)

The audit runs on every push in `.github/workflows/security.yml`. Its gate is 0 high or critical
findings and 0 serious accessibility violations.

| Check              | Tool / where                                                       | Gate                        |
| ------------------ | ------------------------------------------------------------------ | --------------------------- |
| Secrets in history | gitleaks                                                           | any finding fails           |
| Dependencies       | `pnpm audit --prod --audit-level high`                             | high/critical fails         |
| Code (SAST)        | CodeQL `security-and-quality`                                      | alerts in Security tab      |
| Container image    | Trivy on the production API image                                  | fixable high/critical fails |
| Running API (DAST) | ZAP baseline against the production image; `.github/zap-rules.tsv` | FAIL rules fail             |
| Production headers | curl assertions in the same job                                    | missing header fails        |
| Accessibility      | axe-core in unit tests (`packages/ui`, `apps/web/src/test/axe.ts`) | any violation fails         |
| Contrast           | design token contrast tests (`packages/ui/src/tokens.test.ts`)     | below WCAG AA fails         |

## OWASP ASVS 4.0 Level 2: where each area is met

| ASVS chapter            | Control in this codebase                                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V2 Authentication       | Passwordless magic links (single use, short TTL) and Google/GitHub OAuth; auth routes rate-limited to 10/min/IP                                                                     |
| V3 Session management   | ES256 access tokens (15 min); refresh token in an `httpOnly`, `secure` (prod), `sameSite=lax` cookie scoped to `/v1/auth`; rotation on refresh; logout revokes                      |
| V4 Access control       | Every room route checks membership and role (`rooms/permissions.ts`); WebSockets need a single-use 60 s ticket                                                                      |
| V5 Validation           | zod on every body, param and WebSocket frame; message size caps; unknown fields rejected (`.strict()`)                                                                              |
| V7 Errors and logging   | RFC 7807 problems without internals; pino redacts auth headers, cookies, passwords and tokens; 5xx go to Sentry with request IDs                                                    |
| V8 Data protection      | Stream keys AES-256-GCM at rest, shown only as `••••last4`; IPs stored as salted hashes; backups encrypted at rest in R2                                                            |
| V9 Communications       | HTTPS only in production (HSTS 2 years, preload); `upgrade-insecure-requests` in the web CSP                                                                                        |
| V10 Malicious code      | Frozen lockfile in CI; install-time build scripts allow-listed (`pnpm-workspace.yaml`); Dependabot updates                                                                          |
| V12 Files and resources | Uploads type- and size-checked; images served from R2 with a separate origin; SSRF-safe fetch (`common/safe-fetch.ts`) blocks private ranges and redirects to them                  |
| V13 API                 | CORS limited to `APP_URL` with credentials; JSON only; per-route rate limits; `/metrics` closed without a token in production                                                       |
| V14 Configuration       | Env schema refuses unsafe production settings (fs storage, missing secrets, `RATE_LIMITS=off`); API CSP `default-src 'none'`; web CSP, `frame-ancestors 'none'`, Permissions-Policy |

## Manual screen reader pass (before each release)

Run with NVDA + Firefox on Windows and VoiceOver + Safari on macOS/iOS. Covers sign-in, creating
and joining a room, the control bar (mute, camera, share, leave), chat (send, reply, reactions),
the watch stage (play/pause/seek announced), the people panel, and one game turn.

| Check                                                 | Expected                                  |
| ----------------------------------------------------- | ----------------------------------------- |
| Every control has a name and state                    | "Mute microphone, toggle button, pressed" |
| New chat messages and join/leave events are announced | polite live region, no focus steal        |
| Dialogs trap focus and return it on close             | Escape closes                             |
| Whole call usable from the keyboard                   | visible focus ring, no traps              |
| Cards, dice and tokens in games have names            | "7♥", "wild draw2", "die, 5"              |
