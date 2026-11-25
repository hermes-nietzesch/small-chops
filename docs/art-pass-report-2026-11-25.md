# Small Chops — Evening 1 Kitchen Art Pass Report (2026-11-25)

**Milestone:** Evening 1 ("The Heel of the Loaf") — First Kitchen Art Pass  
**Baseline Revision:** `3e2c552` (progressive broom sweep baseline, 26/26 tests passing)  
**Art Pass Revisions:** `55fc5e0` (initial art pass), `f670ffd` (under-cupboard shadow fill & wood value separation)  
**Implementation Owner:** Antigravity (single owner; zero overlapping Claude edits due to third-party Claude weekly quota cap)

## Launch & Playable Preview Commands

From `C:\Users\henry\Documents\small-chops`:

- **Playable local dev server:**
  ```powershell
  npm run dev
  ```
- **Production build & preview (used for all QA/benchmark measurements, debug off):**
  ```powershell
  npm run build && npm run preview -- --host 127.0.0.1 --port 4173
  ```

## Visual & Environmental Summary (`src/world/*`, `src/main.ts`)

1. **Procedural Local Materials (`src/world/textures.ts`):** Added 11 deterministic `THREE.CanvasTexture` maps (`floorboards`, `cupboardOak`, `wornLipOak`, `plasterWall`, `hearthBrick`, `crateWood`, `breadCrust`, `breadCrumb`, `frayedCloth`, `leatherBoot`, `ratFur`), instantiated once at boot with zero external assets or runtime network requests.
2. **Cupboard Decision Framing (`src/world/kitchen.ts`, `src/world/actors.ts`):**
   - Dressed the cupboard overhang with worn timber lip plates, scuffed pale throat jambs framing the `1.3`-rat gap, squat oak feet, and lifted cool-slate fill lighting inside the pockets/tunnel so both the crust jamming against the wood and the gap beneath remain legible.
   - Separated the whole heel's dark baked, scored crust from the torn piece's/remainder's pale porous crumb interior, and refined the rat silhouette with whiskers and subtle fur texture.
   - Separated plank seams visually (flush instanced bevel seams with `y = 0.008`) from passable structural openings.
3. **Room Cohesion & Chase Readability (`src/world/kitchen.ts`, `src/world/workerRig.ts`):**
   - Added a hanging frayed crimson cloth landmark beside the damaged skirting at the nest opening (`NEST_DELIVERY`), plus glowing hearth brick/flames, flickering hearth point light, worktop candle, and perimeter 1665 vessels/props tucked on furniture tops and outer room edges outside collision lanes.
   - Upgraded worker boots with scuffed leather, contrasting tan welts/cuffs, brass buckles, and pale wool stockings, plus a high-contrast fanned pale-straw broom head bound in iron on a walnut shaft.
4. **Gameplay Invariants Preserved:** `git diff --stat 3e2c552..f670ffd` confirms edits only in `src/main.ts`, `src/world/actors.ts`, `src/world/kitchen.ts`, `src/world/textures.ts`, and `src/world/workerRig.ts`. `src/sim/*`, `src/config.ts`, and `src/camera/*` were left untouched.

## Test & Production Build Verification (`f670ffd`)

| Check | Result | Notes |
|---|---|---|
| `npm test` (Vitest) | **Passed (7 files, 26/26 tests)** | `4.06 s`; includes progressive broom sweep & last-edge escape unit/sim coverage |
| `npm run build` | **Passed (`655 ms`)** | `dist/` decoded size `641,092 B` (`index.html` `0.47 kB`, CSS `5.94 kB` / `1.93 kB` gzip, JS `634.67 kB` / `162.86 kB` gzip); `0` external requests |

## Play Verification Summary (§4 Checks, Sound Muted & Debug Off)

All interactive browser checks ran against the production build (`vite preview`, `http://127.0.0.1:4173/`, `KeyM` sound muted, debug off) via Chrome DevTools Protocol:

