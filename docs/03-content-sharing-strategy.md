# 03 — Content Sharing Strategy (DRM & "sites that don't allow sharing")

This document answers the hardest product question: **how do people watch Netflix, Disney+, Prime, YouTube and the rest together, when some of these sites block screen sharing?**

---

## 1. Why Netflix shows a black screen

Premium services protect video with DRM: **Widevine** (Chrome, Android), **PlayReady** (Edge, Windows), **FairPlay** (Safari, Apple).

- At higher security levels (Widevine L1, PlayReady SL3000) the video is decrypted and decoded inside a **protected hardware path**. The browser and OS mark those frames as protected, and every capture API (`getDisplayMedia`, OBS, Zoom, Meet) receives **black pixels** for that area.
- Mozilla's bug tracker states this directly: _"Windows is currently blocking DRM-protected content from capture. You may see black regions where this content would be."_ Mozilla declined to change this because the behavior is consistent across browsers.
- Audio is often still captured, which is why people "hear Netflix but see black".

Workarounds circulate online: disabling hardware acceleration to drop to software DRM, add-ons that force software DRM, capture-card loops. They all work by **defeating a technological protection measure**.

### Policy decision (final)

> **WatchAlong will never circumvent, weaken, or instruct users to circumvent DRM.**
>
> - Legal exposure: DMCA §1201 (US), EU InfoSoc Directive Art. 6, UK CDPA §296ZA, India Copyright Act §65A.
> - Platform ToS: Netflix, Disney+ and others prohibit public performance and re-transmission.
> - Business risk: as a streaming company, our partner relationships with studios and platforms depend on it.
>
> Support macros will not suggest "turn off hardware acceleration". The UI explains the black screen honestly and offers the legitimate alternative.

---

## 2. The four sharing modes

```mermaid
flowchart TD
    U[User pastes a URL / picks a source] --> D{Source Router}
    D -->|DRM streaming service<br/>Netflix, Disney+, Prime, Max, Hotstar, JioCinema...| S[Mode A: SYNC MODE<br/>each viewer plays on own account]
    D -->|YouTube / Vimeo / Twitch / Dailymotion| Y[Mode A': EMBED SYNC<br/>official embeddable players, no extension]
    D -->|Direct media URL .mp4 .m3u8 .webm, non-DRM| H[Mode A'': HLS/MP4 SYNC<br/>our own player in each client]
    D -->|Local file on host's disk| L[Mode D: LOCAL FILE STREAM<br/>decoded on host, published to SFU]
    D -->|Any other non-DRM website / web game / docs| C[Mode C: CLOUD BROWSER<br/>shared virtual Chromium]
    D -->|Desktop app, game, anything on screen| SS[Mode B: CINEMA SCREEN SHARE<br/>tuned capture to SFU]
```

### Mode A — Sync Mode (streaming services)

