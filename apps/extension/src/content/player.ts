import { SYNC_SITES, syncSiteOf, syncTargetOf } from '@watchalong/protocol/sources';
import {
  PLAYER_PORT,
  type BgState,
  type BgToPlayer,
  type PlayerToBg,
  type StartHere,
  type SyncCommand,
} from '../messages';
import { ADAPTERS } from './adapters';
import { follow, type FollowAction } from './follow';
import { Panel, type Banner } from './panel';

/**
 * Content script on supported streaming sites. It follows the room on this
 * page's own player, turns the viewer's own play/pause/seek into room
 * commands, and shows the side panel. Media never leaves the page.
 */

const TICK_MS = 500;
const REPORT_EVERY_MS = 1_000;
/** Player events within this long after we acted are our own, not the viewer's. */
const OWN_EVENT_MS = 900;
const OWN_SEEK_MS = 2_000;

const site = SYNC_SITES.find((s) => s.hosts.test(window.location.hostname.toLowerCase()));
const adapter = site === undefined ? undefined : ADAPTERS[site.key];

if (site !== undefined && adapter !== undefined) {
  let bg: BgState = {
    room: null,
    me: null,
    status: 'idle',
    playback: null,
    offset: 0,
    members: [],
    chat: [],
    disabledSites: [],
  };
  let port: chrome.runtime.Port | null = null;
  let ownUntil = 0;
  let lastReport = 0;
  let following = false;
  let watched: HTMLVideoElement | null = null;

  const send = (msg: PlayerToBg) => {
    try {
      port?.postMessage(msg);
    } catch {
      port = null;
    }
  };
  const command = (cmd: SyncCommand) => {
    send({ type: 'cmd', cmd });
  };

  /** Loads this page's title into the room and starts it with a countdown. */
  const startHere = (): boolean => {
    const here = syncTargetOf(window.location.href);
    if (here === null || port === null) return false;
    const video = adapter.findVideo(document);
    command({ op: 'load', mediaId: here.mediaId, src: here.watchUrl });
    command({ op: 'play', position: Math.max(0, video?.currentTime ?? 0), delayMs: 3_000 });
    return true;
  };
  chrome.runtime.onMessage.addListener((msg: Partial<StartHere>, _sender, reply) => {
    if (msg.type === 'start-here') reply(startHere());
    return false;
  });

  const panel = new Panel({
    onStart: () => {
      startHere();
    },
    onSend: (text) => {
      send({ type: 'chat', text });
    },
    onReact: (emoji) => {
      send({ type: 'reaction', emoji });
      panel.float(emoji, 'You');
    },
  });

  // The background can restart; keep a port open to it.
  const connectPort = () => {
    port = chrome.runtime.connect({ name: PLAYER_PORT });
    port.onMessage.addListener((msg: BgToPlayer) => {
      if (msg.type === 'state') bg = msg.state;
      else if (msg.type === 'reaction') panel.float(msg.emoji, msg.name);
      else panel.notice(msg.message);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      setTimeout(connectPort, 1_000);
    });
  };
  connectPort();

  // The viewer's own play, pause and seek become room commands.
  const onNative = (event: Event) => {
    const video = event.target as HTMLVideoElement;
    if (!following || Date.now() < ownUntil || adapter.adPlaying(document)) return;
    const position = Math.max(0, video.currentTime);
    if (event.type === 'pause' && !video.ended) command({ op: 'pause', position });
    else if (event.type === 'play') command({ op: 'play', position });
    else if (event.type === 'seeked') command({ op: 'seek', position });
  };
  const watch = (video: HTMLVideoElement | null) => {
    if (video === watched) return;
    for (const type of ['play', 'pause', 'seeked']) {
      watched?.removeEventListener(type, onNative);
      video?.addEventListener(type, onNative);
    }
    watched = video;
  };

  const apply = (video: HTMLVideoElement, action: FollowAction) => {
    switch (action.kind) {
      case 'play':
        ownUntil = Date.now() + OWN_EVENT_MS;
        void video.play().catch(() => {
          panel.notice('Click the video once so it can play with the room.');
        });
        return;
      case 'pause':
        ownUntil = Date.now() + OWN_EVENT_MS;
        video.pause();
        return;
      case 'seek':
        ownUntil = Date.now() + OWN_SEEK_MS;
        adapter.seek(video, action.position);
        return;
      case 'rate':
        if (Math.abs(video.playbackRate - action.rate) > 0.001) video.playbackRate = action.rate;
        return;
    }
  };

  const tick = () => {
    const here = syncTargetOf(window.location.href);
    const video = adapter.findVideo(document);
    const playback = bg.playback;
    watch(video);
    following = false;

    let banner: Banner;
    if (bg.room === null) banner = { kind: 'offline' };
    else if (bg.disabledSites.includes(site.key)) banner = { kind: 'disabled', site: site.name };
    else if (here === null) banner = { kind: 'no-title' };
    else if (playback === null || playback.status === 'ended')
      banner = {
        kind: 'start',
        title: document.title.replace(/\s*[|–-]\s*[^|–-]+$/, '') || site.name,
      };
    else if (playback.mediaId !== here.mediaId)
      banner = {
        kind: 'elsewhere',
        url: playback.src ?? null,
        site: syncSiteOf(playback.mediaId)?.name ?? null,
      };
    else {
      following = bg.status === 'open';
      const ad = adapter.adPlaying(document);
      let countdown: number | null = null;
      if (video !== null && following) {
        const result = follow(
          playback,
          Date.now() + bg.offset,
          { time: video.currentTime, paused: video.paused, adPlaying: ad },
          adapter.supportsRate,
        );
        countdown = result.countdown;
        for (const action of result.actions) apply(video, action);
        if (Date.now() - lastReport >= REPORT_EVERY_MS) {
          lastReport = Date.now();
          send({
            type: 'report',
            report: {
              mediaId: here.mediaId,
              position: Math.max(0, video.currentTime),
              rate: playback.rate,
              buffering: !video.paused && video.readyState < 3,
              adPlaying: ad,
            },
          });
        }
      }
      banner = { kind: 'following', countdown, waiting: playback.status === 'buffering_barrier' };
    }
    panel.render(bg, banner);
  };

  tick();
  setInterval(tick, TICK_MS);
}
