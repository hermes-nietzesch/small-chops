import {
  CARRY_SPEED,
  CHASE,
  CLEARANCE,
  CUPBOARD,
  DRAG,
  NEST_DELIVERY,
  POCKETS,
  SIM,
  SPRINT,
  START,
  SUSPICION,
  TEAR,
  THROATS,
  VISION,
  WORKTOP_SPOT,
  type Vec2,
  breadSource,
  heelLinkLength,
  pieceLinkLength,
} from '../config';
import { type LocalCircle, bodyGap, resolvePenetration, sweepBody, worldCircles } from './collision';
import { approachAngle, angleOf, circleInUnion, circleRectGap, dist, norm, pointInRect, segmentBlocked } from './geometry';
import { getLevel } from './level';
import {
  type AttackKind,
  type VisionParams,
  type WorkerPose,
  clampToWorkerWalkable,
  moveWorkerToward,
  pointInAttackZone,
  pointInBroomSweepSlice,
  workerCanSee,
  workerPoseAt,
} from './worker';

export type Portion = 'heel' | 'piece';
export type ThroatId = keyof typeof THROATS;
export type PocketId = keyof typeof POCKETS;

export type RatState = {
  pos: Vec2;
  heading: number;
  moving: boolean;
  sprinting: boolean;
  stamina: number;
  staminaDelay: number;
  exhausted: boolean;
  distance: number;
  speed: number;
};

export type FoodState = { portion: Portion; pos: Vec2; yaw: number; held: boolean };
export type RemainderState = { pos: Vec2; yaw: number } | null;

export type WorkerAlertMode = 'patrol' | 'startle' | 'chase' | 'windup' | 'strike' | 'recover' | 'search' | 'return';

export type WorkerAlertState = {
  mode: WorkerAlertMode;
  attackKind: AttackKind;
  nextAttackKind: AttackKind;
  closeRangeTimer: number;
  attackPos: Vec2;
  attackYaw: number;
  attackHit: boolean;
  /** 0..1 progress across the active broom sweep during `strike` (kept in lockstep with WorkerRig). */
  sweepProgress: number;
  timer: number;
  duration: number;
  lastKnownPos: Vec2;
  searchBaseYaw: number;
  caughtTimer: number;
  caughtKind: AttackKind | null;
  alerts: number;
  escapes: number;
  chaseWalkDistance: number;
  attackCounter: number;
};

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
  /** [Shift] currently held for rat sprint/scuttle. */
  sprint?: boolean;
};

export const NO_INPUT: SimInput = { move: { x: 0, z: 0 }, interact: false, tear: false, sprint: false };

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
  | { type: 'spotted'; pos: Vec2 }
  | { type: 'attackWindup'; kind: AttackKind; pos: Vec2; yaw: number }
  | { type: 'attackStrike'; kind: AttackKind; pos: Vec2; yaw: number; hit: boolean }
  | { type: 'caught'; kind: AttackKind; pos: Vec2 }
  | { type: 'escaped' }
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
  alert: WorkerAlertState;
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

/** Distance ahead of the rat center where a mouth-held torn piece rides in the sim. */
export const PIECE_MOUTH_OFFSET = 0.72;

/**
 * World-space point on the bread heel's outer crust/edge nearest to `ratPos`.
 * Shared by simulation heading/pickup and 3D RatRig bite-contact alignment.
 */
export function heelBitePoint(ratPos: Vec2, foodPos: Vec2, foodYaw: number): Vec2 {
  const dx = ratPos.x - foodPos.x;
  const dz = ratPos.z - foodPos.z;
  const cs = Math.cos(foodYaw);
  const sn = Math.sin(foodYaw);
  const lx = dx * cs + dz * sn;
  const lz = -dx * sn + dz * cs;

  let bx: number;
  let bz: number;
  if (lx >= 0.44 && Math.abs(lz) <= 0.88) {
    bx = 0.51;
    bz = Math.max(-0.76, Math.min(0.76, lz));
  } else {
    const rx = 0.58;
    const rz = 0.94;
    const ex = lx / rx;
    const ez = lz / rz;
    const len = Math.hypot(ex, ez);
    if (len > 1e-5) {
      bx = Math.min(0.51, (ex / len) * rx);
      bz = (ez / len) * rz;
    } else {
      bx = 0.51;
      bz = 0;
    }
  }
  return {
    x: foodPos.x + bx * cs - bz * sn,
    z: foodPos.z + bx * sn + bz * cs,
  };
}

