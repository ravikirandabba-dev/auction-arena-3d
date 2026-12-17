# Asset & Data Rights Inventory — AUCTION ARENA 3D

> **Disclaimer:** AUCTION ARENA 3D is an independent, unofficial cricket franchise auction simulation game. It is **not** affiliated with, sponsored by, or endorsed by the Board of Control for Cricket in India (BCCI), the Indian Premier League (IPL), or any franchise owner.

---

## 1. 3D Character Models & Environment Assets

| Asset / Path | Source & Format | Current Status | License / Permission Requirement |
| --- | --- | --- | --- |
| `apps/client/public/assets/models/rep_1.glb` | User-supplied rigged Avaturn human GLB (54 bones, 29 PBR textures) | Installed & driving procedural animations (`characterAnimations.ts`) across seated franchise reps & fallback auctioneer | Verify export seat license/terms for commercial public release per Avaturn terms |
| `auctioneer.glb`, `rep_2.glb`, `rep_3.glb`, `rep_4.glb`, `staff_1.glb`, `spectator_1.glb` | Defined in [manifest.json](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/apps/client/public/assets/models/manifest.json) | Not yet supplied separately (runtime uses `rep_1.glb` fallback with team suit tint, hair tint, glasses, gavel/paddle attachments) | Obtain free CC BY 4.0 / Mixamo royalty-free assets (requires creator login) before public launch if visual model diversity is desired |
| Stage, Pod Tables, Chairs, Trophy, Confetti, Lighting | Procedural Three.js geometry & runtime PBR canvas textures ([pbrTextures.ts](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/apps/client/src/scene/pbrTextures.ts), [LedDisplayWall.tsx](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/apps/client/src/scene/LedDisplayWall.tsx)) | Original code assets | 100% original to this project |

---

## 2. Franchise Branding & Logos

| Asset / Path | Coverage | Permission Status |
| --- | --- | --- |
| `apps/client/public/assets/logos/{mi,csk,rcb,kkr,dc,srh,rr,pbks,lsg,gt}.png` ([manifest.json](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/apps/client/public/assets/logos/manifest.json)) | All 10 IPL franchises (`MI`, `CSK`, `RCB`, `KKR`, `DC`, `SRH`, `RR`, `PBKS`, `LSG`, `GT`) | **REQUIRES AUTHORIZATION FOR PUBLIC DISTRIBUTION:** Official team logos and names are registered trademarks of their respective franchise owners / BCCI. Set `OFFICIAL_LOGOS_ENABLED=false` on the server to enforce **Original AUCTION ARENA 3D Monogram Fallback Mode**, which blocks `/assets/logos/*` and renders clean original team-colored abbreviation crests across tables, LED screens, lobbies, and badges. |

---

## 3. Historical Player Data & Photographs

| Resource | Coverage | Source & Rights Notes |
| --- | --- | --- |
| [iplPlayers2016_2026.json](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/packages/shared/src/data/iplPlayers2016_2026.json) | 1,383 unique players across IPL 2016–2026 (`523` with verified Cricsheet match stats, `860` auction/squad pool records) | **Cricsheet JSON** (`data-pipeline/raw/ipl_json/`) under Open / Cricsheet terms + public historical auction CSVs (`data-pipeline/raw/auctions/`, `data-pipeline/raw/outside_edge/`). Real match stats are preserved verbatim; unknown nationalities remain explicitly marked `'Unknown'`. |
| Custom Player Ratings & Manual Overrides | 0–100 ratings + documented manual override in [manualRatingOverrides.ts](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/data-pipeline/src/manualRatingOverrides.ts) (`MS Dhoni`: 91/100 & `WK`, plus verified WK/AR role fixes for `KL Rahul`, `Robin Uthappa`, `Josh Inglis`, `Sunil Narine`) | Custom game estimates created by AUCTION ARENA 3D; explicitly labeled as non-official game ratings. |
| Player Photographs (`257` players) | Proxied via backend allowlisted endpoint `/api/player-photo` (`commons.wikimedia.org` / `upload.wikimedia.org`); remaining players use neutral silhouettes | Sourced via Wikidata (`P2697`) / Wikimedia Commons (`CC` / Public Domain). Review per-image CC-BY / CC-BY-SA attribution strings if distributing publicly. |

---

## 4. Audio, Narration & Broadcast Music

| Audio Track / Effect | Implementation | Rights Status |
| --- | --- | --- |
| Wooden gavel tap, 3-2-1 countdown studio tick, quiet hall ambience, cloth rustle, applause, opening ceremony pad | Original runtime Web Audio API synthesis ([soundEffects.ts](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/apps/client/src/audio/soundEffects.ts)) | 100% original procedural synthesis; zero external copyrighted samples |
| SOLD Celebration Music Sting (~4s) | Original runtime sports percussion + brass triumph sting; optional local override hook in [apps/client/public/assets/audio/manifest.json](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/apps/client/public/assets/audio/manifest.json) (`enabled: false` by default) | Original synthesis. Never add copyrighted broadcast IPL music without explicit license |
| Auctioneer Voice | Backend-only optional Gemini commentary + optional Gnani TTS with zero-key template + browser Web Speech API fallback ([auctioneerService.ts](file:///c:/Users/dravi/OneDrive/Desktop/AuctionArena3D/apps/server/src/services/auctioneerService.ts)) | Original professional prompt persona; never imitates any identifiable real-world auctioneer |
