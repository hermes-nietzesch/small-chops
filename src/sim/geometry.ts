import type { Rect, Vec2 } from '../config';

export const v = (x: number, z: number): Vec2 => ({ x, z });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, z: a.z + b.z });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, z: a.z * s });
export const len = (a: Vec2): number => Math.hypot(a.x, a.z);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
export const norm = (a: Vec2): Vec2 => {
  const l = len(a);
  return l > 1e-9 ? { x: a.x / l, z: a.z / l } : { x: 0, z: 0 };
};
export const dirFromAngle = (a: number): Vec2 => ({ x: Math.cos(a), z: Math.sin(a) });
export const angleOf = (a: Vec2): number => Math.atan2(a.z, a.x);

/** Wrap an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r <= -Math.PI) r += Math.PI * 2;
  if (r > Math.PI) r -= Math.PI * 2;
  return r;
}

export function approachAngle(cur: number, target: number, maxDelta: number): number {
  const d = wrapAngle(target - cur);
  if (Math.abs(d) <= maxDelta) return target;
  return cur + Math.sign(d) * maxDelta;
}

export const pointInRect = (p: Vec2, r: Rect, inset = 0): boolean =>
  p.x >= r.minX + inset && p.x <= r.maxX - inset && p.z >= r.minZ + inset && p.z <= r.maxZ - inset;

export function circleInRect(c: Vec2, radius: number, r: Rect): boolean {
  return pointInRect(c, r, radius);
}

/** Circle fully inside a union of rects (centre + 16 perimeter samples each inside some rect). */
export function circleInUnion(c: Vec2, radius: number, rects: readonly Rect[]): boolean {
  if (rects.some((r) => circleInRect(c, radius, r))) return true;
  const inAny = (p: Vec2) => rects.some((r) => pointInRect(p, r));
  if (!inAny(c)) return false;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    if (!inAny({ x: c.x + Math.cos(a) * radius, z: c.z + Math.sin(a) * radius })) return false;
  }
  return true;
}

/** Penetration vector to push a circle out of an AABB, or null if not overlapping. */
export function circleRectPenetration(c: Vec2, radius: number, r: Rect): Vec2 | null {
  const cx = Math.max(r.minX, Math.min(c.x, r.maxX));
  const cz = Math.max(r.minZ, Math.min(c.z, r.maxZ));
  const dx = c.x - cx;
  const dz = c.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 > radius * radius) return null;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    const pen = radius - d;
    if (pen <= 0) return null;
    return { x: (dx / d) * pen, z: (dz / d) * pen };
  }
  // Centre inside the rect: push out along the shallowest axis.
  const left = c.x - r.minX + radius;
  const right = r.maxX - c.x + radius;
  const down = c.z - r.minZ + radius;
  const up = r.maxZ - c.z + radius;
  const m = Math.min(left, right, down, up);
  if (m === left) return { x: -left, z: 0 };
  if (m === right) return { x: right, z: 0 };
  if (m === down) return { x: 0, z: -down };
  return { x: 0, z: up };
}

/** Distance between circle edge and rect (negative when overlapping). */
export function circleRectGap(c: Vec2, radius: number, r: Rect): number {
  const cx = Math.max(r.minX, Math.min(c.x, r.maxX));
  const cz = Math.max(r.minZ, Math.min(c.z, r.maxZ));
  return Math.hypot(c.x - cx, c.z - cz) - radius;
}

/**
 * Parametric entry t ∈ [0,1] where segment a->b first touches the rect, or null.
 * Slab method. A segment starting inside the rect returns 0.
 */
export function segmentRectT(a: Vec2, b: Vec2, r: Rect): number | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const p = [-dx, dx, -dz, dz];
  const q = [a.x - r.minX, r.maxX - a.x, a.z - r.minZ, r.maxZ - a.z];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-12) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0;
}

/** True if the open segment a->b crosses any rect. */
export function segmentBlocked(a: Vec2, b: Vec2, rects: readonly Rect[]): boolean {
  for (const r of rects) if (segmentRectT(a, b, r) !== null) return true;
  return false;
}

/** Nearest hit t along a->b among rects (1 if none). */
export function raycastRects(a: Vec2, b: Vec2, rects: readonly Rect[]): number {
  let best = 1;
  for (const r of rects) {
    const t = segmentRectT(a, b, r);
    if (t !== null && t < best) best = t;
  }
  return best;
}
