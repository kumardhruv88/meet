# 15 — Roadmap & Delivery Plan

The engineering step-by-step lives in [18 — Build Plan](18-build-plan.md). This document is the program view: phases, milestones, team, risks.

## 1. Release phases

| Phase                 | Milestone                                                                             | Scope (PRD IDs)                                         | Exit criteria                                             |
| --------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------- |
| **M0 — Foundation**   | Repo, CI, design system, local stack                                                  | Build plan Phase 0                                      | CI green; tokens + base components with tests             |
| **M1 — Call Alpha**   | Rooms + video calls + chat                                                            | A-1,2,6 · R-1,4,5,6,7 · C-1..4,7,8,11,12 · CH-1,2,4,7,9 | 2–8 people call for 60 min with no drops; E2E suite green |
| **M2 — Watch Alpha**  | YouTube sync, Cinema Screen Share, local file                                         | W-1,2(YouTube),3,5,6,7,8,9,12,14,19                     | Sync drift p95 < 150 ms; stereo/lip-sync media tests pass |
| **M3 — Private Beta** | Extension Sync Mode (Netflix, Prime, Disney+/Hotstar, JioCinema), watchlist, Discover | W-2 (DRM sites), W-11,16,18 · WL-1..7 · D-1..9          | 50 beta users; sync complaints < 5 %                      |
| **M4 — Public v1**    | Games, scheduling, notifications, Go Live (room + RTMP), desktop app                  | G-1,2,4,5 · R-2,3 · N-1,2 · GL-1..5,7,8,10,11           | SLOs met for 2 weeks; security + a11y audits passed       |
| **M5 — v1.x**         | Cloud browser, mobile apps, unified stream chat, recommender stage 2, E2EE rooms      | W-4 · mobile · GL-9 · WL-8                              | —                                                         |

## 2. Indicative timeline (solo/small team, part-time friendly)

| Weeks | Work |
| ----- | ---- |
| 1–2   | M0   |
| 3–7   | M1   |
| 8–12  | M2   |
| 13–17 | M3   |
| 18–24 | M4   |
| 25+   | M5   |

## 3. Team (target, when funded)

| Role                      | Count | Focus                                   |
| ------------------------- | ----- | --------------------------------------- |
| Product / program manager | 1     | Roadmap, partner BD, legal coordination |
| Product designer          | 1     | Design system, flows, usability tests   |
| Frontend engineers        | 2     | Web app, extension                      |
| Backend engineers         | 2     | API, realtime, data                     |
| Media/RTC engineer        | 1     | SFU, capture, quality, desktop native   |
| QA / SDET                 | 1     | Automation, media test lab, release QA  |
| DevOps/SRE (shared)       | 0.5   | Infra, observability, on-call           |

## 4. Risk register

| #   | Risk                                             | Likelihood | Impact | Mitigation                                                                                 |
| --- | ------------------------------------------------ | ---------- | ------ | ------------------------------------------------------------------------------------------ |
| R1  | Streaming sites change DOM and break adapters    | High       | High   | Remote-config adapters, kill switch, daily synthetic checks, community bug reports         |
| R2  | Legal challenge over Sync Mode or restreaming    | Low–Med    | High   | No DRM circumvention; no re-transmission; ToS review; takedown process                     |
| R3  | Free-tier limits (VM bandwidth/CPU, OMDb quota)  | Med        | Med    | Aggressive caching, metering, LiveKit Cloud free tier as overflow, upgrade path documented |
| R4  | macOS/Firefox/Safari can't capture tab audio     | Certain    | Med    | Sync Mode + desktop app; clear UI guidance                                                 |
| R5  | Echo/bleed in Sync Mode harms call quality       | High       | Med    | Headphone nudge, bleed detection, push-to-talk, ducking                                    |
| R6  | Mobile can't run extensions                      | Certain    | Med    | Embed sync works on mobile; companion mode; partner SDK long term                          |
| R7  | Scope creep (games, streaming, recs) delays core | High       | High   | Strict phase gates; P0 before P1                                                           |
| R8  | Abuse/zoom-bombing in public rooms               | Med        | Med    | Knock/lock/ban, rate limits, reports                                                       |
| R9  | IMDb dataset terms (non-commercial only)         | Med        | Med    | Revisit licensing before monetization; keep OMDb/TMDB as fallback                          |

## 5. Governance

- Weekly: demo of merged work against the build plan; risk review.
- Every phase ends with a go/no-go against its exit criteria.
- The docs are living. Any architecture change gets an ADR entry in doc 04 §7.
