# 05 — Media Pipeline & A/V Quality

This is the most important engineering document. It explains **why Zoom and Meet lag when sharing movies** and the exact settings WatchAlong uses to avoid it.

---

## 1. Root causes of lag in meeting apps

| Symptom                                | Cause                                                                                                                                                    | Our fix                                                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Choppy video in action scenes          | Screen-share encoders default to `contentHint: "detail"/"text"`: they keep resolution sharp and **drop frames** under congestion (`maintain-resolution`) | `contentHint: "motion"`, `degradationPreference: "maintain-framerate"` for movie content  |
| Blocky low-res picture                 | Bitrate capped at ~1–2.5 Mbps for screen share                                                                                                           | 3–6 Mbps for 1080p30 content; SVC layers for weaker receivers                             |
| Thin, mono, muffled movie audio        | Shared audio passes through **AEC + noise suppression + AGC**, downmixed to mono at ~32–64 kbps speech bitrate                                           | Separate **content audio track**: processing OFF, stereo, 48 kHz, 128–256 kbps Opus       |
| Quiet scenes cut out, dialogue "pumps" | DTX (discontinuous transmission) and AGC                                                                                                                 | DTX off, AGC off on content                                                               |
| Audio/video drift                      | Audio and video sent as unrelated tracks, different jitter buffers                                                                                       | Content A+V in the **same MediaStream / sync group**; RTCP sender reports for lip-sync    |
| Stutter on Wi-Fi                       | Small jitter buffer tuned for conversation (~40–80 ms)                                                                                                   | **Watch-mode jitter buffer** (250–500 ms) on content tracks only; people stay low-latency |
| Movie heard twice / echo               | Movie audio from viewers' speakers leaks into mics                                                                                                       | Headphone nudge, AEC, ducking, bleed detection (§5)                                       |

Key insight: **a movie is one-way broadcast content, not conversation.** It can tolerate ~0.5 s extra latency in exchange for perfect smoothness. People's voices cannot. So we treat them as **two classes of media** with different settings in the same room.

---

## 2. Track classes

| Class           | Source                        | Codec                                                                | Bitrate                                            | Processing                                    | Jitter buffer target               | Priority    |
| --------------- | ----------------------------- | -------------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------- | ---------------------------------- | ----------- |
| `voice`         | Mic                           | Opus mono 48 kHz                                                     | 32–64 kbps (adaptive)                              | AEC + NS + AGC ON, DTX ON, RED ON             | Default (low latency)              | **high**    |
| `camera`        | Webcam                        | VP8/H.264 simulcast (3 layers)                                       | 150 kbps–1.7 Mbps                                  | Background blur optional                      | Default                            | medium      |
| `content-video` | Screen/tab/file/cloud browser | VP9 SVC (L3T3_KEY) → AV1 where supported; H.264 fallback (Safari/HW) | 1.5–6 Mbps (1080p30), up to 10 Mbps (1440p60, Pro) | `contentHint=motion`                          | **300 ms** (watch mode)            | high        |
| `content-audio` | Tab/system/app/file audio     | **Opus stereo 48 kHz**                                               | **128 kbps default, 192–256 kbps HQ**              | **AEC/NS/AGC OFF, DTX OFF**, FEC + **RED ON** | **300 ms** (same as content-video) | **highest** |
| `game-video`    | Game capture                  | VP9/AV1/H.264                                                        | 4–8 Mbps @ 1080p60                                 | `contentHint=motion`                          | **80 ms** (interactive)            | high        |

> Content audio has the highest priority. Under congestion the SFU and sender drop **content video layers first**, then camera layers. Movie audio is the last thing to degrade, because users notice bad audio long before bad video.

---

## 3. Capture configuration

### 3.1 Browser — Cinema Screen Share

