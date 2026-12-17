# 17 — Game Live Streaming & Sharing ("Go Live")

Gamers can stream gameplay **to friends inside a WatchAlong room** at low latency and, optionally, **restream at the same time to Twitch, YouTube Live, Kick or any RTMP destination**. It comes with a light streaming studio (scenes, audio mixer, clips), all free.

---

## 1. User features

| ID    | As a streamer I want to...                                                                                                                    | Priority |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| GL-1  | **Go Live in a room**: share my game at 1080p60 with game audio to friends, with < 200 ms latency so they can react and backseat in real time | P1       |
| GL-2  | **Multistream**: send the same stream to Twitch, YouTube, Kick or custom RTMP with toggles per platform                                       | P1       |
| GL-3  | **Scenes**: Main (game + cam), Game only, Starting soon, Be right back; switch with hotkeys                                                   | P1       |
| GL-4  | **Audio mixer**: mic, game audio, desktop audio, music, friends' voices (room call), each with level, mute and meter                          | P1       |
| GL-5  | **Video settings**: resolution (720p/1080p/1440p), FPS (30/60), bitrate (auto/max)                                                            | P1       |
| GL-6  | Overlay: webcam frame, room chat overlay, alerts (new viewer, follows from connected platforms)                                               | P2       |
| GL-7  | **Clip**: save the last 30/60 s as a clip (local ring buffer) and share it in room chat                                                       | P1       |
| GL-8  | Record locally (MP4)                                                                                                                          | P1       |
| GL-9  | **Unified chat**: messages from the room plus Twitch/YouTube/Kick chat in one feed, with a platform icon per message                          | P2       |
| GL-10 | Stream health: bitrate, dropped frames, CPU/GPU encoder load, per-destination status                                                          | P1       |
| GL-11 | Viewers in the room can **spectate** the stream, react and chat; a "Watch party for my stream" public link                                    | P1       |
| GL-12 | Co-streaming: invite a friend's camera or game into my broadcast layout                                                                       | P2       |

## 2. Architecture

```mermaid
flowchart LR
  subgraph Streamer PC — Desktop app (Tauri)
    CAP[Game capture<br/>WGC / ScreenCaptureKit]
    AUD[Audio: WASAPI process loopback<br/>game only + mic + music]
    COMP[Compositor<br/>scenes, overlays — wgpu]
    ENC[HW encoder<br/>NVENC/AMF/QSV/VideoToolbox]
    RB[Ring buffer<br/>clips]
  end
  CAP --> COMP --> ENC
  AUD --> ENC
  ENC --> RB
  ENC -->|WebRTC 1080p60, Opus stereo| LK[LiveKit SFU]
  LK --> V[Room viewers<br/>low latency]
  LK --> EG[LiveKit Egress<br/>Track/Room Composite → RTMP]
  EG --> T[Twitch]
  EG --> Y[YouTube Live]
  EG --> K[Kick]
  EG --> C[Custom RTMP]
```

**Two delivery paths:**

1. **Room (WebRTC)**: sub-200 ms, for friends watching together.
2. **Public platforms (RTMP via Egress)**: the server takes the published tracks and pushes RTMP to each destination. The streamer uploads **once** (to the SFU) and the server fans out, so multistreaming doesn't multiply the streamer's upload.

Free-tier note: Egress transcoding costs CPU on our VM. Options:

- **Track egress / passthrough** where codecs match (H.264 + AAC needed for RTMP: publish an H.264 layer, transcode Opus→AAC only, which is cheap).
- **Client-direct RTMP fallback**: the desktop app pushes RTMP itself with a built-in FFmpeg. This uses the streamer's upload instead of our CPU; recommended for 1–2 destinations on the free tier.

Browser-only users can Go Live into the room (screen share with `game` preset), but multistream, scenes and clips need the desktop app.

## 3. Encoding presets

| Preset               | Resolution/FPS | Video                                                                     | Audio                |
| -------------------- | -------------- | ------------------------------------------------------------------------- | -------------------- |
| Room — Smooth        | 1080p60        | VP9/AV1 SVC or H.264 HW, 6 Mbps, `contentHint=motion`, maintain-framerate | Opus stereo 160 kbps |
| Room — Low bandwidth | 720p60         | 3.5 Mbps                                                                  | Opus stereo 128 kbps |
| Twitch               | 1080p60        | H.264 High, 6 Mbps CBR, keyframe 2 s                                      | AAC 160 kbps stereo  |
| YouTube              | 1440p60        | H.264 9–12 Mbps (or HEVC/AV1 if supported)                                | AAC 192 kbps         |
| Kick                 | 1080p60        | H.264 6–8 Mbps                                                            | AAC 160 kbps         |

Game streams use a **low jitter buffer** (~80 ms, doc 05 §2) since they're interactive. That is the opposite of movie content.

## 4. Content rules (enforced)

- Go Live is for **games, the user's camera, desktop apps and the user's own content**.
- **Streaming-service content cannot be restreamed.** Sync Mode content never passes through us. For screen shares, the client blocks Go Live when the captured source is a known streaming domain or app (site registry + window title/process match). Public egress is restricted to the game/desktop scene types.
- Stream keys: encrypted at rest (AES-256-GCM), write-only in the UI, never logged, rotated on request.
- The user must accept each platform's ToS. Connecting Twitch/YouTube accounts via OAuth for chat and alerts is optional.

## 5. Unified chat (GL-9)

- Twitch: IRC over WebSocket (free, OAuth scope `chat:read`).
- YouTube: Live Chat API (free quota, polling with `pollingIntervalMillis`).
- Kick: public chat WebSocket (unofficial; behind a feature flag).
- Messages normalized to `{platform, author, text, badges, ts}` and merged with room chat in the studio feed; read-only in v1 (replying to platforms in P2).

## 6. API & events

- REST: `/v1/stream/destinations` CRUD, `/v1/rooms/{slug}/live` start/stop (doc 07).
- WS: `live.status {state: starting|live|reconnecting|stopped, destinations:[{id, state, bitrate, error?}]}`, `live.health {fps, droppedFrames, encoderLoad}`.
- LiveKit webhooks: `egress_started/updated/ended` update the status.

## 7. Testing

- Egress integration test with a local RTMP receiver (`nginx-rtmp` / MediaMTX container): verify H.264/AAC stream, keyframe interval, A/V sync.
- Clip ring buffer: unit tests (time math, keyframe alignment), E2E produces a playable MP4 of the expected duration (±0.5 s).
- Content-rule test: screen share of a fake "netflix.com" window → Go Live public button disabled.
- Soak: 2 h stream with netem 1 % loss: zero egress disconnects, auto-reconnect < 5 s if the RTMP endpoint drops.
