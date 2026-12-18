'use client';

import { useMediaDeviceSelect, useTrackToggle } from '@livekit/components-react';
import { Track } from 'livekit-client';
import {
  Clapperboard,
  Gauge,
  LayoutGrid,
  Gamepad2,
  Radio,
  ListVideo,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  PhoneOff,
  Settings2,
  Square,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { LocalFileBar, useLocalFile } from './local-file';
import { ShareSheet, SilentShareWarning, useCinemaShare } from './share-sheet';
import type { ViewMode } from './stage';
import { WatchSheet } from './watch-sheet';

const round =
  'relative grid size-12 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-50';
const idle = 'bg-white/[0.08] text-fg-1 hover:bg-white/[0.15]';
const alert = 'bg-accent-solid text-white hover:bg-accent-solid-hover';
const active = 'bg-white text-[#1a0c0e] hover:bg-white/90';

function RoundButton({
  label,
  pressed,
  tone,
  onClick,
  disabled,
  badge,
  children,
}: {
  label: string;
  pressed?: boolean;
  tone: 'idle' | 'alert' | 'active';
  onClick: () => void;
  disabled?: boolean;
  badge?: number;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
      disabled={disabled}
      onClick={onClick}
      className={`${round} ${tone === 'alert' ? alert : tone === 'active' ? active : idle}`}
    >
      {children}
      {badge !== undefined && badge > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-accent-solid px-1 text-[11px] font-semibold text-white tabular-nums shadow-[0_0_0_2px_#0b0607]">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

export function ControlBar({
  view,
  onView,
  lowData,
  onLowData,
  peopleOpen,
  onPeople,
  lobbyCount,
  chatOpen,
  onChat,
  listOpen,
  onList,
  gameOpen,
  onGame,
  liveOpen,
  onLive,
  unread,
  canShare,
  onLeave,
  onDeviceError,
}: {
  view: ViewMode;
  onView: (view: ViewMode) => void;
  lowData: boolean;
  onLowData: () => void;
  peopleOpen: boolean;
  onPeople: () => void;
  lobbyCount: number;
  chatOpen: boolean;
  onChat: () => void;
  listOpen: boolean;
  onList: () => void;
  gameOpen: boolean;
  onGame: () => void;
  liveOpen: boolean;
  /** Absent when Go Live is unavailable (encrypted calls: egress can't decrypt). */
  onLive?: (() => void) | undefined;
  /** Unread chat messages, shown on the chat button. */
  unread: number;
  canShare: boolean;
  onLeave: () => void;
  onDeviceError: () => void;
}) {
  const t = useTranslations('call');
  const mic = useTrackToggle({ source: Track.Source.Microphone, onDeviceError });
  const cam = useTrackToggle({ source: Track.Source.Camera, onDeviceError });
  // Tab, window or system audio comes along, so everyone hears the movie being shared.
  const share = useCinemaShare(onDeviceError);
  // A movie from this computer, streamed to the room with optional subtitles.
  const [fileError, setFileError] = useState<string | null>(null);
  const localFile = useLocalFile(setFileError);
  const [shareSheet, setShareSheet] = useState(false);
  const [watchSheet, setWatchSheet] = useState(false);
  const [settings, setSettings] = useState(false);

  return (
    <div className="relative flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
      {shareSheet ? (
        <ShareSheet
          share={share}
          fileActive={localFile.active}
          onFile={(file) => {
            setFileError(null);
            void localFile.start(file);
          }}
          onClose={() => {
            setShareSheet(false);
          }}
        />
      ) : null}
      {shareSheet || watchSheet ? null : <LocalFileBar file={localFile} />}
      {fileError === null ? null : (
        <p
          role="alert"
          className="absolute bottom-16 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-black/85 py-1.5 pl-4 pr-1.5 text-[12px] text-white"
        >
          {fileError}
          <button
            type="button"
            aria-label={t('close')}
            onClick={() => {
              setFileError(null);
            }}
            className="grid size-6 place-items-center rounded-full hover:bg-white/15"
          >
            ×
          </button>
        </p>
      )}
      <SilentShareWarning share={share} />
      {watchSheet ? (
        <WatchSheet
          onClose={() => {
            setWatchSheet(false);
          }}
          onShareInstead={() => {
            setWatchSheet(false);
            setShareSheet(true);
          }}
        />
      ) : null}
      <RoundButton
        label={mic.enabled ? t('micMute') : t('micUnmute')}
        pressed={!mic.enabled}
        tone={mic.enabled ? 'idle' : 'alert'}
        disabled={mic.pending}
        onClick={() => void mic.toggle()}
      >
        {mic.enabled ? (
          <Mic aria-hidden className="size-5" />
        ) : (
          <MicOff aria-hidden className="size-5" />
        )}
      </RoundButton>
      <RoundButton
        label={cam.enabled ? t('camOff') : t('camOn')}
        pressed={!cam.enabled}
        tone={cam.enabled ? 'idle' : 'alert'}
        disabled={cam.pending}
        onClick={() => void cam.toggle()}
      >
        {cam.enabled ? (
          <Video aria-hidden className="size-5" />
        ) : (
          <VideoOff aria-hidden className="size-5" />
        )}
      </RoundButton>
      <RoundButton
        label={t('watch_title')}
        pressed={watchSheet}
        tone={watchSheet ? 'active' : 'idle'}
        onClick={() => {
          setShareSheet(false);
          setWatchSheet((v) => !v);
        }}
      >
        <Clapperboard aria-hidden className="size-5" />
      </RoundButton>
      {canShare ? (
        <RoundButton
          label={share.active ? t('shareStop') : t('shareStart')}
          pressed={share.active || shareSheet}
          tone={share.active ? 'active' : 'idle'}
          disabled={share.pending || localFile.pending}
          onClick={() => {
            setWatchSheet(false);
            setShareSheet((v) => !v);
          }}
        >
          {share.active ? (
            <MonitorX aria-hidden className="size-5" />
          ) : (
            <MonitorUp aria-hidden className="size-5" />
          )}
        </RoundButton>
      ) : null}
      <RoundButton
        label={view === 'grid' ? t('speakerView') : t('gridView')}
        tone="idle"
        onClick={() => {
          onView(view === 'grid' ? 'speaker' : 'grid');
        }}
      >
        {view === 'grid' ? (
          <Square aria-hidden className="size-5" />
        ) : (
          <LayoutGrid aria-hidden className="size-5" />
        )}
      </RoundButton>
      <RoundButton
        label={lowData ? t('lowDataOn') : t('lowDataOff')}
        pressed={lowData}
        tone={lowData ? 'active' : 'idle'}
        onClick={onLowData}
      >
        <Gauge aria-hidden className="size-5" />
      </RoundButton>
      <RoundButton
        label={t('settings')}
        pressed={settings}
        tone={settings ? 'active' : 'idle'}
        onClick={() => {
          setSettings((v) => !v);
        }}
      >
        <Settings2 aria-hidden className="size-5" />
      </RoundButton>
      <RoundButton
        label={t('people')}
        pressed={peopleOpen}
        tone={peopleOpen ? 'active' : 'idle'}
        onClick={onPeople}
        badge={lobbyCount}
      >
        <Users aria-hidden className="size-5" />
      </RoundButton>
      <RoundButton
        label={unread > 0 ? t('chatUnread', { count: unread }) : t('chat')}
        pressed={chatOpen}
        tone={chatOpen ? 'active' : 'idle'}
        onClick={onChat}
        badge={unread > 99 ? 99 : unread}
      >
        <MessageSquare aria-hidden className="size-5" />
      </RoundButton>
      <RoundButton
        label={t('upNext')}
        pressed={listOpen}
        tone={listOpen ? 'active' : 'idle'}
        onClick={onList}
      >
        <ListVideo aria-hidden className="size-5" />
      </RoundButton>
      <RoundButton
        label={t('games')}
        pressed={gameOpen}
        tone={gameOpen ? 'active' : 'idle'}
        onClick={onGame}
      >
        <Gamepad2 aria-hidden className="size-5" />
      </RoundButton>
      {canShare && onLive !== undefined ? (
        <RoundButton
          label={t('goLive')}
          pressed={liveOpen}
          tone={liveOpen ? 'active' : 'idle'}
          onClick={onLive}
        >
          <Radio aria-hidden className="size-5" />
        </RoundButton>
      ) : null}
      <button
        type="button"
        onClick={onLeave}
        className="ml-1 inline-flex h-12 items-center gap-2 rounded-full bg-accent-solid px-5 text-[15px] font-medium text-white shadow-[0_10px_30px_-10px_rgb(255_69_69/0.8)] transition-colors hover:bg-accent-solid-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <PhoneOff aria-hidden className="size-5" />
        {t('leave')}
      </button>
      {settings ? (
        <DeviceSettings
          onClose={() => {
            setSettings(false);
          }}
        />
      ) : null}
    </div>
  );
}

function DeviceSettings({ onClose }: { onClose: () => void }) {
  const t = useTranslations('call');
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    panel.current?.querySelector('select')?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={t('settings')}
      className="wa-tile absolute bottom-16 left-1/2 z-20 grid w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 gap-4 bg-[#1a0c0e]/95 p-5 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.9)]"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-medium">{t('settings')}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <DeviceSelect kind="audioinput" label={t('microphone')} />
      <DeviceSelect kind="videoinput" label={t('camera')} />
      <DeviceSelect kind="audiooutput" label={t('speaker')} />
    </div>
  );
}

function DeviceSelect({ kind, label }: { kind: MediaDeviceKind; label: string }) {
  const id = useId();
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind });
  if (devices.length === 0) return null;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-fg-2">
        {label}
      </label>
      <select
        id={id}
        value={activeDeviceId}
        onChange={(event) => void setActiveMediaDevice(event.target.value)}
        className="h-10 w-full truncate rounded-[10px] border border-white/10 bg-[#1a0c0e] px-3 text-sm text-fg-1 focus-visible:border-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
      >
        {devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label === '' ? d.deviceId.slice(0, 8) : d.label}
          </option>
        ))}
      </select>
    </div>
  );
}
