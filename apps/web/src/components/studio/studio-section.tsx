'use client';

import {
  Camera,
  CameraOff,
  Circle,
  Mic,
  Music,
  Scissors,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { revealFile } from '../../lib/desktop';
import { CLIP_LENGTHS, duration } from '../../lib/studio/clips';
import { meterFill, type ChannelId } from '../../lib/studio/mixer';
import { SCENES, sceneForKey } from '../../lib/studio/scenes';
import type { Studio } from './use-studio';

const CHANNELS: { id: ChannelId; icon: typeof Mic }[] = [
  { id: 'game', icon: Volume2 },
  { id: 'mic', icon: Mic },
  { id: 'music', icon: Music },
];

function Meter({ db }: { db: number }) {
  const fill = meterFill(db);
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden>
      <div
        className={`h-full rounded-full transition-[width] duration-100 ${db > -6 ? 'bg-red-400' : db > -18 ? 'bg-amber-300' : 'bg-emerald-400'}`}
        style={{ width: `${String(fill * 100)}%` }}
      />
    </div>
  );
}

/** Scenes, mixer, recording, clips and client-direct RTMP for a running studio. */
export function StudioSection({ studio }: { studio: Studio }) {
  const t = useTranslations('studio');
  const musicRef = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState<{ text: string; path?: string } | null>(null);
  const [rtmpUrl, setRtmpUrl] = useState('');
  const [micOn, setMicOn] = useState(false);
  const ffmpeg = studio.desktop?.ffmpeg === true;
  const { setScene } = studio;

  // Scene hotkeys 1–4 (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if ((target?.closest('input, textarea, [contenteditable="true"]') ?? null) !== null) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const scene = sceneForKey(e.key);
      if (scene !== null) setScene(scene);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [setScene]);

  useEffect(() => {
    if (studio.recording === null) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, [studio.recording]);

  const fail = (e: unknown) => {
    setNote({ text: e instanceof Error ? e.message : t('failed') });
  };

  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h3 className="text-[12px] font-medium uppercase tracking-wider text-fg-3">
          {t('scenes')}
        </h3>
        <div className="grid grid-cols-4 gap-1.5">
          {SCENES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={studio.scene === s.id}
              onClick={() => {
                studio.setScene(s.id);
              }}
              className={`relative rounded-[10px] px-1 py-2 text-[12px] font-medium ${studio.scene === s.id ? 'bg-red-600 text-white' : 'bg-white/5 text-fg-2 hover:bg-white/10'}`}
            >
              {t(`scene_${s.id}`)}
              <kbd className="absolute right-1 top-0.5 text-[9px] opacity-60">{s.hotkey}</kbd>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            studio.toggleCam().catch(fail);
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12px] hover:bg-white/15"
        >
          {studio.camOn ? (
            <CameraOff aria-hidden className="size-3.5" />
          ) : (
            <Camera aria-hidden className="size-3.5" />
          )}
          {studio.camOn ? t('camOff') : t('camOn')}
        </button>
      </section>

      <section className="space-y-2">
        <h3 className="text-[12px] font-medium uppercase tracking-wider text-fg-3">{t('mixer')}</h3>
        <ul className="space-y-2">
          {CHANNELS.map(({ id, icon: Icon }) => {
            const ch = studio.channels[id];
            const present =
              id === 'game' ? true : id === 'mic' ? micOn : studio.hasChannel('music');
            return (
              <li key={id} className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={
                    ch.muted
                      ? t('unmute', { name: t(`ch_${id}`) })
                      : t('mute', { name: t(`ch_${id}`) })
                  }
                  onClick={() => {
                    studio.setChannel(id, { muted: !ch.muted });
                  }}
                  className={`grid size-7 shrink-0 place-items-center rounded-[8px] ${ch.muted ? 'bg-red-500/20 text-red-300' : 'bg-white/10'}`}
                >
                  {ch.muted ? (
                    <VolumeX aria-hidden className="size-3.5" />
                  ) : (
                    <Icon aria-hidden className="size-3.5" />
                  )}
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span>{t(`ch_${id}`)}</span>
                    {id === 'mic' ? (
                      <button
                        type="button"
                        className="text-fg-3 hover:text-fg-1"
                        onClick={() => {
                          studio.toggleMic().then((on) => {
                            setMicOn(on === true);
                          }, fail);
                        }}
                      >
                        {micOn ? t('remove') : t('add')}
                      </button>
                    ) : id === 'music' ? (
                      <button
                        type="button"
                        className="text-fg-3 hover:text-fg-1"
                        onClick={() => musicRef.current?.click()}
                      >
                        {present ? t('change') : t('add')}
                      </button>
                    ) : null}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={ch.volume}
                    disabled={!present}
                    aria-label={t('volume', { name: t(`ch_${id}`) })}
                    onChange={(e) => {
                      studio.setChannel(id, { volume: Number(e.target.value) });
                    }}
                    className="h-1 w-full accent-red-500 disabled:opacity-30"
                  />
                  <Meter db={present ? studio.levels[id] : -60} />
                </div>
              </li>
            );
          })}
        </ul>
        <input
          ref={musicRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file !== undefined) studio.playMusic(file);
          }}
        />
        <p className="text-[11px] text-fg-3">{t('musicRights')}</p>
      </section>

      <section className="space-y-2">
        <h3 className="text-[12px] font-medium uppercase tracking-wider text-fg-3">
          {t('capture')}
        </h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              studio.toggleRecording().catch(fail);
            }}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium ${studio.recording === null ? 'bg-white/10 hover:bg-white/15' : 'bg-red-600 text-white'}`}
          >
            {studio.recording === null ? (
              <Circle aria-hidden className="size-3.5 fill-red-500 text-red-500" />
            ) : (
              <Square aria-hidden className="size-3.5 fill-white" />
            )}
            {studio.recording === null
              ? t('record')
              : t('stopRecording', { time: duration(now - studio.recording) })}
          </button>
          {CLIP_LENGTHS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={!ffmpeg}
              title={ffmpeg ? undefined : t('needsDesktop')}
              onClick={() => {
                studio.clip(s).then((path) => {
                  setNote({ text: t('clipSaved'), path });
                }, fail);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[13px] hover:bg-white/15 disabled:opacity-40"
            >
              <Scissors aria-hidden className="size-3.5" />
              {t('clip', { seconds: s })}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-fg-3">
          {studio.desktop === null
            ? t('browserCapture')
            : ffmpeg
              ? t('desktopCapture', { encoder: studio.desktop.encoder ?? 'x264' })
              : t('noFfmpeg')}
        </p>
        {note === null ? null : (
          <p
            role="status"
            className="flex items-center justify-between gap-2 rounded-[8px] bg-white/5 px-2.5 py-1.5 text-[12px]"
          >
            {note.text}
            {note.path === undefined ? null : (
              <button
                type="button"
                className="text-accent hover:underline"
                onClick={() => {
                  if (note.path !== undefined) revealFile(note.path).catch(fail);
                }}
              >
                {t('show')}
              </button>
            )}
          </p>
        )}
      </section>

      {ffmpeg ? (
        <section className="space-y-2">
          <h3 className="text-[12px] font-medium uppercase tracking-wider text-fg-3">
            {t('direct')}
          </h3>
          <p className="text-[11px] text-fg-3">{t('directHint')}</p>
          {studio.directRtmp.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                studio.setDirect([]).catch(fail);
              }}
              className="h-9 w-full rounded-full bg-white/10 text-[13px] hover:bg-white/15"
            >
              {t('directStop')}
            </button>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const url = rtmpUrl.trim();
                if (!/^rtmps?:\/\/\S+\/\S+$/.test(url)) {
                  setNote({ text: t('directInvalid') });
                  return;
                }
                studio.setDirect([url]).then(() => {
                  setRtmpUrl('');
                }, fail);
              }}
            >
              <input
                type="password"
                autoComplete="off"
                value={rtmpUrl}
                onChange={(e) => {
                  setRtmpUrl(e.target.value);
                }}
                placeholder="rtmp://…/app/your-key"
                aria-label={t('directUrl')}
                className="h-9 min-w-0 flex-1 rounded-[8px] border border-white/10 bg-black/30 px-3 text-[13px] outline-none focus:border-accent"
              />
              <button
                type="submit"
                aria-label={t('directStart')}
                className="grid size-9 place-items-center rounded-[8px] bg-red-600 text-white"
              >
                <Upload aria-hidden className="size-4" />
              </button>
            </form>
          )}
        </section>
      ) : null}
    </div>
  );
}