function mouthPiecePos(ratPos: Vec2, heading: number, statics: ReturnType<typeof getLevel>['statics']): Vec2 {
  const target = {
    x: ratPos.x + Math.cos(heading) * PIECE_MOUTH_OFFSET,
    z: ratPos.z + Math.sin(heading) * PIECE_MOUTH_OFFSET,
  };
  return resolvePenetration({ pos: target, yaw: heading }, PIECE_SHAPE, statics).pos;
}

const cloneV = (p: Vec2): Vec2 => ({ x: p.x, z: p.z });
const cloneFood = (f: FoodState): FoodState => ({ portion: f.portion, pos: cloneV(f.pos), yaw: f.yaw, held: f.held });
const cloneRem = (r: RemainderState): RemainderState => (r ? { pos: cloneV(r.pos), yaw: r.yaw } : null);

function initialAlert(): WorkerAlertState {
  return {
    mode: 'patrol',
    attackKind: 'stomp',
    nextAttackKind: 'stomp',
    closeRangeTimer: 0,
    attackPos: cloneV(WORKTOP_SPOT),
    attackYaw: 0,
    attackHit: false,
    sweepProgress: 0,
    timer: 0,
    duration: 0,
    lastKnownPos: cloneV(WORKTOP_SPOT),
    searchBaseYaw: 0,
    caughtTimer: 0,
    caughtKind: null,
    alerts: 0,
    escapes: 0,
    chaseWalkDistance: 0,
    attackCounter: 0,
  };
}

