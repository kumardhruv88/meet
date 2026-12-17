'use client';

import { Mic, MicOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { Link } from '../../i18n/navigation';
import { api, ApiError, formText, type PublicUser, type Session } from '../../lib/api';
import { loadPrefs, savePrefs, type DevicePrefs } from '../../lib/devices';
import { useSession } from '../../lib/session';
import { fieldClass, primaryButtonClass } from '../auth-shell';
import type { RoomSummary } from '../home/types';
import { Avatar } from '../home/panel';
import { MicMeter, playTestTone, useNetworkCheck } from './checks';
import { useMediaPreview, type DeviceLists } from './use-media-preview';

export interface JoinedRoom {
  status: 'joined';
  room: RoomSummary;
  livekit: { url: string; token: string };
  ws: { url: string; ticket: string };
}
type JoinResult = JoinedRoom | { status: 'waiting'; room: RoomSummary };

type Phase =
  | { name: 'setup' }
  | { name: 'joining' }
  | { name: 'waiting' }
  | { name: 'joined'; result: JoinedRoom }
  | { name: 'notFound' };

const WAIT_POLL_MS = 4000;

export function PreJoin({ slug }: { slug: string }) {
  const t = useTranslations('prejoin');
  const { state, signIn, request } = useSession();
  const [prefs, setPrefs] = useState<DevicePrefs>(() => loadPrefs(window.localStorage));
  const media = useMediaPreview(prefs);
  const [room, setRoom] = useState<RoomSummary | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: 'setup' });
  const [error, setError] = useState<string | null>(null);

  const update = useCallback((patch: Partial<DevicePrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      savePrefs(window.localStorage, next);
      return next;
    });
  }, []);

  const signedIn = state.status === 'signedIn';
  useEffect(() => {
    if (!signedIn) return;
    request<RoomSummary>(`/v1/rooms/${slug}`).then(setRoom, (err: unknown) => {
      if (err instanceof ApiError && err.status === 404) setPhase({ name: 'notFound' });
    });
  }, [signedIn, slug, request]);

  const finish = useCallback(
    (result: JoinResult) => {
      setRoom(result.room);
      if (result.status === 'joined') {
        // The call screen picks this up (tokens are short-lived and stay in this tab only).
        sessionStorage.setItem(`wa:join:${slug}`, JSON.stringify(result));
        setPhase({ name: 'joined', result });
      } else {
        setPhase({ name: 'waiting' });
      }
    },
    [slug],
  );

  // Knocking: once the host admits us we are a member, and joining again lets us in.
  useEffect(() => {
    if (phase.name !== 'waiting') return;
    const id = setInterval(() => {
      request<RoomSummary>(`/v1/rooms/${slug}`)
        .then((r) =>
          r.myRole === null
            ? null
            : request<JoinResult>(`/v1/rooms/${slug}/join`, { method: 'POST' }),
        )
        .then((result) => {
          if (result !== null) finish(result);
        })
        .catch(() => undefined);
    }, WAIT_POLL_MS);
    return () => {
      clearInterval(id);
    };
  }, [phase.name, slug, request, finish]);

  function onJoin(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = formText(event.currentTarget, 'displayName');
    setPhase({ name: 'joining' });
    setError(null);
    const join = async (): Promise<JoinResult> => {
      if (state.status === 'signedIn')
        return request<JoinResult>(`/v1/rooms/${slug}/join`, { method: 'POST' });
      const session = await api<Session>('/v1/auth/guest', {
        method: 'POST',
        body: { displayName },
      });
      signIn(session);
      return api<JoinResult>(`/v1/rooms/${slug}/join`, {
        method: 'POST',
        token: session.accessToken,
      });
    };
    join().then(finish, (err: unknown) => {
      if (err instanceof ApiError && err.status === 404) {
        setPhase({ name: 'notFound' });
        return;
      }
      setError(err instanceof ApiError ? err.message : String(err));
      setPhase({ name: 'setup' });
    });
  }

  if (phase.name === 'notFound') {
    return (
      <div className="wa-tile mx-auto max-w-md p-8">
        <h1 className="text-2xl font-semibold tracking-[-0.025em]">{t('notFoundTitle')}</h1>
        <p className="mt-3 leading-relaxed text-fg-2">{t('notFoundBody')}</p>
        <Link href="/home" className={`${primaryButtonClass} mt-8`}>
          {t('backHome')}
        </Link>
      </div>
    );
  }

  if (phase.name === 'joined') return <Joined slug={slug} room={phase.result.room} />;

  const title = room === null ? t('titleCode', { code: slug }) : t('title', { room: room.name });
  const knock = room?.access === 'knock' && room.myRole === null;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-8">
      <div className="grid min-w-0 gap-4">
        <Preview
          stream={media.stream}
          prefs={prefs}
          name={state.status === 'signedIn' ? state.user.displayName : ''}
          onToggleMic={() => {
            update({ micOn: !prefs.micOn });
          }}
          onToggleCam={() => {
            update({ camOn: !prefs.camOn });
          }}
        />
        {media.failure === null ? null : (
          <p
            role="alert"
            className="rounded-[10px] border border-accent/30 bg-accent/10 px-4 py-3 text-sm leading-relaxed text-fg-1"
          >
            {t(`fail_${media.failure}`)}
          </p>
        )}
        <DeviceSettings
          devices={media.devices}
          selected={media.selected}
          prefs={prefs}
          stream={media.stream}
          update={update}
        />
      </div>

      <div className="wa-tile p-6 sm:p-7 lg:sticky lg:top-6">
        <h1 className="text-[1.6rem] font-semibold leading-tight tracking-[-0.025em] break-words text-balance">
          {title}
        </h1>
        {phase.name === 'waiting' ? (
          <div aria-live="polite" className="mt-4">
            <p className="flex items-center gap-2 font-medium">
              <span className="wa-live-dot size-2 rounded-full bg-accent" />
              {t('waitingTitle')}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-fg-2">{t('waitingBody')}</p>
            <button
              type="button"
              onClick={() => {
                setPhase({ name: 'setup' });
              }}
              className="mt-6 h-11 w-full rounded-[10px] border border-white/10 text-[15px] font-medium hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {t('cancel')}
            </button>
          </div>
        ) : (
          <JoinForm
            onSubmit={onJoin}
            pending={phase.name === 'joining'}
            error={error}
            knock={knock}
            signedInAs={state.status === 'signedIn' ? state.user.displayName : null}
            loading={state.status === 'loading'}
            slug={slug}
          />
        )}
        <NetworkRow />
      </div>
    </div>
  );
}

