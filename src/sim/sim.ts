import {
  CARRY_SPEED,
  CLEARANCE,
  DRAG,
  NEST_DELIVERY,
  POCKETS,
  SIM,
  START,
  SUSPICION,
  TEAR,
  THROATS,
  type Vec2,
  breadSource,
  heelLinkLength,
  pieceLinkLength,
} from '../config';
import { type LocalCircle, bodyGap, resolvePenetration, sweepBody, worldCircles } from './collision';
import { approachAngle, angleOf, circleInUnion, dist, norm, pointInRect } from './geometry';
import { getLevel } from './level';
import { type WorkerPose, workerCanSee, workerPoseAt } from './worker';

export type Portion = 'heel' | 'piece';
export type ThroatId = keyof typeof THROATS;
export type PocketId = keyof typeof POCKETS;

export type RatState = { pos: Vec2; heading: number; moving: boolean; distance: number; speed: number };
export type FoodState = { portion: Portion; pos: Vec2; yaw: number; held: boolean };
export type RemainderState = { pos: Vec2; yaw: number } | null;

export type Snapshot = {
  rat: { pos: Vec2; heading: number };
  food: FoodState;
  remainder: RemainderState;
};

export type SimInput = {
  /** World-space floor direction (already camera-relative), magnitude <= 1. */
  move: Vec2;
  /** Edge-triggered [E] press this step. */
  interact: boolean;
  /** [R] currently held. */
  tear: boolean;
};

export const NO_INPUT: SimInput = { move: { x: 0, z: 0 }, interact: false, tear: false };

export type CheckpointReason = 'start' | 'entry' | 'pickup' | 'drop' | 'tear';
export type TearCancelReason = 'release' | 'move' | 'drop' | 'pause' | 'unsnag';

export type SimEvent =
  | { type: 'pickup'; portion: Portion }
  | { type: 'drop'; portion: Portion }
  | { type: 'snag'; throat: ThroatId; pos: Vec2 }
  | { type: 'crumbs'; pos: Vec2; strength: number }
  | { type: 'tearStart' }
  | { type: 'tearCancel'; reason: TearCancelReason }
  | { type: 'tearComplete'; remainder: Vec2 }
  | { type: 'checkpoint'; reason: CheckpointReason }
  | { type: 'detected' }
  | { type: 'delivered'; portion: Portion };

export type PromptId = 'pickup' | 'drop' | 'tear';

export type SimState = {
  frame: number;
  time: number;
  mode: 'playing' | 'delivered';
  paused: boolean;
  rat: RatState;
  /** The single mission food entity (heel, or the piece after tearing). */
  food: FoodState;
  /** Torn-off remainder: non-interactive scenery. */
  remainder: RemainderState;
  patrolTime: number;
  worker: WorkerPose;
  suspicion: number;
  ratVisible: boolean;
  detections: number;
  tear: { progress: number; blocked: boolean; crumbTimer: number };
  snagThroat: ThroatId | null;
  snagCrumbTimer: number;
  linkDistance: number;
  taut: boolean;
  snapshot: Snapshot;
  commits: number;
  lastCommit: { reason: CheckpointReason; frame: number };
  prevSafe: boolean;
  deliveries: number;
  deliveredPortion: Portion | null;
  events: SimEvent[];
};

export const HEEL_SHAPE: readonly LocalCircle[] = [
  { along: 0, across: -CLEARANCE.heelCircleOffset, radius: CLEARANCE.heelRadius },
  { along: 0, across: CLEARANCE.heelCircleOffset, radius: CLEARANCE.heelRadius },
];
export const PIECE_SHAPE: readonly LocalCircle[] = [{ along: 0, across: 0, radius: CLEARANCE.pieceRadius }];
export const RAT_SHAPE: readonly LocalCircle[] = [{ along: 0, across: 0, radius: CLEARANCE.ratRadius }];

export const foodShape = (p: Portion) => (p === 'heel' ? HEEL_SHAPE : PIECE_SHAPE);
export const linkLength = (p: Portion) => (p === 'heel' ? heelLinkLength : pieceLinkLength);

const cloneV = (p: Vec2): Vec2 => ({ x: p.x, z: p.z });
const cloneFood = (f: FoodState): FoodState => ({ portion: f.portion, pos: cloneV(f.pos), yaw: f.yaw, held: f.held });
const cloneRem = (r: RemainderState): RemainderState => (r ? { pos: cloneV(r.pos), yaw: r.yaw } : null);

