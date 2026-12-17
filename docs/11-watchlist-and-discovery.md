# 11 — Watchlist & Discovery

## 1. What users get

1. **Save for later**: add anything (a Netflix title, a YouTube video, a direct link) to a personal list in one tap, from the app, the room, or the extension button on any streaming page.
2. **Shared room watchlist**: every persistent room has a list that members add to and **vote** on, which settles "what do we watch Friday?"
3. **Where to watch**: each title shows which services carry it in your region, and which members of your group have those services.
4. **Progress tracking**: "Friday Gang is on _Dark_ S2E4, 23:10". **Resume together** loads the exact episode and position for everyone.
5. **History**: watched with whom and when, rating, short review.
6. **Schedule from list**: "Watch this Friday 9 PM" creates a party with invites and reminders.

## 2. Data sources (all free)

| Need                                         | Source                                                                                 |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| Movie/TV metadata, posters, genres, episodes | **TMDB API** (free with attribution)                                                   |
| Where to watch (providers per country)       | TMDB `watch/providers` endpoint (JustWatch-powered data, attribution required)         |
| YouTube videos                               | YouTube Data API v3 (free quota: 10k units/day; cache aggressively) or oEmbed (no key) |
| Arbitrary URLs                               | Server-side OpenGraph unfurl                                                           |

All responses are cached in the `titles` table (refreshed nightly for items on active lists) and in Redis for search queries (1 h).

## 3. Item lifecycle

```
want ──start party──▶ watching ──finish──▶ watched ──rate/review
  │                       │
  └──────── drop ◀────────┘
```

- In Sync Mode the adapter reports `mediaId` + position. When a session ends, the progress of the matching watchlist item updates automatically (for everyone in the room's shared list).
- Series: progress is `{season, episode, position}`. When an episode completes (>90 % watched), the item advances to the next episode.

## 4. Shared-list voting & ordering

- Score = upvotes − downvotes, with a tiebreak on recency. Manual drag ordering uses fractional `position` (no reindex writes).
- "Pick for us" picks randomly, weighted by votes and filtered to titles **everyone present can access** (platform overlap).

## 5. Extension "Add to WatchAlong"

On supported sites, a small button is injected near the title. It sends `{url, mediaId, pageTitle}` → `POST /v1/watchlists/{default}/items`. The server resolves metadata through the Source Router and TMDB matching (title + year fuzzy match, with a confirmation UI when confidence is low).

## 6. Recommendations & Discover page

The Discover page (latest movies, IMDb and critics' ratings, cinematic UI) and the full recommender design (content-based → collaborative, group recs) are specified in [19 — Discover & Recommendations](19-discover-and-recommendations.md).

## 7. Notifications

- "Priya added _Dune: Part Two_ to Friday Gang" (batched every 15 min)
- "Your party starts in 15 minutes", with a join link
- "New episode of a show you're watching is out" (TMDB air dates, P2)
