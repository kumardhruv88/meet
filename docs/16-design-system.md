# 16 — Design System ("Crimson Night")

**Reference:** a Dribbble streaming-studio shot supplied by the product owner. We take its **color palette, typography, text styles and material** (dark glass on a crimson glow), **not its layout or UX**. WatchAlong's layouts are defined in [06](06-frontend-architecture.md).

All contrast ratios below were computed against WCAG 2.2 formulas.

---

## 1. Mood

- **Cinema at night:** a near-black canvas with a deep crimson light bleeding in from the edges, like the glow of a screen in a dark room.
- **Frosted glass panels** float above the glow: subtle, translucent, thin hairline borders.
- **One loud color.** Coral red marks only what matters: live state, the primary action, active selection, sliders. Everything else is white or grey.
- Calm, dense, professional typography. The content (the movie) stays the brightest thing on screen.

## 2. Color tokens

### 2.1 Canvas & surfaces

| Token               | Value                                                                                | Use                                                         |
| ------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `--bg-base`         | `#0B0607`                                                                            | App background (near-black, warm red undertone)             |
| `--bg-glow-1`       | `radial-gradient(60% 50% at 85% 10%, rgba(179,18,27,.55), transparent 70%)`          | Top-right crimson light                                     |
| `--bg-glow-2`       | `radial-gradient(50% 60% at 15% 100%, rgba(122,10,18,.45), transparent 70%)`         | Bottom-left glow                                            |
| `--bg-glow-streak`  | `linear-gradient(115deg, transparent 40%, rgba(200,20,30,.18) 50%, transparent 60%)` | Optional diagonal light streak (hero, studio)               |
| `--surface-1`       | `rgba(255,255,255,0.04)`                                                             | Panels / cards                                              |
| `--surface-2`       | `rgba(255,255,255,0.07)`                                                             | Hovered rows, inputs, nested cards                          |
| `--surface-3`       | `rgba(255,255,255,0.10)`                                                             | Pressed, selected (neutral)                                 |
| `--surface-tint`    | `rgba(60,16,18,0.55)`                                                                | Red-tinted glass cards on top of glow areas                 |
| `--surface-solid`   | `#1E1214`                                                                            | Opaque fallback (no backdrop-filter / reduced transparency) |
| `--border-hairline` | `rgba(255,255,255,0.08)`                                                             | 1 px card borders                                           |
| `--border-strong`   | `rgba(255,255,255,0.14)`                                                             | Inputs, focused containers                                  |
| `--scrim`           | `rgba(5,2,3,0.72)`                                                                   | Modal backdrop                                              |
| `--blur-glass`      | `blur(20px) saturate(140%)`                                                          | `backdrop-filter` on glass                                  |

### 2.2 Brand / accent

| Token                  | Value                                 | Contrast                   | Use                                                                                     |
| ---------------------- | ------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------- |
| `--accent`             | `#FF4545`                             | 5.93:1 on bg               | Brand coral: live dot, slider fill, toggles, active icons, red text on dark, focus ring |
| `--accent-solid`       | `#DC2F34`                             | **4.67:1 with white text** | Filled primary buttons that carry text ("Start Party", "End Stream")                    |
| `--accent-solid-hover` | `#D42A2F`                             | 5.03:1                     | Hover (darker + stronger glow)                                                          |
| `--accent-solid-press` | `#BF2429`                             | —                          | Pressed                                                                                 |
| `--accent-soft`        | `rgba(255,69,69,0.16)`                | —                          | "Live" chip background, selected row tint                                               |
| `--accent-glow`        | `0 8px 32px -8px rgba(255,69,69,.55)` | —                          | Shadow under primary buttons / active cards                                             |

> `#FF4545` with white text is only 3.39:1, which fails AA for body text. Never put small white text on `--accent`; use `--accent-solid`.

### 2.3 Text

| Token              | Value     | Contrast on bg / card | Use                                        |
| ------------------ | --------- | --------------------- | ------------------------------------------ |
| `--text-1`         | `#F5F5F5` | 18.5 / 16.7           | Headings, primary labels, chat text        |
| `--text-2`         | `#A1A1AA` | 7.9 / 7.1             | Secondary labels, values ("1080p", "Fade") |
| `--text-3`         | `#8A8A93` | 5.9 / 5.3             | Timestamps, hints, shortcuts (⌘1)          |
| `--text-disabled`  | `#5A5A63` | decorative only       | Disabled controls (paired with icon state) |
| `--text-on-accent` | `#FFFFFF` | —                     | On `--accent-solid`                        |

