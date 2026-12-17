# 02 — Research & Competitive Analysis

This document surveys what open-source creators on GitHub and commercial products have built for watch-together, and what WatchAlong takes from each.

---

## 1. The four technical approaches in the market

Every watch-together product uses one, or a mix, of these models:

| Model | How it works | DRM sites (Netflix) | Audio/video quality | Bandwidth cost to us | Examples |
|---|---|---|---|---|---|
| **A. Playback sync** | Each viewer streams from the original service; only play/pause/seek events are shared | ✅ Works (each viewer uses their own account) | ✅ Native quality (4K, Dolby where available) | Near zero | Teleparty, Scener, Disney+ GroupWatch (retired), Prime Watch Party, Watch2Gether, howardchung/watchparty |
| **B. Screen/tab share** | One person captures their screen and streams it | ❌ Black screen on protected content | ⚠️ Depends heavily on encoder/audio tuning | Moderate (SFU egress) | Zoom, Meet, Discord Go Live |
| **C. Cloud virtual browser** | A browser runs on a server and is streamed to everyone via WebRTC; everyone can control it | ⚠️ Usually fails or is ToS-problematic | ✅ Good, server-side encoding | **High** (CPU/GPU + egress) | Hyperbeam, Rabb.it (shut down 2019, partly due to cost), m1k1o/neko, Kosmi |
| **D. Server-side relay of a file/URL** | The server pulls a media URL or file and restreams or relays it | ❌ For DRM | ✅ Good | High | pion/rtwatch, Plex Watch Together, Jellyfin SyncPlay |

**Takeaway:** none of the four alone covers every site. WatchAlong offers **all four behind one "paste a link" box** and routes each link to the best model. This is our main differentiator.

---

## 2. GitHub open-source landscape

### 2.1 Watch-party / sync projects

