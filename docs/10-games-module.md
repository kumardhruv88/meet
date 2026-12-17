# 10 — Games Module

Party games played inside the room while on call, before the movie, during intermissions or as their own night.

## 1. Game list

| Game                                            | Players | Priority | Notes                                                                    |
| ----------------------------------------------- | ------- | -------- | ------------------------------------------------------------------------ |
| **Ludo**                                        | 2–4     | P1       | Classic rules + quick mode (2 tokens)                                    |
| **Colour Clash** (UNO-style, original art/name) | 2–8     | P1       | Must not use UNO trademarks or artwork                                   |
| **Teen Patti / Poker**                          | 2–8     | P1       | **Play chips only, no money, no purchases** (avoids gambling regulation) |
| **Rummy** (13-card)                             | 2–6     | P1       | Chips only                                                               |
| **Movie Trivia**                                | 2–50    | P2       | Uses TMDB metadata; auto-generated questions                             |
| **Emoji Movie**                                 | 2–50    | P2       | Guess the film from emojis                                               |
| **Doodle Guess**                                | 3–12    | P2       | Drawing canvas synced via WS                                             |
| **Cards Against Boredom** (original)            | 3–10    | P2       |                                                                          |
| **Screen-share gaming**                         | any     | P1       | Stream any PC game at 60 fps (doc 05 §2, doc 17)                         |

## 2. Architecture

```
packages/games/
  core/            Game<State, Move, View> interface, seeded RNG, test harness
  ludo/            rules.ts (pure), view.ts (per-player projection), bot.ts
  colour-clash/
  teen-patti/
  rummy/
  trivia/
apps/web/features/games/   React renderers (Canvas/SVG + Motion), sounds, animations
```

```ts
interface Game<S, M, V> {
  id: string;
  minPlayers: number;
  maxPlayers: number;
  setup(players: PlayerId[], seed: string, options: object): S;
  validate(state: S, player: PlayerId, move: M): Result<void, GameError>;
  apply(state: S, player: PlayerId, move: M, rng: Rng): S; // pure, deterministic
  view(state: S, viewer: PlayerId | 'spectator'): V; // hides others' hands
  isOver(state: S): { winner?: PlayerId[]; ranking?: PlayerId[] } | null;
  timeouts?: { turnMs: number; onTimeout(state: S): M }; // auto-move/skip
}
```

**Server-authoritative:**

- Clients send _intentions_ (`{type:'play', card:'R7'}`). The server validates, applies and broadcasts `game.state` (public view) plus `game.private` (each player's own hand) individually.
- **Randomness on the server only.** The dice and shuffle use a CSPRNG seed. For fairness transparency, publish `hash(seed)` at game start and reveal the seed at the end, so anyone can verify the deck order (commit-reveal).
- Private information (hands) never goes to other clients, which removes the most common cheating vector.
- Turn timers on the server; disconnected players get 60 s to reconnect, then a bot takes over (Ludo) or they fold (cards).
- Spectators get the `spectator` view.

## 3. UX integration

- Launch from the dock (🎮) or the chat (`/ludo`). It opens as an overlay on the stage, with cams around the board.
- If a movie is playing, the game opens in the side panel ("mini mode"), so it can be played during a slow scene.
- Game sounds are routed to the **people** bus (not content), so ducking doesn't fight them.
- Results are posted as a system chat message; leaderboards in persistent rooms (P2).

## 4. Testing

- Every rule engine: unit tests for each rule, **property-based tests** (fast-check): random legal move sequences never produce invalid state, card conservation (deck + hands + pile = 52/108), Ludo token count invariants.
- Golden-game replays: recorded seeds and move lists must reproduce the same final state (regression).
- View projection tests: no player view ever contains another player's hand.
