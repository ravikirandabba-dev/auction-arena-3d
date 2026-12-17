# Rigged Human GLB Asset Manifest

- **Installed**: `rep_1.glb` (13.95 MB Avaturn rigged GLB, 54 bones with `RightHand` hand bone, 29 embedded PBR textures, `1.91 m` standing height Y-up facing `+Z`, embedded clip `IdleV4.2(maya_head)`).
- **Runtime Retargeting & Fallback**: Missing seated and auction clips (`SeatedIdle`, `Discuss`, `HeadTurn`, `RaisePaddle`, `LowerPaddle`, `Clap`, `Celebrate`, `Disappointed`) are synthesized directly onto the 54-bone skeleton via `apps/client/src/scene/characterAnimations.ts`. Until `rep_2.glb`–`rep_4.glb` are supplied, all franchise tables reuse `rep_1.glb` with per-seat jacket/hair/glasses/scale variations. Primitive proxy humans remain removed.

Place additional downloaded/exported `.glb` files in **`apps/client/public/assets/models/`**:

| Filename | Role | Verified Source / Download Page | License | Texture Size | Required Clips |
|---|---|---|---|---|---|
| `auctioneer.glb` | Stage Auctioneer (1.80 m) | [Free Animated Boss Character](https://sketchfab.com/3d-models/free-animated-boss-character-f62b643bd7e64b3b8700bf73e2e44c0c) (GameAssetsFin) or [Mixamo](https://www.mixamo.com/) | CC BY 4.0 / Mixamo | `2048x2048` PBR | `StandingIdle`, `Talk`, `Gesture`, `StrikeHammer`, `Breathing` |
| `rep_1.glb` | Table Rep 1 / Paddle Holder (1.78 m) | [Businessman Character [Ankit] Rigged](https://sketchfab.com/3d-models/businessman-character-ankit-rigged-99d48204e75d4c63b432f37b73bddc9f) | Free Standard | `2048x2048` PBR | `SeatedIdle`, `Discuss`, `RaisePaddle`, `LowerPaddle`, `Celebrate`, `Disappointed`, `HeadTurn` |
| `rep_2.glb` | Table Rep 2 / Female Exec (1.70 m) | [Adobe Mixamo](https://www.mixamo.com/) formal avatar | Mixamo Royalty-Free | `2048x2048` PBR | `SeatedIdle`, `Discuss`, `Clap`, `Celebrate`, `Disappointed`, `HeadTurn` |
| `rep_3.glb` | Table Rep 3 / Analyst (1.76 m) | [Adobe Mixamo](https://www.mixamo.com/) formal avatar | Mixamo Royalty-Free | `2048x2048` PBR | `SeatedIdle`, `Discuss`, `Clap`, `Celebrate`, `Disappointed`, `HeadTurn` |
| `rep_4.glb` | Table Rep 4 / Franchise Owner (1.74 m) | [Adobe Mixamo](https://www.mixamo.com/) formal avatar | Mixamo Royalty-Free | `2048x2048` PBR | `SeatedIdle`, `Discuss`, `Clap`, `Celebrate`, `Disappointed`, `HeadTurn` |
| `staff_1.glb` | Event Floor Staff (1.77 m) | [Adobe Mixamo](https://www.mixamo.com/) staff avatar | Mixamo Royalty-Free | `1024x1024` PBR | `StandingIdle`, `Walk`, `Observe` |
| `spectator_1.glb` | Seated Spectator (1.74 m) | [Adobe Mixamo](https://www.mixamo.com/) attendee avatar | Mixamo Royalty-Free | `1024x1024` PBR | `SeatedIdle`, `Clap` |

## Blender / Mixamo Preparation Notes
1. Download as `.glb` (or `.fbx` from Mixamo and combine animations onto one armature via Blender NLA tracks -> **Export glTF 2.0 Binary `.glb`**).
2. Ensure meters scale (`1 unit = 1m`), Y-up, origin at feet `(0, 0, 0)`.
3. Keep right-hand bone named `mixamorigRightHand` (or `RightHand` / `hand_r`) so `HumanCharacter.tsx` automatically attaches the physical bidding paddle (`rep_1`) and wooden gavel (`auctioneer`) directly to the hand bone.