export function initialState(): SimState {
  const rat: RatState = {
    pos: { x: START.rat.x, z: START.rat.z },
    heading: START.rat.heading,
    moving: false,
    sprinting: false,
    stamina: SPRINT.maxStamina,
    staminaDelay: 0,
    exhausted: false,
    distance: 0,
    speed: 0,
  };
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
    alert: initialAlert(),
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

/** True when the rat is sheltered inside either safe pocket, the nest alcove, or beneath the cupboard. */
export function ratInCover(s: SimState): boolean {
  if (ratPocket(s) !== null) return true;
  for (const id of Object.keys(POCKETS) as PocketId[]) {
    if (POCKETS[id].rects.some((r) => pointInRect(s.rat.pos, r))) return true;
  }
  if (pointInRect(s.rat.pos, CUPBOARD.footprint)) return true;
  if (pointInRect(s.rat.pos, NEST_DELIVERY)) return true;
  return false;
}

/** True when the rat is in cover or skirting right next to a covered pocket threshold. */
export function ratNearCover(s: SimState): boolean {
  if (ratInCover(s)) return true;
  for (const id of Object.keys(POCKETS) as PocketId[]) {
    if (POCKETS[id].rects.some((r) => circleRectGap(s.rat.pos, 0, r) <= CHASE.nearCoverDistance)) return true;
  }
  return circleRectGap(s.rat.pos, 0, NEST_DELIVERY) <= CHASE.nearCoverDistance;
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

export function workerVisionFor(s: SimState): VisionParams {
  if (s.alert.mode === 'patrol') return VISION;
  return { range: CHASE.visionRange, halfAngle: CHASE.visionHalfAngle };
}

export function canPickUp(s: SimState): boolean {
  if (s.mode !== 'playing' || s.food.held || s.alert.caughtTimer > 0) return false;
  const reach = CLEARANCE.ratRadius + DRAG.pickupReach;
  return worldCircles({ pos: s.food.pos, yaw: s.food.yaw }, foodShape(s.food.portion)).some(
    (c) => dist(c.c, s.rat.pos) <= reach + c.radius,
  );
}

export const canTear = (s: SimState) =>
  s.mode === 'playing' && s.alert.caughtTimer <= 0 && s.food.held && s.food.portion === 'heel' && s.snagThroat !== null && !s.rat.moving;

/** Contextual prompts, valid only when the action is. */
export function prompts(s: SimState): PromptId[] {
  if (s.mode !== 'playing' || s.paused || s.alert.caughtTimer > 0) return [];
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
  const prevAlerts = s.alert.alerts;
  const prevEscapes = s.alert.escapes;
  s.rat.pos = cloneV(snap.rat.pos);
  s.rat.heading = snap.rat.heading;
  s.rat.moving = false;
  s.rat.sprinting = false;
  s.rat.stamina = SPRINT.maxStamina;
  s.rat.staminaDelay = 0;
  s.rat.exhausted = false;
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
  s.alert = initialAlert();
  s.alert.alerts = prevAlerts;
  s.alert.escapes = prevEscapes;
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

function sprintMultiplier(s: SimState): number {
  if (!s.food.held) return SPRINT.emptyMultiplier;
  return s.food.portion === 'piece' ? SPRINT.pieceMultiplier : SPRINT.heelMultiplier;
}

function beginChase(s: SimState, isFreshSpot: boolean) {
  const a = s.alert;
  a.lastKnownPos = cloneV(s.rat.pos);
  a.caughtTimer = 0;
  a.caughtKind = null;
  a.closeRangeTimer = 0;
  if (isFreshSpot) {
    a.alerts++;
    a.nextAttackKind = 'stomp';
    a.mode = 'startle';
    a.timer = CHASE.startleDuration;
    a.duration = CHASE.startleDuration;
    s.events.push({ type: 'spotted', pos: cloneV(s.worker.pos) });
  } else {
    a.mode = 'chase';
    a.timer = 0;
    a.duration = 0;
  }
}

function startAttack(s: SimState, dToRat: number, kind: AttackKind) {
  const level = getLevel();
  const a = s.alert;
  const toRatYaw = angleOf({ x: s.rat.pos.x - s.worker.pos.x, z: s.rat.pos.z - s.worker.pos.z });
  a.attackCounter++;
  a.closeRangeTimer = 0;
  a.attackKind = kind;
  a.nextAttackKind = kind === 'stomp' ? 'broom' : 'stomp';
  a.attackYaw = toRatYaw;
  a.attackHit = false;
  a.sweepProgress = 0;
  if (kind === 'stomp') {
    // Lead onto the rat's floor spot (clamped within lunge reach and outside solid furniture).
    const lunge = Math.min(dToRat, CHASE.stompMaxLunge);
    const rawPos = {
      x: s.worker.pos.x + Math.cos(toRatYaw) * lunge,
      z: s.worker.pos.z + Math.sin(toRatYaw) * lunge,
    };
    const clamped = clampToWorkerWalkable(rawPos, level.workerBlockers);
    a.attackPos = segmentBlocked(s.worker.pos, clamped, level.sightBlockers) ? cloneV(s.worker.pos) : clamped;
    a.timer = CHASE.stompWindup;
    a.duration = CHASE.stompWindup;
  } else {
    // Broom sweeps an arc centered at the worker's stance facing the rat.
    a.attackPos = cloneV(s.worker.pos);
    a.timer = CHASE.broomWindup;
    a.duration = CHASE.broomWindup;
  }
  a.mode = 'windup';
  s.worker = { ...s.worker, yaw: toRatYaw };
  s.events.push({ type: 'attackWindup', kind, pos: cloneV(a.attackPos), yaw: a.attackYaw });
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
      s.rat.sprinting = false;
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

    // 0. If the rat was just caught by a stomp/broom strike, play out the brief impact beat then restore snapshot.
    if (s.alert.caughtTimer > 0) {
      s.rat.moving = false;
      s.rat.sprinting = false;
      s.rat.speed = 0;
      s.alert.caughtTimer -= dt;
      if (s.alert.caughtTimer <= 0) {
        s.events.push({ type: 'detected' });
        restoreSnapshot(s);
      }
      return s.events;
    }

    // 1. Interact: drop or pick up.
    let pending: CheckpointReason | null = null;
    if (input.interact) {
      if (s.food.held) {
        s.food.held = false;
        cancelTear(s, 'drop');
        s.events.push({ type: 'drop', portion: s.food.portion });
        pending = 'drop';
      } else if (canPickUp(s)) {
        s.food.held = true;
        if (s.food.portion === 'heel') {
          // If the rat is standing inside/on top of the loaf, step back cleanly to its nearest edge first
          const fromFood = { x: s.rat.pos.x - s.food.pos.x, z: s.rat.pos.z - s.food.pos.z };
          const dCenter = Math.hypot(fromFood.x, fromFood.z);
          const minCenterDist = heelLinkLength * 0.94;
          if (dCenter < minCenterDist) {
            const outDir =
              dCenter > 1e-4
                ? { x: fromFood.x / dCenter, z: fromFood.z / dCenter }
                : { x: -Math.cos(s.rat.heading), z: -Math.sin(s.rat.heading) };
            const pushOut = minCenterDist - dCenter;
            s.rat.pos = sweepBody(
              { pos: s.rat.pos, yaw: 0 },
              RAT_SHAPE,
              { x: outDir.x * pushOut, z: outDir.z * pushOut },
              level.statics,
            ).pos;
          }
          const bite = heelBitePoint(s.rat.pos, s.food.pos, s.food.yaw);
          const toBite = { x: bite.x - s.rat.pos.x, z: bite.z - s.rat.pos.z };
          const dBite = Math.hypot(toBite.x, toBite.z);
          if (dBite > 1e-5) {
            s.rat.heading = angleOf(toBite);
            // Step snout cleanly up against the nearest crust edge when picking up from reach distance
            const targetBiteDist = 0.86;
            if (dBite > targetBiteDist + 0.04) {
              const stepAmt = dBite - targetBiteDist;
              const u = { x: toBite.x / dBite, z: toBite.z / dBite };
              s.rat.pos = sweepBody(
                { pos: s.rat.pos, yaw: 0 },
                RAT_SHAPE,
                { x: u.x * stepAmt, z: u.z * stepAmt },
                level.statics,
              ).pos;
            }
          }
          s.linkDistance = dist(s.rat.pos, s.food.pos);
        } else {
          const toPiece = { x: s.food.pos.x - s.rat.pos.x, z: s.food.pos.z - s.rat.pos.z };
          if (Math.hypot(toPiece.x, toPiece.z) > 1e-5) s.rat.heading = angleOf(toPiece);
          s.food.yaw = s.rat.heading;
          s.food.pos = mouthPiecePos(s.rat.pos, s.rat.heading, level.statics);
          s.linkDistance = dist(s.rat.pos, s.food.pos);
        }
        s.events.push({ type: 'pickup', portion: s.food.portion });
        pending = 'pickup';
      }
    }

    // 2. Rat movement + Sprint/Stamina (swept rat collider, then portion-specific handling).
    let mx = input.move.x;
    let mz = input.move.z;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) {
      mx /= ml;
      mz /= ml;
    }
    const moving = ml > SIM.stationaryEpsilon;
    const wantsSprint = Boolean(input.sprint) && moving;
    if (s.rat.exhausted && s.rat.stamina >= SPRINT.minToStart) {
      s.rat.exhausted = false;
    }
    const canSprint = !s.rat.exhausted && (s.rat.sprinting ? s.rat.stamina > 0.001 : s.rat.stamina >= SPRINT.minToStart);
    const sprinting = wantsSprint && canSprint;
    s.rat.sprinting = sprinting;

    if (sprinting) {
      s.rat.stamina = Math.max(0, s.rat.stamina - SPRINT.drainRate * dt);
      s.rat.staminaDelay = SPRINT.regenDelay;
      if (s.rat.stamina <= 0.001) {
        s.rat.stamina = 0;
        s.rat.exhausted = true;
        s.rat.sprinting = false;
      }
    } else if (s.rat.staminaDelay > 0) {
      s.rat.staminaDelay = Math.max(0, s.rat.staminaDelay - dt);
    } else if (s.rat.stamina < SPRINT.maxStamina) {
      const rate = ratInCover(s) ? SPRINT.coverRegenRate : SPRINT.regenRate;
      s.rat.stamina = Math.min(SPRINT.maxStamina, s.rat.stamina + rate * dt);
    }

    const carry = s.food.held ? CARRY_SPEED[s.food.portion] : CARRY_SPEED.empty;
    const speed = SIM.ratSpeed * carry * (s.rat.sprinting ? sprintMultiplier(s) : 1);
    const before = s.rat.pos;
    const holdingHeel = s.food.held && s.food.portion === 'heel';
    const holdingPiece = s.food.held && s.food.portion === 'piece';

    if (moving) {
      const res = sweepBody({ pos: s.rat.pos, yaw: 0 }, RAT_SHAPE, { x: mx * speed * dt, z: mz * speed * dt }, level.statics);
      s.rat.pos = res.pos;
      if (!holdingHeel) {
        s.rat.heading = approachAngle(s.rat.heading, Math.atan2(mz, mx), SIM.ratTurnRate * (s.rat.sprinting ? 1.25 : 1) * dt);
      }
    }
    s.rat.moving = moving;

    if (holdingHeel) {
      const shape = HEEL_SHAPE;
      const link = heelLinkLength;
      const cap = link + DRAG.maxStretch;
      let d = dist(s.rat.pos, s.food.pos);
      // The heel slides along the floor and pivots around corners when pulled (stationary snag stays still).
      if (d > link && (moving || d > cap)) {
        const pullYaw = angleOf({ x: s.rat.pos.x - s.food.pos.x, z: s.rat.pos.z - s.food.pos.z });
        s.food.yaw = approachAngle(s.food.yaw, pullYaw, 11 * dt);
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
        const u = norm({ x: s.rat.pos.x - s.food.pos.x, z: s.rat.pos.z - s.food.pos.z });
        const target = { x: s.food.pos.x + u.x * cap, z: s.food.pos.z + u.z * cap };
        s.rat.pos = sweepBody({ pos: s.rat.pos, yaw: 0 }, RAT_SHAPE, { x: target.x - s.rat.pos.x, z: target.z - s.rat.pos.z }, level.statics).pos;
        d = dist(s.rat.pos, s.food.pos);
      }
      // Keep the rat facing the bread's bite point so it braces and backs up tail-first
      const bite = heelBitePoint(s.rat.pos, s.food.pos, s.food.yaw);
      const toBite = { x: bite.x - s.rat.pos.x, z: bite.z - s.rat.pos.z };
      if (Math.hypot(toBite.x, toBite.z) > 1e-5) {
        s.rat.heading = approachAngle(s.rat.heading, angleOf(toBite), SIM.ratTurnRate * 1.8 * dt);
      }
      s.linkDistance = d;
      s.taut = d >= link + DRAG.maxStretch * 0.5;
    } else if (holdingPiece) {
      // Torn piece is lifted between the rat's teeth as it runs forward
      s.food.yaw = s.rat.heading;
      s.food.pos = mouthPiecePos(s.rat.pos, s.rat.heading, level.statics);
      s.linkDistance = dist(s.rat.pos, s.food.pos);
      s.taut = false;
    } else {
      s.linkDistance = dist(s.rat.pos, s.food.pos);
      s.taut = false;
    }
    const travelled = dist(before, s.rat.pos);
    s.rat.distance += travelled;
    s.rat.speed = travelled / dt;

    // 3. Snag at the cupboard throat.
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

    // 4. Tear: stationary [R] hold with the intact heel snagged.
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
        s.food.portion = 'piece';
        s.food.yaw = s.rat.heading;
        s.food.pos = mouthPiecePos(s.rat.pos, s.rat.heading, level.statics);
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
      s.tear.blocked = input.tear;
    } else if (!input.tear) {
      s.tear.blocked = false;
    }

    // 5. Delivery ends the mission before any checkpoint or chase strike can fire.
    if (pointInRect(s.food.pos, NEST_DELIVERY)) {
      s.mode = 'delivered';
      s.deliveries++;
      s.deliveredPortion = s.food.portion;
      s.food.held = false;
      s.tear.progress = 0;
      s.alert.mode = 'patrol';
      s.events.push({ type: 'delivered', portion: s.food.portion });
      return s.events;
    }

    // 6. Worker AI: Patrol -> Startle -> Chase -> Windup/Strike/Recover -> Search -> Return -> Patrol.
    this.stepWorker(dt);

    // 7. Checkpoint: only when both rat and mission food are safe (and not currently caught).
    const safe = isSafe(s);
    if (s.alert.caughtTimer <= 0 && safe && (!s.prevSafe || pending)) commit(s, pending ?? 'entry');
    s.prevSafe = safe;
    return s.events;
  }

  private stepWorker(dt: number) {
    const s = this.state;
    const level = getLevel();
    const a = s.alert;

    if (a.mode === 'patrol') {
      s.patrolTime += dt;
      s.worker = workerPoseAt(s.patrolTime);
      s.ratVisible = workerCanSee(s.worker, s.rat.pos, level.sightBlockers, VISION);
      if (s.ratVisible) s.suspicion = Math.min(1, s.suspicion + dt / SUSPICION.grace);
      else s.suspicion = Math.max(0, s.suspicion - SUSPICION.drainRate * dt);
      if (s.suspicion >= 1 - 1e-6) {
        s.suspicion = 1;
        beginChase(s, true);
      }
      return;
    }

    // Alert vision (wider cone while hunting/searching)
    const alertVision: VisionParams = { range: CHASE.visionRange, halfAngle: CHASE.visionHalfAngle };
    const clearSight = !ratInCover(s) && !segmentBlocked(s.worker.pos, s.rat.pos, level.sightBlockers);
    const inCone = workerCanSee(s.worker, s.rat.pos, level.sightBlockers, alertVision);
    const dToRat = dist(s.worker.pos, s.rat.pos);
    // Close-quarters awareness while actively hunting (you can't stand right against their boots unnoticed)
    const closeSense = !ratInCover(s) && clearSight && dToRat < 5.5;
    s.ratVisible = !ratInCover(s) && (inCone || (a.mode === 'chase' && closeSense));

    if (a.mode === 'startle') {
      const toRat = angleOf({ x: s.rat.pos.x - s.worker.pos.x, z: s.rat.pos.z - s.worker.pos.z });
      s.worker = { ...s.worker, yaw: approachAngle(s.worker.yaw, toRat, CHASE.turnRate * 1.5 * dt) };
      if (s.ratVisible) a.lastKnownPos = cloneV(s.rat.pos);
      a.timer -= dt;
      if (a.timer <= 0) {
        a.mode = 'chase';
        a.timer = 0;
        a.duration = 0;
      }
      return;
    }

    if (a.mode === 'chase') {
      s.suspicion = 1;
      if (s.ratVisible) {
        a.lastKnownPos = cloneV(s.rat.pos);
      }

      // Choose intended attack BEFORE triggering: on open floor, close in to stomp when stomp is up next.
      if (s.ratVisible && dToRat <= CHASE.strikeTriggerRange) {
        const intendedKind: AttackKind = ratNearCover(s) ? 'broom' : a.nextAttackKind;
        if (intendedKind === 'broom') {
          startAttack(s, dToRat, 'broom');
          return;
        }
        if (dToRat <= CHASE.stompPreferRange) {
          startAttack(s, dToRat, 'stomp');
          return;
        }
        a.closeRangeTimer += dt;
        if (a.closeRangeTimer >= CHASE.stompCloseTimeout) {
          startAttack(s, dToRat, 'broom');
          return;
        }
      } else {
        a.closeRangeTimer = 0;
      }

      const clampedTarget = clampToWorkerWalkable(a.lastKnownPos, level.workerBlockers);
      const stepRes = moveWorkerToward(s.worker.pos, clampedTarget, CHASE.chaseSpeed, dt, level.workerBlockers);
      a.chaseWalkDistance += stepRes.moved;
      const desiredYaw = s.ratVisible
        ? angleOf({ x: s.rat.pos.x - s.worker.pos.x, z: s.rat.pos.z - s.worker.pos.z })
        : (stepRes.moveYaw ?? s.worker.yaw);
      s.worker = {
        ...s.worker,
        pos: stepRes.pos,
        yaw: approachAngle(s.worker.yaw, desiredYaw, CHASE.turnRate * dt),
        walkDistance: a.chaseWalkDistance,
      };

      // If rat is out of sight and worker reached the last known position (or cover edge), begin searching!
      const distToTarget = dist(s.worker.pos, clampedTarget);
      if (!s.ratVisible && (distToTarget < 0.75 || stepRes.moved < 0.015)) {
        a.mode = 'search';
        a.timer = CHASE.searchDuration;
        a.duration = CHASE.searchDuration;
        // Face toward where the rat actually vanished (e.g. under the cupboard or into the pocket)
        a.searchBaseYaw =
          dist(s.worker.pos, a.lastKnownPos) > 0.2
            ? angleOf({ x: a.lastKnownPos.x - s.worker.pos.x, z: a.lastKnownPos.z - s.worker.pos.z })
            : s.worker.yaw;
      }
      return;
    }

    if (a.mode === 'windup') {
      s.suspicion = 1;
      a.timer -= dt;
      if (a.timer <= 0) {
        a.mode = 'strike';
        const strikeDur = a.attackKind === 'stomp' ? CHASE.stompStrike : CHASE.broomStrike;
        a.timer = strikeDur;
        a.duration = strikeDur;
        a.sweepProgress = 0;
        a.attackHit = false;
        if (a.attackKind === 'stomp') {
          // Stomp impacts instantaneously as the boot slams down (blocked by solid furniture/cupboard faces).
          const hit = !ratInCover(s) && pointInAttackZone('stomp', a.attackPos, a.attackYaw, s.rat.pos, level.sightBlockers);
          a.attackHit = hit;
          s.events.push({ type: 'attackStrike', kind: 'stomp', pos: cloneV(a.attackPos), yaw: a.attackYaw, hit });
          if (hit) {
            s.detections++;
            a.caughtTimer = CHASE.caughtFreezeDuration;
            a.caughtKind = 'stomp';
            s.events.push({ type: 'caught', kind: 'stomp', pos: cloneV(s.rat.pos) });
          }
        }
        // Broom sweep checks each part of the arc progressively during `strike` as the broom head moves across it.
      }
      return;
    }

    if (a.mode === 'strike') {
      s.suspicion = 1;
      if (a.attackKind === 'broom' && !a.attackHit) {
        const prevU = a.sweepProgress;
        a.timer -= dt;
        const nextU = Math.min(1, 1 - Math.max(0, a.timer) / Math.max(1e-6, a.duration));
        a.sweepProgress = nextU;
        const hit =
          !ratInCover(s) &&
          pointInBroomSweepSlice(a.attackPos, a.attackYaw, prevU, nextU, s.rat.pos, level.sightBlockers);
        if (hit) {
          a.attackHit = true;
          s.detections++;
          a.caughtTimer = CHASE.caughtFreezeDuration;
          a.caughtKind = 'broom';
          s.events.push({ type: 'attackStrike', kind: 'broom', pos: cloneV(a.attackPos), yaw: a.attackYaw, hit: true });
          s.events.push({ type: 'caught', kind: 'broom', pos: cloneV(s.rat.pos) });
          return;
        }
        if (a.timer <= 0) {
          s.events.push({ type: 'attackStrike', kind: 'broom', pos: cloneV(a.attackPos), yaw: a.attackYaw, hit: false });
          a.mode = 'recover';
          a.timer = CHASE.broomRecover;
          a.duration = CHASE.broomRecover;
        }
        return;
      }

      a.timer -= dt;
      if (a.timer <= 0) {
        a.mode = 'recover';
        const recDur = a.attackKind === 'stomp' ? CHASE.stompRecover : CHASE.broomRecover;
        a.timer = recDur;
        a.duration = recDur;
      }
      return;
    }

    if (a.mode === 'recover') {
      s.suspicion = 1;
      if (s.ratVisible) a.lastKnownPos = cloneV(s.rat.pos);
      a.timer -= dt;
      if (a.timer <= 0) {
        if (s.ratVisible) {
          a.mode = 'chase';
          a.timer = 0;
          a.duration = 0;
        } else {
          a.mode = 'search';
          a.timer = CHASE.searchDuration;
          a.duration = CHASE.searchDuration;
          a.searchBaseYaw = s.worker.yaw;
        }
      }
      return;
    }

    if (a.mode === 'search') {
      if (s.ratVisible) {
        // Re-spotted while searching -> resume chase immediately!
        s.suspicion = 1;
        beginChase(s, false);
        return;
      }
      a.timer -= dt;
      const frac = Math.max(0, a.timer / Math.max(0.01, a.duration));
      s.suspicion = Math.max(0.15, frac * 0.85);
      // Sweep lantern left and right looking for the rat
      const elapsed = a.duration - Math.max(0, a.timer);
      const sweepYaw = a.searchBaseYaw + Math.sin(elapsed * 2.3) * CHASE.searchSweepAngle;
      s.worker = { ...s.worker, yaw: approachAngle(s.worker.yaw, sweepYaw, CHASE.turnRate * 0.65 * dt) };

      if (a.timer <= 0) {
        a.escapes++;
        a.mode = 'return';
        a.timer = 0;
        a.duration = 0;
        s.suspicion = 0;
        s.events.push({ type: 'escaped' });
      }
      return;
    }

    if (a.mode === 'return') {
      // Can still spot the rat if they recklessly jump into the lantern while worker returns
      const returnSeen = !ratInCover(s) && workerCanSee(s.worker, s.rat.pos, level.sightBlockers, VISION);
      s.ratVisible = returnSeen;
      if (returnSeen) {
        s.suspicion = Math.min(1, s.suspicion + dt / (SUSPICION.grace * 0.75));
        if (s.suspicion >= 1 - 1e-6) {
          s.suspicion = 1;
          beginChase(s, true);
          return;
        }
      } else {
        s.suspicion = Math.max(0, s.suspicion - SUSPICION.drainRate * dt);
      }

      const stepRes = moveWorkerToward(s.worker.pos, WORKTOP_SPOT, CHASE.returnSpeed, dt, level.workerBlockers);
      a.chaseWalkDistance += stepRes.moved;
      const desiredYaw = stepRes.moveYaw ?? workerPoseAt(0).yaw;
      s.worker = {
        ...s.worker,
        pos: stepRes.pos,
        yaw: approachAngle(s.worker.yaw, desiredYaw, CHASE.turnRate * 0.7 * dt),
        walkDistance: a.chaseWalkDistance,
      };
      if (dist(s.worker.pos, WORKTOP_SPOT) < 0.6) {
        a.mode = 'patrol';
        s.patrolTime = 0;
        s.worker = workerPoseAt(0);
        s.suspicion = 0;
      }
    }
  }
}