function Preview({
  stream,
  prefs,
  name,
  onToggleMic,
  onToggleCam,
}: {
  stream: MediaStream | null;
  prefs: DevicePrefs;
  name: string;
  onToggleMic: () => void;
  onToggleCam: () => void;
}) {
  const t = useTranslations('prejoin');
  const video = useRef<HTMLVideoElement>(null);
  const hasVideo = prefs.camOn && stream !== null && stream.getVideoTracks().length > 0;

  useEffect(() => {
    if (video.current !== null) video.current.srcObject = hasVideo ? stream : null;
  }, [stream, hasVideo]);

  const toggle =
    'grid size-12 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
  return (
    <div className="relative aspect-video overflow-hidden rounded-2xl border border-white/10 bg-[#120708] shadow-[0_30px_80px_-30px_rgb(0_0_0/0.9)]">
      <video
        ref={video}
        autoPlay
        playsInline
        muted
        aria-label={t('preview')}
        className={`size-full -scale-x-100 object-cover transition-opacity duration-300 ${hasVideo ? 'opacity-100' : 'opacity-0'}`}
      />
      {hasVideo ? null : (
        <div className="absolute inset-0 grid place-items-center">
          <div className="grid justify-items-center gap-3 text-fg-2">
            {name === '' ? (
              <VideoOff aria-hidden className="size-8" />
            ) : (
              <span className="scale-[2]">
                <Avatar name={name} url={null} />
              </span>
            )}
            <p className="mt-4 text-sm">{t('cameraOff')}</p>
          </div>
        </div>
      )}
      {name === '' ? null : (
        <span className="absolute left-3 top-3 rounded-full bg-black/55 px-3 py-1 text-[13px] font-medium backdrop-blur">
          {name}
        </span>
      )}
      <div className="absolute inset-x-0 bottom-4 flex justify-center gap-3">
        <button
          type="button"
          onClick={onToggleMic}
          aria-pressed={!prefs.micOn}
          aria-label={prefs.micOn ? t('micOn') : t('micOff')}
          className={`${toggle} ${prefs.micOn ? 'bg-white/15 backdrop-blur hover:bg-white/25' : 'bg-accent-solid text-white hover:bg-accent-solid-hover'}`}
        >
          {prefs.micOn ? (
            <Mic aria-hidden className="size-5" />
          ) : (
            <MicOff aria-hidden className="size-5" />
          )}
        </button>
        <button
          type="button"
          onClick={onToggleCam}
          aria-pressed={!prefs.camOn}
          aria-label={prefs.camOn ? t('camOn') : t('camOff')}
          className={`${toggle} ${prefs.camOn ? 'bg-white/15 backdrop-blur hover:bg-white/25' : 'bg-accent-solid text-white hover:bg-accent-solid-hover'}`}
        >
          {prefs.camOn ? (
            <Video aria-hidden className="size-5" />
          ) : (
            <VideoOff aria-hidden className="size-5" />
          )}
        </button>
      </div>
    </div>
  );
}

