# Small Chops — Asset, Tooling, and AI Assistance Log

Project started: 24 November 2026 (OpenGame Jam, Action & Adventure track).

## Design & Specification
- Gameplay design and production specification (`docs/spec.md`, v0.3, 24 November 2026): authored and iteratively refined with GPT and Gemini (Antigravity coordinator).

## Code & Implementation
- **Milestone 1 Greybox (Evening 1 — "The Heel of the Loaf", revision `b025cf3`)**:
  - Core clearances/config (`src/config.ts`), deterministic floor-plane simulation, swept collision, snag/tear logic, worker stealth/LOS, safe-pocket checkpoint snapshots, wall/underside-aware camera solver, input handling, and simulation/camera test suites authored in TypeScript/Vitest using **Claude Opus 5.5 (High)** via Antigravity Swarm (`b025cf3`).
  - Camera framing distance adjustment (`framing.test.ts` check) and Three.js greybox scene, actors, HUD, debug overlay (`?debug=1`), and browser entry integration completed using **Gemini 4 Neon (High)** after Claude Opus 5.5 reached third-party quota limits (`b025cf3`).
- Open-source packages: `three`, `@types/three`, `vite`, `typescript`, `vitest` (bundled locally in `dist/`, zero runtime CDN requests).

## Visual References (non-shipped, kept in `references/` outside `dist/`)
- Concept, scale, and lighting studies generated via Gemini image generation during Milestone 1 (Nov 24–26), strictly excluded from `dist/` until approved environment art integration (Nov 29–Dec 4):
  - `references/01-rat-height-kitchen-view.jpg` — Rat-height 1665 London kitchen concept view.
  - `references/02-rat-and-bread-scale-sheet.jpg` — Orthographic rat / cupboard gap / bread piece / bread heel / boot scale sheet.
  - `references/03-lighting-study.jpg` — Three-panel cover-vs-exposed lighting, boot-pivot lantern pool, and bread silhouette contrast study.
