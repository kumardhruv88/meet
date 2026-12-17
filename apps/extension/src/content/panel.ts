import type { BgState, MemberBadge } from '../messages';

/**
 * The WatchAlong side panel on streaming sites: room status, who is in sync,
 * chat and reactions, docked to the right and collapsible to a pill. It lives
 * in a closed shadow root so the site's styles cannot reach it (and ours
 * cannot break the site). No framework: it is a few hundred nodes at most.
 */

export type Banner =
  | { kind: 'offline' }
  | { kind: 'disabled'; site: string }
  | { kind: 'start'; title: string }
  | { kind: 'elsewhere'; url: string | null; site: string | null }
  | { kind: 'following'; countdown: number | null; waiting: boolean }
  | { kind: 'no-title' };

export interface PanelHandlers {
  onStart: () => void;
  onSend: (text: string) => void;
  onReact: (emoji: string) => void;
}

const REACTIONS = ['😂', '😮', '😍', '🔥', '👏', '😭'];
const BADGE: Record<MemberBadge, { label: string; color: string }> = {
  synced: { label: 'In sync', color: '#3ddc97' },
  drifting: { label: 'Drifting', color: '#ffb547' },
  buffering: { label: 'Buffering', color: '#7aa7ff' },
  catching_up: { label: 'Catching up', color: '#ffb547' },
};

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.dock { position: fixed; top: 12px; right: 12px; bottom: 12px; width: 320px; z-index: 2147483646;
  display: flex; flex-direction: column; color: #f6eeee; background: rgba(26,12,14,.94);
  border: 1px solid rgba(255,255,255,.1); border-radius: 16px; box-shadow: 0 24px 64px rgba(0,0,0,.55);
  backdrop-filter: blur(14px); overflow: hidden; transition: transform .25s ease, opacity .25s ease; }
.dock.hidden { transform: translateX(calc(100% + 24px)); opacity: 0; pointer-events: none; }
.pill { position: fixed; right: 16px; bottom: 96px; z-index: 2147483646; display: flex; align-items: center; gap: 8px;
  padding: 8px 14px 8px 10px; border-radius: 999px; border: 1px solid rgba(255,255,255,.12);
  background: rgba(26,12,14,.92); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer;
  box-shadow: 0 12px 32px rgba(0,0,0,.5); }
