import { SYNC_SITES, syncSiteOf, syncTargetOf } from '@watchalong/protocol/sources';
import type { BgRequest, BgState, StartHere } from '../messages';

/** The toolbar popup: room status, and "watch this tab together". */

function must(selector: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(selector);
  if (node === null) throw new Error(`popup.html is missing ${selector}`);
  return node;
}

const body = must('#body');
const statusText = must('#status-text');
const dot = must('.dot');

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

async function render(): Promise<void> {
  const state = await chrome.runtime.sendMessage<BgRequest, BgState>({ type: 'get-state' });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const here = tab?.url === undefined ? null : syncTargetOf(tab.url);
  const connected = state.room !== null;

  dot.className = state.status === 'open' ? 'dot on' : 'dot';
  statusText.textContent = connected
    ? state.status === 'open'
      ? `In ${state.room?.title ?? 'a call'} · ${String(state.members.length)} here`
      : 'Reconnecting…'
    : 'Not in a call';

  const parts: HTMLElement[] = [];
  if (!connected) {
    parts.push(
      el(
        'div',
        'card',
        el('strong', '', 'Join a WatchAlong call first.'),
        document.createElement('br'),
        'Open your call in a tab. The extension connects to it by itself.',
      ),
    );
    const open = el('a', 'btn primary', 'Open WatchAlong');
    open.href = __APP_URL__;
    open.target = '_blank';
    parts.push(open);
  } else {
    const playing =
      state.playback === null || state.playback.status === 'ended' ? null : state.playback;
    const site = syncSiteOf(playing?.mediaId);
    if (playing !== null)
      parts.push(
        el(
          'div',
          'card',
          'Room is watching on ',
          el('strong', '', site?.name ?? 'WatchAlong'),
          here?.mediaId === playing.mediaId ? ' · this tab is in sync' : '',
        ),
      );
    if (here !== null && here.mediaId !== playing?.mediaId && tab?.id !== undefined) {
      const tabId = tab.id;
      parts.push(
        button('▶ Watch this tab together', 'primary', () => {
          void chrome.tabs
            .sendMessage(tabId, { type: 'start-here' } satisfies StartHere)
            .then(() => {
              window.close();
            });
        }),
      );
    } else if (here === null && playing?.src !== undefined && site !== null) {
      const src = playing.src;
      parts.push(
        button(`Open it on ${site.name}`, 'primary', () => {
          void chrome.tabs.create({ url: src });
          window.close();
        }),
      );
    }
    if (state.room !== null) {
      const back = el('a', 'btn secondary', 'Back to the call');
      back.href = state.room.url;
      back.target = '_blank';
      parts.push(back);
    }
  }
  const sites = el('div', 'sites');
  for (const s of SYNC_SITES)
    sites.append(el('span', state.disabledSites.includes(s.key) ? 'site off' : 'site', s.name));
  parts.push(el('div', 'card', el('span', 'muted', 'Works on'), sites));
  body.replaceChildren(...parts);
}

void render();