1. **Whole-Heel Open-Floor Delivery & Replay:** Delivered intact heel across the open crossing into the nest alcove -> `Delivered: Whole Heel` overlay verified, nest rat huddle & frayed crimson cloth visible, Replay button reset state cleanly (`04-whole-heel-delivery.png`).
2. **Torn-Piece Gap Delivery:** Snagged heel at cupboard lip, held `R` to tear, carried torn piece through the `1.3`-width cupboard tunnel, and delivered to nest -> `Delivered: Torn Piece` ("The waiting rat breaks up the piece and shares it.") verified (`07-torn-piece-delivery.png`).
3. **Narrow Resolution `1024x640` Camera & Snag Visibility:** At `1024x640`, confirmed the heel catching at the worn cupboard lip with `[E] Drop [Hold R] Tear` prompts (`05-1024x640-snag-lip.png`) and confirmed the camera remained cleanly beneath the cupboard underside while scuttling through the gap (`06-1024x640-under-cupboard.png`).
4. **Muted Stomp & Broom Wind-up + Sweep Escape:**
   - Verified raised boot wind-up (`Incoming stomp — dodge!`) and looming shadow from rat height with audio muted (`08-muted-stomp-windup.png`).
   - Verified `Incoming broom — dodge!` wind-up alert, scuffed boots/tan welts, and red sweep wedge from rat height (`09-muted-broom-windup.png`; note `nest-crate` on the right side occluded the `-58 deg` cocked broom head from that corner angle).
   - Verified live broom sweep escape in Chrome (`b2SawBroom: true`, `b2EscapeToast: ""` — rat bolted west clear of the sweep into `Spotted — scuttle to cover!` without being swatted), alongside `tests/worker.test.ts` progressive slice assertions.
5. **Gameplay Video Clip:** **Unavailable** — normal-speed MP4 screen recording was not available in the headless CDP capture harness; behavior is verified via timestamped PNG sequences and automated Vitest simulation tests.

## Desktop 1920x1080 Three-Minute Performance Comparison

**Test Harness & Hardware:**  
- **Browser & GPU:** Google Chrome `158.0.0.0` (Windows x64), `1920x1080`, `dpr = 1`, cold cache (`Network.setCacheDisabled: true`), `--enable-precise-memory-info`, WebGL on `ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)`, Windows 10 Home (16,221 MB RAM).  
- **FPS Method:** Median / percentiles of `requestAnimationFrame` inter-frame deltas measured inside the page throughout the 3-minute active route (bread dragging, chase/escape, camera panning).  
- **Memory Method & Scope:**  
  1. **JS Heap (`performance.memory.usedJSHeapSize`):** In-renderer V8 JS heap used peak/end.  
  2. **OS Chrome Process Tree (`Win32_Process` across browser + GPU + renderer PIDs, 15 periodic samples):** Aggregate `WorkingSetSize` and `PrivatePageCount` covering GPU WebGL textures/buffers and browser/renderer memory.

| Metric | Baseline (`3e2c552`) | Kitchen Art Pass (`f670ffd`) | Delta / Target |
|---|---:|---:|---|
| Median FPS (`rAF`) | **59.9 FPS** | **59.5 FPS** | -0.4 FPS (Target `>= 45 FPS`: Pass) |
| FPS Spread (`min / p10 / p90 / max`) | `6.7 / 30.0 / 60.2 / 94.3` | `5.0 / 29.9 / 60.2 / 62.1` | — |
| Soak Duration / Total Frames | `197.8 s` / `10,209` | `203.7 s` / `8,194` | `2` chases observed in both runs; baseline also logged `1` delivery (`0` in automated after-soak due to crossing chase intercept; both deliveries passed separately in play QA) |
| Peak JS Heap (`usedJSHeapSize`) | `12.91 MB` | `13.79 MB` | `+0.88 MB` |
| End JS Heap (`usedJSHeapSize`) | `11.35 MB` | `10.60 MB` | `-0.75 MB` |
| Peak Chrome Tree Working Set | `894.38 MB` | `808.88 MB` | `-85.50 MB` (Target `< 1.2 GB`: Pass) |
| Peak Chrome Tree Private Bytes | `557.10 MB` | `516.08 MB` | `-41.02 MB` |
| Cold-Load First Render (`rAF` x2) | `61.0 ms` | `1,486.5 ms` | Includes procedural `CanvasTexture` baking on init |
| Cold-Load Time to Playable | `1,036 ms` | `1,605 ms` | `+569 ms` (Target `< 10 s`: Pass) |
| CDP Encoded Transfer Bytes | `161,826 B` (`~158 KiB`) | `165,062 B` (`~161 KiB`) | `+3,236 B` (`4` requests, `0` external; Target `< 50 MB`: Pass) |
| Resource Decoded Bytes | `631,522 B` | `641,092 B` | `+9,570 B` |
| Console Errors | `0` | `0` | Clean |

