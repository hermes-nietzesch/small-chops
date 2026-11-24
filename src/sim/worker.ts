import { PATROL, type PatrolPhaseDef, VISION, type Rect, type Vec2, patrolCycleDuration } from '../config';
import { dirFromAngle, segmentBlocked, raycastRects, wrapAngle } from './geometry';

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
export function workerCanSee(pose: { pos: Vec2; yaw: number }, point: Vec2, blockers: readonly Rect[]): boolean {
  const dx = point.x - pose.pos.x;
  const dz = point.z - pose.pos.z;
  const d = Math.hypot(dx, dz);
  if (d > VISION.range) return false;
  if (d > 1e-6) {
    const ang = Math.abs(wrapAngle(Math.atan2(dz, dx) - pose.yaw));
    if (ang > VISION.halfAngle) return false;
  }
  return !segmentBlocked(pose.pos, point, blockers);
}

/**
 * Visibility fan: cone rays clipped against the same blockers used by workerCanSee.
 * Returns floor-plane points [origin, p0, p1, ...] — drawn as the light pool and the debug sight overlay.
 */
export function visibilityFan(pose: { pos: Vec2; yaw: number }, blockers: readonly Rect[], rays: number = VISION.fanRays): Vec2[] {
  const pts: Vec2[] = [{ ...pose.pos }];
  for (let i = 0; i <= rays; i++) {
    const a = pose.yaw - VISION.halfAngle + (2 * VISION.halfAngle * i) / rays;
    const d = dirFromAngle(a);
    const end = { x: pose.pos.x + d.x * VISION.range, z: pose.pos.z + d.z * VISION.range };
    const t = raycastRects(pose.pos, end, blockers);
    pts.push({ x: pose.pos.x + d.x * VISION.range * t, z: pose.pos.z + d.z * VISION.range * t });
  }
  return pts;
}
