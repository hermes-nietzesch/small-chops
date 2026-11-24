import { SIM, type Rect, type Vec2 } from '../config';
import { circleRectGap, circleRectPenetration } from './geometry';

/** A circle in a body's local frame: `along` follows the body yaw, `across` is perpendicular. */
export type LocalCircle = { along: number; across: number; radius: number };

export type BodyPose = { pos: Vec2; yaw: number };

export function worldCircles(pose: BodyPose, shape: readonly LocalCircle[]): { c: Vec2; radius: number }[] {
  const cs = Math.cos(pose.yaw);
  const sn = Math.sin(pose.yaw);
  return shape.map((s) => ({
    c: {
      x: pose.pos.x + cs * s.along - sn * s.across,
      z: pose.pos.z + sn * s.along + cs * s.across,
    },
    radius: s.radius,
  }));
}

export type MoveResult = { pos: Vec2; hit: boolean };

/** Push a body out of all statics (Gauss-Seidel, a few passes). Returns corrected pos and whether any contact occurred. */
export function resolvePenetration(pose: BodyPose, shape: readonly LocalCircle[], statics: readonly Rect[]): MoveResult {
  let pos = { ...pose.pos };
  let hit = false;
  for (let pass = 0; pass < 4; pass++) {
    let any = false;
    for (const circle of worldCircles({ pos, yaw: pose.yaw }, shape)) {
      let c = circle.c;
      for (const r of statics) {
        const pen = circleRectPenetration(c, circle.radius, r);
        if (pen && (Math.abs(pen.x) > 1e-9 || Math.abs(pen.z) > 1e-9)) {
          pos = { x: pos.x + pen.x, z: pos.z + pen.z };
          c = { x: c.x + pen.x, z: c.z + pen.z };
          any = true;
          hit = true;
        }
      }
    }
    if (!any) break;
  }
  return { pos, hit };
}

/**
 * Swept floor-plane move: the displacement is divided into sub-steps no longer
 * than a fraction of the smallest circle radius, resolving contacts after each,
 * so bodies slide along walls and can never tunnel through thin geometry.
 */
export function sweepBody(pose: BodyPose, shape: readonly LocalCircle[], delta: Vec2, statics: readonly Rect[]): MoveResult {
  const minR = Math.min(...shape.map((s) => s.radius));
  const maxStep = Math.max(1e-4, minR * SIM.sweepFraction);
  const l = Math.hypot(delta.x, delta.z);
  const n = Math.max(1, Math.ceil(l / maxStep));
  let pos = { ...pose.pos };
  let hit = false;
  for (let i = 0; i < n; i++) {
    pos = { x: pos.x + delta.x / n, z: pos.z + delta.z / n };
    const res = resolvePenetration({ pos, yaw: pose.yaw }, shape, statics);
    pos = res.pos;
    hit = hit || res.hit;
  }
  return { pos, hit };
}

/** Smallest edge gap between a body and a set of rects. */
export function bodyGap(pose: BodyPose, shape: readonly LocalCircle[], rects: readonly Rect[]): number {
  let best = Infinity;
  for (const circle of worldCircles(pose, shape)) {
    for (const r of rects) best = Math.min(best, circleRectGap(circle.c, circle.radius, r));
  }
  return best;
}
