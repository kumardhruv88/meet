export type PushState =
  | 'unsupported' // no service workers / push in this browser
  | 'off' // the server has no VAPID keys
  | 'denied' // notifications blocked in browser settings
  | 'subscribed'
  | 'available'
  | 'loading';

/** `urlBase64ToUint8Array` from the Web Push docs: VAPID keys are base64url. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}
