# 06 — Frontend Architecture

Covers the web app, browser extension, desktop app and mobile plan. Visual language lives in [16 — Design System](16-design-system.md).

---

## 1. Clients overview

| Client                | Purpose                                                                                         | Stack                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Web app** (primary) | Everything: lobby, rooms, theater, chat, games, watchlist, streaming studio                     | Next.js 15 App Router, React 19, TypeScript strict                 |
| **Browser extension** | Sync adapters for streaming sites, docked side panel (cams + chat), "Add to WatchAlong" button  | Manifest V3, TS, Vite + CRXJS, Preact for the panel (small bundle) |
| **Desktop app**       | Native audio/app capture, game streaming studio, local file (all codecs), embedded browser sync | Tauri 2, shares web UI; Rust capture + LiveKit Rust SDK            |
| **Mobile** (phase 3)  | Calls, chat, YouTube/Direct sync, companion mode for streaming apps, watchlist                  | React Native + Expo, LiveKit RN SDK                                |

## 2. Web app stack

| Concern          | Choice                                                                       | Notes                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Framework        | Next.js 15 (App Router)                                                      | Marketing/SEO pages are SSR; the room is a client-only route (`'use client'`, dynamic import of media code) |
| Styling          | Tailwind CSS v4 + CSS variables from design tokens                           | Tokens in `packages/ui/tokens.css`                                                                          |
| Components       | Radix UI primitives + our `@watchalong/ui`                                   | Accessible by default                                                                                       |
| State (client)   | **Zustand** stores per domain (room, media, chat, sync, game, ui)            | Fine-grained selectors avoid re-rendering the video grid on chat messages                                   |
| Server state     | TanStack Query                                                               | Watchlists, profiles, schedules                                                                             |
| Realtime         | Custom `RealtimeClient` (WebSocket, auto-reconnect, seq/ack, offline queue)  | Typed by `packages/protocol` (zod)                                                                          |
| Media            | `livekit-client` + `@livekit/components-react` (hooks only; our own visuals) |                                                                                                             |
| Forms            | React Hook Form + zod                                                        |                                                                                                             |
| Animation        | Motion (Framer Motion)                                                       | Reactions, panel transitions; respect `prefers-reduced-motion`                                              |
| i18n             | next-intl                                                                    | en, hi at launch                                                                                            |
| Testing          | Vitest, Testing Library, Playwright (multi-browser, fake media devices)      |                                                                                                             |
| Errors/analytics | Sentry, PostHog (privacy-filtered)                                           |                                                                                                             |

## 3. Route map

```
/                         Landing
/login, /signup           Auth
/home                     Dashboard: friends online, my rooms, upcoming parties, continue watching
/r/[slug]                 Room (pre-join → room)
/r/[slug]/studio          Go-Live studio (game streaming, see doc 17)
/watchlist                Personal watchlist
/watchlist/[roomId]       Shared room watchlist
/title/[id]               Title page: where to watch, add to list, start party
/schedule                 Upcoming watch parties (calendar)
/friends                  Friends, requests
/settings/*               Profile, devices, audio, notifications, connected platforms, privacy
/games                    Game library / quick play
```

## 4. Room screen layout

Layout modes (the user can switch; the app auto-switches when content starts):

```
THEATER (default when content is playing)
┌──────────────────────────────────────────────────────────────┬──────────────┐
│ Top bar: room name · LIVE timer · network · sync status       │              │
├──────────────────────────────────────────────────────────────┤  Side panel  │
│                                                              │  ┌────────┐  │
│                    CONTENT STAGE                             │  │ Chat   │  │
│      (player / screen share / cloud browser / game)          │  │ People │  │
│                                         ┌──┐┌──┐┌──┐┌──┐     │  │ Queue  │  │
│                                         │🙂││🙂││🙂││+3│ cams │  │Watchlst│  │
│                                         └──┘└──┘└──┘└──┘     │  └────────┘  │
├──────────────────────────────────────────────────────────────┤              │
│ Control dock: mic · cam · share ▾ · reactions · games · mixer · leave        │
└──────────────────────────────────────────────────────────────┴──────────────┘

GRID (no content / just talking)       FOCUS (fullscreen content, chat overlay, auto-hide UI)
```

### Component tree (simplified)