```ts
const stream = await navigator.mediaDevices.getDisplayMedia({
  video: { frameRate: { ideal: 30, max: 60 }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: 2,
    sampleRate: 48000,
    suppressLocalAudioPlayback: false, // host keeps hearing the movie
  },
  systemAudio: 'include', // Chrome: offer "share system audio" (Windows)
  selfBrowserSurface: 'exclude',
  surfaceSwitching: 'include', // switch tabs without re-sharing
  preferCurrentTab: false,
});

const [v] = stream.getVideoTracks();
v.contentHint = mode === 'movie' ? 'motion' : 'detail'; // 'detail' for docs/slides

const [a] = stream.getAudioTracks();
a.contentHint = 'music';
```

**Browser reality check:**

- Tab audio: Chromium only (Chrome, Edge, Brave, Opera); the user must tick "Share tab audio". The UI shows an animated hint.
- Window or full-screen audio: Chrome on Windows only (system loopback). macOS browsers can't capture system audio, so we push the **desktop app**.
- Firefox and Safari: video only. Offer Sync Mode or the desktop app.
- If `getAudioTracks().length === 0` after sharing, show "No audio is being shared. Re-share and tick _Share tab audio_" instantly. This is the most common user error.

### 3.2 Publishing with LiveKit

```ts
await room.localParticipant.publishTrack(a, {
  source: Track.Source.ScreenShareAudio,
  name: 'content-audio',
  audioPreset: { maxBitrate: 192_000 }, // musicHighQualityStereo is 128k; HQ 192–256k
  forceStereo: true,
  dtx: false,
  red: true,
  stream: 'content', // same stream id → lip-sync group
});

await room.localParticipant.publishTrack(v, {
  source: Track.Source.ScreenShare,
  name: 'content-video',
  stream: 'content',
  videoCodec: 'vp9', // 'av1' when both ends support; backupCodec: h264
  backupCodec: { codec: 'h264' },
  scalabilityMode: 'L3T3_KEY',
  screenShareEncoding: { maxBitrate: 4_500_000, maxFramerate: 30, priority: 'high' },
  degradationPreference: 'maintain-framerate',
});
```

Resulting Opus SDP fmtp (verified in QA): `minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=192000;usedtx=0`.

### 3.3 Desktop app (Tauri) — native capture

The browser can't capture app audio on macOS and can't capture **a single app's** audio anywhere, so the desktop app handles it natively and publishes through the **LiveKit Rust SDK**:

| OS                  | Video                                      | Audio                                                                                                                                                   |
| ------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows 10 2004+/11 | Windows.Graphics.Capture (per-window, GPU) | **WASAPI process loopback** (`AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK`): capture _only_ VLC's or the game's audio, excluding Discord/notifications |
| macOS 13+           | ScreenCaptureKit                           | ScreenCaptureKit audio (`capturesAudio`, `excludesCurrentProcessAudio`)                                                                                 |
| Linux               | PipeWire portal                            | PipeWire monitor                                                                                                                                        |

Encoding uses hardware where available (NVENC, AMF, QuickSync, VideoToolbox), so 1080p60 game streams use under 5 % CPU.

### 3.4 Local file mode

- **Browser:** `<video src=blob>` → `video.captureStream()` → publish both tracks. The host's player is the master clock. Subtitles are sent over a data channel as `{start,end,text}` cues, so each viewer renders them locally (crisp at any size, per-viewer language).
- **Desktop:** FFmpeg demux/decode → the raw frames go to the WebRTC encoder. This supports MKV/HEVC/AC3/DTS that browsers can't play. 5.1 is downmixed to stereo with dialogue-preserving coefficients (center +3 dB) so speech stays clear.

### 3.5 Cloud browser

Container: Xvfb/Wayland headless → Chromium → PulseAudio null sink → GStreamer (`ximagesrc`/`pulsesrc` → x264/VP9 + opusenc stereo 192k) → Pion publisher into LiveKit as `content-video` + `content-audio` with the same settings as above. Input events from the controlling user arrive via the data channel, then xdotool/uinput.

---

## 4. Network adaptation

### 4.1 Sender side

- Google Congestion Control (GCC) via transport-wide CC, as standard in LiveKit.
- **Priority ordering** when the uplink is constrained: content-audio > voice > content-video base layer > camera > content-video upper layers.
- Host upload check before sharing: if upstream is under 4 Mbps, suggest 720p30 automatically and show "Your upload is limited. Sharing at 720p for smooth playback."

