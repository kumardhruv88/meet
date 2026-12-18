'use client';

import { useLocalParticipant } from '@livekit/components-react';
import { Track } from 'livekit-client';
import {
  Clapperboard,
  FileVideo,
  Gamepad2,
  Info,
  Monitor,
  MonitorX,
  VolumeX,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useRef, useState } from 'react';
import { canShareAudio, SHARE_PRESETS, type ShareMode } from '../../lib/cinema';
import { canPlayLocalFile, VIDEO_FILE_ACCEPT } from './local-file';

/**
 * Starting and stopping a share. Opening the sheet asks what is being shared,
 * so a movie gets cinema settings and a document gets crisp text. After a
 * movie share starts without sound, the sharer is told right away, because
 * forgetting "Share tab audio" is the most common way a watch party fails.
 */
export function useCinemaShare(onDeviceError: () => void) {
  const { localParticipant, isScreenShareEnabled } = useLocalParticipant();
  const [pending, setPending] = useState(false);
  const [mode, setMode] = useState<ShareMode | null>(null);
  const [silent, setSilent] = useState(false);

  const start = useCallback(
    async (next: ShareMode) => {
      setPending(true);
      setSilent(false);
      try {
        if (localParticipant.isScreenShareEnabled)
          await localParticipant.setScreenShareEnabled(false);
        const preset = SHARE_PRESETS[next];
        await localParticipant.setScreenShareEnabled(true, preset.capture, preset.publish);
        setMode(next);
        const audio = localParticipant.getTrackPublication(Track.Source.ScreenShareAudio);
        if (next === 'movie' && audio === undefined) setSilent(true);
      } catch (error) {
        // Cancelling the browser's picker is not an error worth reporting.
        if (!(error instanceof DOMException && error.name === 'NotAllowedError')) onDeviceError();
      } finally {
        setPending(false);
      }
    },
    [localParticipant, onDeviceError],
  );

  const stop = useCallback(async () => {
    setPending(true);
    try {
      await localParticipant.setScreenShareEnabled(false);
    } finally {
      setPending(false);
      setSilent(false);
    }
  }, [localParticipant]);

  // The browser's own "Stop sharing" button can end the share without us.
  const active = isScreenShareEnabled;

  return {
    active,
    pending,
    mode: active ? mode : null,
    silent: active && silent,
    start,
    stop,
    dismissSilent: () => {
      setSilent(false);
    },
  };
}

export type CinemaShare = ReturnType<typeof useCinemaShare>;

export function ShareSheet({
  share,
  onClose,
  onFile,
  fileActive,
}: {
  share: CinemaShare;
  onClose: () => void;
  /** Play a video file from this computer for everyone. */
  onFile: (file: File) => void;
  fileActive: boolean;
}) {
  const t = useTranslations('call');
  const audioOk = canShareAudio();
  const fileOk = canPlayLocalFile();
  const fileRef = useRef<HTMLInputElement>(null);
  const choose = (mode: ShareMode) => {
    onClose();
    void share.start(mode);
  };
  const option =
    'flex w-full items-start gap-3 rounded-[12px] border border-white/10 bg-white/[0.04] p-3 text-left transition-colors hover:border-white/25 hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-accent';

  return (
    <div
      role="dialog"
      aria-label={t('share_title')}
      className="absolute bottom-16 left-1/2 z-30 w-[min(92vw,380px)] -translate-x-1/2 rounded-[16px] border border-white/10 bg-[#1a0c0e]/95 p-4 shadow-2xl backdrop-blur"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-medium">{t('share_title')}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          autoFocus
          className={option}
          onClick={() => {
            choose('movie');
          }}
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-accent-solid/20 text-accent">
            <Clapperboard aria-hidden className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-medium">{t('share_movie')}</span>
            <span className="mt-0.5 block text-[12px] text-fg-2">{t('share_movieHint')}</span>
          </span>
        </button>
        <button
          type="button"
          className={option}
          onClick={() => {
            choose('game');
          }}
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-violet-500/20 text-violet-300">
            <Gamepad2 aria-hidden className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-medium">{t('share_game')}</span>
            <span className="mt-0.5 block text-[12px] text-fg-2">{t('share_gameHint')}</span>
          </span>
        </button>
        <button
          type="button"
          className={option}
          onClick={() => {
            choose('screen');
          }}
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-white/10">
            <Monitor aria-hidden className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-medium">{t('share_screen')}</span>
            <span className="mt-0.5 block text-[12px] text-fg-2">{t('share_screenHint')}</span>
          </span>
        </button>
        {fileOk ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept={VIDEO_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                e.target.value = '';
                if (picked === undefined) return;
                onClose();
                onFile(picked);
              }}
            />
            <button type="button" className={option} onClick={() => fileRef.current?.click()}>
              <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-white/10">
                <FileVideo aria-hidden className="size-5" />
              </span>
              <span>
                <span className="block text-sm font-medium">{t('file_title')}</span>
                <span className="mt-0.5 block text-[12px] text-fg-2">{t('file_hint')}</span>
              </span>
            </button>
          </>
        ) : null}
      </div>
      <ul className="mt-3 flex flex-col gap-1.5 text-[12px] text-fg-2">
        <li className="flex gap-2">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-fg-3" />
          {audioOk ? t('share_tipAudio') : t('share_tipNoAudio')}
        </li>
        <li className="flex gap-2">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-fg-3" />
          {t('share_tipHeadphones')}
        </li>
        <li className="flex gap-2">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-fg-3" />
          {t('share_tipBlack')}
        </li>
      </ul>
      {share.active && !fileActive ? (
        <button
          type="button"
          onClick={() => {
            onClose();
            void share.stop();
          }}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-[10px] bg-white/10 py-2 text-sm hover:bg-white/15"
        >
          <MonitorX aria-hidden className="size-4" />
          {t('shareStop')}
        </button>
      ) : null}
    </div>
  );
}

/** Shown to the sharer when a movie share has no sound. */
export function SilentShareWarning({ share }: { share: CinemaShare }) {
  const t = useTranslations('call');
  if (!share.silent) return null;
  return (
    <div
      role="alert"
      className="fixed left-1/2 top-20 z-50 flex w-[min(92vw,520px)] -translate-x-1/2 items-start gap-3 rounded-[14px] border border-amber-400/30 bg-[#2a1a08]/95 p-3 shadow-2xl backdrop-blur"
    >
      <VolumeX aria-hidden className="mt-0.5 size-5 shrink-0 text-amber-300" />
      <div className="min-w-0 flex-1 text-[13px]">
        <p className="font-medium text-amber-100">{t('share_silentTitle')}</p>
        <p className="mt-0.5 text-amber-100/80">{t('share_silentBody')}</p>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => void share.start('movie')}
            className="rounded-[8px] bg-amber-300 px-3 py-1 text-[12px] font-medium text-[#2a1a08] hover:bg-amber-200"
          >
            {t('share_again')}
          </button>
          <button
            type="button"
            onClick={share.dismissSilent}
            className="rounded-[8px] px-3 py-1 text-[12px] text-amber-100/80 hover:bg-white/10"
          >
            {t('share_continueSilent')}
          </button>
        </div>
      </div>
    </div>
  );
}
