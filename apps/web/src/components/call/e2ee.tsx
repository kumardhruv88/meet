'use client';

import { useRoomContext } from '@livekit/components-react';
import { ExternalE2EEKeyProvider } from 'livekit-client';
import { Lock, LockOpen } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { encryptedLink, newRoomKey, roomKeyFrom, supportsE2ee } from '../../lib/e2ee';

export interface RoomEncryption {
  /** The room key from the link, or null for a regular room. */
  key: string | null;
  /** Passed to LiveKit's RoomOptions when the room is encrypted and the browser can do it. */
  options: { keyProvider: ExternalE2EEKeyProvider; worker: Worker } | null;
}

/** Reads the key from `#k=` once per join and prepares the encryption worker. */
export function useRoomEncryption(): RoomEncryption {
  const [key] = useState(() =>
    typeof window === 'undefined' ? null : roomKeyFrom(window.location.hash),
  );
  const options = useMemo<RoomEncryption['options']>(() => {
    if (key === null || !supportsE2ee()) return null;
    return {
      keyProvider: new ExternalE2EEKeyProvider(),
      worker: new Worker(new URL('livekit-client/e2ee-worker', import.meta.url)),
    };
  }, [key]);
  useEffect(
    () => () => {
      options?.worker.terminate();
    },
    [options],
  );
  return { key, options };
}

/** Loads the key, then switches frame encryption on (inside LiveKitRoom). */
export function E2eeActivator({ encryption }: { encryption: RoomEncryption }) {
  const room = useRoomContext();
  useEffect(() => {
    const { key, options } = encryption;
    if (key === null || options === null) return;
    void options.keyProvider.setKey(key).then(() => room.setE2EEEnabled(true));
  }, [room, encryption]);
  return null;
}

/** Header chip: shows the lock and copies the encrypted link, or offers to encrypt. */
export function EncryptionBadge({
  slug,
  encryption,
}: {
  slug: string;
  encryption: RoomEncryption;
}) {
  const t = useTranslations('call');
  const [copied, setCopied] = useState(false);
  const chip =
    'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

  if (encryption.key !== null) {
    const key = encryption.key;
    const active = encryption.options !== null;
    return (
      <button
        type="button"
        title={active ? t('e2ee_hint') : t('e2ee_unsupported')}
        onClick={() => {
          void navigator.clipboard
            .writeText(encryptedLink(window.location.origin, slug, key))
            .then(() => {
              setCopied(true);
              window.setTimeout(() => {
                setCopied(false);
              }, 2000);
            });
        }}
        className={`${chip} ${active ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25' : 'bg-amber-400/15 text-amber-200'}`}
      >
        <Lock className="size-3.5" aria-hidden />
        <span>{copied ? t('e2ee_copied') : t('e2ee_on')}</span>
      </button>
    );
  }
  if (!supportsE2ee()) return null;
  return (
    <button
      type="button"
      title={t('e2ee_enableHint')}
      onClick={() => {
        // The key must exist before connecting, so the call restarts with it.
        window.location.hash = `k=${newRoomKey()}`;
        window.location.reload();
      }}
      className={`${chip} hidden text-fg-3 hover:bg-white/[0.08] hover:text-fg-1 sm:inline-flex`}
    >
      <LockOpen className="size-3.5" aria-hidden />
      <span>{t('e2ee_enable')}</span>
    </button>
  );
}
