import { EXT_SOURCE } from '../messages';

/**
 * Site adapters (docs/06 §7). Most players are a plain `<video>`; each site
 * only differs in where ads show up and in how a seek must be done. Adapters
 * are small on purpose: when a site changes, the fix is a selector here, and
 * a broken one is switched off remotely until it ships.
 */
export interface SiteAdapter {
  key: string;
  /** Drift is fixed by small rate changes (else by seeks only). */
  supportsRate: boolean;
  /** The main video on the page, or null while there is none. */
  findVideo(doc: Document): HTMLVideoElement | null;
  /** An ad is playing instead of the title. */
  adPlaying(doc: Document): boolean;
  seek(video: HTMLVideoElement, seconds: number): void;
}

/** The biggest video that has loaded something: skips previews and thumbnails. */
export function largestVideo(doc: Document): HTMLVideoElement | null {
  let best: HTMLVideoElement | null = null;
  let bestArea = 0;
  for (const video of doc.querySelectorAll('video')) {
    if (!(video.readyState > 0 || video.currentSrc !== '')) continue;
    const rect = video.getBoundingClientRect();
    const area = rect.width * rect.height;
    if (area > bestArea || (best === null && area === 0)) {
      best = video;
      bestArea = area;
    }
  }
  return best;
}

const selectorAd =
  (...selectors: string[]) =>
  (doc: Document) =>
    selectors.some((s) => doc.querySelector(s) !== null);

const generic = (key: string, overrides: Partial<SiteAdapter> = {}): SiteAdapter => ({
  key,
  supportsRate: true,
  findVideo: largestVideo,
  adPlaying: () => false,
  seek: (video, seconds) => {
    video.currentTime = seconds;
  },
  ...overrides,
});

export const ADAPTERS: Record<string, SiteAdapter> = {
  youtube: generic('youtube', {
    adPlaying: selectorAd('#movie_player.ad-showing', '.ytp-ad-player-overlay'),
  }),
  // Setting currentTime on Netflix's player breaks playback (error M7375), so a
  // page-world helper seeks through Netflix's own player API instead.
  netflix: generic('netflix', {
    supportsRate: false,
    seek: (_video, seconds) => {
      window.postMessage(
        { source: EXT_SOURCE, type: 'netflix-seek', ms: Math.round(seconds * 1000) },
        window.location.origin,
      );
    },
  }),
  prime: generic('prime', {
    adPlaying: selectorAd('.atvwebplayersdk-ad-timer', '.atvwebplayersdk-adtimeindicator-text'),
  }),
  hotstar: generic('hotstar', {
    adPlaying: selectorAd('[data-testid="ad-badge"]', '.ad-info-container', '.ad-overlay'),
  }),
  disney: generic('disney', { adPlaying: selectorAd('.ad-badge', '[data-testid="ad-badge"]') }),
  crunchyroll: generic('crunchyroll'),
  hulu: generic('hulu', { adPlaying: selectorAd('.AdUnitView', '.ad-container') }),
  max: generic('max', { adPlaying: selectorAd('[data-testid="ad-countdown"]') }),
  sonyliv: generic('sonyliv', {
    adPlaying: selectorAd('.ad-container .ad-timer', '.ima-ad-container video'),
  }),
  zee5: generic('zee5', { adPlaying: selectorAd('.adText', '.ima-ad-container video') }),
  twitch: generic('twitch', { adPlaying: selectorAd('[data-a-target="video-ad-label"]') }),
  vimeo: generic('vimeo'),
};