| Repo | What it is | Stack | What we take |
|---|---|---|---|
| [howardchung/watchparty](https://github.com/howardchung/watchparty) | One of the most complete OSS watch-party sites: synced video URLs, YouTube, screen share (screen/tab/app), file streaming and a **shared virtual browser** in the cloud (the rabb.it model) | React, Node, Socket.IO, WebRTC | Validates the multi-mode approach. Its room model (persistent rooms, sub-domains, vBrowser as a paid tier) informs our pricing. Study its vBrowser pool management (pre-warmed VMs). |
| [m1k1o/neko](https://github.com/m1k1o/neko) | Self-hosted **virtual browser in Docker** streamed over WebRTC; multi-user control, watch parties | Go, GStreamer, Xorg, PulseAudio, Vue | **Our Cloud Browser Mode reference.** Container design (Xvfb + Chromium + PulseAudio → GStreamer → WebRTC), control hand-off, implicit hosting. We embed a similar container and publish into LiveKit rather than running a separate WebRTC stack. |
| [pion/rtwatch](https://github.com/pion/rtwatch) | Watch a video file in real time with friends; **server controls playback** (pause/seek) and streams via WebRTC | Go, Pion WebRTC, GStreamer | Pattern for **Local File / server-file mode**: server-authoritative playback with WebRTC egress. |
| [djalilhebal/peer-party](https://github.com/djalilhebal/peer-party) | P2P watch party for local files, with video state sync "à la SyncPlay" | WebRTC, JS | Validates SyncPlay-style state sync for files everyone has locally (a zero-bandwidth "everyone has the file" mode). |
| [JaskaranSingh0/peer-sync](https://github.com/JaskaranSingh0/peer-sync) | Chrome extension for YouTube: WebRTC P2P, auto play/pause/seek sync, **host control** | MV3 extension, WebRTC | Extension structure for YouTube DOM control and the host-control UX. |
| [portovep/1stream](https://github.com/portovep/1stream) | Chrome extension to sync Netflix/YouTube, built with WebRTC and PeerJS | Extension, PeerJS | Netflix player-control approach inside an extension (our Sync Mode). |
| [williamtnguyen/in-sync](https://github.com/williamtnguyen/in-sync) | YouTube sync with **chat and voice** via WebSocket + WebRTC | Node, WS, WebRTC | Combines sync + voice; confirms that a separate WS control plane next to the WebRTC media plane is the right split. |
| [steeelydan/sync-party](https://github.com/steeelydan/sync-party) | Self-hosted sync for local files + web videos | Node, React | Media-item / queue data model ideas. |
| [mboussaid/watchparty](https://github.com/mboussaid/watchparty), [printfer/cocast](https://github.com/printfer/cocast), [fourdim/kecp](https://github.com/fourdim/kecp), [LukeBillington/LukeStream](https://github.com/LukeBillington/LukeStream), [lukasklinger/VideoSync](https://github.com/lukasklinger/VideoSync), [ubclaunchpad/sync](https://github.com/ubclaunchpad/sync), [FrankWhoee/Goblet](https://github.com/FrankWhoee/Goblet), [unknownblueguy6/syncstream-server](https://github.com/unknownblueguy6/syncstream-server) | Smaller or early-stage sync and co-streaming projects | Various | Design inspiration only; most are small, unmaintained or of unverified license. **Not used as dependencies.** |
| [bissy/metastream](https://github.com/bissy/metastream) (fork) | Metastream: an Electron app that syncs any web video by loading the site in each client's embedded browser | Electron | Insight: a **desktop app with an embedded browser** can sync on any site without per-site extension code. Possible phase 3 approach. |
| Syncplay (desktop) | Long-standing client that syncs mpv/VLC/MPC across users | Python | The **drift-correction algorithm** (slow-down/speed-up before hard seek) is the gold standard; we adopt it (see [05 §6](05-media-pipeline-and-av-quality.md)). |
| Jellyfin SyncPlay | Group sync inside a media server | C# | Group "wait for buffering" state machine. |

### 2.2 Video-conferencing foundations

| Project | What it is | Decision |
|---|---|---|
| **LiveKit** (livekit/livekit, Apache-2.0) | Go SFU with SDKs for Web, iOS, Android, React Native, Flutter, Unity; simulcast and SVC, Opus **music presets up to 510 kbps stereo**, RED audio redundancy on by default, egress, webhooks; reference app *LiveKit Meet* | ✅ **Chosen media server.** Self-host on k8s; LiveKit Cloud as burst or fallback. |
| **Jitsi Meet** (Apache-2.0) | Full meeting app; Jitsi Videobridge (SFU), Prosody/XMPP signaling | Mature, but XMPP signaling and a monolithic UI are harder to customize for a watch-first product. Use as a UX reference (moderation, lobby). |
| **mediasoup** | Low-level C++/Node SFU library | Maximum control, but we would rebuild what LiveKit already provides. Keep as Plan B. |
| **Pion** (Go WebRTC) | WebRTC implementation in Go | Used inside our cloud-browser container to publish into LiveKit where GStreamer's webrtcbin isn't a fit. |
| **coturn** | TURN/STUN server | ✅ For corporate/NAT'ed users (expect 10–20 % of sessions to need TURN). |
| BigBlueButton | Education conferencing; screen-share audio support added in 4.0 | Reference for screen-share audio UX. |
| VDO.Ninja | P2P studio-quality browser streaming with `&screensharestereo` and high-bitrate parameters | Reference for the **exact browser flags** that give studio audio over WebRTC. |

### 2.3 Lessons from audio-quality research

- LiveKit's own audio guidance: speech Opus runs around 24–64 kbps. For **music/content we must switch to a music preset** (stereo, ≥ 128 kbps), keep **RED on** for loss resilience, and turn off DTX on content tracks. The `livekit-client` default preset is the music preset, and stereo follows the capture channel count unless forced.
- GetStream's video SDK **enables stereo + high bitrate on screen-share audio by default**. We match that.
- mediasoup forum: Opus is always signalled as 2 channels in SDP; stereo is governed by the `stereo=1; sprop-stereo=1` fmtp flags. The demo enables DTX for screen-share producers, **which hurts music** (silence detection cuts quiet scenes). We disable DTX for content.
- LiveKit docs: **tab-audio capture only works in Chromium browsers** (with the user ticking "Share tab audio"). Firefox and Safari can't capture tab audio. Window and full-screen audio capture is Windows-only in Chrome. So we need a **desktop app** for reliable system/app audio on macOS, plus Sync Mode as the browser-agnostic path.

---

## 3. Commercial competitors

| Product | Model | Strengths | Weaknesses we exploit |
|---|---|---|---|
| **Teleparty** (ex-Netflix Party) | A (extension sync) | Huge install base, supports Netflix, Disney+, Hulu, Max, Prime and more | Chat-only (video chat is premium and limited), desktop Chrome only, no games, weak social layer |
| **Scener** | A + video chat | "Virtual theater", creator watch-alongs | Small rooms; mobile weak |
| **Discord (Watch Together / Go Live)** | B + embedded YouTube activity | Everyone's already there; good voice | Go Live audio and video quality capped on the free tier; Netflix black screen; no sync for streaming services |
| **Kosmi** | B + C + games | Rooms, games, virtual browser | Quality inconsistent; ads |
| **Hyperbeam** | C (cloud browser) | Smooth, servers do the work so viewers don't need fast connections; also sells an **embeddable multiplayer-browser API** | DRM sites often fail in the virtual browser; cost-heavy; consumer site de-emphasized |
| **Watch2Gether** | A (YouTube/Vimeo embeds) | Simple, no install | No streaming-service support |
| **Rave** | A + mobile | Strong on mobile | Ads, privacy concerns |
| **Zoom / Meet** | B | Ubiquitous, reliable calls | The problem statement: speech-tuned audio, text-tuned video, DRM black screens |
| **Apple SharePlay / Prime Watch Party (retired 2024) / Disney GroupWatch (retired 2023)** | A, official | Native integration | Ecosystem-locked or discontinued, which shows a gap in the market |

**Gap we fill:** no one combines (1) multi-mode sharing that works on every major site, (2) meeting-grade video calls, (3) cinema-grade audio, (4) a top-notch persistent chat and (5) watchlists and games in **one cross-platform product**.

---

## 4. What we will NOT copy

- **DRM bypass tricks** found in forums and add-ons (for example, forcing software DRM or turning off hardware acceleration so that capture isn't blocked). These undermine the content owners' technical protection measures, expose us to DMCA §1201 / EUCD Art. 6 / Indian Copyright Act §65A liability, and break streaming-service ToS. We will **never ship or recommend them**. See [03](03-content-sharing-strategy.md).
- **Ad-heavy monetization** (a top user complaint about Rave and Kosmi).
- **Unbounded cloud-browser usage**: Rabb.it's shutdown shows that free unlimited virtual browsers are not sustainable. Ours are metered.

---

## 5. Sources

- howardchung/watchparty — https://awesome.ecosyste.ms/projects/github.com%2Fhowardchung%2Fwatchparty
- m1k1o/neko — https://github.com/m1k1o/neko
- pion/rtwatch — https://github.com/pion/rtwatch
- peer-party — https://github.com/djalilhebal/peer-party
- peer-sync — https://github.com/JaskaranSingh0/peer-sync
- 1stream — https://github.com/portovep/1stream
- in-sync — https://github.com/williamtnguyen/in-sync
- sync-party — https://github.com/steeelydan/sync-party
- metastream fork — https://github.com/bissy/metastream
- LiveKit audio quality — https://livekit.com/blog/audio-quality
- LiveKit hi-fi audio recipe — https://docs.livekit.io/recipes/hi-fi-audio
- LiveKit screen sharing — https://docs.livekit.io/transport/media/screenshare.md
- LiveKit share browser audio — https://docs.livekit.io/recipes/share-browser-audio
- livekit-client options — https://cdn.jsdelivr.net/npm/livekit-client@2.19.1/src/room/track/options.ts
- mediasoup stereo thread — https://mediasoup.discourse.group/t/sending-out-stereo-codecoptions-vs-codec/1827
- GetStream hi-fi stereo — https://getstream.io/video/docs/javascript/guides/hifi-stereo-audio/
- VDO.Ninja screen-share stereo — https://docs.vdo.ninja/advanced-settings/screen-share-parameters/and-screensharestereo
- Mozilla bug 1866638 (DRM capture black regions) — https://bugzilla.mozilla.org/show_bug.cgi?id=1866638
- Hyperbeam — https://watch.hyperbeam.com/blog/What-is-Hyperbeam/
- Hyperbeam alternatives / watch-party models — https://blog.send.win/hyperbeam-alternatives-watch-party-tools-compared/
- Open-source media servers overview — https://bloggeek.me/webrtc-tools/media-servers-oss/
- Jitsi Meet — https://www.greptile.com/grepository/jitsi-meet
