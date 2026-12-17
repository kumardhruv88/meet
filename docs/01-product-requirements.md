# 01 — Product Requirements Document (PRD)

**Product:** WatchAlong · **Version:** 1.0 · **Status:** Draft for review

---

## 1. Vision

> _"The couch, but online."_ Friends in different cities press play together and see the same frame at the same moment. They hear the film the way its mixers intended, and they react, chat and play games as if they shared a room.

## 2. Goals and non-goals

### Goals

1. **Watch-together that holds up**: sync drift under 150 ms between viewers, and no audible artifacts on movie audio.
2. **Works with every major platform**: YouTube, Netflix, Prime Video, Disney+/Hotstar, Max, JioCinema, Crunchyroll, Twitch, Vimeo and local files, each through the mode that suits it.
3. **Meeting-grade calling**: video, mic, screen share, hand raise, mute and host controls, at Zoom/Meet parity.
4. **Top-tier chat**: instant, persistent, expressive, moderated.
5. **Social layer**: watchlists, scheduled watch nights, games, friend groups.

### Non-goals (v1)

- We do **not** host or license studio content ourselves.
- We do **not** bypass, strip or circumvent DRM. See [03](03-content-sharing-strategy.md).
- No enterprise or meeting features such as webinars, breakout rooms or transcription-as-a-product (these may come later).
- No public live-streaming to large audiences (over 50 viewers) in v1.

## 3. Personas

| Persona                               | Description                                   | Primary need                                                                        |
| ------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Aarav, the long-distance partner**  | 24, in a relationship across time zones       | Weekly movie date: perfect sync, cam bubble, low data use                           |
| **Priya, the friend-group organizer** | 27, runs a 6-person Friday movie night        | Scheduling, shared watchlist, voting on what to watch, games while people join late |
| **Rohan, the anime/series binger**    | 19, watches with an online community of 15–30 | Chat-heavy, reactions, spoiler tags, episode queue                                  |
| **Meera, the family connector**       | 45, parent with kids abroad                   | One-link join, no account setup for guests, big buttons, works on a TV/tablet       |
| **Kabir, the gamer**                  | 22                                            | Ludo/UNO-style card games with voice, screen sharing a game at 60 fps               |

## 4. Feature list (from the user's point of view)

Priority key: **P0** is required for MVP launch, **P1** for the public v1, **P2** comes later.

### 4.1 Account & onboarding

| ID  | As a user I want to...                                                                                         | Priority |
| --- | -------------------------------------------------------------------------------------------------------------- | -------- |
| A-1 | Sign up with Google, Apple, email magic link or phone OTP                                                      | P0       |
| A-2 | **Join as a guest** from a link with just a display name, no account                                           | P0       |
| A-3 | Set a profile: display name, avatar, status, favorite genres                                                   | P1       |
| A-4 | Link my streaming services (self-declared: "I have Netflix and Prime"), so the app knows which modes I can use | P1       |
| A-5 | Add friends by username, link or contacts, and see who's online or watching                                    | P1       |
| A-6 | Pass a pre-join check: camera/mic preview, speaker test, network quality test, extension installed?            | P0       |

### 4.2 Rooms

| ID  | As a user I want to...                                                                  | Priority |
| --- | --------------------------------------------------------------------------------------- | -------- |
| R-1 | Create an instant room and get a short, shareable link (`watchalong.app/r/abc-defg`)    | P0       |
| R-2 | Create a **persistent room** ("Friday Gang") that keeps its chat, watchlist and history | P1       |
| R-3 | Schedule a watch party with a calendar invite (Google/Outlook/ICS) and reminders        | P1       |
| R-4 | Set the room to public link, invite-only or knock-to-join with a waiting room           | P0       |
| R-5 | Lock a room once everyone has joined                                                    | P0       |
| R-6 | Have room roles: Host, Co-host, Member, Guest                                           | P0       |
| R-7 | Limits: up to 50 participants with full video, up to 12 cams visible in the grid        | P0       |
| R-8 | Choose a room theme or "ambience" (cinema dark mode, seat layout)                       | P2       |

### 4.3 Watch together (core)

