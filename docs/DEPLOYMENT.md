# Single-Service Railway & Private GitHub Deployment Guide — AUCTION ARENA 3D

## Recommended Architecture (Single Railway Service)

For a **private online multiplayer beta** (rooms of up to 10 human franchise managers + spectators), **AUCTION ARENA 3D** runs cleanly as a **single unified Railway service**:

- **Node.js `>= 22.5` Server (`apps/server`)** serves:
  - Compiled React + Three.js Vite bundle (`apps/client/dist`) with SPA route fallback
  - GLB character models (`/assets/models/*`), branding assets (`/assets/logos/*`), and cached Wikimedia player photos (`/api/player-photo`)
  - REST endpoints (`/health`, `/api/client-config`, `/api/beta/*`, `/api/auctioneer/*`)
  - Real-time authoritative Socket.IO WebSocket server (`wss://`) on the **same HTTPS domain & port**
  - SQLite checkpoint persistence stored at **`/data/auction_arena.db`** via Railway's attached Persistent Volume

> [!IMPORTANT]
> **Single Authoritative Instance Rule:**
> Keep Railway replicas strictly at **`1`** (`numReplicas = 1` in [railway.toml](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/railway.toml)). Live bidding clocks, mystery boxes, and atomic bid locks run authoritatively in-memory and checkpoint to `/data/auction_arena.db`. Horizontal scaling is unsupported without adding Redis Pub/Sub & distributed locks.

---

## Step 1: Prepare Private GitHub Repository (Step-by-Step)

1. Ensure no secrets or local SQLite databases exist in Git tracking:
   ```bash
   git status
   ```
   Verify [.gitignore](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/.gitignore) ignores `node_modules/`, `.env`, `.env.*` (except examples), `data/`, `*.db*`, `dist/`, `coverage/`, and `data-pipeline/raw/`.
2. Note required runtime assets committed to Git (all within GitHub's 100 MB file limit):
   - [rep_1.glb](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/apps/client/public/assets/models/rep_1.glb) (~13.3 MB rigged 3D human model)
   - [iplPlayers2016_2026.json](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/packages/shared/src/data/iplPlayers2016_2026.json) (~2.4 MB 1,383-player dataset)
   - Franchise branding PNGs under `apps/client/public/assets/logos/` (see Asset Permissions below before inviting external testers)
3. Create a **Private** repository on GitHub (never Public without full asset authorization), then push:
   ```bash
   git init   # only if not already initialized
   git add .
   git commit -m "Prepare AUCTION ARENA 3D for single-service Railway private beta"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-private-repo>.git
   git push -u origin main
   ```

---

## Step 2: Deploy to Railway (Single Service + `/data` Volume)

1. Log in to **Railway** → **New Project** → **Deploy from GitHub repo** → select your **private** repository.
2. Railway reads [railway.toml](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/railway.toml) and [Dockerfile](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/Dockerfile) (`node:22-bookworm-slim`) automatically:
   - **Docker Build Command**: `npm run build` (`@auction-arena/shared`, `@auction-arena/server`, `@auction-arena/client`)
   - **Startup Command**: `node apps/server/dist/index.js`
   - **Health Check Path**: `/health` (`healthcheckTimeout = 60`s)
   - **Replicas**: `1`
3. **Attach Persistent Volume**:
   - In your Railway service → **Volumes** → **Add Volume**
   - Mount Path: **`/data`**
   - Size: **1 GB** (more than enough for `auction_arena.db` checkpoints and audit logs)
4. **Configure Railway Variables** (Service → **Variables**):
   - `NODE_ENV=production`
   - `DATA_DIR=/data`
   - `SERVE_STATIC_CLIENT=true`
   - `TRUST_PROXY=true`
   - `CLIENT_ORIGIN=https://<your-railway-service>.up.railway.app`
   - `BETA_ACCESS_CODE=<choose-a-strong-invite-passphrase>` *(gates protected assets, photos, AI endpoints & Socket.IO behind an `HttpOnly` signed login cookie while preserving room invite codes)*
   - `BETA_SESSION_SECRET=<random-32+-char-string>` *(optional but recommended so beta login cookies survive restarts)*
   - `OFFICIAL_LOGOS_ENABLED=false` *(recommended for external/unlicensed beta; set `true` only if authorized or private personal testing — when `false`, the server withholds official logo PNGs and the game automatically renders original AUCTION ARENA 3D badges)*
   - *(Optional AI)* `GEMINI_API_KEY=...`, `TTS_PROVIDER=web_speech`
5. **Generate Public HTTPS Domain**:
   - Service → **Settings** → **Networking** → **Generate Domain** (creates `https://...up.railway.app` with automatic TLS + `wss://` WebSockets).
   - Update `CLIENT_ORIGIN` to match that exact `https://` URL and trigger a redeploy if changed.

> [!NOTE]
> **Cost & Plan Notes:**
> Railway trial/free credits can sleep or pause when exhausted. For a reliable multi-hour live private beta without mid-auction shutdowns, expect the **Railway Hobby plan (~$5/month + modest volume/RAM usage)** with **App Sleeping disabled**.

---

## Step 3: Post-Deploy Verification & Rollback

1. Open `https://<your-domain>/health` → confirm HTTP `200`, `"persistenceMode": "sqlite_persistent"`, `"servingClient": true`, `"betaGateRequired": true`.
2. Visit `https://<your-domain>/` → confirm the Private Beta gate appears, enter `BETA_ACCESS_CODE`, create a room, check GLB characters + 3D LED wall render cleanly, restart the service in Railway Dashboard, and verify the room + squads + final results recover from `/data/auction_arena.db`.
3. **Rollback Procedure**:
   - In Railway → **Deployments** → pick the previous healthy deployment → **Rollback** (safe because `/data/auction_arena.db` sits on the detached persistent volume outside the container image).