```
<RoomProvider>                 // realtime + livekit contexts
  <PreJoin/>                   // device preview, network test, extension check
  <RoomShell>
    <TopBar/>  <SyncStatusPill/>  <NetworkIndicator/>
    <Stage>
      <ContentRenderer mode=…> // SyncControlsOverlay | EmbedPlayer | DirectPlayer | ScreenShareView | CloudBrowserView | GameBoard
      <CamBubbles/> | <VideoGrid/>
      <ReactionLayer/>         // emoji bursts, timestamped
      <SubtitleLayer/>
    </Stage>
    <SidePanel tabs={Chat|People|Queue|Watchlist|Games}/>
    <ControlDock>
      <MicButton/> <CamButton/> <ShareMenu/> <ReactionPicker/> <AudioMixerPopover/> <MoreMenu/> <LeaveButton/>
    </ControlDock>
    <Toasts/> <Modals/>        // host prompts, permission requests, DRM explainer
  </RoomShell>
</RoomProvider>
```

### Share menu (single entry point)

`Share ▾` → **Paste a link** (auto-routes, see doc 03) · **Screen / window / tab** · **Play a file** · **Open cloud browser** · **Start a game** · **Go live** (stream).

## 5. State architecture

```
stores/
  roomStore      participants, roles, permissions, lobby
  mediaStore     local tracks, devices, publish state, layer prefs, low-data mode
  syncStore      PlaybackState, clockOffset, drift, per-user sync status
  chatStore      messages (normalized by id), unread, typing, drafts
  gameStore      public game state, my private hand
  uiStore        layout mode, panels, theme, toasts
```

- Realtime events go through a single dispatcher into the stores. Each event is zod-validated, and events with stale `seq` are dropped.
- **Video tiles never subscribe to chatStore**, and the chat list is virtualized (TanStack Virtual). A chat flood must not drop frames in the stage.
- Heavy work (RNNoise, file demux, sync math, reaction physics) runs in **Web Workers / AudioWorklets**.

## 6. Performance budgets

| Budget                         | Target                                                      |
| ------------------------------ | ----------------------------------------------------------- |
| Landing JS (gz)                | ≤ 120 KB                                                    |
| Room route initial JS (gz)     | ≤ 350 KB (media SDK lazy-loaded post pre-join)              |
| Time to interactive pre-join   | ≤ 2.5 s on mid-range Android / 4G                           |
| Main-thread long tasks in room | none > 50 ms during playback                                |
| Memory with 12 cams + content  | ≤ 600 MB tab                                                |
| Frame drops in stage           | 0 attributable to UI re-renders (React Profiler gate in CI) |

## 7. Browser extension design

```
extension/
  manifest.json            MV3: permissions = storage, tabs, scripting; host_permissions = supported streaming domains only
  background/sw.ts         Connects to room WS, holds clock offset, routes commands to tabs
  content/
    bootstrap.ts           Detect site → load adapter
    adapters/netflix.ts    find <video>, seek via player API, read mediaId, ad/intro detection
    adapters/primevideo.ts …
    panel/                 Shadow-DOM side panel (Preact): cams (LiveKit), chat, controls
  popup/                   Join room, current status
```

- Adapters implement one interface: `attach() · getState() · play(at) · pause(at) · seek(t) · setRate(r) · onEvent(cb) · mediaId()`.
- **Remote-config kill switch** per adapter, plus a version pin, so a broken site fix ships without a store review.
- Minimal permissions, no `<all_urls>`, a privacy statement for store review. The extension never reads page content beyond player state and title metadata.

## 8. Desktop app (Tauri)

- Loads the same Next.js UI (static export of room routes) with a native bridge:
  - `capture.listSources()` → windows, screens, apps with audio
  - `capture.start({ sourceId, audio: 'app'|'system'|'none', fps, resolution })`
  - `file.open()` → FFmpeg pipeline
  - `studio.*` → scenes, overlays, RTMP (doc 17)
- Auto-update (Tauri updater, signed), crash reporting, global hotkeys (push-to-talk, clip).

## 9. Accessibility

- All controls keyboard-reachable; shortcuts: `M` mic, `V` cam, `K`/`Space` play-pause (when controller), `C` chat, `F` focus mode, `?` cheat sheet.
- Live regions announce joins, hand raises and sync events; captions styled per WCAG.
- Color contrast ≥ 4.5:1 for text on the dark surfaces defined in doc 16 (verified token pairs).
