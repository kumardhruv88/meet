'use client';

import { POLL_MAX_OPTIONS, type ChatMessageWire } from '@watchalong/protocol';
import { Plus, Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { API_URL } from '../../lib/api';
import { useSession } from '../../lib/session';

export interface GifResult {
  id: string;
  url: string;
  preview: string;
  width: number;
  height: number;
  description: string;
}

export interface UploadedImage {
  id: string;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
}

/** Only https URLs, or the API's own (plain http in development), go into `src`. */
const httpsOrApi = (url: string) => url.startsWith('https://') || url.startsWith(`${API_URL}/`);

/** Scales width × height down to fit `max` on the longest side. */
function fit(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * GIF, images, link preview and poll of a message. Inside a spoiler the media
 * stays blurred until the reader reveals it.
 */
export function MessageMedia({
  message,
  myId,
  onVote,
}: {
  message: ChatMessageWire;
  myId: string | null;
  onVote: (option: number | null) => void;
}) {
  const t = useTranslations('call');
  const [revealed, setRevealed] = useState(false);
  const hidden = message.spoiler && !revealed;
  const blur = hidden ? 'blur-xl' : '';
  const hasMedia = message.gif !== null || message.attachments.length > 0;

  return (
    <>
      {hasMedia ? (
        <div className="relative mt-1 inline-block max-w-full overflow-hidden rounded-[10px]">
          {message.gif !== null && httpsOrApi(message.gif.url) ? (
            <img
              src={message.gif.url}
              alt={t('chat_gif')}
              loading="lazy"
              referrerPolicy="no-referrer"
              {...fit(message.gif.width, message.gif.height, 240)}
              className={`block max-w-full ${blur}`}
            />
          ) : null}
          {message.attachments.length > 0 ? (
            <div
              className={`grid gap-1 ${message.attachments.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}
            >
              {message.attachments
                .filter((a) => httpsOrApi(a.url))
                .map((a) => (
                  <a
                    key={a.id}
                    href={hidden ? undefined : a.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('chat_openImage')}
                  >
                    <img
                      src={a.thumbUrl}
                      alt=""
                      loading="lazy"
                      {...fit(a.width, a.height, message.attachments.length > 1 ? 120 : 240)}
                      className={`block max-w-full bg-white/[0.04] object-cover ${blur}`}
                    />
                  </a>
                ))}
            </div>
          ) : null}
          {hidden ? (
            <button
              type="button"
              onClick={() => {
                setRevealed(true);
              }}
              className="absolute inset-0 grid place-items-center bg-black/40 text-[12px] font-medium"
            >
              {t('chat_spoilerHidden')}
            </button>
          ) : null}
        </div>
      ) : null}

      {message.preview !== null ? (
        <a
          href={message.preview.url}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          className="mt-1 flex max-w-[320px] gap-3 rounded-[10px] border border-white/10 bg-white/[0.04] p-2 hover:bg-white/[0.07]"
        >
          <span className="min-w-0 flex-1">
            {message.preview.siteName === null ? null : (
              <span className="block truncate text-[11px] text-fg-3">
                {message.preview.siteName}
              </span>
            )}
            <span className="line-clamp-2 block text-[13px] font-medium">
              {message.preview.title}
            </span>
            {message.preview.description === null ? null : (
              <span className="mt-0.5 line-clamp-2 block text-[12px] text-fg-2">
                {message.preview.description}
              </span>
            )}
          </span>
          {message.preview.image === null ? null : (
            <img
              src={message.preview.image}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              className="size-16 shrink-0 rounded-[6px] object-cover"
            />
          )}
        </a>
      ) : null}

      {message.poll !== null ? <PollView poll={message.poll} myId={myId} onVote={onVote} /> : null}
    </>
  );
}

function PollView({
  poll,
  myId,
  onVote,
}: {
  poll: NonNullable<ChatMessageWire['poll']>;
  myId: string | null;
  onVote: (option: number | null) => void;
}) {
  const t = useTranslations('call');
  const total = poll.options.reduce((n, o) => n + o.voterIds.length, 0);
  const mine = myId === null ? -1 : poll.options.findIndex((o) => o.voterIds.includes(myId));
  const [now] = useState(() => Date.now());
  const closed = poll.closesAt !== null && poll.closesAt <= now;
  return (
    <fieldset className="mt-1 max-w-[320px] rounded-[10px] border border-white/10 bg-white/[0.04] p-3">
      <legend className="sr-only">{poll.question}</legend>
      <p aria-hidden className="mb-2 text-[13px] font-medium">
        {poll.question}
      </p>
      <ul className="flex flex-col gap-1.5">
        {poll.options.map((o, i) => {
          const share = total === 0 ? 0 : Math.round((o.voterIds.length / total) * 100);
          const chosen = i === mine;
          return (
            <li key={i}>
              <button
                type="button"
                disabled={closed}
                aria-pressed={chosen}
                onClick={() => {
                  onVote(chosen ? null : i);
                }}
                className={`relative flex w-full items-center justify-between overflow-hidden rounded-[8px] border px-2.5 py-1.5 text-left text-[13px] ${chosen ? 'border-accent/60' : 'border-white/10 hover:bg-white/[0.06]'}`}
              >
                <span
                  aria-hidden
                  className="absolute inset-y-0 left-0 bg-accent/20"
                  style={{ width: `${String(share)}%` }}
                />
                <span className="relative min-w-0 truncate">{o.text}</span>
                <span className="relative ml-2 text-[12px] text-fg-2 tabular-nums">{share}%</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-fg-3">
        {t('chat_pollVotes', { count: total })}
        {closed ? ` · ${t('chat_pollClosed')}` : ''}
      </p>
    </fieldset>
  );
}

/** Tenor search through the API; picking a GIF sends it right away. */
export function GifPicker({
  slug,
  onPick,
  onClose,
}: {
  slug: string;
  onPick: (gif: GifResult) => void;
  onClose: () => void;
}) {
  const t = useTranslations('call');
  const { request } = useSession();
  const [query, setQuery] = useState('');
  const [state, setState] = useState<{ results: GifResult[]; error: boolean; q: string } | null>(
    null,
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const q = query.trim();
      request<{ results: GifResult[] }>(`/v1/rooms/${slug}/gifs?q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
      }).then(
        (page) => {
          setState({ results: page.results, error: false, q });
        },
        () => {
          if (!controller.signal.aborted) setState({ results: [], error: true, q });
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, request, slug]);

  return (
    <div className="mb-2 rounded-[10px] border border-white/10 bg-[#1d0f12] p-2">
      <div className="mb-2 flex items-center gap-2">
        <label className="flex flex-1 items-center gap-2 rounded-[8px] bg-white/[0.05] px-2">
          <Search aria-hidden className="size-3.5 text-fg-3" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
            }}
            maxLength={100}
            placeholder={t('chat_gifSearch')}
            aria-label={t('chat_gifSearch')}
            className="h-8 flex-1 bg-transparent text-[13px] outline-none placeholder:text-fg-3"
          />
        </label>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <div className="grid max-h-56 grid-cols-3 gap-1 overflow-y-auto">
        {state === null ? (
          <p className="col-span-3 py-6 text-center text-[12px] text-fg-3">{t('chat_loading')}</p>
        ) : state.error ? (
          <p className="col-span-3 py-6 text-center text-[12px] text-fg-3">{t('chat_gifError')}</p>
        ) : state.results.length === 0 ? (
          <p className="col-span-3 py-6 text-center text-[12px] text-fg-3">{t('chat_gifNone')}</p>
        ) : (
          state.results.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                onPick(g);
              }}
              className="overflow-hidden rounded-[6px] focus-visible:outline-2 focus-visible:outline-accent"
            >
              <img
                src={g.preview}
                alt={g.description || t('chat_gif')}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="block aspect-square w-full bg-white/[0.04] object-cover"
              />
            </button>
          ))
        )}
      </div>
      <p className="mt-1 text-right text-[10px] text-fg-3">{t('chat_gifAttribution')}</p>
    </div>
  );
}