export function initialState(): SimState {
  const rat: RatState = { pos: { x: START.rat.x, z: START.rat.z }, heading: START.rat.heading, moving: false, distance: 0, speed: 0 };
  const food: FoodState = { portion: 'heel', pos: { x: breadSource.x, z: breadSource.z }, yaw: breadSource.yaw, held: false };
  const s: SimState = {
    frame: 0,
    time: 0,
    mode: 'playing',
    paused: false,
    rat,
    food,
    remainder: null,
    patrolTime: 0,
    worker: workerPoseAt(0),
    suspicion: 0,
    ratVisible: false,
    detections: 0,
    tear: { progress: 0, blocked: false, crumbTimer: 0 },
    snagThroat: null,
    snagCrumbTimer: 0,
    linkDistance: dist(rat.pos, food.pos),
    taut: false,
    snapshot: { rat: { pos: cloneV(rat.pos), heading: rat.heading }, food: cloneFood(food), remainder: null },
    commits: 0,
    lastCommit: { reason: 'start', frame: 0 },
    prevSafe: false,
    deliveries: 0,
    deliveredPortion: null,
    events: [],
  };
  s.prevSafe = isSafe(s);
  return s;
}

/** Which covered volume (if any) fully contains the rat. */
export function ratPocket(s: SimState): PocketId | null {
  for (const id of Object.keys(POCKETS) as PocketId[]) {
    if (circleInUnion(s.rat.pos, CLEARANCE.ratRadius, POCKETS[id].rects)) return id;
  }
  return null;
}

/** Which covered volume (if any) fully contains the mission food. */
export function foodPocket(s: SimState): PocketId | null {
  const circles = worldCircles({ pos: s.food.pos, yaw: s.food.yaw }, foodShape(s.food.portion));
  for (const id of Object.keys(POCKETS) as PocketId[]) {
    if (circles.every((c) => circleInUnion(c.c, c.radius, POCKETS[id].rects))) return id;
  }
  return null;
}

export const isSafe = (s: SimState) => ratPocket(s) !== null && foodPocket(s) !== null;

export function canPickUp(s: SimState): boolean {
  if (s.mode !== 'playing' || s.food.held) return false;
  const reach = CLEARANCE.ratRadius + DRAG.pickupReach;
  return worldCircles({ pos: s.food.pos, yaw: s.food.yaw }, foodShape(s.food.portion)).some(
    (c) => dist(c.c, s.rat.pos) <= reach + c.radius,
  );
}

export const canTear = (s: SimState) =>
  s.mode === 'playing' && s.food.held && s.food.portion === 'heel' && s.snagThroat !== null && !s.rat.moving;

/** Contextual prompts, valid only when the action is. */
export function prompts(s: SimState): PromptId[] {
  if (s.mode !== 'playing' || s.paused) return [];
  if (s.food.held) return canTear(s) ? ['drop', 'tear'] : ['drop'];
  return canPickUp(s) ? ['pickup'] : [];
}

function commit(s: SimState, reason: CheckpointReason) {
  s.snapshot = { rat: { pos: cloneV(s.rat.pos), heading: s.rat.heading }, food: cloneFood(s.food), remainder: cloneRem(s.remainder) };
  s.commits++;
  s.lastCommit = { reason, frame: s.frame };
  s.events.push({ type: 'checkpoint', reason });
}

function cancelTear(s: SimState, reason: TearCancelReason) {
  if (s.tear.progress > 0) {
    s.tear.progress = 0;
    s.tear.crumbTimer = 0;
    s.events.push({ type: 'tearCancel', reason });
  }
}

function restoreSnapshot(s: SimState) {
  const snap = s.snapshot;
  s.rat.pos = cloneV(snap.rat.pos);
  s.rat.heading = snap.rat.heading;
  s.rat.moving = false;
  s.rat.speed = 0;
  // The mission food is the same single entity; only its fields are restored.
  s.food.portion = snap.food.portion;
  s.food.pos = cloneV(snap.food.pos);
  s.food.yaw = snap.food.yaw;
  s.food.held = snap.food.held;
  s.remainder = cloneRem(snap.remainder);
  s.suspicion = 0;
  s.ratVisible = false;
  s.patrolTime = 0;
  s.worker = workerPoseAt(0);
  s.tear = { progress: 0, blocked: false, crumbTimer: 0 };
  s.snagThroat = null;
  s.linkDistance = dist(s.rat.pos, s.food.pos);
  s.taut = false;
  s.prevSafe = isSafe(s);
}