.pill[hidden] { display: none; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: #6b5b5d; flex: none; }
.dot.on { background: #3ddc97; box-shadow: 0 0 0 3px rgba(61,220,151,.18); }
.dot.wait { background: #ffb547; }
header { display: flex; align-items: center; gap: 10px; padding: 14px 14px 10px; }
.logo { width: 28px; height: 28px; border-radius: 9px; display: grid; place-items: center; flex: none;
  background: linear-gradient(135deg, #ff4545, #b3122e); font-weight: 800; font-size: 14px; color: #fff; }
.titles { min-width: 0; flex: 1; }
.room { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.status { font-size: 11px; color: #c9b8ba; display: flex; align-items: center; gap: 6px; margin-top: 2px; }
button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
.icon { width: 30px; height: 30px; border-radius: 999px; display: grid; place-items: center; color: #c9b8ba; font-size: 16px; }
.icon:hover { background: rgba(255,255,255,.1); color: #fff; }
.banner { margin: 0 12px 10px; padding: 12px; border-radius: 12px; background: rgba(255,255,255,.05); font-size: 13px; line-height: 1.45; color: #e7dadb; }
.banner strong { color: #fff; }
.banner .row { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
.cta { padding: 8px 14px; border-radius: 10px; background: #e0283f; color: #fff; font-weight: 600; font-size: 13px; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
.cta:hover { background: #f03a50; }
.ghost { padding: 8px 12px; border-radius: 10px; background: rgba(255,255,255,.08); color: #fff; font-size: 13px; text-decoration: none; }
.ghost:hover { background: rgba(255,255,255,.14); }
.big { font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; color: #fff; }
.members { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 12px 10px; }
.member { display: flex; align-items: center; gap: 6px; padding: 4px 9px 4px 4px; border-radius: 999px; background: rgba(255,255,255,.06); font-size: 12px; max-width: 100%; }
.avatar { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; font-weight: 700; color: #fff; flex: none; }
.member .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 110px; }
.chat { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; border-top: 1px solid rgba(255,255,255,.07); display: flex; flex-direction: column; gap: 8px; }
.empty { margin: auto; text-align: center; color: #9d8a8c; font-size: 12px; }
.msg { font-size: 13px; line-height: 1.4; max-width: 92%; }
.msg .who { font-size: 11px; color: #c9b8ba; margin-bottom: 2px; }
.msg .text { background: rgba(255,255,255,.07); padding: 7px 10px; border-radius: 12px 12px 12px 4px; white-space: pre-wrap; word-wrap: break-word; }
.msg.mine { align-self: flex-end; }
.msg.mine .who { text-align: right; }
.msg.mine .text { background: #b3122e; border-radius: 12px 12px 4px 12px; color: #fff; }
.reacts { display: flex; justify-content: space-between; padding: 6px 10px 0; border-top: 1px solid rgba(255,255,255,.07); }
.reacts button { width: 36px; height: 36px; border-radius: 10px; font-size: 20px; transition: transform .12s ease; }
.reacts button:hover { background: rgba(255,255,255,.08); transform: scale(1.18); }
form { display: flex; gap: 8px; padding: 8px 12px 12px; }
input { flex: 1; min-width: 0; height: 40px; padding: 0 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.12);
  background: rgba(255,255,255,.05); color: #fff; font: inherit; font-size: 13px; outline: none; }
input:focus { border-color: #ff4545; }
input:disabled { opacity: .5; }
.send { width: 40px; height: 40px; border-radius: 10px; background: #e0283f; color: #fff; font-size: 16px; }
.send:disabled { opacity: .4; }
.notice { margin: 0 12px 8px; padding: 8px 10px; border-radius: 10px; background: rgba(255,69,69,.15); color: #ffc9c9; font-size: 12px; }
.notice[hidden] { display: none; }
.stage { position: fixed; inset: 0; pointer-events: none; z-index: 2147483645; }
.count { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,.35);
  font-size: min(14vw, 160px); font-weight: 700; color: #fff; text-shadow: 0 8px 32px rgba(0,0,0,.6); font-variant-numeric: tabular-nums; }
.count[hidden] { display: none; }
.float { position: absolute; bottom: 90px; font-size: 34px; animation: wa-up 3.6s ease-out forwards; }
.float small { display: block; font-size: 11px; color: #fff; text-align: center; text-shadow: 0 1px 3px #000; }
@keyframes wa-up { 0% { transform: translateY(0) scale(.6); opacity: 0; } 12% { transform: translateY(-20px) scale(1.1); opacity: 1; }
  100% { transform: translateY(-300px) scale(1); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .float { animation-duration: .01s; } .dock { transition: none; } }
`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: (Node | string | null)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props))
    if (value !== undefined) node.setAttribute(key, value);
  for (const child of children) if (child !== null) node.append(child);
  return node;
}

function hue(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${String(h)} 55% 42%)`;
}

export class Panel {
  readonly #host = document.createElement('watchalong-panel');
  readonly #root = this.#host.attachShadow({ mode: 'closed' });
  readonly #dock = el('aside', { class: 'dock', 'aria-label': 'WatchAlong' });
  readonly #pill = el('button', { class: 'pill', type: 'button', hidden: '' });
  readonly #roomName = el('div', { class: 'room' });
  readonly #status = el('div', { class: 'status' });
  readonly #banner = el('div', { class: 'banner' });
  readonly #members = el('div', { class: 'members' });
  readonly #chat = el('div', { class: 'chat', role: 'log', 'aria-live': 'polite' });
  readonly #notice = el('div', { class: 'notice', role: 'alert', hidden: '' });
  readonly #input = el('input', {
    placeholder: 'Say something…',
    maxlength: '500',
    'aria-label': 'Message',
  });
  readonly #send = el('button', { class: 'send', type: 'submit', 'aria-label': 'Send' }, '➤');
  readonly #count = el('div', { class: 'count', hidden: '' });
  readonly #stage = el('div', { class: 'stage' }, this.#count);
  #noticeTimer: ReturnType<typeof setTimeout> | null = null;
  #lastChatKey = '';

  constructor(private readonly handlers: PanelHandlers) {
    const collapse = el(
      'button',
      { class: 'icon', type: 'button', 'aria-label': 'Hide panel', title: 'Hide (Alt+W)' },
      '⟩',
    );
    collapse.addEventListener('click', () => {
      this.setOpen(false);
    });
    this.#pill.addEventListener('click', () => {
      this.setOpen(true);
    });

    const form = el('form', {}, this.#input, this.#send);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.#input.value.trim();
      if (text === '') return;
      this.handlers.onSend(text);
      this.#input.value = '';
    });
    // Typing in the panel must not drive the site's keyboard shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress'])
      this.#input.addEventListener(type, (e) => {
        e.stopPropagation();
      });

    const reacts = el('div', { class: 'reacts' });
    for (const emoji of REACTIONS) {
      const b = el('button', { type: 'button', 'aria-label': `React ${emoji}` }, emoji);
      b.addEventListener('click', () => {
        this.handlers.onReact(emoji);
      });
      reacts.append(b);
    }

    this.#dock.append(
      el(
        'header',
        {},
        el('div', { class: 'logo' }, 'W'),
        el('div', { class: 'titles' }, this.#roomName, this.#status),
        collapse,
      ),
      this.#banner,
      this.#notice,
      this.#members,
      this.#chat,
      reacts,
      form,
    );
    this.#root.append(el('style', {}, CSS), this.#stage, this.#dock, this.#pill);

    document.addEventListener(
      'keydown',
      (e) => {
        if (e.altKey && e.key.toLowerCase() === 'w')
          this.setOpen(this.#dock.classList.contains('hidden'));
      },
      true,
    );
    // In fullscreen only the fullscreen element shows: follow it there.
    document.addEventListener('fullscreenchange', () => {
      this.#mount();
    });
    void chrome.storage.local.get('panelOpen').then((v) => {
      this.setOpen(v.panelOpen !== false);
    });
    this.#mount();
  }

  #mount(): void {
    const target = document.fullscreenElement ?? document.documentElement;
    if (this.#host.parentNode !== target) target.append(this.#host);
  }

  setOpen(open: boolean): void {
    this.#dock.classList.toggle('hidden', !open);
    this.#pill.hidden = open;
    void chrome.storage.local.set({ panelOpen: open });
  }

  notice(message: string): void {
    this.#notice.textContent = message;
    this.#notice.hidden = false;
    if (this.#noticeTimer !== null) clearTimeout(this.#noticeTimer);
    this.#noticeTimer = setTimeout(() => {
      this.#notice.hidden = true;
    }, 5_000);
  }

  float(emoji: string, name: string): void {
    const node = el('span', { class: 'float' }, emoji, name === '' ? null : el('small', {}, name));
    node.style.right = `${String(360 + Math.floor(Math.random() * 120))}px`;
    this.#stage.append(node);
    setTimeout(() => {
      node.remove();
    }, 3_700);
  }

  render(state: BgState, banner: Banner): void {
    const connected = state.status === 'open';
    const following = banner.kind === 'following';
    this.#roomName.textContent = state.room?.title ?? 'WatchAlong';
    const dotClass = connected ? (following && !banner.waiting ? 'dot on' : 'dot wait') : 'dot';
    const label = !connected
      ? state.room === null
        ? 'Not in a call'
        : 'Reconnecting…'
      : following
        ? banner.waiting
          ? 'Waiting for everyone…'
          : 'Watching in sync'
        : `${String(state.members.length)} in the room`;
    this.#status.replaceChildren(el('span', { class: dotClass }), label);
    this.#pill.replaceChildren(el('span', { class: dotClass }), 'WatchAlong');

    this.#renderBanner(state, banner);

    this.#members.replaceChildren(
      ...state.members.map((m) => {
        const badge = m.badge === null ? null : BADGE[m.badge];
        const avatar = el('span', { class: 'avatar' }, m.name.slice(0, 1).toUpperCase());
        avatar.style.background = hue(m.id);
        const item = el(
          'span',
          { class: 'member', title: badge?.label ?? '' },
          avatar,
          el('span', { class: 'name' }, m.name),
        );
        if (badge !== null) {
          const dot = el('span', { class: 'dot' });
          dot.style.background = badge.color;
          item.append(dot);
        }
        return item;
      }),
    );

    const chatKey = state.chat.map((c) => c.id).join();
    if (chatKey !== this.#lastChatKey) {
      this.#lastChatKey = chatKey;
      const atBottom =
        this.#chat.scrollHeight - this.#chat.scrollTop - this.#chat.clientHeight < 40;
      this.#chat.replaceChildren(
        ...(state.chat.length === 0
          ? [el('p', { class: 'empty' }, 'Chat with the room while you watch.')]
          : state.chat.map((c) =>
              el(
                'div',
                { class: c.mine ? 'msg mine' : 'msg' },
                el('div', { class: 'who' }, c.mine ? 'You' : c.author),
                el('div', { class: 'text' }, c.text),
              ),
            )),
      );
      if (atBottom) this.#chat.scrollTop = this.#chat.scrollHeight;
    }
    this.#input.disabled = !connected;
    this.#send.disabled = !connected;

    const count = banner.kind === 'following' ? banner.countdown : null;
    this.#count.hidden = count === null || count <= 0;
    this.#count.textContent = count === null ? '' : String(count);
  }

  #renderBanner(state: BgState, banner: Banner): void {
    const b = this.#banner;
    switch (banner.kind) {
      case 'offline': {
        const open = el(
          'a',
          { class: 'cta', href: __APP_URL__, target: '_blank', rel: 'noopener' },
          'Open WatchAlong',
        );
        b.replaceChildren(
          el('strong', {}, 'Join a call to watch together.'),
          el('br'),
          'Open your WatchAlong call in another tab; this page connects to it on its own.',
          el('div', { class: 'row' }, open),
        );
        return;
      }
      case 'disabled':
        b.replaceChildren(
          el('strong', {}, `Sync for ${banner.site} is paused.`),
          el('br'),
          'It is being fixed. Meanwhile, share this tab from the call with Cinema share.',
        );
        return;
      case 'start': {
        const start = el('button', { class: 'cta', type: 'button' }, '▶ Watch this together');
        start.addEventListener('click', this.handlers.onStart);
        b.replaceChildren(
          'Start ',
          el('strong', {}, banner.title),
          ' for everyone. Each person plays it on their own account, in sync.',
          el('div', { class: 'row' }, start),
        );
        return;
      }
      case 'elsewhere': {
        const row = el('div', { class: 'row' });
        if (banner.url !== null)
          row.append(el('a', { class: 'cta', href: banner.url }, `Open ${banner.site ?? 'it'}`));
        const here = el('button', { class: 'ghost', type: 'button' }, 'Play this page instead');
        here.addEventListener('click', this.handlers.onStart);
        row.append(here);
        b.replaceChildren(el('strong', {}, 'The room is watching something else.'), row);
        return;
      }
      case 'following':
        b.replaceChildren(
          banner.countdown !== null && banner.countdown > 0
            ? el(
                'div',
                {},
                'Starting together in ',
                el('span', { class: 'big' }, String(banner.countdown)),
              )
            : el(
                'strong',
                {},
                banner.waiting
                  ? 'Waiting for everyone to catch up…'
                  : 'You are in sync with the room.',
              ),
          el('br'),
          'Play, pause and seek here as usual: everyone follows.',
        );
        return;
      case 'no-title':
        b.replaceChildren(
          el(
            'strong',
            {},
            state.playback === null ? 'Pick something to watch.' : 'Open the title to join in.',
          ),
          el('br'),
          'Open a movie or episode on this site and it can be played for the whole room.',
        );
        return;
    }
  }
}