### 2.4 Semantic & badges

| Token       | Value                                                                | Use                                         |
| ----------- | -------------------------------------------------------------------- | ------------------------------------------- |
| `--success` | `#22C55E`                                                            | Connected, synced, "followed" badge         |
| `--warning` | `#F5B70A`                                                            | Catching up, weak network, tip/highlight    |
| `--danger`  | `#FF4545`                                                            | Errors share the accent (red = attention)   |
| `--info`    | `#38BDF8`                                                            | Info chips, tier badges                     |
| `--violet`  | `#9B6BFF`                                                            | Special roles (host crown), game badges     |
| Badge style | text in the color + background at 18 % alpha, radius 4 px, 11 px/600 | e.g. `Live`, `Host`, `Synced`, `2 s behind` |

### 2.5 Third-party brand colors (only beside their logos)

Twitch `#9146FF`, YouTube `#FF0000`, Kick `#53FC18`, Netflix `#E50914`, Prime `#00A8E1`, Disney+ `#113CCF`.

## 3. Typography

| Role                                        | Family                                                                          | Why                                                                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| UI / body / headings                        | **Inter** (variable, SIL OFL, free) with `font-feature-settings: "cv11","ss01"` | Matches the clean, neutral grotesk of the reference; excellent at small sizes on dark UI |
| Numerals (timers, bitrate, FPS, timestamps) | Inter with `font-variant-numeric: tabular-nums`                                 | Live timers like `00:32:51` don't jitter                                                 |
| Mono (stream keys, code)                    | **Geist Mono** (OFL, free)                                                      |                                                                                          |

Self-hosted via `next/font` (no Google Fonts runtime request = privacy + speed).

### Type scale (px / line-height / weight / tracking)

| Token      | Spec                     | Example                                                |
| ---------- | ------------------------ | ------------------------------------------------------ |
| `display`  | 40 / 48 / 600 / -0.02em  | Landing hero                                           |
| `h1`       | 28 / 36 / 600 / -0.015em | Page titles                                            |
| `h2`       | 20 / 28 / 600 / -0.01em  | Modal titles                                           |
| `title`    | 17 / 24 / 600 / -0.005em | Panel section titles ("Chat", "Audio Mixer", "People") |
| `body`     | 15 / 22 / 400            | Chat messages, descriptions                            |
| `label`    | 14 / 20 / 500            | Buttons, list rows ("Microphone", "Resolution")        |
| `label-sm` | 13 / 18 / 500            | Secondary rows, tabs                                   |
| `caption`  | 12 / 16 / 400            | Timestamps, helper text                                |
| `micro`    | 11 / 14 / 600 / +0.02em  | Badges ("LIVE", "HOST")                                |

Text style rules: sentence case everywhere (not ALL CAPS, except `micro` badges); usernames in chat use `label` weight 600 + `--text-1`, message text uses `body` + `--text-1` at 90 % opacity.

## 4. Shape, spacing, elevation

| Token            | Value                                                                 |
| ---------------- | --------------------------------------------------------------------- |
| Spacing scale    | 4 px base: 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 56                     |
| `--radius-xs`    | 4 px (badges)                                                         |
| `--radius-sm`    | 8 px (chips, inputs, small buttons)                                   |
| `--radius-md`    | 12 px (cards, list rows, primary buttons)                             |
| `--radius-lg`    | 16 px (panels, modals)                                                |
| `--radius-xl`    | 20 px (app window / stage)                                            |
| `--radius-full`  | toggles, avatars, cam bubbles                                         |
| Elevation 1      | glass + hairline border, no shadow                                    |
| Elevation 2      | + `0 12px 40px -12px rgba(0,0,0,.6)` (popovers, menus)                |
| Elevation accent | `--accent-glow` (primary CTA, live scene)                             |
| Window chrome    | 1 px `rgba(255,255,255,.10)` outline + inner glow for the stage frame |

## 5. Core components (styling spec)