const selectClass =
  'h-10 w-full min-w-0 truncate rounded-[10px] border border-white/10 bg-[#1a0c0e] px-3 text-sm text-fg-1 focus-visible:border-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-60';

function DeviceSettings({
  devices,
  selected,
  prefs,
  stream,
  update,
}: {
  devices: DeviceLists;
  selected: {
    audioInput: string | undefined;
    videoInput: string | undefined;
    audioOutput: string | undefined;
  };
  prefs: DevicePrefs;
  stream: MediaStream | null;
  update: (patch: Partial<DevicePrefs>) => void;
}) {
  const t = useTranslations('prejoin');
  const id = useId();
  const [testing, setTesting] = useState(false);
  // Choosing an output device is only possible where the browser supports setSinkId.
  const canPickOutput =
    devices.audioOutput.length > 0 &&
    typeof window !== 'undefined' &&
    'setSinkId' in AudioContext.prototype;

  const picker = (
    label: string,
    key: 'audioInput' | 'videoInput' | 'audioOutput',
    list: MediaDeviceInfo[],
  ) => (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={`${id}-${key}`} className="text-[13px] font-medium text-fg-2">
        {label}
      </label>
      <select
        id={`${id}-${key}`}
        value={selected[key] ?? ''}
        disabled={list.length === 0}
        onChange={(event) => {
          update({ [key]: event.target.value });
        }}
        className={selectClass}
      >
        {list.length === 0 ? <option value="">{t('systemDefault')}</option> : null}
        {list.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="wa-tile grid gap-4 p-5 sm:grid-cols-3">
      <div className="grid min-w-0 gap-2">
        {picker(t('microphone'), 'audioInput', devices.audioInput)}
        <MicMeter stream={prefs.micOn ? stream : null} label={t('micLevel')} />
      </div>
      {picker(t('camera'), 'videoInput', devices.videoInput)}
      <div className="grid min-w-0 gap-2">
        {canPickOutput ? (
          picker(t('speaker'), 'audioOutput', devices.audioOutput)
        ) : (
          <p className="text-[13px] font-medium text-fg-2">{t('speaker')}</p>
        )}
        <button
          type="button"
          disabled={testing}
          onClick={() => {
            setTesting(true);
            void playTestTone(canPickOutput ? selected.audioOutput : undefined)
              .catch(() => undefined)
              .finally(() => {
                setTesting(false);
              });
          }}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-[10px] border border-white/10 px-3 text-sm font-medium transition-colors hover:bg-white/[0.08] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Volume2 aria-hidden className="size-4" />
          {testing ? t('testing') : t('testSpeaker')}
        </button>
      </div>
    </div>
  );
}

function JoinForm({
  onSubmit,
  pending,
  error,
  knock,
  signedInAs,
  loading,
  slug,
}: {
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  pending: boolean;
  error: string | null;
  knock: boolean;
  signedInAs: string | null;
  loading: boolean;
  slug: string;
}) {
  const t = useTranslations('prejoin');
  const id = useId();
  return (
    <form onSubmit={onSubmit} className="mt-2 grid gap-4">
      <p className="text-sm leading-relaxed text-fg-2">{t('ready')}</p>
      {signedInAs === null && !loading ? (
        <div className="grid gap-2">
          <label htmlFor={`${id}-name`} className="text-sm font-medium">
            {t('nameLabel')}
          </label>
          <input
            id={`${id}-name`}
            name="displayName"
            required
            maxLength={50}
            autoComplete="nickname"
            placeholder={t('namePlaceholder')}
            className={fieldClass}
          />
        </div>
      ) : signedInAs === null ? null : (
        <p className="text-sm text-fg-3">{t('joiningAs', { name: signedInAs })}</p>
      )}
      <p role="alert" className="text-[13px] text-accent empty:hidden">
        {error}
      </p>
      <button type="submit" disabled={pending || loading} className={primaryButtonClass}>
        {pending ? t('joining') : knock ? t('askToJoin') : t('join')}
      </button>
      {signedInAs === null && !loading ? (
        <Link
          href={`/sign-in?next=${encodeURIComponent(`/r/${slug}`)}`}
          className="justify-self-center text-sm text-fg-2 underline-offset-4 hover:text-fg-1 hover:underline"
        >
          {t('signInInstead')}
        </Link>
      ) : null}
    </form>
  );
}

function NetworkRow() {
  const t = useTranslations('prejoin');
  const net = useNetworkCheck();
  const tone =
    net.quality === 'good'
      ? 'bg-emerald-400'
      : net.quality === 'fair'
        ? 'bg-amber-400'
        : net.quality === 'checking'
          ? 'bg-white/30 wa-live-dot'
          : 'bg-accent';
  return (
    <div
      className="mt-6 flex items-start gap-2.5 border-t border-white/[0.07] pt-4 text-[13px] text-fg-2"
      aria-live="polite"
    >
      <span aria-hidden className={`mt-1 size-2 shrink-0 rounded-full ${tone}`} />
      <p>
        <span className="font-medium text-fg-1">{t('network')}</span>{' '}
        {t(`net_${net.quality}`, { ms: net.ms ?? 0 })}
      </p>
    </div>
  );
}

function Joined({ slug, room }: { slug: string; room: RoomSummary }) {
  const t = useTranslations('prejoin');
  const { request } = useSession();
  const [members, setMembers] = useState<PublicUser[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    request<PublicUser[]>(`/v1/rooms/${slug}/members`).then(setMembers, () => undefined);
  }, [slug, request]);

  return (
    <div className="wa-tile mx-auto max-w-xl p-7 sm:p-8" aria-live="polite">
      <p className="flex items-center gap-2 text-sm font-medium text-accent">
        <span className="wa-live-dot size-2 rounded-full bg-accent" />
        {room.slug}
      </p>
      <h1 className="mt-2 text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] break-words">
        {t('joinedTitle', { room: room.name })}
      </h1>
      <p className="mt-2 leading-relaxed text-fg-2">{t('joinedBody')}</p>
      {members.length > 0 ? (
        <>
          <h2 className="mt-7 text-sm font-medium text-fg-3">{t('inRoom')}</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex items-center gap-2 rounded-full bg-white/[0.05] py-1 pl-1 pr-3 text-sm"
              >
                <Avatar name={m.displayName} url={m.avatarUrl} />
                {m.displayName}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <div className="mt-8 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(window.location.href).then(() => {
              setCopied(true);
            });
          }}
          className="h-11 rounded-[10px] bg-accent-solid px-5 text-[15px] font-medium text-white hover:bg-accent-solid-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {copied ? t('copied') : t('copyInvite')}
        </button>
        <Link
          href="/home"
          className="inline-flex h-11 items-center rounded-[10px] border border-white/10 px-5 text-[15px] font-medium hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t('backHome')}
        </Link>
      </div>
    </div>
  );
}
