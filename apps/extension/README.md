# WatchAlong browser extension

Watch Netflix, Prime Video, JioHotstar, Disney+, Crunchyroll, YouTube and more **in sync** with your WatchAlong call. Each person plays the title on their own account, so it plays at full quality. Nothing is captured or re-streamed.

## How it works

- Keep your WatchAlong call open in a tab. The extension links itself to that call, with no extra sign-in.
- Open a movie or episode on a supported site. A side panel shows the room, who is in sync, the chat and reactions. **Alt+W** hides or shows it.
- Click **Watch this together** (in the panel or the toolbar popup). Everyone gets a 3-second countdown, then the title plays in sync.
- Play, pause and seek with the site's own controls; everyone follows. During an ad, the room waits for you.

## Build and load

```bash
pnpm --filter @watchalong/extension build   # APP_URL and API_URL from the environment
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `apps/extension/dist`. Use `pnpm --filter @watchalong/extension dev` to rebuild on save.

## Adapters and the kill switch

Supported sites come from `SYNC_SITES` in `packages/protocol/src/sources.ts`, and each site's player quirks live in `src/content/adapters.ts`. If a site changes and breaks sync, set `EXTENSION_DISABLED_SITES=netflix` on the API. The panel then points people to Cinema share until a fix ships, without waiting for a store review.

## Privacy

- The extension asks only for `storage` and the supported streaming sites.
- It reads the player's state and the page URL, never other page content.
- Room tickets come from your open call tab; the extension never sees your session.