function detectSnag(s: SimState): ThroatId | null {
  if (!s.food.held || s.food.portion !== 'heel' || !s.taut) return null;
  const level = getLevel();
  const gap = bodyGap({ pos: s.food.pos, yaw: s.food.yaw }, HEEL_SHAPE, level.cupboard);
  if (gap > TEAR.contactTolerance) return null;
  for (const id of Object.keys(THROATS) as ThroatId[]) {
    const t = THROATS[id];
    if (dist(s.food.pos, t) > TEAR.snagZoneRadius) continue;
    const ratDepth = t.inward * (s.rat.pos.x - t.x); // >0 once the rat is inside the face
    if (ratDepth < -0.3) continue;
    if (Math.abs(s.rat.pos.z - t.z) > 1.0) continue;
    return id;
  }
  return null;
}

export class Simulation {
  state: SimState;

  constructor() {
    this.state = initialState();
  }

  /** Replay: a fresh run with an intact heel. */
  reset() {
    this.state = initialState();
  }

  setPaused(paused: boolean) {
    const s = this.state;
    if (paused && !s.paused) {
      s.events = [];
      cancelTear(s, 'pause');
      s.tear.blocked = false;
      s.rat.moving = false;
      s.rat.speed = 0;
    }
    s.paused = paused;
  }

  step(input: SimInput): SimEvent[] {
    const s = this.state;
    s.events = [];
    if (s.paused || s.mode !== 'playing') return s.events;
    const level = getLevel();
    const dt = SIM.dt;
    s.frame++;
    s.time += dt;

    // 1. Worker patrol (deterministic function of patrol time).
    s.patrolTime += dt;
    s.worker = workerPoseAt(s.patrolTime);

    // 2. Interact: drop or pick up.
    let pending: CheckpointReason | null = null;
    if (input.interact) {
      if (s.food.held) {
        s.food.held = false;
        cancelTear(s, 'drop');
        s.events.push({ type: 'drop', portion: s.food.portion });
        pending = 'drop';
      } else if (canPickUp(s)) {
        s.food.held = true;
        s.events.push({ type: 'pickup', portion: s.food.portion });
        pending = 'pickup';
      }
    }

    // 3. Movement (swept rat collider, then drag link with separation cap).
    let mx = input.move.x;
    let mz = input.move.z;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) {
      mx /= ml;
      mz /= ml;
    }
    const moving = ml > SIM.stationaryEpsilon;
    const carry = s.food.held ? CARRY_SPEED[s.food.portion] : CARRY_SPEED.empty;
    const speed = SIM.ratSpeed * carry;
    const before = s.rat.pos;
    if (moving) {
      const res = sweepBody({ pos: s.rat.pos, yaw: 0 }, RAT_SHAPE, { x: mx * speed * dt, z: mz * speed * dt }, level.statics);
      s.rat.pos = res.pos;
      s.rat.heading = approachAngle(s.rat.heading, Math.atan2(mz, mx), SIM.ratTurnRate * dt);
    }
    s.rat.moving = moving;

    if (s.food.held) {
      const shape = foodShape(s.food.portion);
      const link = linkLength(s.food.portion);
      const cap = link + DRAG.maxStretch;
      let d = dist(s.rat.pos, s.food.pos);
      // The food only moves when the rat pulls it (stationary snag stays perfectly still).
      if (d > link && (moving || d > cap)) {
        // Food trails the rat, its leading edge facing the rat.
        s.food.yaw = angleOf({ x: s.rat.pos.x - s.food.pos.x, z: s.rat.pos.z - s.food.pos.z });
        s.food.pos = resolvePenetration({ pos: s.food.pos, yaw: s.food.yaw }, shape, level.statics).pos;
        const u = norm({ x: s.food.pos.x - s.rat.pos.x, z: s.food.pos.z - s.rat.pos.z });
        const desired = { x: s.rat.pos.x + u.x * link, z: s.rat.pos.z + u.z * link };
        const res = sweepBody(
          { pos: s.food.pos, yaw: s.food.yaw },
          shape,
          { x: desired.x - s.food.pos.x, z: desired.z - s.food.pos.z },
          level.statics,
        );
        s.food.pos = res.pos;
      }
      d = dist(s.rat.pos, s.food.pos);
      if (d > cap) {
        // Separation cap: once the link is taut against a snag, the rat is held back.
        const u = norm({ x: s.rat.pos.x - s.food.pos.x, z: s.rat.pos.z - s.food.pos.z });
        const target = { x: s.food.pos.x + u.x * cap, z: s.food.pos.z + u.z * cap };
        s.rat.pos = sweepBody({ pos: s.rat.pos, yaw: 0 }, RAT_SHAPE, { x: target.x - s.rat.pos.x, z: target.z - s.rat.pos.z }, level.statics).pos;
        d = dist(s.rat.pos, s.food.pos);
      }
      s.linkDistance = d;
      s.taut = d >= link + DRAG.maxStretch * 0.5;
    } else {
      s.linkDistance = dist(s.rat.pos, s.food.pos);
      s.taut = false;
    }
    const travelled = dist(before, s.rat.pos);
    s.rat.distance += travelled;
    s.rat.speed = travelled / dt;

