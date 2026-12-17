# AUCTION ARENA 3D — Complete Implementation Plan & Technical Architecture

## 1. Vision & Core Experience
**AUCTION ARENA 3D** is an authoritative, real-time multiplayer 3D cricket franchise auction game built around a photorealistic sports-broadcast auditorium. Up to 10 human players (plus AI-filled franchises for any empty seats) compete with a **130 Crore INR** (`13,000 Lakhs`) purse per franchise across an authentic auction lifecycle: private room lobby, mystery box franchise reveal ceremony, live 3D podium bidding, squad management, and final Playing XI rankings.

---

## 2. Technical Architecture

### 2.1 High-Level Separation of Concerns
```
+-------------------------------------------------------------------+
|                        apps/client (React + Vite + R3F)           |
|  - 3D Auditorium Scene (Podium, Auctioneer, 10 Tables, LED Wall)  |
|  - Broadcast HUD Overlay (Purse, Timer, Lot Card, Controls)       |
|  - Web Audio Procedural SFX + Optional TTS                        |
|  - Socket.IO Client (Receives snapshots & authoritative events)   |
+---------------------------------+---------------------------------+
                                  | WebSocket (Socket.IO) + REST
+---------------------------------v---------------------------------+
|                      apps/server (Node.js + Express + Socket.IO)  |
|  - RoomManager (Invite codes, reconnect tokens, spectator routing)|
|  - AuctionEngine (Pure, synchronous per-room state machine)       |
|  - Server Deadline Loop (Monotonic ms clock, anti-race locking)   |
|  - AI Bidding Coordinator (Milestone 2)                           |
|  - Persistence Adapter (InMemoryRepository / PostgresRepository)  |
+---------------------------------+---------------------------------+
                                  |
             +--------------------+--------------------+
             v                                         v
+-------------------------+               +-------------------------+
|  packages/shared        |               |  PostgreSQL / Supabase  |
|  - Integer Currency Math|               |  - 001_initial_schema   |
|  - Domain Contracts     |               |  - Players 2016-2026    |
|  - Validation & Rules   |               |  - Rooms, Lots & Bids   |
+-------------------------+               +-------------------------+
                                                       ^
                                                       |
                                          +------------+------------+
                                          | data-pipeline (Python)  |
                                          | - IPL 2016-2026 ETL     |
                                          | - Provenance Validation |
                                          +-------------------------+
```

### 2.2 Authoritative Server & Integer Currency Invariants
1. **Integer Lakhs Currency**: All monetary values are stored, transmitted, and validated strictly as integers in **Lakhs INR** (`1 Crore = 100 Lakhs`; `130 Crore = 13,000 Lakhs`). Floating-point arithmetic is prohibited in purse, bid, and reserve calculations.
2. **Minimum Purse Reserve Guard**: A franchise with `maxSquadSize` capacity cannot spend down to `0` if doing so prevents meeting `minSquadSize` at the minimum player base price (`20 Lakhs` default). Specifically:
   - `reservedForRemainingMinSlots = max(0, minSquadSize - currentSquadCount - 1) * minBasePriceLakhs`
   - `maxAllowedBidLakhs = purseRemainingLakhs - reservedForRemainingMinSlots`
3. **Concurrency & Anti-Race Protection**:
   - Every bid command is serialized per room on the Node.js event loop and checked against:
     - `lotId === activeLot.id` (prevents stale bids after lot closure)
     - `expectedMinAmountLakhs` / `clientBidSequence` optional check or strict increment check (`amountLakhs === nextValidBidLakhs`)
     - `slotIndex !== activeLot.highestBidderSlot` (prevents self-outbidding / duplicate clicks)
     - `squadCount < maxSquadSize`
     - `!player.isOverseas || overseasCount < maxOverseas`
     - `amountLakhs <= maxAllowedBidLakhs`
   - Valid bids extend the server deadline (`endsAtMs = max(endsAtMs, nowMs + extensionWindowMs)`) to give rival tables fair reaction time while preserving a single authoritative clock.
4. **Separation of Rendering & Game Logic**:
   - `packages/shared` and `apps/server` contain zero Three.js/DOM dependencies.
   - `apps/client` treats server `RoomSnapshot` payloads as the single source of truth; 3D paddle raises, LED text, gavel strikes, and camera transitions react purely to authoritative state transitions.

### 2.3 Original Franchise Branding (10 Teams)
All 10 franchises use original names, codes, and colorways:
1. `MM` — Mumbai Mariners (`#0B4EA2` / `#F5B700`)
2. `CS` — Chennai Sovereigns (`#D99B00` / `#1D2D50`)
3. `BS` — Bengaluru Strikers (`#B71C1C` / `#111827`)
4. `KV` — Kolkata Vanguard (`#4A148C` / `#EAB308`)
5. `DS` — Delhi Sentinels (`#1565C0` / `#D32F2F`)
6. `HP` — Hyderabad Phoenix (`#E65100` / `#1F2937`)
7. `JM` — Jaipur Monarchs (`#C2185B` / `#1E3A8A`)
8. `PL` — Punjab Lions (`#C62828` / `#CBD5E1`)
9. `LT` — Lucknow Titans (`#00796B` / `#F59E0B`)
10. `AC` — Ahmedabad Chargers (`#0F172A` / `#38BDF8`)

---