### 4.2 SFU / receiver side

- **VP9/AV1 SVC** (one encode, many layers). The SFU forwards the spatial and temporal layer each receiver can handle, so a 3G viewer gets 360p15 without hurting others.
- **Adaptive stream** (LiveKit): cams rendered as small bubbles get low layers; hidden cams are paused. During theater mode this saves 60–80 % of downlink.
- **Low-data mode** (PRD W-19): unsubscribe from all cams and keep voice plus content.

### 4.3 Loss resilience

| Mechanism                                           | Applies to                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Opus in-band FEC + **RED** (redundant audio frames) | voice, content-audio                                                                          |
| NACK + RTX retransmission                           | all video (watch-mode jitter buffer gives time for retransmits to arrive, which is a big win) |
| PLI/FIR keyframe requests, rate-limited             | video                                                                                         |
| ICE restart + TURN/TCP 443 fallback                 | all; seamless network switch (Wi-Fi → 4G)                                                     |

### 4.4 Watch-mode jitter buffer

On subscription, the client sets `RTCRtpReceiver.jitterBufferTarget` (Chrome 114+/Safari) to **300 ms** for both content receivers. They are in the same A/V sync group, so lip-sync is preserved. The result: content survives jitter spikes up to ~300 ms with zero stutter and room for NACK retransmissions. Voice keeps the default target, so conversation stays snappy.

---

## 5. Audio experience in the room

### 5.1 Mixing on the client

```
content-audio ─▶ GainNode(movieVolume) ─▶ DuckingCompressor ─┐
voice (each) ─▶ GainNode(perPersonVol) ─▶ VoiceBus ──────────┼─▶ Destination (stereo)
                                    └──── sidechain key ─────┘
```

