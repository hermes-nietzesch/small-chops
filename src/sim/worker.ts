import { CHASE, PATROL, type PatrolPhaseDef, VISION, type Rect, type Vec2, patrolCycleDuration } from '../config';
import { type LocalCircle, resolvePenetration, sweepBody } from './collision';
import { dirFromAngle, dist, raycastRects, segmentBlocked, wrapAngle } from './geometry';

export type WorkerPose = {
  pos: Vec2;
  yaw: number;
  phaseIndex: number;
  phase: PatrolPhaseDef;
  /** 0..1 progress through the current phase. */
  phaseT: number;
  /** Time within the cycle. */
  cycleTime: number;
  /** Walk distance accumulated along the current walk phase (for step animation). */
  walkDistance: number;
};

export type VisionParams = { range: number; halfAngle: number };
export type AttackKind = 'stomp' | 'broom';

export const WORKER_SHAPE: readonly LocalCircle[] = [{ along: 0, across: 0, radius: CHASE.workerRadius }];

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Deterministic worker pose for a patrol time (seconds since the known start phase). */
export function workerPoseAt(patrolTime: number): WorkerPose {
  let t = ((patrolTime % patrolCycleDuration) + patrolCycleDuration) % patrolCycleDuration;
  const cycleTime = t;
  for (let i = 0; i < PATROL.length; i++) {
    const p = PATROL[i];
    if (t < p.duration || i === PATROL.length - 1) {
      const u = Math.min(1, Math.max(0, t / p.duration));
      const k = p.kind === 'pivot' ? smooth(u) : u;
      const pos = { x: p.from.x + (p.to.x - p.from.x) * u, z: p.from.z + (p.to.z - p.from.z) * u };
      const yaw = p.yawFrom + (p.yawTo - p.yawFrom) * k;
      const walkDistance = p.kind === 'walk' ? Math.hypot(p.to.x - p.from.x, p.to.z - p.from.z) * u : 0;
      return { pos, yaw, phaseIndex: i, phase: p, phaseT: u, cycleTime, walkDistance };
    }
    t -= p.duration;
  }
  throw new Error('unreachable');
}

/** Exact detection test used by the simulation AND rendered by the sight overlay / light pool. */
export function workerCanSee(
  pose: { pos: Vec2; yaw: number },
  point: Vec2,
  blockers: readonly Rect[],
  vision: VisionParams = VISION,
): boolean {
  const dx = point.x - pose.pos.x;
  const dz = point.z - pose.pos.z;
  const d = Math.hypot(dx, dz);
  if (d > vision.range) return false;
  if (d > 1e-6) {
    const ang = Math.abs(wrapAngle(Math.atan2(dz, dx) - pose.yaw));
    if (ang > vision.halfAngle) return false;
  }
  return !segmentBlocked(pose.pos, point, blockers);
}

/**
 * Generic occluded fan: rays from `origin` across [yaw - halfAngle, yaw + halfAngle], each clipped
 * at the first blocker face. Uses exactly the same segment/rect math as `segmentBlocked`, so a point
 * is inside the fan polygon iff it is within range/angle and has a clear segment to the origin.
 * Returns floor-plane points [origin, p0, p1, ...].
 */
export function occludedFan(
  origin: Vec2,
  yaw: number,
  halfAngle: number,
  range: number,
  blockers: readonly Rect[],
  rays: number,
): Vec2[] {
  const pts: Vec2[] = [{ x: origin.x, z: origin.z }];
  for (let i = 0; i <= rays; i++) {
    const a = yaw - halfAngle + (2 * halfAngle * i) / rays;
    const d = dirFromAngle(a);
    const end = { x: origin.x + d.x * range, z: origin.z + d.z * range };
    const t = raycastRects(origin, end, blockers);
    pts.push({ x: origin.x + d.x * range * t, z: origin.z + d.z * range * t });
  }
  return pts;
}

/**
 * Visibility fan: cone rays clipped against the same blockers used by workerCanSee.
 * Returns floor-plane points [origin, p0, p1, ...] — drawn as the light pool and the debug sight overlay.
 */