| ID   | As a user I want to...                                                                                         | Priority |
| ---- | -------------------------------------------------------------------------------------------------------------- | -------- |
| W-1  | **Paste any link** (YouTube, Netflix and so on) and have the app pick the best sharing mode automatically      | P0       |
| W-2  | **Sync Mode**: everyone plays from their own account and the app keeps play, pause, seek and speed in sync     | P0       |
| W-3  | **Cinema Screen Share**: share a tab, window or screen with smooth 30/60 fps video and true stereo movie audio | P0       |
| W-4  | **Cloud Browser**: open a shared browser in the cloud that everyone sees and can take turns controlling        | P1       |
| W-5  | **Local File**: play an MP4/MKV from my computer for everyone, with subtitles                                  | P1       |
| W-6  | **YouTube native**: search YouTube inside the app, build a queue, and have everyone vote or auto-play next     | P0       |
| W-7  | Control permissions: only the host controls, everyone controls, or controls are passed around                  | P0       |
| W-8  | See a sync indicator per person ("Riya is 2 s behind, catching up")                                            | P0       |
| W-9  | **Auto-pause when someone buffers** (toggle) and a "wait for everyone" before starting                         | P0       |
| W-10 | A countdown ("3-2-1") before playback starts                                                                   | P1       |
| W-11 | Personal subtitles: each viewer can pick their own subtitle language or size in Sync Mode                      | P1       |
| W-12 | **Theater layout**: big content, small floating cam bubbles, chat drawer; toggle to grid view                  | P0       |
| W-13 | **Smart audio ducking**: movie volume dips automatically when friends talk (adjustable or off)                 | P1       |
| W-14 | Separate volume sliders: movie volume vs. people volume vs. each person                                        | P0       |
| W-15 | Reactions overlaid on the video timeline (emoji bursts at 1:02:13), replayable later                           | P1       |
| W-16 | Episode queue for series: the next episode loads for everyone                                                  | P1       |
| W-17 | Picture-in-picture: keep friends' cams floating while I use other tabs                                         | P1       |
| W-18 | **"Who doesn't have this service?"** warning before starting a Sync Mode title                                 | P1       |
| W-19 | Low-data mode: turn off incoming cams during the movie, keep audio                                             | P0       |
| W-20 | Cast or TV mode: open the room on a smart-TV browser or cast the content view                                  | P2       |

### 4.4 Calling (Zoom/Meet parity)

| ID   | As a user I want to...                                                  | Priority |
| ---- | ----------------------------------------------------------------------- | -------- |
| C-1  | HD camera (720p, 1080p optional) and mic with noise suppression         | P0       |
| C-2  | Mute/unmute, camera on/off, push-to-talk                                | P0       |
| C-3  | Active-speaker detection and highlight                                  | P0       |
| C-4  | Grid view, speaker view, theater view, pin and spotlight                | P0       |
| C-5  | Background blur and virtual backgrounds                                 | P1       |
| C-6  | Hand raise                                                              | P1       |
| C-7  | Host: mute all, remove participant, disable cams, end for all           | P0       |
| C-8  | Device switching mid-call; reconnect on network change without dropping | P0       |
| C-9  | Live captions (speech-to-text of people, not the movie)                 | P2       |
| C-10 | Recording of the _call_ (never of protected content)                    | P2       |
| C-11 | Network quality indicator per participant                               | P0       |
| C-12 | Screen-share for non-watch purposes (show a document or photo)          | P0       |

### 4.5 Chat

| ID    | As a user I want to...                                                                 | Priority |
| ----- | -------------------------------------------------------------------------------------- | -------- |
| CH-1  | Real-time messages with delivery and read states                                       | P0       |
| CH-2  | Emoji, GIFs (Tenor/Giphy), stickers                                                    | P0       |
| CH-3  | Reply, quote, threads                                                                  | P1       |
| CH-4  | **Spoiler tags** (blurred until tapped)                                                | P0       |
| CH-5  | **Timestamp links**: "at 01:12:30" becomes clickable and jumps there if I have control | P1       |
| CH-6  | Mentions (`@name`, `@everyone`)                                                        | P1       |
| CH-7  | Edit, delete, react to messages                                                        | P0       |
| CH-8  | Image and file sharing (up to 25 MB)                                                   | P1       |
| CH-9  | Typing indicators, presence                                                            | P0       |
| CH-10 | Persistent history in persistent rooms; search history                                 | P1       |
| CH-11 | Voice notes                                                                            | P2       |
| CH-12 | Polls ("What do we watch next?")                                                       | P1       |
| CH-13 | Moderation: slow mode, mute user, block, report, profanity filter                      | P1       |
| CH-14 | Chat overlay on fullscreen video (Twitch-style transparent)                            | P1       |
| CH-15 | Direct messages and DMs inside a room                                                  | P2       |
| CH-16 | Message translation                                                                    | P2       |

