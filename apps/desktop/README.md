# WatchAlong desktop

A Tauri 2 shell around watchalong.app that adds what a browser can't do on its
own for Go Live (docs/17): MP4 recording, instant clips of the last 30/60 s and
client-direct RTMP. All three run through FFmpeg:

- The web studio (apps/web, `components/studio`) composes scenes on a canvas,
  mixes audio and records WebM chunks.
- Chunks reach `pipeline_write` as raw IPC bytes and are piped into one FFmpeg
  process that encodes H.264/AAC once (NVENC, AMF, Quick Sync or VideoToolbox
  when the GPU allows, else x264) and tees to: one-second MPEG-TS segments for
  the clip ring buffer, a fragmented MP4 recording, and RTMP outputs.
- `clip_save` stitches the newest finished segments into an MP4 without
  re-encoding.

## Requirements

- Rust (stable) and the Tauri prerequisites for your OS.
- FFmpeg on the PATH, or `WATCHALONG_FFMPEG=/path/to/ffmpeg`.

## Run

```sh
pnpm --filter @watchalong/web dev          # http://localhost:3000
pnpm --filter @watchalong/desktop app:dev  # debug builds open localhost:3000
```

`WATCHALONG_URL` points the window elsewhere (staging). Release builds open
https://watchalong.app. Recordings and clips land in `Videos/WatchAlong`; the
FFmpeg log is in the app's log folder.

## Release

Push a `desktop-v*` tag: CI runs the Rust tests and builds the Windows (MSI,
NSIS) and macOS (DMG) installers.