export function visibilityFan(
  pose: { pos: Vec2; yaw: number },
  blockers: readonly Rect[],
  rays: number = VISION.fanRays,
  vision: VisionParams = VISION,
): Vec2[] {
  return occludedFan(pose.pos, pose.yaw, vision.halfAngle, vision.range, blockers, rays);
}

type FanCacheEntry = {
  x: number;
  z: number;
  yaw: number;
  a: number;
  r: number;
  rays: number;
  blockers: readonly Rect[];
  pts: Vec2[];
};

function makeFanCache() {
  let entry: FanCacheEntry | null = null;
  return (origin: Vec2, yaw: number, halfAngle: number, range: number, blockers: readonly Rect[], rays: number): Vec2[] => {
    const e = entry;
    if (
      e &&
      e.x === origin.x &&
      e.z === origin.z &&
      e.yaw === yaw &&
      e.a === halfAngle &&
      e.r === range &&
      e.rays === rays &&
      e.blockers === blockers
    ) {
      return e.pts;
    }
    const pts = occludedFan(origin, yaw, halfAngle, range, blockers, rays);
    entry = { x: origin.x, z: origin.z, yaw, a: halfAngle, r: range, rays, blockers, pts };
    return pts;
  };
}

const visibilityFanMemo = makeFanCache();
const attackFanMemo = makeFanCache();

/**
 * Memoised visibility fan: the light pool and the debug overlay share one result per frame,
 * recomputed only when the worker's pos / yaw / vision parameters change. Treat the result as read-only.
 */
export function cachedVisibilityFan(
  pose: { pos: Vec2; yaw: number },
  blockers: readonly Rect[],
  rays: number = VISION.fanRays,
  vision: VisionParams = VISION,
): readonly Vec2[] {
  return visibilityFanMemo(pose.pos, pose.yaw, vision.halfAngle, vision.range, blockers, rays);
}

/** Broom swat floor sweep, clipped at solid faces (exactly the region where pointInAttackZone('broom') hits). */
export function broomSweepFan(attackPos: Vec2, attackYaw: number, blockers: readonly Rect[], rays = 48): Vec2[] {
  return occludedFan(attackPos, attackYaw, CHASE.broomHalfAngle, CHASE.broomRange, blockers, rays);
}

/** Boot stomp catch disc, clipped at solid faces (exactly the region where pointInAttackZone('stomp') hits). */
export function stompZoneFan(attackPos: Vec2, blockers: readonly Rect[], rays = 64): Vec2[] {
  return occludedFan(attackPos, 0, Math.PI, CHASE.stompRadius, blockers, rays);
}

/** Memoised attack-zone fan shared by the floor telegraph and the debug wireframe. Treat as read-only. */
export function cachedAttackFan(kind: AttackKind, attackPos: Vec2, attackYaw: number, blockers: readonly Rect[], rays: number): readonly Vec2[] {
  return kind === 'broom'
    ? attackFanMemo(attackPos, attackYaw, CHASE.broomHalfAngle, CHASE.broomRange, blockers, rays)
    : attackFanMemo(attackPos, 0, Math.PI, CHASE.stompRadius, blockers, rays);
}

export const BROOM_SWEEP_HALF_ARC = 0.14; // rad (~8 deg) bristle-head angular half-width around the broom centerline

/** Exact broom sweep angle relative to `attackYaw` in [-broomHalfAngle, +broomHalfAngle] for progress `u` in [0, 1]. */
export function broomSweepAngleAt(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return -CHASE.broomHalfAngle + t * (CHASE.broomHalfAngle * 2);
}

/**
 * Exact floor-plane hit zone for boot stomp or full broom swat arc (shared by sim, 3D telegraphs, and debug view).
 * When `blockers` are given, solid furniture / cupboard faces between the strike origin and the point block the hit.
 */