### 4.6 Games

| ID  | As a user I want to...                                                                        | Priority |
| --- | --------------------------------------------------------------------------------------------- | -------- |
| G-1 | Play **Ludo** with 2–4 players while on call                                                  | P1       |
| G-2 | Card games: UNO-style "Colour Clash", Teen Patti/Poker (chips only, **no real money**), Rummy | P1       |
| G-3 | Quick party games: movie trivia, emoji-guess-the-movie, Pictionary-style drawing              | P2       |
| G-4 | Spectate a game in progress                                                                   | P1       |
| G-5 | Share my screen to stream a PC/console game at 60 fps                                         | P1       |
| G-6 | Leaderboards inside persistent rooms                                                          | P2       |

### 4.7 Watchlist & discovery

| ID   | As a user I want to...                                                                | Priority |
| ---- | ------------------------------------------------------------------------------------- | -------- |
| WL-1 | **Save for later**: add any movie/show/video to my personal watchlist                 | P0       |
| WL-2 | **Shared room watchlists** that everyone in a group can add to and vote on            | P1       |
| WL-3 | See _where to watch_ (which platforms have it in my country)                          | P1       |
| WL-4 | Track progress ("We're on S2E4"), with resume-together                                | P1       |
| WL-5 | Mark watched, rate and review; "Watched with Priya, Aarav" history                    | P1       |
| WL-6 | Add from a browser extension button while browsing Netflix/IMDb/YouTube               | P1       |
| WL-7 | Schedule a watch party directly from a watchlist item                                 | P1       |
| WL-8 | Recommendations based on group overlap ("All 4 of you have Prime and like thrillers") | P2       |
| WL-9 | Notifications: "Priya added _Dune 2_ to Friday Gang"                                  | P1       |

### 4.7b Discover (cinematic "what to watch" page) — details in [19](19-discover-and-recommendations.md)

| ID  | As a user I want to...                                                                                                           | Priority |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | -------- |
| D-1 | A full-bleed cinematic hero of trending titles with muted trailer, ratings, "Watch together" and "Save"                          | P1       |
| D-2 | Rows: trending, new in theaters, new on my services, coming soon, top rated, critics' picks, because-you-watched, for your group | P1       |
| D-3 | **IMDb rating + votes, Rotten Tomatoes, Metacritic, TMDB and friends' score** side by side on every title                        | P1       |
| D-5 | Title page with trailer, cast, all ratings, where to watch, similar titles                                                       | P1       |
| D-6 | "Pick for tonight" quick picker with reasons                                                                                     | P1       |
| D-7 | Group recommendations filtered to services everyone has                                                                          | P1       |
| D-8 | Thumbs up/down, "not interested", "why this?"                                                                                    | P1       |

### 4.7c Game live streaming & sharing ("Go Live") — details in [17](17-game-live-streaming.md)

| ID   | As a gamer I want to...                                                       | Priority |
| ---- | ----------------------------------------------------------------------------- | -------- |
| GL-1 | Go live in a room at 1080p60 with game audio and < 200 ms latency for friends | P1       |
| GL-2 | Multistream to Twitch, YouTube, Kick or custom RTMP at the same time          | P1       |
| GL-3 | Scenes (game + cam, game only, starting soon, BRB) with hotkeys               | P1       |
| GL-4 | Audio mixer: mic, game, desktop, music, friends                               | P1       |
| GL-7 | Instant clips (last 30/60 s) shared to chat; local recording                  | P1       |
| GL-9 | Unified chat from room + Twitch/YouTube/Kick                                  | P2       |

