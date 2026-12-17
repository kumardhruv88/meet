/**
 * Runs in Netflix's own page world (not the isolated content-script world),
 * where its player API lives. Only does one thing: seek when asked.
 */

interface NetflixPlayer {
  seek(ms: number): void;
}
interface NetflixWindow {
  netflix?: {
    appContext?: {
      state?: {
        playerApp?: {
          getAPI?: () => {
            videoPlayer?: {
              getAllPlayerSessionIds?: () => string[];
              getVideoPlayerBySessionId?: (id: string) => NetflixPlayer | undefined;
            };
          };
        };
      };
    };
  };
}

window.addEventListener(
  'message',
  (event: MessageEvent<{ source?: string; type?: string; ms?: unknown } | null>) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (msg?.source !== 'watchalong-ext' || msg.type !== 'netflix-seek') return;
    if (typeof msg.ms !== 'number' || !Number.isFinite(msg.ms) || msg.ms < 0) return;
    const api = (window as NetflixWindow).netflix?.appContext?.state?.playerApp?.getAPI?.()
      .videoPlayer;
    const sessions = api?.getAllPlayerSessionIds?.() ?? [];
    const id = sessions.find((s) => s.startsWith('watch')) ?? sessions[0];
    if (id !== undefined) api?.getVideoPlayerBySessionId?.(id)?.seek(msg.ms);
  },
);
