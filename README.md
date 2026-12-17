# AUCTION ARENA 3D

An original, authoritative multiplayer 3D cricket franchise auction game built with React, TypeScript, Vite, Three.js / React Three Fiber, Node.js, Socket.IO, and Node SQLite checkpoint persistence.

> **Disclaimer:** Independent unofficial cricket auction game (not affiliated with the BCCI or IPL). Custom ₹130 Cr purse, 2016–2026 all-era player dataset, and custom ratings are paired with 2026 IPL 18–25 squad & Playing XI restrictions.
> See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for production hosting setup & rollback, and [docs/ASSET_AND_DATA_RIGHTS.md](docs/ASSET_AND_DATA_RIGHTS.md) for asset/data licensing.

## Prerequisites
- **Node.js** `>= 22.5` (tested on `v24.11.1`, uses built-in `node:sqlite`)
- **npm** `>= 10`

## Quick Start

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment (optional for local play)**:
   Copy [.env.example](.env.example) to `.env` (backend) and [apps/client/.env.example](apps/client/.env.example) to `apps/client/.env.local` if customizing ports or adding optional backend-only `GEMINI_API_KEY` / `GNANI_TTS_*` credentials.
3. **Run typecheck, build & automated tests**:
   ```bash
   npm run typecheck
   npm run build
   npm test
   npx vitest run apps/client/src/__tests__/SoundController.test.ts
   ```
4. **Regenerate historical 2016–2026 player catalog (optional — JSON prebuilt)**:
   ```bash
   npm --prefix data-pipeline run ingest
   ```
5. **Start both server and client in development mode**:
   ```bash
   npm run dev
   ```
   - Backend server: `http://localhost:4000` (`/health`, `/api/auctioneer/capabilities`)
   - 3D Game client: `http://localhost:5173`

## Implemented Feature Set
- **Multiplayer Rooms & Mystery Box Ceremony**: Up to 10 human franchise managers + spectators, optional AI fill, unbiased server-shuffled mystery box reveal, reconnect token recovery, and SQLite checkpoint persistence.
- **Historical 2016–2026 Cricket Pool (1,383 Players)**: Includes Cricsheet stats, curated `Quick Official` (224 players supporting 10×18 legal squads), `Full Historical` (1,383), `Prime Legends` (230 veterans), Scouting Directory, private watchlists (strictly isolated per participant), and persistent MS Dhoni `91/100` `WK` override.
- **2026 IPL Squad & Playing XI Regulations**: `18–25` squad caps, `max 8` overseas (conservative `Unknown` nationality guard), purse-reserve enforcement, host `End Auction` early termination + squad-completion option, interactive drag-and-drop Playing XI + Best XI optimizer + legal Impact Player (`4` overseas XI forbids overseas Impact), Championship Tie/Joint-Winner evaluation, CSV/JSON export, and 3D Trophy/Confetti celebration.
- **3D Visuals, Ultra 4K & Synchronized Audio**: Adjustable Low–Ultra 4K presets, Resolution Scale & Adaptive GPU Quality, crisp 3-point illuminated auctioneer close-ups, 3-2-1 countdown ticks, single wooden gavel tap (`SOLD` + celebration sting vs `UNSOLD` tap only), and bilingual EN/HI AI commentary queue.