/** Question plus 2–10 options; sending happens in the composer. */
export function PollCreator({
  onCreate,
  onClose,
}: {
  onCreate: (poll: { question: string; options: string[] }) => void;
  onClose: () => void;
}) {
  const t = useTranslations('call');
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const filled = options.map((o) => o.trim()).filter((o) => o !== '');
  const ready = question.trim() !== '' && filled.length >= 2;
  const input =
    'h-8 w-full rounded-[8px] border border-white/10 bg-white/[0.04] px-2 text-[13px] placeholder:text-fg-3 focus-visible:border-accent focus-visible:outline-none';

  return (
    <div className="mb-2 flex flex-col gap-1.5 rounded-[10px] border border-white/10 bg-[#1d0f12] p-2">
      <div className="flex items-center gap-2">
        <input
          autoFocus
          value={question}
          maxLength={300}
          onChange={(e) => {
            setQuestion(e.target.value);
          }}
          placeholder={t('chat_pollQuestion')}
          aria-label={t('chat_pollQuestion')}
          className={input}
        />
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 shrink-0 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      {options.map((o, i) => (
        <input
          key={i}
          value={o}
          maxLength={100}
          onChange={(e) => {
            setOptions((list) => list.map((v, j) => (j === i ? e.target.value : v)));
          }}
          placeholder={t('chat_pollOption', { n: i + 1 })}
          aria-label={t('chat_pollOption', { n: i + 1 })}
          className={input}
        />
      ))}
      <div className="flex items-center justify-between">
        <button
          type="button"
          disabled={options.length >= POLL_MAX_OPTIONS}
          onClick={() => {
            setOptions((list) => [...list, '']);
          }}
          className="flex items-center gap-1 rounded-[8px] px-2 py-1 text-[12px] text-fg-2 hover:bg-white/10 disabled:opacity-40"
        >
          <Plus aria-hidden className="size-3.5" />
          {t('chat_pollAdd')}
        </button>
        <button
          type="button"
          disabled={!ready}
          onClick={() => {
            onCreate({ question: question.trim(), options: filled });
          }}
          className="rounded-[8px] bg-accent-solid px-3 py-1 text-[12px] font-medium text-white hover:bg-accent-solid-hover disabled:opacity-40"
        >
          {t('chat_pollCreate')}
        </button>
      </div>
    </div>
  );
}