export function pointInAttackZone(
  kind: AttackKind,
  attackPos: Vec2,
  attackYaw: number,
  point: Vec2,
  blockers?: readonly Rect[],
): boolean {
  const dx = point.x - attackPos.x;
  const dz = point.z - attackPos.z;
  const d = Math.hypot(dx, dz);
  if (kind === 'stomp') {
    if (d > CHASE.stompRadius) return false;
  } else {
    if (d > CHASE.broomRange) return false;
    if (d > 1e-6) {
      const ang = Math.abs(wrapAngle(Math.atan2(dz, dx) - attackYaw));
      if (ang > CHASE.broomHalfAngle) return false;
    }
  }
  return !blockers || !segmentBlocked(attackPos, point, blockers);
}

/**
 * Progressive broom hit test for the angular slice swept as strike progress advances from `uFrom` to `uTo` (0..1).
 * Preserves range, full-arc bounds, and solid-cover occlusion from `pointInAttackZone`.
 */
export function pointInBroomSweepSlice(
  attackPos: Vec2,
  attackYaw: number,
  uFrom: number,
  uTo: number,
  point: Vec2,
  blockers?: readonly Rect[],
): boolean {
  if (!pointInAttackZone('broom', attackPos, attackYaw, point, blockers)) return false;
  const dx = point.x - attackPos.x;
  const dz = point.z - attackPos.z;
  const d = Math.hypot(dx, dz);
  const a0 = Math.min(uFrom, uTo);
  const a1 = Math.max(uFrom, uTo);
  if (d <= 0.35) {
    return a0 <= 0.55 && a1 >= 0.35;
  }
  const lo = Math.max(-CHASE.broomHalfAngle, broomSweepAngleAt(a0) - BROOM_SWEEP_HALF_ARC);
  const hi = Math.min(CHASE.broomHalfAngle, broomSweepAngleAt(a1) + BROOM_SWEEP_HALF_ARC);
  const relAng = wrapAngle(Math.atan2(dz, dx) - attackYaw);
  return relAng >= lo && relAng <= hi;
}

// ---------------------------------------------------------------------------
// Kitchen floor navigation graph for obstacle-aware pursuit & return
// ---------------------------------------------------------------------------
const NAV_NODES: readonly Vec2[] = [
  { x: -14, z: 26 }, // 0: worktop
  { x: 0, z: 26 }, // 1: south of table
  { x: 18, z: 26 }, // 2: hearth
  { x: -8.5, z: 18 }, // 3: west of table
  { x: 8.5, z: 18 }, // 4: east of table
  { x: -7.8, z: 11.4 }, // 5: west entry to crossing
  { x: 0, z: 11.2 }, // 6: north of table
  { x: 6.25, z: 12.2 }, // 7: east gap between table & bread-crate
  { x: -8.2, z: 8.75 }, // 8: crossing west (Nest Pocket threshold)
  { x: 0, z: 8.75 }, // 9: crossing center
  { x: 8.2, z: 8.75 }, // 10: crossing east (Bread Pocket threshold)
];

function inflateRects(rects: readonly Rect[], pad: number): Rect[] {
  return rects.map((r) => ({
    minX: r.minX - pad,
    maxX: r.maxX + pad,
    minZ: r.minZ - pad,
    maxZ: r.maxZ + pad,
  }));
}

let cachedInflated: { source: readonly Rect[]; inflated: Rect[]; adj: number[][] } | null = null;

