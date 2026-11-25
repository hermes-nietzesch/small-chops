# Small Chops — Asset, Tooling, and AI Assistance Log

Project started: 24 November 2026 (OpenGame Jam, Action & Adventure track).

## Design & Specification
- Gameplay design and production specification (`docs/spec.md`, v0.3, 24 November 2026): authored and iteratively refined with GPT and Gemini (Antigravity coordinator).

## Code & Implementation
- **Milestone 1 Greybox (Evening 1 — "The Heel of the Loaf", revision `b025cf3`)**:
  - Core clearances/config (`src/config.ts`), deterministic floor-plane simulation, swept collision, snag/tear logic, worker stealth/LOS, safe-pocket checkpoint snapshots, wall/underside-aware camera solver, input handling, and simulation/camera test suites authored in TypeScript/Vitest using **Claude Opus 5.5 (High)** via Antigravity Swarm (`b025cf3`).
  - Camera framing distance adjustment (`framing.test.ts` check) and Three.js greybox scene, actors, HUD, debug overlay (`?debug=1`), and browser entry integration completed using **Gemini 4 Neon (High)** after Claude Opus 5.5 reached third-party quota limits (`b025cf3`).
- **Sprint, Pursuit, Stomp & Broom-Swat Overhaul (`488438b`, `c271676`)**:
  - Rat sprint/stamina (`Shift`), obstacle-aware worker chase, telegraphed boot stomp & broom swat, escape-to-cover search loop, and HUD/audio feedback implemented and verified in Antigravity (`Gemini 4 Hydrogen (XHigh)` + `Vitest` + Browser QA).
- **Evening 1 Baseline QA Fixes (`802b4f6`)**:
  - Open-floor stomp intent/alternation, solid-cover attack occlusion (`pointInAttackZone`, `broomSweepFan`), low-floor broom wind-up & dead-center stomp visuals, 1080p rendering optimizations, narrow-width `?debug=1` HUD positioning, and regression tests started by **Claude Opus 5.5 (High)** (`src/config.ts`, `src/sim/worker.ts`) and completed by **Gemini 4 Neon (High)** via Antigravity Swarm after Claude Opus 5.5 reached third-party weekly quota limits (`802b4f6`).
- **Evening 1 Kitchen Art Pass (`55fc5e0`, `f670ffd`) + Bread & Rat Remodel**:
  - Procedural 2D canvas texture generator (`src/world/textures.ts`), worn timber cupboard lip & scuffed throat jambs (`src/world/kitchen.ts`), warm hearth vs. cool under-cupboard lighting balance + throat rim fills, frayed crimson nest-cloth landmark, scuffed leather boots & pale-straw broom head (`src/world/workerRig.ts`), and perimeter 1665 period kitchen props.
  - Organic sculpted cob bread heel, torn piece, and refined teardrop rat silhouette with tapered articulated tail, cupped round ears, conical snout, and whiskers (`src/world/actors.ts`, `src/world/textures.ts`), authored as single owner by Antigravity (zero edits to `src/sim/*`, `src/config.ts`, or `src/camera/*`).
- Open-source packages: `three`, `@types/three`, `vite`, `typescript`, `vitest` (bundled locally in `dist/`, zero runtime CDN requests).

## Visual References (non-shipped, kept in `references/` outside `dist/`)
- Concept, scale, and lighting studies generated via Gemini image generation during Milestone 1 (Nov 24–26), strictly excluded from `dist/` until approved environment art integration (Nov 29–Dec 4):
  - `references/01-rat-height-kitchen-view.jpg` — Rat-height 1665 London kitchen concept view.
  - `references/02-rat-and-bread-scale-sheet.jpg` — Orthographic rat / cupboard gap / bread piece / bread heel / boot scale sheet.
  - `references/03-lighting-study.jpg` — Three-panel cover-vs-exposed lighting, boot-pivot lantern pool, and bread silhouette contrast study.
