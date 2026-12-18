/**
 * End-to-end encrypted rooms. The room key lives only in the link's #fragment,
 * which browsers never send to a server, so neither WatchAlong nor the SFU can
 * read the media: LiveKit encrypts every frame with it (insertable streams).
 */

const PARAM = 'k';
/** 32 random bytes as base64url: 43 characters. */
const KEY = /^[A-Za-z0-9_-]{43}$/;

export function newRoomKey(
  random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b),
): string {
  const bytes = random(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** The room key from a `#k=…` fragment, or null when the room is not encrypted. */
export function roomKeyFrom(hash: string): string | null {
  const key = new URLSearchParams(hash.replace(/^#/, '')).get(PARAM);
  return key !== null && KEY.test(key) ? key : null;
}

/** The room link carrying its key, e.g. for the invite button. */
export function encryptedLink(origin: string, slug: string, key: string): string {
  return `${origin}/r/${slug}#${PARAM}=${key}`;
}

/** True when this browser can encrypt media frames (Chrome, Edge, Firefox, Safari 15.4+). */
export function supportsE2ee(): boolean {
  if (typeof window === 'undefined') return false;
  const sender = window.RTCRtpSender as unknown as { prototype: object } | undefined;
  return (
    typeof window.Worker === 'function' &&
    ('RTCRtpScriptTransform' in window ||
      (sender !== undefined && 'createEncodedStreams' in sender.prototype))
  );
}