**How:** every participant has their own subscription. The **WatchAlong browser extension** (or the desktop app's embedded browser) attaches to the service's HTML5 `<video>` element and:

- reports local state (`playing`, `currentTime`, `buffering`, `rate`) to the room's sync server,
- applies authoritative commands (`play @ t`, `pause @ t`, `seek t`, `rate r`) with clock-compensated timing,
- adds a WatchAlong **side panel** (cams + chat) docked to the page.

**Why it's the right answer for DRM content:** nothing protected is captured or re-transmitted. Each viewer receives the licensed stream on their own entitled account and device, at full native quality (4K/HDR/Atmos where their plan allows), with **zero media bandwidth** on our side. Teleparty works the same way, as did the official Disney+ GroupWatch and Prime Watch Party.

**Requirements and limits:**

- Each viewer needs an account on that service. Show a "who's missing access" check (PRD W-18).
- Regional catalogs differ. Resolve the title ID per viewer and warn on mismatch.
- **Per-site adapters**: each service needs a small adapter (find the video element, detect ads and intros, read the episode ID, handle their custom players such as Netflix's seek API). Adapters live in `packages/sync-engine/adapters/*` and are hot-updatable through remote config, because sites change their DOM.
- Platforms: desktop Chrome, Edge, Firefox and Safari via extension; the desktop app via its embedded browser. **Mobile** cannot run extensions, so on mobile we offer the call + chat companion ("second screen") while the user watches in the native app, with a manual "sync to host" helper. Official partner SDKs are the long-term fix (see §5).

**Initial adapter list (launch):** YouTube, Netflix, Prime Video, Disney+/Hotstar, JioCinema, Max, Hulu, Crunchyroll, Apple TV+ (web), SonyLIV, Zee5, Twitch VOD, Vimeo, Plex Web, Jellyfin Web.

### Mode A' — Embed Sync (YouTube & friends, no extension needed)

YouTube's **IFrame Player API**, Vimeo Player SDK, Twitch Embed and Dailymotion Player API support programmatic play, pause, seek and state events. We render the official embed inside the room and run the same sync engine. Ads play per viewer and the engine handles them as a "buffering" state. **This is the default for YouTube**: works on every device including mobile web, and needs no install.

### Mode A'' — Direct media sync

If a URL points to a plain `.mp4`, `.webm` or non-DRM `.m3u8`/`.mpd`, each client plays it with our player (hls.js / dash.js / Shaka) and syncs. This is the cheapest high-quality path.

### Mode B — Cinema Screen Share

For everything that is on someone's screen and **not** DRM-protected: games, desktop apps, a downloaded video in VLC, a slideshow of holiday photos. Our capture is tuned for movies, not slides (see [05](05-media-pipeline-and-av-quality.md)):

- `contentHint = "motion"`, maintain-framerate degradation, 1080p30/60
- Content audio: **stereo Opus 128–256 kbps, AEC/NS/AGC off, DTX off, RED on**
- A/V sent as one synchronized pair

If the captured frames are detected as protected (a fully black frame while the source is a known DRM domain), the client shows a **"This service protects its video — switch to Sync Mode?"** prompt with one-click switching.

### Mode C — Cloud Browser (shared virtual browser)

A Chromium instance runs in a container in our cluster. Its screen and audio are encoded server-side and published into the room via LiveKit. Everyone sees it and can take turns with mouse and keyboard.

Use cases: browsing together, web games (skribbl-style, chess sites), non-DRM video sites without public player APIs, reading a Reddit thread together, shopping together.

**Rules:**

- DRM playback is disabled in the cloud browser (no Widevine CDM shipped). Streaming-service domains are on a **blocklist** that redirects users to Sync Mode. This keeps us out of the "public performance" problem and the ToS problem that hurt other virtual-browser products.
- Metered: free tier 2 h/month, Pro more. Pre-warmed pool; sessions auto-stop when idle for 5 min.
- Isolation: ephemeral container per session, no persistent cookies unless the user opts into a "profile", egress through a filtering proxy, no access to the internal network.

### Mode D — Local File Stream

The host selects a file they own (home video, personal rip, a public-domain film, an indie film). The client decodes it (HTML5 `<video>` + `captureStream()`, or the desktop app via FFmpeg) and publishes **content video + stereo audio** tracks to the SFU. Subtitles (`.srt`/`.vtt`) are sent as timed data messages, so each viewer can toggle and restyle them locally.

Phase 2 option: _"Everyone has the file"_ mode (SyncPlay-style). If all viewers have the same file (hash match), sync playback only, with zero bandwidth and full quality.

---

## 3. Source Router — decision logic

```ts
function routeSource(input: SourceInput, room: RoomCaps): SharingMode {
  if (input.kind === 'file') return 'LOCAL_FILE';
  if (input.kind === 'screen') return 'SCREEN_SHARE';

  const site = siteRegistry.match(input.url); // remote-config registry
  if (site?.drm && site.syncAdapter) return 'SYNC_EXTENSION';
  if (site?.embedApi) return 'EMBED_SYNC'; // YouTube, Vimeo, Twitch
  if (isDirectMedia(input.url)) return 'DIRECT_SYNC'; // mp4/hls/dash non-DRM
  if (site?.drm && !site.syncAdapter) return 'UNSUPPORTED_DRM'; // explain + request adapter
  if (room.plan.cloudBrowser) return 'CLOUD_BROWSER';
  return 'SCREEN_SHARE'; // fallback with guidance
}
```

The **site registry** is a versioned JSON in remote config: `{ domain, drm, syncAdapter, embedApi, regions, notes }`. It can be updated without an app release.

---

## 4. Platform support matrix (launch target)

| Source                                  | Recommended mode  | Web (Chrome/Edge)        | Firefox       | Safari           | Desktop app   | Mobile web      |
| --------------------------------------- | ----------------- | ------------------------ | ------------- | ---------------- | ------------- | --------------- |
| YouTube                                 | Embed Sync        | ✅                       | ✅            | ✅               | ✅            | ✅              |
| Netflix                                 | Sync (extension)  | ✅                       | ✅            | ✅ (Safari ext.) | ✅            | Companion       |
| Prime Video                             | Sync              | ✅                       | ✅            | ✅               | ✅            | Companion       |
| Disney+ / Hotstar                       | Sync              | ✅                       | ✅            | ✅               | ✅            | Companion       |
| Max / Hulu / JioCinema / SonyLIV / Zee5 | Sync              | ✅                       | ✅            | ⚠️               | ✅            | Companion       |
| Crunchyroll                             | Sync              | ✅                       | ✅            | ⚠️               | ✅            | Companion       |
| Twitch / Vimeo                          | Embed Sync        | ✅                       | ✅            | ✅               | ✅            | ✅              |
| Direct MP4/HLS                          | Direct Sync       | ✅                       | ✅            | ✅               | ✅            | ✅              |
| Local file                              | Local File Stream | ✅                       | ✅            | ✅               | ✅ (best)     | View-only       |
| Desktop game / app                      | Screen Share      | ✅ (audio: Windows only) | ⚠️ video only | ⚠️ video only    | ✅ full audio | View-only       |
| Generic website                         | Cloud Browser     | ✅                       | ✅            | ✅               | ✅            | ✅ (view + tap) |

---

## 5. Long-term: official partnerships

As a streaming company we should pursue **official co-watch integrations**:

1. A **partner SDK** (`@watchalong/partner-sdk`) that streaming players embed. It exposes sync hooks, works on their mobile/TV apps, and keeps entitlement checks on the partner side.
2. Deep links: `netflix.com/watch/ID?watchalong=ROOM` to open the title already attached to a room.
3. Revenue share or co-marketing ("Watch with friends on WatchAlong").

This removes the extension dependency and makes mobile and TV first-class.

---

## 6. Content & legal checklist

- [ ] Legal review of Sync Mode adapters against each service's ToS (interacting with page DOM on the user's own entitled session).
- [ ] No DRM circumvention code, flags or support guidance anywhere in the product (enforced in code review checklist).
- [ ] Cloud browser: Widevine disabled + streaming-domain blocklist.
- [ ] Local File: ToS clause that users must have rights to what they share; DMCA/notice-and-takedown process for public rooms.
- [ ] Recording never captures content tracks from Sync Mode (they never reach us anyway) or from flagged screen shares.
- [ ] Live-streaming egress (see [17](17-game-live-streaming.md)) is limited to games, camera and the user's own content; movie/streaming-service content cannot be restreamed.
