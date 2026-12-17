# 19 — Discover Page & Recommender System

A **cinematic "what should we watch?" page**: latest and trending movies and series with **IMDb rating, critics' scores (Rotten Tomatoes, Metacritic) and audience score**, where-to-watch per region, trailers, and **personal and group recommendations**. One click adds a title to a watchlist or starts a watch party.

---

## 1. User features

| ID   | As a user I want to...                                                                                                                                                                     | Priority |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| D-1  | See a full-bleed **hero carousel** of trending titles with backdrop art, trailer autoplay (muted), ratings and "Watch together" / "Save" buttons                                           | P1       |
| D-2  | Browse rows: **Trending this week**, **New in theaters**, **New on my services**, **Coming soon**, **Top rated (IMDb)**, **Critics' picks**, **Because you watched X**, **For your group** | P1       |
| D-3  | See ratings side by side on every title: **IMDb ★ 8.4 (1.2M votes)**, **Rotten Tomatoes 🍅 92 %**, **Metacritic 81**, **TMDB 8.1**, plus our **WatchAlong friends' score**                 | P1       |
| D-4  | Filter by genre, language (Hindi, English, Korean…), year, runtime, rating threshold, "on my services", "free to watch"                                                                    | P1       |
| D-5  | Open a **title page**: backdrop, trailer, synopsis, cast and crew, all ratings, critics consensus, where to watch (my region), similar titles, what my friends thought                     | P1       |
| D-6  | **"Pick for tonight"**: answer 3 quick chips (mood, length, who's watching) and get 5 picks with a reason ("Thriller, 1h52, on Netflix which all 4 of you have")                           | P1       |
| D-7  | **Group recommendations** inside a room: titles everyone present can access, matching the group's combined taste                                                                           | P1       |
| D-8  | Thumbs up/down and "not interested" to tune my recommendations; explain "Why this?"                                                                                                        | P1       |
| D-9  | Search with instant results (title, actor, director)                                                                                                                                       | P1       |
| D-10 | Release calendar and notifications for titles I'm waiting for                                                                                                                              | P2       |

## 2. Data sources (all free)

| Data                                                                                                        | Source                                                                                                                                                         | Notes                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trending, now playing, upcoming, popular, details, cast, trailers (YouTube keys), images, keywords, similar | **TMDB API** (free, attribution "This product uses the TMDB API…")                                                                                             | Primary catalog; region-aware (`region=IN`)                                                                                                                   |
| Where to watch (per country)                                                                                | TMDB `/watch/providers` (JustWatch data; attribution required)                                                                                                 |                                                                                                                                                               |
| **IMDb rating + vote count**                                                                                | **IMDb non-commercial datasets** (`title.ratings.tsv.gz`, refreshed daily, free for non-commercial/personal use) joined via `imdb_id` from TMDB `external_ids` | Loaded nightly by a worker into `title_ratings`. If the product becomes commercial, licensing must be revisited (IMDb commercial licensing / OMDb paid tier)  |
| **Rotten Tomatoes %, Metacritic, IMDb**                                                                     | **OMDb API** free key (1,000 req/day) — `Ratings[]` array                                                                                                      | Fetched lazily per title, cached 7 days; free quota is enough because only titles actually shown get fetched, and the nightly job prioritizes trending titles |
| Friends' score                                                                                              | Our own ratings (`watchlist_items.rating`)                                                                                                                     |                                                                                                                                                               |

Caching: TMDB lists cached 1 h in Redis; title details 24 h in Postgres `titles`; ratings refreshed daily (IMDb dump) or weekly (OMDb). Each source is rate-limited with its own token bucket, so we never exceed free quotas. All logos and attributions are shown in the footer and on title pages per each provider's terms.

## 3. Recommender system

Built in stages so it works from day one (no data) and improves with usage. **All free**: Postgres + **pgvector** extension, a small embedding model run locally in the worker, no paid ML APIs.

### 3.1 Signals

| Explicit                                                                             | Implicit                                                                                                                |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Onboarding genre and language picks, thumbs up/down, ratings (1–5), "not interested" | Watched in a room (with completion %), added to watchlist, voted in a shared list, trailer views, title-page dwell time |

Implicit weights: completed watch 1.0, watchlist add 0.6, shared-list upvote 0.5, trailer view 0.2, title click 0.1; thumbs down −1.0.

### 3.2 Stage 1 — Content-based (launch)

- **Title embedding** = text embedding of `overview + genres + keywords + top cast + director` using **`all-MiniLM-L6-v2`** (Apache-2.0, 384-dim) via `@xenova/transformers` (ONNX, runs in Node, CPU, free). Stored in `title_embeddings(title_id, vector(384))` with pgvector HNSW index.
- **User taste vector** = weighted average of embeddings of titles they interacted with (time-decayed, half-life 60 days), minus thumbs-down directions.
- Candidates: top-K nearest titles by cosine similarity (pgvector), excluding already watched or "not interested".

### 3.3 Stage 2 — Collaborative filtering (once there are ≥ 5k users with ≥ 5 interactions)

- **Implicit ALS** (matrix factorization) trained nightly in a worker on the user × title interaction matrix (open-source `implicit` (Python) or a TS port; batch job on the same VM).
- Final score: hybrid blend.

### 3.4 Ranking formula

```
score(u, t) =  0.45 · sim(taste_u, emb_t)            // content match
             + 0.20 · cf(u, t)                        // collaborative (0 until stage 2)
             + 0.15 · quality(t)                      // normalized blend of IMDb (Bayesian-weighted), RT, Metacritic
             + 0.10 · freshness(t)                    // release recency, trending rank
             + 0.10 · social(u, t)                    // friends liked / on friends' lists
             − penalty(already seen, not on user's services when filter on)
then MMR re-ranking (λ = 0.7) for diversity, so the row isn't 10 near-identical thrillers.
```

**Bayesian IMDb weighting** so obscure titles with 12 votes don't outrank classics: `WR = (v/(v+m))·R + (m/(v+m))·C`, with `m = 5,000` votes and `C` = the catalog mean.

### 3.5 Group recommendations (D-7)

- Group taste = mean of members' taste vectors, with a **"least misery"** guard: drop any candidate that scores in the bottom 20 % for any member.
- Hard filter: available on a service **every present member** has (from self-declared platforms), or free (YouTube, free-with-ads providers).
- Each pick gets a reason string: the top matching factor ("Everyone likes sci-fi · On Prime for all 4 · IMDb 8.1").

### 3.6 Cold start

- New user: onboarding chips (3+ genres, languages, services) give a seed taste vector from the centroid of top titles in those genres.
- New title: content embedding available immediately; quality from IMDb/RT; boosted by freshness.

### 3.7 Explainability & privacy

- "Why this?" shows the top factor. Users can reset their taste profile.
- All modeling runs on our own infrastructure; no viewing data is sent to third parties. Recommendations are not used for ads.

### 3.8 Evaluation

- Offline: leave-last-out on interaction history → **Recall@10, NDCG@10**, catalog coverage, diversity (intra-list distance). The CI job fails if NDCG drops > 5 % versus baseline on the fixture dataset.
- Online: CTR on rows, "watch together started from Discover" rate, thumbs-down rate. Feature-flagged A/B test of weights (PostHog free tier).

## 4. Page design — "cinematic" (follows doc 16, Crimson Night)

```
┌────────────────────────────────────────────────────────────────────────────┐
│  [nav: Home  Discover  Watchlist  Rooms]                    🔍  🔔  (avatar) │
│                                                                            │
│   ███████████████ FULL-BLEED BACKDROP (16:9, trailer muted autoplay) ████  │
│   ▓▓ gradient: bg-base from bottom 0→70 %, crimson glow bleeding right ▓▓  │
│                                                                            │
│   DUNE: PART TWO                               (display 56/600, -0.02em)   │
│   2024 · Sci-Fi, Adventure · 2h 46m · UA                                   │
│   [IMDb 8.5 · 610K]  [🍅 92 %]  [Metacritic 79]  [Friends ★ 4.6]           │
│   Paul Atreides unites with the Fremen… (2 lines, fg-2)                    │
│   [ ▶ Watch together ]  [ + Save ]  [ ⓘ Details ]      on: Prime  Netflix  │
│                                                       ● ○ ○ ○ ○  (carousel) │
├────────────────────────────────────────────────────────────────────────────┤
│  Pick for tonight  [Mood ▾] [Under 2h] [Whole gang ▾]   → 5 glowing cards  │
│  Trending this week ───────────────────────────────────────────── See all → │
│  [poster][poster][poster][poster][poster][poster] ⟶ (horizontal scroll)    │
│  New on your services ···   Critics' picks ···   Because you watched Dark ··│
│  Top 10 in India  ①②③ (giant outlined numerals beside posters)             │
└────────────────────────────────────────────────────────────────────────────┘
```

**Visual details**

- Posters 2:3, radius 12, hairline border. On hover (desktop): scale 1.04, lift, crimson `--accent-glow`, and after 600 ms an **expand card** with backdrop, trailer snippet, rating chips and quick actions.
- **Rating chips**: glass `--surface-2`, radius 8, 12/600 tabular numbers. IMDb shown with a small yellow `IMDb` wordmark-style badge (`#F5C518`, for attribution context only); RT tomato or popcorn icon (fresh ≥ 60 % red, rotten green-splat); Metacritic colored square (≥ 61 green, 40–60 amber, < 40 red). Text contrast on each verified ≥ 4.5:1.
- **Hero**: Ken-Burns slow zoom on the backdrop (20 s, disabled for reduced motion), title fade-up 320 ms, ambient crimson glow sampled from the backdrop's dominant color (computed server-side and stored with the title) for a per-movie tint.
- **Top 10 row**: giant outlined numerals (`-webkit-text-stroke: 2px var(--color-line-strong)`) behind posters.
- Skeleton shimmer loaders in glass tone; images via `next/image` with TMDB size variants (`w342` posters, `w1280` backdrops), AVIF/WebP, blur placeholders.
- Fully keyboard navigable rows (arrow keys within a row, roving tabindex), screen-reader labels with all ratings read out ("IMDb 8.5 out of 10 from 610 thousand votes…").
- Performance: hero image LCP < 2.0 s; rows virtualized and lazy-loaded below the fold; trailers load only on hover intent or hero idle.

## 5. API

| Method | Path                                       | Description                                                                             |
| ------ | ------------------------------------------ | --------------------------------------------------------------------------------------- |
| GET    | `/v1/discover/home?region=IN`              | Hero + row definitions (each row: id, title, first 20 items)                            |
| GET    | `/v1/discover/rows/{rowId}?cursor=`        | Paginate a row                                                                          |
| GET    | `/v1/discover/pick?mood&maxRuntime&roomId` | "Pick for tonight" (5 items + reasons)                                                  |
| GET    | `/v1/rooms/{slug}/recommendations`         | Group recs for members present                                                          |
| GET    | `/v1/catalog/titles/{id}`                  | Detail incl. `ratings: {imdb:{value,votes}, rottenTomatoes, metacritic, tmdb, friends}` |
| POST   | `/v1/feedback`                             | `{titleId, signal: up\|down\|not_interested\|trailer_view\|click}`                      |

## 6. Data model additions

```
title_ratings(title_id PK, imdb_id, imdb_rating numeric(3,1), imdb_votes int,
              rt_score smallint null, metacritic smallint null, tmdb_rating numeric(3,1),
              tmdb_votes int, friends_avg numeric(2,1) null, updated_at)
title_embeddings(title_id PK, embedding vector(384), model text, updated_at)   -- HNSW index
user_taste(user_id PK, embedding vector(384), updated_at)
interactions(id, user_id, title_id, signal, weight real, at)   -- partitioned monthly
title_media(title_id, kind: trailer|teaser, youtube_key, lang)
```

## 7. Testing

- Unit: ranking formula, Bayesian weighting, MMR diversity, least-misery group filter, cold-start seeding.
- Integration: OMDb/TMDB clients against recorded fixtures (MSW), quota limiter never exceeds configured rate, IMDb dataset loader on a sample TSV.
- Offline eval job (Recall/NDCG) on a fixture interaction set, run in CI.
- E2E: Discover loads hero + rows, rating chips render all sources, "Save" adds to watchlist, "Watch together" creates a room preloaded with the title.
- Visual regression of the hero, poster card and expand card; Lighthouse CI: LCP < 2.5 s, CLS < 0.05, a11y ≥ 95.