| Component                   | Spec                                                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Primary button**          | `--accent-solid` bg, white `label`, radius 12, height 44 (lg 56 with icon above label), `--accent-glow`, hover darker, focus ring 2 px `--accent` offset 2 px                      |
| **Secondary button / tile** | `--surface-1` + hairline border, `--text-1`; icon-over-label tiles (64–80 px tall) for quick actions                                                                               |
| **Ghost button**            | transparent, `--text-2` → `--text-1` on hover                                                                                                                                      |
| **List row**                | height 44, radius 12, `--surface-1`; leading icon `--text-2`; trailing value `--text-2` or shortcut `--text-3`; selected = `--accent-solid` fill + white text + "Live"/active pill |
| **Toggle**                  | track 36×20, on = `--accent` with white knob, off = `--surface-3`                                                                                                                  |
| **Slider** (volume, mixer)  | track 4 px `rgba(255,255,255,.12)`, fill `--accent`, thumb 14 px `--accent` with 2 px dark ring; muted channel shows dimmed track + muted icon                                     |
| **Select / dropdown**       | row style with value + chevron, menu at elevation 2                                                                                                                                |
| **Chip / tab filter**       | 28 px, radius 8, `--surface-2`; active = `--surface-3` + `--text-1` + hairline                                                                                                     |
| **Badge**                   | see §2.4                                                                                                                                                                           |
| **Live indicator**          | `--accent-solid` pill, white dot (pulsing 1.6 s), tabular timer                                                                                                                    |
| **Input**                   | `--surface-2`, border `--border-strong`, focus border `--accent` + 3 px `--accent-soft` ring, placeholder `--text-3`                                                               |
| **Chat message**            | avatar 20 px or platform icon, username 600, text `body`; spoiler = blurred 8 px with "Spoiler" chip                                                                               |
| **Cam bubble**              | circle or 16:9 rounded 12, speaking = 2 px `--accent` ring + soft glow                                                                                                             |
| **Panel**                   | glass `--surface-1` + `--blur-glass`, radius 16, padding 16, title row (`title` + trailing "+" or chevron icon in `--text-2`)                                                      |
| **Toast**                   | glass elevation 2, leading semantic icon                                                                                                                                           |

Icons: **Lucide** (ISC, free), 1.5 px stroke, 16/20 px, color `--text-2` by default.

## 6. Motion

- Durations: 120 ms (hover), 200 ms (panels), 320 ms (modals); easing `cubic-bezier(.2,.8,.2,1)`.
- Live dot pulse, reaction bursts (rise + fade), speaking ring breathing.
- Glow layers drift very slowly (60 s loop) on landing and lobby only, **static inside the room** so they don't distract from content.
- `prefers-reduced-motion`: disable pulses and drift; keep opacity fades only.
- `prefers-reduced-transparency` / no `backdrop-filter`: swap glass for `--surface-solid`.

## 7. Tailwind v4 theme (source of truth: `packages/ui/src/tokens.css`)

```css
@theme {
  --color-bg: #0b0607;
  --color-surface-1: rgb(255 255 255 / 0.04);
  --color-surface-2: rgb(255 255 255 / 0.07);
  --color-surface-3: rgb(255 255 255 / 0.1);
  --color-surface-tint: rgb(60 16 18 / 0.55);
  --color-surface-solid: #1e1214;
  --color-line: rgb(255 255 255 / 0.08);
  --color-line-strong: rgb(255 255 255 / 0.14);
  --color-accent: #ff4545;
  --color-accent-solid: #dc2f34;
  --color-accent-solid-hover: #d42a2f;
  --color-accent-solid-press: #bf2429;
  --color-accent-soft: rgb(255 69 69 / 0.16);
  --color-fg-1: #f5f5f5;
  --color-fg-2: #a1a1aa;
  --color-fg-3: #8a8a93;
  --color-fg-disabled: #5a5a63;
  --color-success: #22c55e;
  --color-warning: #f5b70a;
  --color-info: #38bdf8;
  --color-violet: #9b6bff;
  --font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;
  --font-mono: 'Geist Mono', ui-monospace, monospace;
  --radius-xs: 4px;
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 16px;
  --radius-xl: 20px;
  --shadow-accent: 0 8px 32px -8px rgb(255 69 69 / 0.55);
  --shadow-pop: 0 12px 40px -12px rgb(0 0 0 / 0.6);
}
```

## 8. Light theme

Not in v1. Watching happens in the dark; a light theme is a P2 accessibility option (tokens are semantic, so it is a token swap).

## 9. Do / Don't

| Do                                             | Don't                                             |
| ---------------------------------------------- | ------------------------------------------------- |
| Use red for **one** primary action per view    | Use red for decoration or multiple competing CTAs |
| Keep glass subtle (4–10 % white)               | Stack glass on glass more than 2 levels           |
| Let the content stage be the brightest element | Put glow behind the video stage during playback   |
| Tabular numerals for anything that ticks       | Proportional digits in timers                     |
| Check every new text/background pair ≥ 4.5:1   | Grey `#71717A` text for anything users must read  |
