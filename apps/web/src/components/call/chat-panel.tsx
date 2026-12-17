'use client';

import { useVirtualizer } from '@tanstack/react-virtual';
import { CHAT_EDIT_WINDOW_MS, CHAT_MAX_LENGTH, type ChatMessageWire } from '@watchalong/protocol';
import {
  BarChart3,
  EyeOff,
  Flag,
  ImagePlus,
  Pencil,
  Reply,
  SendHorizontal,
  Shield,
  SmilePlus,
  Sticker,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { ApiError } from '../../lib/api';
import { parseChat } from '../../lib/chat-format';
import { useSession } from '../../lib/session';
import {
  addPending,
  failPending,
  typingNames,
  upsertMessages,
  type PendingMessage,
} from '../../realtime/chat-store';
import { RealtimeError } from '../../realtime/client';
import {
  useChatState,
  useRealtime,
  useRealtimeStores,
  useRoomState,
} from '../../realtime/provider';
import { ChatBody } from './chat-body';
import {
  ChatRulesPanel,
  MessageMenu,
  ReportsPanel,
  useBlocked,
  type ChatRules,
} from './chat-moderation';
import {
  GifPicker,
  MessageMedia,
  PollCreator,
  type GifResult,
  type UploadedImage,
} from './chat-extras';

const QUICK_REACTIONS = ['👍', '😂', '🔥', '❤️', '😮', '😢'];
/** Send `chat.typing` at most this often while typing. */
const TYPING_EVERY_MS = 3_000;
/** Within this distance from the bottom the list follows new messages. */
const STICK_PX = 80;
const MAX_IMAGES = 4;
const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif';
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;

interface HistoryPage {
  messages: ChatMessageWire[];
  nextCursor: string | null;
  unread: { lastReadId: string | null; count: number } | null;
}

/**
 * Loads the latest history once the room channel is up, so the unread badge is
 * right even before the chat panel is opened. Live messages arrive through the
 * realtime stores; this only fills in what was said before.
 */
export function useChatHistory(slug: string): void {
  const { request } = useSession();
  const stores = useRealtimeStores();
  const open = useRoomState((s) => s.connection.status === 'open');
  const loaded = useChatState((s) => s.historyLoaded);
  useEffect(() => {
    if (!open || loaded) return;
    const controller = new AbortController();
    request<HistoryPage>(`/v1/rooms/${slug}/messages?limit=50`, { signal: controller.signal }).then(
      (page) => {
        upsertMessages(stores.chat, page.messages);
        stores.chat.setState({
          olderCursor: page.nextCursor,
          historyLoaded: true,
          unread: page.unread?.count ?? 0,
        });
      },
      () => undefined,
    );
    return () => {
      controller.abort();
    };
  }, [open, loaded, request, slug, stores]);
}

type Row =
  { kind: 'message'; message: ChatMessageWire } | { kind: 'pending'; pending: PendingMessage };

export function ChatPanel({
  slug,
  moderator,
  initialRules,
  onClose,
}: {
  slug: string;
  /** Hosts and co-hosts may delete anyone's message. */
  moderator: boolean;
  /** Chat rules from the room's settings at join time. */
  initialRules: ChatRules;
  onClose: () => void;
}) {
  const t = useTranslations('call');
  const { request, state: session } = useSession();
  const stores = useRealtimeStores();
  const { send, notify } = useRealtime();
  const myId = session.status === 'signedIn' ? session.user.id : null;
  const myUsername = session.status === 'signedIn' ? session.user.username : undefined;

  const byId = useChatState((s) => s.byId);
  const order = useChatState((s) => s.order);
  const pending = useChatState((s) => s.pending);
  const olderCursor = useChatState((s) => s.olderCursor);
  const typing = useChatState((s) => s.typing);
  const mutedUntil = useChatState((s) => s.mutedUntil);
  const rules = useChatState((s) => s.rules) ?? initialRules;
  const { blocked, block } = useBlocked();
  const [view, setView] = useState<'rules' | 'reports' | null>(null);

  const [draft, setDraft] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessageWire | null>(null);
  const [editing, setEditing] = useState<ChatMessageWire | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [uploads, setUploads] = useState<UploadedImage[]>([]);
  const [uploading, setUploading] = useState(0);
  const [tool, setTool] = useState<'gif' | 'poll' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastTypingRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const id of order) {
      const message = byId[id];
      // Blocked people's messages are hidden (docs/09 §3).
      if (message !== undefined && (message.authorId === null || !blocked.has(message.authorId)))
        out.push({ kind: 'message', message });
    }
    for (const p of pending) out.push({ kind: 'pending', pending: p });
    return out;
  }, [order, byId, pending, blocked]);

  // My own chat mute, cleared on time without a server event.
  const myMute = myId === null ? undefined : mutedUntil[myId];
  const [muteClock, setMuteClock] = useState(() => Date.now());
  useEffect(() => {
    if (myMute === undefined) return;
    const id = setTimeout(
      () => {
        setMuteClock(Date.now());
      },
      Math.max(0, myMute - Date.now()) + 50,
    );
    return () => {
      clearTimeout(id);
    };
  }, [myMute]);
  const mutedNow = myMute !== undefined && myMute > muteClock;

  // ---- list ---------------------------------------------------------------

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  // TanStack Virtual returns fresh functions each render; React Compiler skips this component.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 56,
    overscan: 8,
    getItemKey: (i) => {
      const row = rows[i];
      return row === undefined ? i : row.kind === 'message' ? row.message.id : row.pending.clientId;
    },
  });

  // Follow new messages when the reader is at the bottom (or just sent one).
  const lastKey = rows.length === 0 ? null : virtualizer.options.getItemKey(rows.length - 1);
  useEffect(() => {
    if (rows.length > 0 && stickRef.current)
      virtualizer.scrollToIndex(rows.length - 1, { align: 'end' });
  }, [lastKey, rows.length, virtualizer]);

  // Reading the bottom of the chat marks everything as read.
  const lastConfirmed = order.at(-1) ?? null;
  const markedRef = useRef<string | null>(null);
  const markRead = useCallback(() => {
    stores.chat.setState({ unread: 0 });
    if (lastConfirmed === null || markedRef.current === lastConfirmed) return;
    markedRef.current = lastConfirmed;
    request(`/v1/rooms/${slug}/read`, {
      method: 'PUT',
      body: { messageId: lastConfirmed },
    }).catch(() => undefined);
  }, [lastConfirmed, request, slug, stores]);
  useEffect(() => {
    if (stickRef.current) markRead();
  }, [markRead]);

  const loadOlder = useCallback(() => {
    if (olderCursor === null || loadingOlder) return;
    setLoadingOlder(true);
    request<HistoryPage>(`/v1/rooms/${slug}/messages?limit=50&before=${olderCursor}`).then(
      (page) => {
        upsertMessages(stores.chat, page.messages);
        stores.chat.setState({ olderCursor: page.nextCursor });
        // Keep the message the reader was looking at in place.
        virtualizer.scrollToIndex(page.messages.length, { align: 'start' });
        setLoadingOlder(false);
      },
      () => {
        setLoadingOlder(false);
      },
    );
  }, [olderCursor, loadingOlder, request, slug, stores, virtualizer]);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el === null) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
    if (stickRef.current) markRead();
    if (el.scrollTop < 120) loadOlder();
  }, [loadOlder, markRead]);

  // ---- typing -------------------------------------------------------------

  const [now, setNow] = useState(() => Date.now());
  const someoneTyping = Object.keys(typing).length > 0;
  useEffect(() => {
    if (!someoneTyping) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, [someoneTyping]);
  const typers = typingNames({ ...stores.chat.getState(), typing }, now);

  // ---- actions --------------------------------------------------------------

  const fail = useCallback(
    (error: unknown) => {
      setNotice(error instanceof RealtimeError ? error.message : t('chat_failed'));
    },
    [t],
  );

  const deliver = useCallback(
    (p: PendingMessage) => {
      addPending(stores.chat, { ...p, status: 'sending' });
      send('chat.send', {
        clientId: p.clientId,
        text: p.text,
        spoiler: p.spoiler,
        ...(p.replyTo === null ? {} : { replyTo: p.replyTo }),
        ...(p.gif === undefined ? {} : { gifId: p.gif.id }),
        ...(p.attachments === undefined ? {} : { attachmentIds: p.attachments.map((a) => a.id) }),
        ...(p.poll === undefined ? {} : { poll: p.poll }),
      }).catch((error: unknown) => {
        failPending(
          stores.chat,
          p.clientId,
          error instanceof RealtimeError ? error.message : t('chat_failed'),
        );
      });
    },
    [send, stores, t],
  );

  /** Sends a new message with whatever the composer holds plus `extra`. */
  const post = useCallback(
    (text: string, extra: Pick<PendingMessage, 'gif' | 'attachments' | 'poll'> = {}) => {
      stickRef.current = true;
      deliver({
        clientId: crypto.randomUUID(),
        text,
        spoiler,
        replyTo: replyTo?.id ?? null,
        createdAt: Date.now(),
        status: 'sending',
        ...extra,
      });
      setReplyTo(null);
      setSpoiler(false);
    },
    [deliver, spoiler, replyTo],
  );

  const submit = useCallback(() => {
    const text = draft.trim();
    if (uploading > 0) return;
    if (editing !== null) {
      if (text === '') return;
      setNotice(null);
      send('chat.edit', { messageId: editing.id, text }).catch(fail);
      setEditing(null);
    } else {
      if (text === '' && uploads.length === 0) return;
      setNotice(null);
      post(
        text,
        uploads.length === 0
          ? {}
          : { attachments: uploads.map((u) => ({ id: u.id, thumbUrl: u.thumbUrl })) },
      );
      setUploads([]);
    }
    setDraft('');
  }, [draft, editing, send, fail, post, uploads, uploading]);

  const pickGif = useCallback(
    (gif: GifResult) => {
      setTool(null);
      setNotice(null);
      post('', { gif: { id: gif.id, preview: gif.preview } });
    },
    [post],
  );

  const createPoll = useCallback(
    (poll: { question: string; options: string[] }) => {
      setTool(null);
      setNotice(null);
      post('', { poll });
    },
    [post],
  );

  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])].slice(0, MAX_IMAGES - uploads.length);
    event.target.value = '';
    setNotice(null);
    for (const file of files) {
      if (file.size > IMAGE_MAX_BYTES) {
        setNotice(t('chat_imageTooLarge'));
        continue;
      }
      const form = new FormData();
      form.append('file', file);
      setUploading((n) => n + 1);
      request<UploadedImage>(`/v1/rooms/${slug}/attachments`, { method: 'POST', body: form })
        .then(
          (image) => {
            setUploads((list) => (list.length >= MAX_IMAGES ? list : [...list, image]));
          },
          (error: unknown) => {
            setNotice(error instanceof ApiError ? error.message : t('chat_uploadFailed'));
          },
        )
        .finally(() => {
          setUploading((n) => n - 1);
        });
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      setEditing(null);
      setReplyTo(null);
    }
  };

  const onDraft = (value: string) => {
    setDraft(value);
    const at = Date.now();
    if (value !== '' && editing === null && at - lastTypingRef.current > TYPING_EVERY_MS) {
      lastTypingRef.current = at;
      notify('chat.typing', {});
    }
  };

  const actions = useMemo<MessageActions>(
    () => ({
      react: (m, emoji, on) => {
        send('chat.react', { messageId: m.id, emoji, on }).catch(fail);
      },
      reply: (m) => {
        setEditing(null);
        setReplyTo(m);
        inputRef.current?.focus();
      },
      edit: (m) => {
        setReplyTo(null);
        setEditing(m);
        setDraft(m.text);
        inputRef.current?.focus();
      },
      remove: (m) => {
        send('chat.delete', { messageId: m.id }).catch(fail);
      },
      retry: (p) => {
        deliver(p);
      },
      vote: (m, option) => {
        send('chat.vote', { messageId: m.id, option }).catch(fail);
      },
      block,
      notice: setNotice,
    }),
    [send, fail, deliver, block],
  );

  const near = draft.length > CHAT_MAX_LENGTH - 200;

  return (
    <aside
      aria-label={t('chat')}
      className="wa-tile flex h-full min-h-0 w-full flex-col bg-[#150a0c]/90"
    >
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-[17px] font-medium">{t('chat')}</h2>
        <span className="ml-auto flex items-center gap-1">
          {moderator ? (
            <>
              <button
                type="button"
                aria-label={t('chat_rules')}
                title={t('chat_rules')}
                aria-pressed={view === 'rules'}
                onClick={() => {
                  setView((v) => (v === 'rules' ? null : 'rules'));
                }}
                className={toolButton}
              >
                <Shield aria-hidden className="size-4" />
              </button>
              <button
                type="button"
                aria-label={t('chat_reports')}
                title={t('chat_reports')}
                aria-pressed={view === 'reports'}
                onClick={() => {
                  setView((v) => (v === 'reports' ? null : 'reports'));
                }}
                className={toolButton}
              >
                <Flag aria-hidden className="size-4" />
              </button>
            </>
          ) : null}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

      {view === 'rules' ? (
        <ChatRulesPanel slug={slug} rules={rules} onNotice={setNotice} />
      ) : view === 'reports' ? (
        <ReportsPanel
          slug={slug}
          onDelete={(messageId) => {
            send('chat.delete', { messageId }).catch(fail);
          }}
        />
      ) : null}

      <div
        ref={scrollRef}
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        className="min-h-0 flex-1 overflow-y-auto px-2"
      >
        {rows.length === 0 ? (
          <p className="px-2 py-8 text-center text-sm text-fg-3">{t('chat_empty')}</p>
        ) : (
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              if (row === undefined) return null;
              const previous = rows[item.index - 1];
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute left-0 top-0 w-full"
                  style={{ transform: `translateY(${String(item.start)}px)` }}
                >
                  {row.kind === 'message' ? (
                    <MessageRow
                      message={row.message}
                      grouped={
                        previous?.kind === 'message' &&
                        previous.message.authorId === row.message.authorId &&
                        row.message.createdAt - previous.message.createdAt < 5 * 60_000
                      }
                      parent={row.message.replyTo === null ? undefined : byId[row.message.replyTo]}
                      myId={myId}
                      myUsername={myUsername}
                      moderator={moderator}
                      slug={slug}
                      authorMuted={
                        row.message.authorId !== null &&
                        (mutedUntil[row.message.authorId] ?? 0) > muteClock
                      }
                      actions={actions}
                    />
                  ) : (
                    <PendingRow pending={row.pending} myUsername={myUsername} actions={actions} />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <p aria-live="polite" className="h-5 truncate px-4 text-[12px] text-fg-3">
        {typers.length === 0
          ? ''
          : typers.length === 1
            ? t('chat_typingOne', { name: typers[0] ?? '' })
            : t('chat_typingMany', { name: typers[0] ?? '', count: typers.length - 1 })}
      </p>

      <form
        className="border-t border-white/[0.07] p-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {mutedNow ? (
          <p role="status" className="mb-2 text-[12px] text-fg-2">
            {t('chat_youAreMuted', { time: clock(myMute) })}
          </p>
        ) : rules.slowModeSeconds > 0 && !moderator ? (
          <p className="mb-2 text-[11px] text-fg-3">
            {t('chat_slowModeOn', { seconds: rules.slowModeSeconds })}
          </p>
        ) : null}
        {notice === null ? null : (
          <p role="alert" className="mb-2 text-[12px] text-accent">
            {notice}
          </p>
        )}
        {replyTo !== null || editing !== null ? (
          <div className="mb-2 flex items-center gap-2 rounded-[8px] bg-white/[0.05] px-3 py-1.5 text-[12px] text-fg-2">
            <span className="min-w-0 flex-1 truncate">
              {editing !== null
                ? t('chat_editing')
                : t('chat_replyingTo', { name: replyTo?.authorName ?? t('chat_deletedUser') })}
            </span>
            <button
              type="button"
              aria-label={t('chat_cancel')}
              onClick={() => {
                if (editing !== null) setDraft('');
                setEditing(null);
                setReplyTo(null);
              }}
              className="rounded p-0.5 hover:bg-white/10"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </div>
        ) : null}
        {tool === 'gif' ? (
          <GifPicker
            slug={slug}
            onPick={pickGif}
            onClose={() => {
              setTool(null);
            }}
          />
        ) : tool === 'poll' ? (
          <PollCreator
            onCreate={createPoll}
            onClose={() => {
              setTool(null);
            }}
          />
        ) : null}
        {uploads.length > 0 || uploading > 0 ? (
          <ul className="mb-2 flex gap-1.5" aria-label={t('chat_attachments')}>
            {uploads.map((u) => (
              <li key={u.id} className="relative">
                <img
                  src={u.thumbUrl}
                  alt=""
                  className="size-14 rounded-[8px] bg-white/[0.04] object-cover"
                />
                <button
                  type="button"
                  aria-label={t('chat_removeImage')}
                  onClick={() => {
                    setUploads((list) => list.filter((x) => x.id !== u.id));
                  }}
                  className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-black/80 hover:bg-black"
                >
                  <X aria-hidden className="size-3" />
                </button>
              </li>
            ))}
            {Array.from({ length: uploading }, (_, i) => (
              <li
                key={`up-${String(i)}`}
                aria-label={t('chat_uploading')}
                className="size-14 animate-pulse rounded-[8px] bg-white/[0.08]"
              />
            ))}
          </ul>
        ) : null}
        {editing === null ? (
          <div className="mb-1.5 flex gap-1">
            <input
              ref={fileRef}
              type="file"
              accept={IMAGE_TYPES}
              multiple
              hidden
              onChange={onFiles}
            />
            <button
              type="button"
              aria-label={t('chat_attachImage')}
              title={t('chat_attachImage')}
              disabled={uploads.length + uploading >= MAX_IMAGES}
              onClick={() => fileRef.current?.click()}
              className={`${toolButton} disabled:opacity-40`}
            >
              <ImagePlus aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={t('chat_gif')}
              title={t('chat_gif')}
              aria-pressed={tool === 'gif'}
              onClick={() => {
                setTool((v) => (v === 'gif' ? null : 'gif'));
              }}
              className={toolButton}
            >
              <Sticker aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={t('chat_poll')}
              title={t('chat_poll')}
              aria-pressed={tool === 'poll'}
              onClick={() => {
                setTool((v) => (v === 'poll' ? null : 'poll'));
              }}
              className={toolButton}
            >
              <BarChart3 aria-hidden className="size-4" />
            </button>
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(event) => {
              onDraft(event.target.value);
            }}
            onKeyDown={onKeyDown}
            rows={1}
            disabled={mutedNow}
            maxLength={CHAT_MAX_LENGTH}
            aria-label={t('chat_placeholder')}
            placeholder={t('chat_placeholder')}
            className="max-h-32 min-h-10 flex-1 resize-none rounded-[10px] border border-white/10 bg-white/[0.04] px-3 py-2 text-sm [field-sizing:content] placeholder:text-fg-3 focus-visible:border-accent focus-visible:outline-none"
          />
          {editing === null ? (
            <button
              type="button"
              aria-pressed={spoiler}
              aria-label={t('chat_markSpoiler')}
              title={t('chat_markSpoiler')}
              onClick={() => {
                setSpoiler((v) => !v);
              }}
              className={`grid size-10 place-items-center rounded-[10px] ${spoiler ? 'bg-white text-[#1a0c0e]' : 'text-fg-2 hover:bg-white/10'}`}
            >
              <EyeOff aria-hidden className="size-4" />
            </button>
          ) : null}
          <button
            type="submit"
            aria-label={editing === null ? t('chat_send') : t('chat_save')}
            disabled={
              mutedNow ||
              uploading > 0 ||
              (draft.trim() === '' && (editing !== null || uploads.length === 0))
            }
            className="grid size-10 place-items-center rounded-[10px] bg-accent-solid text-white hover:bg-accent-solid-hover disabled:opacity-40"
          >
            <SendHorizontal aria-hidden className="size-4" />
          </button>
        </div>
        {near ? (
          <p className="mt-1 text-right text-[11px] text-fg-3 tabular-nums">
            {CHAT_MAX_LENGTH - draft.length}
          </p>
        ) : null}
      </form>
    </aside>
  );
}

interface MessageActions {
  react: (m: ChatMessageWire, emoji: string, on: boolean) => void;
  reply: (m: ChatMessageWire) => void;
  edit: (m: ChatMessageWire) => void;
  remove: (m: ChatMessageWire) => void;
  retry: (p: PendingMessage) => void;
  vote: (m: ChatMessageWire, option: number | null) => void;
  block: (userId: string) => Promise<void>;
  notice: (text: string) => void;
}

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const toolButton =
  'grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 aria-pressed:bg-white/10 aria-pressed:text-fg-1 focus-visible:outline-2 focus-visible:outline-accent';

const iconButton =
  'grid size-7 place-items-center rounded-[6px] text-fg-2 hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-accent';

const MessageRow = memo(function MessageRow({
  message,
  grouped,
  parent,
  myId,
  myUsername,
  moderator,
  slug,
  authorMuted,
  actions,
}: {
  slug: string;
  authorMuted: boolean;
  message: ChatMessageWire;
  grouped: boolean;
  parent: ChatMessageWire | undefined;
  myId: string | null;
  myUsername: string | undefined;
  moderator: boolean;
  actions: MessageActions;
}) {
  const t = useTranslations('call');
  const [picker, setPicker] = useState(false);
  const nodes = useMemo(() => parseChat(message.text), [message.text]);
  const mine = message.authorId !== null && message.authorId === myId;
  const [renderedAt] = useState(() => Date.now());
  const canEdit = mine && !message.deleted && renderedAt - message.createdAt < CHAT_EDIT_WINDOW_MS;
  const canDelete = !message.deleted && (mine || moderator);

  if (message.kind === 'system')
    return <p className="px-2 py-1 text-center text-[12px] text-fg-3">{message.text}</p>;

  return (
    <div
      className={`group relative rounded-[8px] px-2 hover:bg-white/[0.03] ${grouped ? 'py-0.5' : 'pt-2 pb-0.5'}`}
    >
      {grouped ? null : (
        <p className="flex items-baseline gap-2 text-[13px]">
          <span className="font-medium">{message.authorName ?? t('chat_deletedUser')}</span>
          <time
            className="text-[11px] text-fg-3"
            dateTime={new Date(message.createdAt).toISOString()}
          >
            {clock(message.createdAt)}
          </time>
        </p>
      )}
      {parent === undefined ? null : (
        <p className="mt-0.5 truncate border-l-2 border-white/20 pl-2 text-[12px] text-fg-3">
          {parent.authorName ?? t('chat_deletedUser')}:{' '}
          {parent.deleted ? t('chat_deleted') : parent.text}
        </p>
      )}
      <div className="break-words text-sm leading-relaxed text-fg-1">
        {message.deleted ? (
          <span className="italic text-fg-3">{t('chat_deleted')}</span>
        ) : message.spoiler ? (
          <ChatBody nodes={[{ type: 'spoiler', children: nodes }]} myUsername={myUsername} />
        ) : (
          <ChatBody nodes={nodes} myUsername={myUsername} />
        )}
        {message.editedAt !== null && !message.deleted ? (
          <span className="ml-1 text-[11px] text-fg-3">({t('chat_edited')})</span>
        ) : null}
      </div>
      {message.deleted ? null : (
        <MessageMedia
          message={message}
          myId={myId}
          onVote={(option) => {
            actions.vote(message, option);
          }}
        />
      )}
      {message.reactions.length > 0 ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {message.reactions.map((r) => {
            const on = myId !== null && r.userIds.includes(myId);
            return (
              <button
                key={r.emoji}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  actions.react(message, r.emoji, !on);
                }}
                className={`flex h-6 items-center gap-1 rounded-full border px-2 text-[12px] tabular-nums ${on ? 'border-accent/60 bg-accent/15' : 'border-white/10 bg-white/[0.04] hover:bg-white/10'}`}
              >
                <span>{r.emoji}</span>
                {r.userIds.length}
              </button>
            );
          })}
        </div>
      ) : null}
      {message.deleted ? null : (
        <div className="absolute -top-3 right-2 hidden items-center gap-0.5 rounded-[8px] border border-white/10 bg-[#1d0f12] p-0.5 shadow-lg group-focus-within:flex group-hover:flex">
          <button
            type="button"
            aria-label={t('chat_react')}
            className={iconButton}
            onClick={() => {
              setPicker((v) => !v);
            }}
          >
            <SmilePlus aria-hidden className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('chat_reply')}
            className={iconButton}
            onClick={() => {
              actions.reply(message);
            }}
          >
            <Reply aria-hidden className="size-3.5" />
          </button>
          {canEdit ? (
            <button
              type="button"
              aria-label={t('chat_edit')}
              className={iconButton}
              onClick={() => {
                actions.edit(message);
              }}
            >
              <Pencil aria-hidden className="size-3.5" />
            </button>
          ) : null}
          {canDelete ? (
            <button
              type="button"
              aria-label={t('chat_delete')}
              className={iconButton}
              onClick={() => {
                actions.remove(message);
              }}
            >
              <Trash2 aria-hidden className="size-3.5" />
            </button>
          ) : null}
          <MessageMenu
            slug={slug}
            messageId={message.id}
            authorId={message.authorId}
            authorName={message.authorName ?? t('chat_deletedUser')}
            mine={mine}
            moderator={moderator}
            muted={authorMuted}
            onBlock={actions.block}
            onDone={actions.notice}
          />
        </div>
      )}
      {picker ? (
        <div className="mt-1 flex gap-1">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="grid size-8 place-items-center rounded-[8px] text-base hover:bg-white/10"
              onClick={() => {
                const on =
                  myId === null ||
                  !message.reactions.some((r) => r.emoji === emoji && r.userIds.includes(myId));
                actions.react(message, emoji, on);
                setPicker(false);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
});

function PendingRow({
  pending,
  myUsername,
  actions,
}: {
  pending: PendingMessage;
  myUsername: string | undefined;
  actions: MessageActions;
}) {
  const t = useTranslations('call');
  const nodes = useMemo(() => parseChat(pending.text), [pending.text]);
  return (
    <div className="px-2 py-0.5">
      <div
        className={`break-words text-sm leading-relaxed ${pending.status === 'sending' ? 'text-fg-2' : 'text-fg-1'}`}
      >
        <ChatBody
          nodes={pending.spoiler ? [{ type: 'spoiler', children: nodes }] : nodes}
          myUsername={myUsername}
        />
      </div>
      {pending.gif !== undefined || pending.attachments !== undefined ? (
        <div className="mt-1 flex gap-1 opacity-70">
          {pending.gif === undefined ? null : (
            <img src={pending.gif.preview} alt={t('chat_gif')} className="h-20 rounded-[8px]" />
          )}
          {pending.attachments?.map((a) => (
            <img
              key={a.id}
              src={a.thumbUrl}
              alt=""
              className="size-20 rounded-[8px] object-cover"
            />
          ))}
        </div>
      ) : null}
      {pending.poll === undefined ? null : (
        <p className="mt-1 text-[13px] text-fg-2">📊 {pending.poll.question}</p>
      )}
      {pending.status === 'sending' ? (
        <p className="text-[11px] text-fg-3">{t('chat_sending')}</p>
      ) : (
        <p className="flex items-center gap-2 text-[11px] text-accent">
          {pending.error ?? t('chat_failed')}
          <button
            type="button"
            className="font-medium underline underline-offset-2 hover:text-white"
            onClick={() => {
              actions.retry(pending);
            }}
          >
            {t('chat_retry')}
          </button>
        </p>
      )}
    </div>
  );
}