## 3. Database Schema (PostgreSQL / Supabase)
Full DDL is defined in [`db/migrations/001_initial_schema.sql`](../db/migrations/001_initial_schema.sql):
- `franchises` (10 canonical teams)
- `players` (player bio, role, nationality, `is_overseas`, `base_price_lakhs`, `is_placeholder_stats`, `stats_provenance`)
- `player_season_stats` (2016–2026 inclusive, `data_status` = `verified | missing | placeholder`)
- `auction_rooms` (invite code, status, rules, purse config)
- `room_participants` (host, players, spectators, hashed reconnect token)
- `room_franchises` (authoritative purse, spent, squad count, overseas count per slot 0..9)
- `auction_lots` (ordered queue, active/sold/unsold state, winning slot & price)
- `bid_events` (immutable sequence-numbered audit log)
- `watchlists` (per-participant scouting list)

---

## 4. Folder Structure
```
AuctionArena3D/
├── package.json                  # npm workspaces root
├── tsconfig.base.json            # shared TS compiler settings
├── .env.example                  # secure environment template
├── README.md                     # setup & run guide
├── docs/
│   └── IMPLEMENTATION_PLAN.md    # architecture, schema & milestone roadmap
├── db/
│   └── migrations/
│       └── 001_initial_schema.sql
├── data-pipeline/                # Python ETL for 2016-2026 datasets (Milestone 3)
├── packages/
│   └── shared/                   # Shared types, currency math, rules, socket contracts
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── constants.ts      # 130 Cr purse, increments, 10 original franchises
│           ├── currency.ts       # integer Lakhs formatting & reserve math
│           ├── types.ts          # RoomSnapshot, Player, Lot, BidEvent, Socket contracts
│           └── samplePlayers.ts  # clearly marked sample prototype pool (M1)
└── apps/
    ├── server/                   # Authoritative Node.js + Socket.IO backend
    │   ├── package.json
    │   ├── tsconfig.json
    │   └── src/
    │       ├── index.ts          # HTTP + Socket.IO bootstrap
    │       ├── config.ts         # Env parsing & validation
    │       ├── engine/
    │       │   └── AuctionEngine.ts  # Pure deterministic auction state machine
    │       ├── rooms/
    │       │   └── RoomManager.ts    # Multi-room lifecycle, timers, reconnects
    │       └── __tests__/
    │           ├── AuctionEngine.test.ts
    │           └── SocketIntegration.test.ts
    └── client/                   # React + Vite + React Three Fiber 3D game client
        ├── package.json
        ├── tsconfig.json
        ├── vite.config.ts
        ├── index.html
        └── src/
            ├── main.tsx
            ├── App.tsx
            ├── styles/
            │   └── index.css
            ├── state/
            │   └── useAuctionClient.ts
            ├── audio/
            │   └── soundEffects.ts   # Procedural Web Audio gavel, bid & sold SFX
            ├── components/
            │   ├── LobbyScreen.tsx
            │   ├── BroadcastHud.tsx
            │   └── SquadDrawer.tsx
            └── scene/
                ├── ArenaScene.tsx    # Main R3F Canvas + quality presets + camera rig
                ├── Auditorium.tsx    # Floor, tiered walls, stage, overhead lighting
                ├── PodiumAndAuctioneer.tsx # Central podium, mic, animated auctioneer
                ├── FranchiseTables.tsx     # 10 semicircular tables, reps & paddles
                └── LedDisplayWall.tsx      # Dynamic CanvasTexture giant LED screen
```

---

## 5. Development Milestones

### Milestone 1 — Foundation & Functional 3D Auction Prototype *(Current)*
- Monorepo setup (`packages/shared`, `apps/server`, `apps/client`), PostgreSQL migration file, architecture docs.
- Authoritative `AuctionEngine` (130 Cr integer Lakhs purse, bid increments, overseas/squad caps, anti-overspend, anti-duplicate bid, monotonic timer).
- Private rooms with invite codes, multi-client Socket.IO sync, host controls (start auction, fill remaining seats with prototype AI or run with human seats, pause/next lot).
- Functional 3D Auction Auditorium in React Three Fiber: 10 franchise tables with animated bidding paddles & seated team reps, central auctioneer podium with mic and animated auctioneer, giant LED wall rendering live lot/bid state, smooth camera presets, Low/Medium/High graphics quality setting, procedural gavel & bid audio, and sports broadcast HUD.
- Automated unit & Socket.IO multiplayer tests passing.

### Milestone 2 — Mystery Box Ceremony, Intelligent AI & Persistence
- 3D interactive Mystery Box opening ceremony to randomly assign unique franchises to room participants.
- Intelligent AI bidding agents (budget pacing, role-scarcity awareness, rival pressure, realistic reaction delays).
- Spectator mode, seamless reconnect via persisted session tokens, and PostgreSQL/Supabase repository implementation.

### Milestone 3 — Historical Player Pipeline (2016–2026) & Rich Player Profiles
- Python scripts in `data-pipeline/` to ingest, normalize, and validate IPL 2016–2026 seasons with strict provenance flags (never fabricating stats or prices).
- Full player cards with photos, season-by-season stats, role filters, and auction sets (Marquee, Batters, Bowlers, All-Rounders, Wicketkeepers, Uncapped).

### Milestone 4 — Broadcast Cinematics, Auctioneer Voice & Celebrations
- Optional Gemini API commentary + TTS / Web Speech auctioneer announcements.
- Cinematic SOLD/UNSOLD camera sweeps, spotlight/confetti effects, animated table celebrations, and upgraded PBR materials (glass, polished walnut wood, fabric shaders).

### Milestone 5 — Scouting, Watchlists, Best Playing XI & Rankings
- Pre-auction and live scouting panel with watchlists & priority tags.
- Automated Best Playing XI builder (respecting max 4 overseas rule in XI, keeper requirement, bowling balance) and final franchise rankings/report card.