## Artifacts (Workspace-External Review Folder)

- Matched Before (`3e2c552`) vs. After (`f670ffd`) `1920x1080` Views:
  - `01-nest-to-kitchen.png` (Nest looking toward kitchen)
  - `02-bread-snag-lip.png` (Bread snagged at cupboard lip)
  - `03-exposed-route-worker.png` (Exposed return crossing with worker in view)
- Verification Captures (`f670ffd`):
  - `04-whole-heel-delivery.png`, `05-1024x640-snag-lip.png`, `06-1024x640-under-cupboard.png`, `07-torn-piece-delivery.png`, `08-muted-stomp-windup.png`, `09-muted-broom-windup.png`, `10-muted-broom-escape.png`

## Follow-Up Remodel: Bread Heel & Rat Silhouette (2026-11-25)

**Scope:** Responded to creator visual review feedback on the snag image ("something bulky wedged at the gap") so the silhouette alone reads *"a rat trying to pull bread through a gap that's too small"* without reading the HUD:

1. **Bread Heel & Torn Piece Remodel (`src/world/actors.ts`, `src/world/textures.ts`):**
   - Replaced stacked rectangular box primitives with a custom procedural curved cob/bloomer loaf heel (`buildLoafHeelGeometries`, `0.66` max height inside exact `2.0 x 1.4` capsule footprint), mapped with top-down planar UVs (zero tip pinch).
   - Updated `breadCrust` to warm golden-wheat bake gradients with fine blistering, soft flour dusting, and bold diagonal cream split-crust slashes; kept porous pale `breadCrumb` on the front sliced face and jagged tear plane (`missingBite = true`).
   - Remodeled `createPieceGroup` into an irregular puffed crumb chunk with a curved toasted crust rim within `0.8` width.
2. **Rat Silhouette Refinement (`src/world/actors.ts`, `src/world/kitchen.ts`):**
   - Replaced box body/tail primitives with a seam-free arched teardrop torso (UV seam rotated to underside floor contact), tucked hind thigh haunches, slender shoulders, rounded cranial dome, tapered conical snout, pink nose button, cupped rounded ears with pink inner cups, angled whiskers, oval paws, and a seamless 6-joint pivoted tapering tail.
   - Added low-intensity neutral throat rim lights inside both cupboard mouths (`breadThroatRim`, `nestThroatRim`) so the straining rat remains clearly visible inside the gap behind the snagged loaf.
3. **Recapture & Verification (same collision shapes preserved):**
   - `npm test`: **7 files, 26/26 passed** (`7.01 s`).
   - `npm run build`: **Passed (`938 ms`)** — `dist/` `643,885 B` decoded (`JS` `637.46 kB` / `164.01 kB` gzip).
   - Recaptured `1920x1080` matched views (`after2/01-nest-to-kitchen.png`, `02-bread-snag-lip.png`, `03-exposed-route-worker.png` — `59.5 FPS` median across `1,844` frames / `45.1 s`, `817.49 MB` Chrome working set, `12.07 MB` JS heap) and verified `1024x640` snag/under-cupboard + both deliveries (`verify2/04..07.png`: `Delivered: Whole Heel`, `Replay`, `[E] Drop [Hold R] Tear`, `Delivered: Torn Piece`).
