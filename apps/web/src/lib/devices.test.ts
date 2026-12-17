import { describe, expect, it } from 'vitest';
import {
  classifyNetwork,
  DEFAULT_PREFS,
  loadPrefs,
  mediaFailure,
  micLevel,
  pickDevice,
  savePrefs,
} from './devices';

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
  };
}

describe('device prefs', () => {
  it('round-trips and survives garbage', () => {
    const store = memory();
    expect(loadPrefs(store)).toEqual(DEFAULT_PREFS);
    savePrefs(store, { audioInput: 'mic-2', micOn: false, camOn: true });
    expect(loadPrefs(store)).toMatchObject({ audioInput: 'mic-2', micOn: false, camOn: true });
    store.setItem('wa:devices:v1', '{not json');
    expect(loadPrefs(store)).toEqual(DEFAULT_PREFS);
    store.setItem('wa:devices:v1', JSON.stringify({ micOn: 'yes', videoInput: 42 }));
    expect(loadPrefs(store)).toEqual({ micOn: true, camOn: true });
    expect(loadPrefs(undefined)).toEqual(DEFAULT_PREFS);
  });

  it('keeps the preferred device only while it exists', () => {
    const list = [{ deviceId: 'a' }, { deviceId: 'b' }];
    expect(pickDevice(list, 'b')).toBe('b');
    expect(pickDevice(list, 'gone')).toBe('a');
    expect(pickDevice([], 'b')).toBeUndefined();
  });
});

describe('checks', () => {
  it('measures mic level from analyser bytes', () => {
    expect(micLevel([])).toBe(0);
    expect(micLevel(new Uint8Array(64).fill(128))).toBe(0);
    expect(micLevel(Uint8Array.from({ length: 64 }, (_, i) => (i % 2 ? 160 : 96)))).toBe(1);
  });

  it('rates the network by median round trip', () => {
    expect(classifyNetwork([])).toEqual({ quality: 'offline', ms: null });
    expect(classifyNetwork([40, 900, 60])).toEqual({ quality: 'good', ms: 60 });
    expect(classifyNetwork([200, 300])).toEqual({ quality: 'fair', ms: 250 });
    expect(classifyNetwork([800]).quality).toBe('poor');
  });

  it('explains media errors', () => {
    expect(mediaFailure(new DOMException('', 'NotAllowedError'))).toBe('denied');
    expect(mediaFailure(new DOMException('', 'NotFoundError'))).toBe('notFound');
    expect(mediaFailure(new DOMException('', 'NotReadableError'))).toBe('inUse');
    expect(mediaFailure(new TypeError('no mediaDevices'))).toBe('insecure');
    expect(mediaFailure('x')).toBe('unknown');
  });
});