- Separate sliders: **Movie**, **People**, each person (PRD W-14).
- **Smart ducking** (W-13): when the voice bus has VAD activity, the movie is reduced by 6 dB (user-adjustable 0–12 dB), attack 50 ms, release 400 ms. Default ON in screen-share/file modes, OFF in Sync Mode (we don't control the Netflix tab volume; the extension can set `video.volume` if the user allows).
- Output: Web Audio at 48 kHz stereo, with `latencyHint: 'playback'` for the content path.

### 5.2 Echo / movie bleed

Sync Mode viewers play Netflix from speakers, and their mic picks it up. Browser AEC only cancels audio it plays out itself, not another tab's audio. Mitigations:

1. **Headphones nudge** on joining a watch session (detect wired/Bluetooth output via `enumerateDevices` labels).
2. **Bleed detector**: cross-correlate the mic signal against the known content audio fingerprint (screen-share mode) or detect sustained music-like spectral content (Sync Mode). Then suggest push-to-talk or auto-enable "Movie mode mic": stronger NS (RNNoise WASM) plus a higher VAD threshold.
3. Push-to-talk (`Space`, configurable) and a one-tap "Mute while movie plays" toggle.

### 5.3 Voice quality

- Noise suppression: browser NS plus optional **RNNoise/DeepFilterNet WASM** ("Studio voice") for fans, keyboards and traffic.
- Opus voice 32 kbps mono, upgradable to 64 kbps.

---

## 6. Playback Sync Engine (Sync Mode / Embed / Direct / everyone-has-file)

### 6.1 Clock synchronization

NTP-style over the WebSocket:

```
t0 = client.now(); send ping
server replies with ts (server monotonic ms)
t1 = client.now()
rtt = t1 - t0 ; offset = ts - (t0 + t1)/2
```

Take 8 samples on join, keep the one with the lowest RTT, re-sample every 30 s and on visibility change. Typical accuracy is ±5–15 ms.

### 6.2 Authoritative state

```ts
type PlaybackState = {
  mediaId: string; // canonical: 'netflix:81234567', 'yt:dQw4w9WgXcQ'
  status: 'playing' | 'paused' | 'buffering_barrier' | 'ended';
  position: number; // seconds at `at`
  at: number; // server time (ms) when position was true
  rate: number; // 1.0 default
  seq: number; // monotonic; clients drop stale updates
  controller: 'host' | 'cohosts' | 'everyone';
};
// expected position at server time T: position + (T - at)/1000 * rate  (if playing)
```

Play commands are scheduled **in the future** (`at = now + 300 ms`, enough for the slowest RTT), so every client starts on the same instant instead of "when the message arrived".

### 6.3 Drift correction (Syncplay-inspired)

Every 1 s each client computes `drift = localPos − expectedPos`:

| \|drift\|                        | Action                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| < 100 ms                         | none (imperceptible)                                                                                              |
| 100 ms – 2 s                     | adjust `playbackRate` to 1 ± min(0.08, \|drift\|/4) until within 50 ms (smooth, inaudible pitch-preserved change) |
| > 2 s                            | hard seek to `expectedPos + seekLatency[adapter]` (learned per site; Netflix ~400 ms)                             |
| Adapter disallows `playbackRate` | hard seek threshold lowered to 500 ms                                                                             |

### 6.4 Buffering barrier

- If any client reports `buffering` for more than 1.5 s and "pause for buffering" is ON, the room enters `buffering_barrier` and everyone pauses. When all report `canplay`, play resumes after a 300 ms schedule.
- A client who stays stuck for more than 15 s is **dropped from the barrier** (badge: "Riya is catching up"), so one bad connection doesn't freeze the room.
- Implemented as a pure state machine (`barrierStep` in `@watchalong/sync-engine`): the room actor feeds it buffering reports and 250 ms ticks. A member who buffers again after recovering rejoins the barrier, so holds can extend while people are genuinely stuck, but once reports stop the room is always released within 15 s (property-tested).
- The whole sync stack (clock sync, drift policy, scheduled starts) is checked by a seeded, deterministic simulator (`simulate`): random clock offsets (±5 s) and skew (±100 ppm), one-way delay 5–210 ms, player speed error ±0.2 %, seek latency up to 400 ms, start error ±5 s. Property: drift p95 < 150 ms and max < 250 ms after 40 s, with no seeks and at most a few gentle rate nudges per minute. The tolerance is 100 ms (not 150 ms) because the simulator showed that a player running 0.15 % fast saw-tooths up to the tolerance, which put p95 right on the 150 ms SLO.

### 6.5 Ads, intros, episodes

- Adapters emit `ad_playing`. The room treats it as a per-user buffering state with a 2-minute cap.
- `episode_changed` with a new `mediaId` prompts everyone to auto-advance (W-16).
- "Skip intro" pressed by the controller becomes a seek command for everyone.

---

## 7. Latency budget — Cinema Screen Share (glass-to-glass)

| Stage                           | Target                                               |
| ------------------------------- | ---------------------------------------------------- |
| Capture                         | 16 ms                                                |
| Encode (HW)                     | 10–25 ms                                             |
| Network uplink + SFU + downlink | 40–150 ms                                            |
| Watch-mode jitter buffer        | 300 ms                                               |
| Decode + render                 | 20–30 ms                                             |
| **Total**                       | **~400–520 ms** (people's voices remain ~150–250 ms) |

The host also hears the movie ~0.4 s before viewers. To keep reactions in step, the **host's own playback can be delayed** ("Watch in sync with friends" toggle). The host then watches the SFU's return stream rather than the local tab, so the laugh lands at the same moment for everyone.

---

## 8. Quality telemetry

Every 10 s each client sends a `getStats()` digest: RTT, jitter, packet loss, `framesDropped`, `freezeCount`, `totalFreezesDuration`, `concealedSamples`/`totalSamplesReceived` (audio concealment), `jitterBufferDelay`, encoder `qualityLimitationReason`, sync drift. Dashboards and alerts are in [13](13-infrastructure-devops-scaling.md); QA thresholds in [14](14-testing-qa.md).

| SLO                             | Target         |
| ------------------------------- | -------------- |
| Content audio concealment ratio | < 0.5 %        |
| Content video freezes > 200 ms  | < 1 per 10 min |
| Sync drift p95                  | < 150 ms       |
| Lip-sync offset                 | within ±45 ms  |
