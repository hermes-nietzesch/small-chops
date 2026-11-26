import { CUPBOARD, FURNITURE, POCKETS, ROOM, TABLE, type Rect, throatMaxZ, throatMinZ } from '../config';

const r = (minX: number, maxX: number, minZ: number, maxZ: number): Rect => ({ minX, maxX, minZ, maxZ });

/** Room walls including the nest alcove in the back wall. */
export function buildWallColliders(): Rect[] {
  const b = ROOM.bounds;
  const t = ROOM.wallThickness;
  const n = ROOM.nestOpening;
  return [
    // back wall, split around the nest opening
    r(b.minX - t, n.minX, b.minZ - t, b.minZ),
    r(n.maxX, b.maxX + t, b.minZ - t, b.minZ),
    // nest alcove sides and back
    r(n.minX - t, n.minX, n.minZ - t, b.minZ),
    r(n.maxX, n.maxX + t, n.minZ - t, b.minZ),
    r(n.minX - t, n.maxX + t, n.minZ - t, n.minZ),
    // side and front walls
    r(b.minX - t, b.minX, b.minZ - t, b.maxZ + t),
    r(b.maxX, b.maxX + t, b.minZ - t, b.maxZ + t),
    r(b.minX - t, b.maxX + t, b.maxZ, b.maxZ + t),
  ];
}

/** Cupboard plinth as floor-plane colliders: solid except the tunnel void and its two throats. */
export function buildCupboardColliders(): Rect[] {
  const f = CUPBOARD.footprint;
  const v = CUPBOARD.voidRect;
  const d = CUPBOARD.throatDepth;
  return [
    r(f.minX, f.maxX, f.minZ, v.minZ),
    r(f.minX, f.maxX, v.maxZ, f.maxZ),
    r(f.minX, f.minX + d, v.minZ, throatMinZ),
    r(f.minX, f.minX + d, throatMaxZ, v.maxZ),
    r(f.maxX - d, f.maxX, v.minZ, throatMinZ),
    r(f.maxX - d, f.maxX, throatMaxZ, v.maxZ),
  ];
}

export function buildFurnitureColliders(): Rect[] {
  return FURNITURE.map((f) => f.rect);
}

export type Level = {
  /** Movement colliders shared by the rat and food bodies. */
  statics: Rect[];
  /** Subset belonging to the cupboard (for snag contact tests). */
  cupboard: Rect[];
  /** Worker line-of-sight blockers (solid furniture, cupboard as full block). */
  sightBlockers: Rect[];
  /** Camera colliders when above the cupboard underside. */
  cameraHigh: Rect[];
  /** Camera colliders when below the cupboard underside (tunnel walls instead of carcass). */
  cameraLow: Rect[];
  /** Human worker movement blockers (cannot enter cupboard, under table, or deep into covered pockets). */
  workerBlockers: Rect[];
};

let cached: Level | null = null;

export function getLevel(): Level {
  if (cached) return cached;
  const walls = buildWallColliders();
  const cupboard = buildCupboardColliders();
  const furniture = buildFurnitureColliders();
  cached = {
    statics: [...walls, ...cupboard, ...furniture],
    cupboard,
    sightBlockers: [CUPBOARD.footprint, ...furniture],
    cameraHigh: [...walls, CUPBOARD.footprint, ...furniture],
    cameraLow: [...walls, ...cupboard, ...furniture],
    workerBlockers: [
      ...walls,
      CUPBOARD.footprint,
      ...furniture,
      TABLE.top,
      ...POCKETS.nest.rects,
      ...POCKETS.bread.rects,
    ],
  };
  return cached;
}

/** Build a level variant with additional solid movement blockers (e.g., Evening 2 board & ledge). */
export function buildVariantLevel(extraStatics: readonly Rect[]): Level {
  const base = getLevel();
  return {
    ...base,
    statics: [...base.statics, ...extraStatics],
  };
}