    // 4. Snag at the cupboard throat.
    const prevSnag = s.snagThroat;
    s.snagThroat = detectSnag(s);
    if (s.snagThroat) {
      const t = THROATS[s.snagThroat];
      const contact = { x: t.x, z: t.z };
      if (!prevSnag) {
        s.events.push({ type: 'snag', throat: s.snagThroat, pos: contact });
        s.events.push({ type: 'crumbs', pos: contact, strength: 0.6 });
        s.snagCrumbTimer = TEAR.snagCrumbCooldown;
      } else if (moving) {
        s.snagCrumbTimer -= dt;
        if (s.snagCrumbTimer <= 0) {
          s.events.push({ type: 'crumbs', pos: contact, strength: 0.35 });
          s.snagCrumbTimer = TEAR.snagCrumbCooldown;
        }
      }
    }

    // 5. Tear: stationary [R] hold with the intact heel snagged.
    if (input.tear && !s.tear.blocked && canTear(s)) {
      if (s.tear.progress === 0) s.events.push({ type: 'tearStart' });
      s.tear.progress += dt;
      s.tear.crumbTimer -= dt;
      if (s.tear.crumbTimer <= 0) {
        s.events.push({ type: 'crumbs', pos: cloneV(s.food.pos), strength: 0.4 });
        s.tear.crumbTimer = TEAR.crumbInterval;
      }
      if (s.tear.progress >= TEAR.holdDuration - 1e-6) {
        const remPos = cloneV(s.food.pos);
        s.remainder = { pos: remPos, yaw: s.food.yaw };
        const u = norm({ x: s.food.pos.x - s.rat.pos.x, z: s.food.pos.z - s.rat.pos.z });
        s.food.portion = 'piece';
        const p = { x: s.rat.pos.x + u.x * pieceLinkLength, z: s.rat.pos.z + u.z * pieceLinkLength };
        s.food.pos = resolvePenetration({ pos: p, yaw: s.food.yaw }, PIECE_SHAPE, level.statics).pos;
        s.tear = { progress: 0, blocked: true, crumbTimer: 0 };
        s.snagThroat = null;
        s.linkDistance = dist(s.rat.pos, s.food.pos);
        s.taut = false;
        s.events.push({ type: 'crumbs', pos: remPos, strength: 1 });
        s.events.push({ type: 'tearComplete', remainder: remPos });
        pending = 'tear';
      }
    } else if (s.tear.progress > 0) {
      const reason: TearCancelReason = !input.tear ? 'release' : moving ? 'move' : 'unsnag';
      cancelTear(s, reason);
      s.tear.blocked = input.tear; // a fresh press is needed to start again
    } else if (!input.tear) {
      s.tear.blocked = false;
    }

    // 6. Delivery ends the mission before any checkpoint can fire.
    if (pointInRect(s.food.pos, NEST_DELIVERY)) {
      s.mode = 'delivered';
      s.deliveries++;
      s.deliveredPortion = s.food.portion;
      s.food.held = false;
      s.tear.progress = 0;
      s.events.push({ type: 'delivered', portion: s.food.portion });
      return s.events;
    }

    // 7. Stealth: exact line of sight, grace, drain, detection restore.
    s.ratVisible = workerCanSee(s.worker, s.rat.pos, level.sightBlockers);
    if (s.ratVisible) s.suspicion = Math.min(1, s.suspicion + dt / SUSPICION.grace);
    else s.suspicion = Math.max(0, s.suspicion - SUSPICION.drainRate * dt);
    if (s.suspicion >= 1 - 1e-6) {
      s.detections++;
      s.events.push({ type: 'detected' });
      restoreSnapshot(s);
      return s.events;
    }

    // 8. Checkpoint: only when both rat and mission food are safe.
    const safe = isSafe(s);
    if (safe && (!s.prevSafe || pending)) commit(s, pending ?? 'entry');
    s.prevSafe = safe;
    return s.events;
  }
}
