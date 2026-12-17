'use client';

import { useEffect, useState } from 'react';
import { mediaFailure, pickDevice, type DevicePrefs, type MediaFailure } from '../../lib/devices';

export interface DeviceLists {
  audioInput: MediaDeviceInfo[];
  videoInput: MediaDeviceInfo[];
  audioOutput: MediaDeviceInfo[];
}

const EMPTY: DeviceLists = { audioInput: [], videoInput: [], audioOutput: [] };

async function listDevices(): Promise<DeviceLists> {
  const all = await navigator.mediaDevices.enumerateDevices();
  // Before permission, labels are empty and ids are blank: show nothing rather than "Device 1".
  const real = all.filter((d) => d.deviceId !== '' && d.label !== '');
  return {
    audioInput: real.filter((d) => d.kind === 'audioinput'),
    videoInput: real.filter((d) => d.kind === 'videoinput'),
    audioOutput: real.filter((d) => d.kind === 'audiooutput'),
  };
}

/**
 * Camera + mic preview for the chosen devices. Turning the camera off stops its track so the
 * camera light goes out; changing devices reopens only what is needed.
 */
export function useMediaPreview(prefs: DevicePrefs) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [failure, setFailure] = useState<MediaFailure | null>(null);
  const [devices, setDevices] = useState<DeviceLists>(EMPTY);
  const { micOn, camOn, audioInput, videoInput } = prefs;

  useEffect(() => {
    let cancelled = false;
    let opened: MediaStream | null = null;
    const wanted = micOn || camOn;

    const open = async () => {
      if (typeof navigator.mediaDevices === 'undefined')
        throw new TypeError('mediaDevices unavailable');
      if (!wanted) return null;
      return navigator.mediaDevices.getUserMedia({
        audio: micOn
          ? {
              ...(audioInput === undefined ? {} : { deviceId: { exact: audioInput } }),
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            }
          : false,
        video: camOn
          ? {
              ...(videoInput === undefined ? {} : { deviceId: { exact: videoInput } }),
              width: { ideal: 1280 },
              height: { ideal: 720 },
              frameRate: { ideal: 30 },
            }
          : false,
      });
    };

    open()
      .then(async (media) => {
        opened = media;
        if (cancelled) {
          media?.getTracks().forEach((t) => {
            t.stop();
          });
          return;
        }
        setStream(media);
        setFailure(null);
        if (media !== null) setDevices(await listDevices());
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // A device that was unplugged since last time: fall back to the default one.
        if (error instanceof DOMException && error.name === 'OverconstrainedError') {
          setFailure('notFound');
        } else {
          setFailure(mediaFailure(error));
        }
        setStream(null);
      });

    return () => {
      cancelled = true;
      opened?.getTracks().forEach((t) => {
        t.stop();
      });
    };
  }, [micOn, camOn, audioInput, videoInput]);

  // Plugging in a headset updates the pickers.
  useEffect(() => {
    if (typeof navigator.mediaDevices === 'undefined') return;
    const onChange = () => {
      void listDevices().then(setDevices);
    };
    navigator.mediaDevices.addEventListener('devicechange', onChange);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', onChange);
    };
  }, []);

  return {
    stream,
    failure,
    devices,
    selected: {
      audioInput: pickDevice(devices.audioInput, audioInput),
      videoInput: pickDevice(devices.videoInput, videoInput),
      audioOutput: pickDevice(devices.audioOutput, prefs.audioOutput),
    },
  };
}