function getNavGraph(blockers: readonly Rect[]) {
  if (cachedInflated && cachedInflated.source === blockers) return cachedInflated;
  const inflated = inflateRects(blockers, CHASE.workerRadius - 0.04);
  const adj: number[][] = NAV_NODES.map(() => []);
  for (let i = 0; i < NAV_NODES.length; i++) {
    for (let j = i + 1; j < NAV_NODES.length; j++) {
      if (!segmentBlocked(NAV_NODES[i], NAV_NODES[j], inflated)) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }
  cachedInflated = { source: blockers, inflated, adj };
  return cachedInflated;
}

/** Clamp a world point outside the worker's solid blockers so targets inside cover project onto the threshold. */
export function clampToWorkerWalkable(point: Vec2, blockers: readonly Rect[]): Vec2 {
  return resolvePenetration({ pos: { x: point.x, z: point.z }, yaw: 0 }, WORKER_SHAPE, blockers).pos;
}

/**
 * Compute the next steering target for the worker moving toward `rawTarget` without getting stuck on furniture.
 */
export function nextWorkerWaypoint(from: Vec2, rawTarget: Vec2, blockers: readonly Rect[]): Vec2 {
  const target = clampToWorkerWalkable(rawTarget, blockers);
  const { inflated, adj } = getNavGraph(blockers);
  if (!segmentBlocked(from, target, inflated)) return target;

  const n = NAV_NODES.length;
  // Dijkstra from `from` (index n) to `target` (index n+1)
  const total = n + 2;
  const startIdx = n;
  const goalIdx = n + 1;
  const distArr = new Array<number>(total).fill(Infinity);
  const prev = new Array<number>(total).fill(-1);
  const visited = new Array<boolean>(total).fill(false);

  const nodePos = (idx: number): Vec2 => (idx === startIdx ? from : idx === goalIdx ? target : NAV_NODES[idx]);

  const startNeighbors: number[] = [];
  const goalNeighbors: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!segmentBlocked(from, NAV_NODES[i], inflated)) startNeighbors.push(i);
    if (!segmentBlocked(target, NAV_NODES[i], inflated)) goalNeighbors.push(i);
  }
  // Fallback: connect to nearest node if corner-tight
  if (startNeighbors.length === 0) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const d = dist(from, NAV_NODES[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    startNeighbors.push(best);
  }
  if (goalNeighbors.length === 0) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const d = dist(target, NAV_NODES[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    goalNeighbors.push(best);
  }

  const goalSet = new Set(goalNeighbors);
  distArr[startIdx] = 0;

  for (let iter = 0; iter < total; iter++) {
    let u = -1;
    let bestD = Infinity;
    for (let i = 0; i < total; i++) {
      if (!visited[i] && distArr[i] < bestD) {
        bestD = distArr[i];
        u = i;
      }
    }
    if (u === -1 || u === goalIdx) break;
    visited[u] = true;

    const neighbors = u === startIdx ? startNeighbors : adj[u];
    const up = nodePos(u);
    for (const v of neighbors) {
      const nd = distArr[u] + dist(up, nodePos(v));
      if (nd < distArr[v]) {
        distArr[v] = nd;
        prev[v] = u;
      }
    }
    if (u < n && goalSet.has(u)) {
      const nd = distArr[u] + dist(up, target);
      if (nd < distArr[goalIdx]) {
        distArr[goalIdx] = nd;
        prev[goalIdx] = u;
      }
    }
  }

  if (prev[goalIdx] === -1) return target;
  // Walk back to first hop after startIdx
  let cur = goalIdx;
  while (prev[cur] !== -1 && prev[cur] !== startIdx) {
    cur = prev[cur];
  }
  const hop = nodePos(cur);
  // If already right on the first hop, advance to next
  if (dist(from, hop) < 0.45 && cur !== goalIdx) {
    return target;
  }
  return hop;
}

/** Advance worker along floor plane toward `target` with swept collision against `blockers`. */
export function moveWorkerToward(
  pos: Vec2,
  target: Vec2,
  speed: number,
  dt: number,
  blockers: readonly Rect[],
): { pos: Vec2; moved: number; moveYaw: number | null } {
  const hop = nextWorkerWaypoint(pos, target, blockers);
  const dx = hop.x - pos.x;
  const dz = hop.z - pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return { pos, moved: 0, moveYaw: null };
  const stepDist = Math.min(d, speed * dt);
  const res = sweepBody({ pos, yaw: 0 }, WORKER_SHAPE, { x: (dx / d) * stepDist, z: (dz / d) * stepDist }, blockers);
  const moved = dist(pos, res.pos);
  return { pos: res.pos, moved, moveYaw: Math.atan2(dz, dx) };
}