### 4.8 Notifications

| ID  | Requirement                                                                           | Priority |
| --- | ------------------------------------------------------------------------------------- | -------- |
| N-1 | Web push + email for invites, scheduled-party reminders (24 h, 15 min), friend online | P1       |
| N-2 | Per-room and global mute; quiet hours                                                 | P1       |

### 4.9 Accessibility & internationalization

| ID  | Requirement                                              | Priority |
| --- | -------------------------------------------------------- | -------- |
| X-1 | WCAG 2.2 AA; full keyboard control; screen-reader labels | P0       |
| X-2 | Localized UI: English, Hindi at launch; more later       | P1       |
| X-3 | Captions for people (C-9), adjustable chat font size     | P2       |

## 5. Non-functional requirements

| Area               | Requirement                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| **Sync accuracy**  | p95 inter-viewer drift ≤ 150 ms in Sync Mode; ≤ 500 ms glass-to-glass in Screen Share Mode                        |
| **Call latency**   | Mouth-to-ear ≤ 250 ms p95 within a region                                                                         |
| **Content audio**  | Opus stereo, 48 kHz, 128–256 kbps, no AEC/NS/AGC on the content track; zero audible dropouts on ≤ 2 % packet loss |
| **Content video**  | 1080p30 by default, 1080p60 / 1440p optional; no freeze > 200 ms under ≤ 3 % loss                                 |
| **Lip-sync**       | Content A/V offset within ±45 ms (ITU-R BT.1359 detectability threshold)                                          |
| **Chat latency**   | p95 send-to-render ≤ 200 ms in region                                                                             |
| **Join time**      | Click link → seeing room ≤ 3 s p75                                                                                |
| **Availability**   | 99.9 % monthly for signaling, API and chat; 99.95 % target at scale                                               |
| **Scale (Year 1)** | 100k MAU, 5k concurrent rooms, 30k concurrent participants                                                        |
| **Platforms**      | Chrome, Edge, Firefox, Safari (latest 2); Windows/macOS desktop app; Android/iOS in phase 3                       |
| **Privacy**        | GDPR + India DPDP Act 2023 compliant; data residency options                                                      |

## 6. Success metrics (KPIs)

| Metric                                       | Target (6 months post-launch) |
| -------------------------------------------- | ----------------------------- |
| Sessions where ≥ 2 people watched ≥ 20 min   | North-star; 60 % of rooms     |
| Sync complaint rate ("out of sync" feedback) | < 2 % of sessions             |
| Audio quality rating (post-session 1–5)      | ≥ 4.5                         |
| Week-4 retention of room creators            | ≥ 35 %                        |
| Guest → account conversion                   | ≥ 20 %                        |
| Watchlist items per active user              | ≥ 5                           |

## 7. Key user flows

### 7.1 "Netflix night" (Sync Mode)

1. Priya opens the Friday Gang room and pastes a Netflix link.
2. The app detects `netflix.com`, picks **Sync Mode** and checks who has the extension and a Netflix account.
3. Two friends are missing the extension, so they get a one-click install prompt.
4. Everyone's tab opens the title. The extension reports "ready", the host taps **Start** and a 3-2-1 countdown runs.
5. Playback stays in sync. Chat and cams run in the WatchAlong side panel next to Netflix.

### 7.2 "Watch a local movie file"

1. Aarav picks "Play a file", selects `movie.mkv` and adds an `.srt`.
2. The file is decoded locally and published as a high-quality content track. Viewers get stereo audio and 1080p video.

### 7.3 "Blocked site"

1. A user pastes a site that shows black when shared.
2. The app explains why and offers alternatives in order: Sync Mode (if supported), Cloud Browser (if non-DRM), otherwise a message that this service doesn't permit group viewing.

## 8. Open questions

1. Do we partner with streaming services (official co-watch APIs, as Disney+ GroupWatch and Prime Watch Party once did)? This depends on BD.
2. Monetization: freemium (Pro: 1440p60, larger rooms, cloud browser hours, custom emojis)?
3. Minimum age (13+ vs 16+ by region) and parental controls.
