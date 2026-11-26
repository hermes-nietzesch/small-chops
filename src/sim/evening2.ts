import {
  CARRY_SPEED,
  CLEARANCE,
  POCKETS,
  SIM,
  SPRINT,
  START,
  THROATS,
  type Rect,
  type Vec2,
  throatMaxZ,
  throatMinZ,
} from '../config';
import { resolvePenetration, sweepBody } from './collision';
import { approachAngle, angleOf, circleInUnion, dist, pointInRect } from './geometry';
import { type Level, buildVariantLevel } from './level';
import { type RatState, type SimInput, RAT_SHAPE } from './sim';

/**
 * Evening 2: "The Wrong Side of the Wall" — Pass 1 Rescue Prototype.
 *
 * Scope: blocked Nest-side cupboard shortcut (with rat-height viewing slit),
 * stranded companion on a raised under-cupboard shelf with sheer drops at both ends,
 * loose cloth strip bitten & dragged backward into a draped ramp, predetermined climb-down,
 * and completion once both rats reach the same safe pocket (Bread Pocket).
 */
export const EVENING2 = {
  /** Board pushed across yesterday's Nest-side cupboard opening (blocks movement; leaves eye-level viewing slit). */
  boardRect: {
    minX: -10.35,
    maxX: -9.85,
    minZ: throatMinZ - 0.05,
    maxZ: throatMaxZ + 0.05,
  } as Rect,
  /** Raised under-cupboard wooden shelf stranding the companion above the floorboards. */
  ledgeRect: {
    minX: -6.2,
    maxX: -2.0,
    minZ: 2.2,
    maxZ: 5.8,
  } as Rect,
  ledgeHeight: 0.62,
  /** Fixed top anchor of the loose cloth strip on the east lip of the ledge. */
  clothAnchor: { x: -2.05, y: 0.63, z: 4.0 },
  /** Initial bunched loose end of the cloth right at the foot of the east drop. */
  clothStartTip: { x: -1.05, z: 4.0 } as Vec2,
  /** Pull threshold: once the loose cloth end reaches this X, it drapes into a gentle climbable ramp. */
  clothDeployX: 0.85,
  clothMaxX: 1.55,
  clothMinX: -1.2,
  clothMinZ: 3.1,
  clothMaxZ: 4.9,
  clothReach: 1.35,
  /** Distance from the blocked Nest throat at which the player spots the companion through the slit. */
  discoveryRadius: 3.85,
  /** Companion climb duration down the draped cloth (seconds). */
  climbDuration: 1.65,
  /** Companion movement speed on ledge / floor. */
  companionSpeed: 3.8,
} as const;

export type CompanionPhase =
  | 'waiting'
  | 'approaching_west_drop'
  | 'at_west_drop'
  | 'moving_to_east_drop'
  | 'at_east_drop'
  | 'climbing_down'
  | 'following';

export type CompanionState = {
  pos: Vec2;
  y: number;
  heading: number;
  pitch: number;
  phase: CompanionPhase;
  climbProgress: number;
  distance: number;
  speed: number;
  moving: boolean;
};

export type ClothState = {
  tip: Vec2;
  held: boolean;
  deployed: boolean;
};

export type Evening2Event =
  | { type: 'discovered' }
  | { type: 'pickupCloth' }
  | { type: 'dropCloth' }
  | { type: 'clothDeployed' }
  | { type: 'companionLanded' }
  | { type: 'rescued' };

export type Evening2PromptId = 'biteCloth' | 'releaseCloth';

export type Evening2State = {
  frame: number;
  time: number;
  mode: 'playing' | 'rescued';
  paused: boolean;
  objectiveRevealed: boolean;
  rat: RatState;
  cloth: ClothState;
  companion: CompanionState;
  taut: boolean;
  events: Evening2Event[];
};

let cachedE2Level: Level | null = null;
export function getEvening2Level(): Level {
  if (!cachedE2Level) {
    cachedE2Level = buildVariantLevel([EVENING2.boardRect, EVENING2.ledgeRect]);
  }
  return cachedE2Level;
}

export function initialEvening2State(): Evening2State {
  return {
    frame: 0,
    time: 0,
    mode: 'playing',
    paused: false,
    objectiveRevealed: false,
    rat: {
      pos: { x: START.rat.x, z: START.rat.z },
      heading: START.rat.heading,
      moving: false,
      sprinting: false,
      stamina: SPRINT.maxStamina,
      staminaDelay: 0,
      exhausted: false,
      distance: 0,
      speed: 0,
    },
    cloth: {
      tip: { x: EVENING2.clothStartTip.x, z: EVENING2.clothStartTip.z },
      held: false,
      deployed: false,
    },
    companion: {
      pos: { x: -3.2, z: 4.0 },
      y: EVENING2.ledgeHeight,
      heading: Math.PI, // facing west toward the slit
      pitch: 0,
      phase: 'waiting',
      climbProgress: 0,
      distance: 0,
      speed: 0,
      moving: false,
    },
    taut: false,
    events: [],
  };
}

export function canBiteCloth(s: Evening2State): boolean {
  if (s.mode !== 'playing' || s.paused || s.cloth.held || s.cloth.deployed) return false;
  return dist(s.rat.pos, s.cloth.tip) <= CLEARANCE.ratRadius + EVENING2.clothReach;
}

export function evening2Prompts(s: Evening2State): Evening2PromptId[] {
  if (s.mode !== 'playing' || s.paused) return [];
  if (s.cloth.held) return ['releaseCloth'];
  if (canBiteCloth(s)) return ['biteCloth'];
  return [];
}

function inBreadPocket(pos: Vec2): boolean {
  return circleInUnion(pos, CLEARANCE.ratRadius * 0.6, POCKETS.bread.rects);
}

/** Evaluate height along the draped cloth spine for any X between anchor (-2.05) and tip.x. */
export function clothSurfaceYAt(x: number, tipX: number): number {
  const ax = EVENING2.clothAnchor.x;
  const ay = EVENING2.clothAnchor.y;
  if (x <= ax) return ay;
  const span = Math.max(0.25, tipX - ax);
  const t = Math.max(0, Math.min(1, (x - ax) / span));
  // Smooth S-curve easing off the lip down onto the floorboards
  const smooth = t * t * (3 - 2 * t);
  return ay * (1 - smooth) + 0.02 * smooth;
}

export class Evening2Simulation {
  state: Evening2State;

  constructor() {
    this.state = initialEvening2State();
  }

  reset() {
    this.state = initialEvening2State();
  }

  setPaused(paused: boolean) {
    const s = this.state;
    if (paused && !s.paused) {
      s.events = [];
      s.rat.moving = false;
      s.rat.sprinting = false;
      s.rat.speed = 0;
    }
    s.paused = paused;
  }

  step(input: SimInput): Evening2Event[] {
    const s = this.state;
    s.events = [];
    if (s.paused || s.mode !== 'playing') return s.events;

    const level = getEvening2Level();
    const dt = SIM.dt;
    s.frame++;
    s.time += dt;

    // 1. Interact [E]: bite or release the loose cloth strip (reusing Evening 1 bite interaction).
    if (input.interact) {
      if (s.cloth.held) {
        s.cloth.held = false;
        s.taut = false;
        s.events.push({ type: 'dropCloth' });
      } else if (canBiteCloth(s)) {
        s.cloth.held = true;
        // Turn rat straight toward the loose cloth edge and position snout at bite distance (~0.88)
        const toTip = { x: s.cloth.tip.x - s.rat.pos.x, z: s.cloth.tip.z - s.rat.pos.z };
        const dTip = Math.hypot(toTip.x, toTip.z);
        if (dTip > 1e-4) {
          s.rat.heading = angleOf(toTip);
          const desiredDist = 0.88;
          if (Math.abs(dTip - desiredDist) > 0.05) {
            const u = { x: toTip.x / dTip, z: toTip.z / dTip };
            const delta = dTip - desiredDist;
            s.rat.pos = sweepBody(
              { pos: s.rat.pos, yaw: 0 },
              RAT_SHAPE,
              { x: u.x * delta, z: u.z * delta },
              level.statics,
            ).pos;
          }
        }
        s.events.push({ type: 'pickupCloth' });
      }
    }

    // 2. Camera-relative rat movement + Sprint/Stamina.
    let mx = input.move.x;
    let mz = input.move.z;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) {
      mx /= ml;
      mz /= ml;
    }
    const moving = ml > SIM.stationaryEpsilon;
    const wantsSprint = Boolean(input.sprint) && moving;
    if (s.rat.exhausted && s.rat.stamina >= SPRINT.minToStart) s.rat.exhausted = false;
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
      s.rat.stamina = Math.min(SPRINT.maxStamina, s.rat.stamina + SPRINT.coverRegenRate * dt);
    }

    const holdingCloth = s.cloth.held && !s.cloth.deployed;
    const carry = holdingCloth ? CARRY_SPEED.heel : CARRY_SPEED.empty;
    const sprintMul = holdingCloth ? SPRINT.heelMultiplier : SPRINT.emptyMultiplier;
    const speed = SIM.ratSpeed * carry * (sprinting ? sprintMul : 1);
    const before = s.rat.pos;

    if (moving) {
      s.rat.pos = sweepBody(
        { pos: s.rat.pos, yaw: 0 },
        RAT_SHAPE,
        { x: mx * speed * dt, z: mz * speed * dt },
        level.statics,
      ).pos;
      if (!holdingCloth) {
        s.rat.heading = approachAngle(s.rat.heading, Math.atan2(mz, mx), SIM.ratTurnRate * (sprinting ? 1.25 : 1) * dt);
      }
    }
    s.rat.moving = moving;

    // 3. Cloth teeth-and-backward-pull constraint.
    if (holdingCloth) {
      const link = 0.88;
      const cap = 1.06;
      const d = dist(s.rat.pos, s.cloth.tip);
      if (d > link && moving) {
        // Pull cloth tip smoothly toward rat's teeth, clamped to the tunnel floor span
        const pullTargetX = Math.max(EVENING2.clothMinX, Math.min(EVENING2.clothMaxX, s.rat.pos.x - link));
        const pullTargetZ = Math.max(EVENING2.clothMinZ, Math.min(EVENING2.clothMaxZ, s.rat.pos.z));
        // Only lengthen outward or straighten laterally (never bunch back under the rat)
        const nextX = Math.max(s.cloth.tip.x, pullTargetX);
        const nextZ = s.cloth.tip.z + (pullTargetZ - s.cloth.tip.z) * Math.min(1, dt * 8);
        s.cloth.tip = { x: nextX, z: nextZ };
      }

      // Enforce taut cap so rat feels the cloth's anchored weight at max extension
      const dNow = dist(s.rat.pos, s.cloth.tip);
      if (dNow > cap) {
        const u = { x: (s.rat.pos.x - s.cloth.tip.x) / dNow, z: (s.rat.pos.z - s.cloth.tip.z) / dNow };
        const clamped = { x: s.cloth.tip.x + u.x * cap, z: s.cloth.tip.z + u.z * cap };
        s.rat.pos = sweepBody(
          { pos: s.rat.pos, yaw: 0 },
          RAT_SHAPE,
          { x: clamped.x - s.rat.pos.x, z: clamped.z - s.rat.pos.z },
          level.statics,
        ).pos;
      }

      // Face the cloth bite point so the rat braces & backs up pulling the strip taut
      const toTip = { x: s.cloth.tip.x - s.rat.pos.x, z: s.cloth.tip.z - s.rat.pos.z };
      if (Math.hypot(toTip.x, toTip.z) > 1e-4) {
        s.rat.heading = approachAngle(s.rat.heading, angleOf(toTip), SIM.ratTurnRate * 1.8 * dt);
      }
      s.taut = dist(s.rat.pos, s.cloth.tip) >= link + 0.05;

      // Once backed far enough east, the cloth drapes cleanly over the ledge into a climbable ramp!
      if (s.cloth.tip.x >= EVENING2.clothDeployX) {
        s.cloth.deployed = true;
        s.cloth.held = false;
        s.cloth.tip = { x: Math.max(1.25, s.cloth.tip.x), z: 4.0 };
        s.taut = false;
        s.events.push({ type: 'clothDeployed' });
      }
    } else {
      s.taut = false;
    }

    const travelled = dist(before, s.rat.pos);
    s.rat.distance += travelled;
    s.rat.speed = travelled / dt;

    // 4. Discovery & Companion state machine.
    this.stepCompanion(dt, level);

    // 5. Prototype Pass 1 completion: both rats reach the same safe pocket (Bread Pocket).
    if (s.companion.phase === 'following' && inBreadPocket(s.rat.pos) && inBreadPocket(s.companion.pos)) {
      s.mode = 'rescued';
      s.events.push({ type: 'rescued' });
    }

    return s.events;
  }

  private stepCompanion(dt: number, level: Level) {
    const s = this.state;
    const c = s.companion;
    const prev = { x: c.pos.x, z: c.pos.z };

    // Beat 1: Approaching the blocked Nest shortcut reveals the companion approaching the drop
    if (!s.objectiveRevealed) {
      const nearBlockedThroat =
        s.rat.pos.x < -9.4 && dist(s.rat.pos, { x: THROATS.nest.x, z: THROATS.nest.z }) <= EVENING2.discoveryRadius;
      const reachedEastSide = s.rat.pos.x > -2.5 && s.rat.pos.x < 9.8 && s.rat.pos.z < 6.4;
      if (nearBlockedThroat || reachedEastSide) {
        s.objectiveRevealed = true;
        c.phase = reachedEastSide ? 'moving_to_east_drop' : 'approaching_west_drop';
        s.events.push({ type: 'discovered' });
      }
    }

    // If the player detours around to the east tunnel side, the companion crosses the ledge to meet them
    if (
      (c.phase === 'waiting' || c.phase === 'approaching_west_drop' || c.phase === 'at_west_drop') &&
      s.rat.pos.x > 1.5 &&
      s.rat.pos.z < 7.2
    ) {
      c.phase = 'moving_to_east_drop';
    }

    // As soon as the cloth drapes over the east ledge, trigger the predetermined climb-down
    if (s.cloth.deployed && c.phase !== 'climbing_down' && c.phase !== 'following') {
      c.phase = 'climbing_down';
      c.climbProgress = 0;
    }

    if (c.phase === 'waiting') {
      c.y = EVENING2.ledgeHeight;
      c.pitch = 0;
      c.moving = false;
    } else if (c.phase === 'approaching_west_drop') {
      const target = { x: -5.75, z: 4.0 };
      const reached = this.moveCompanionPoint(c, target, EVENING2.companionSpeed, dt);
      c.y = EVENING2.ledgeHeight;
      c.pitch = 0;
      if (reached) c.phase = 'at_west_drop';
    } else if (c.phase === 'at_west_drop') {
      c.y = EVENING2.ledgeHeight;
      c.heading = approachAngle(c.heading, Math.PI, 8 * dt);
      c.pitch = -0.18; // peering anxiously down over the sheer drop toward the player
      c.moving = false;
    } else if (c.phase === 'moving_to_east_drop') {
      const target = { x: -2.55, z: 4.0 };
      const reached = this.moveCompanionPoint(c, target, EVENING2.companionSpeed, dt);
      c.y = EVENING2.ledgeHeight;
      c.pitch = 0;
      if (reached) c.phase = 'at_east_drop';
    } else if (c.phase === 'at_east_drop') {
      c.y = EVENING2.ledgeHeight;
      c.heading = approachAngle(c.heading, 0, 8 * dt);
      c.pitch = -0.2; // peering down at the bunched cloth and player
      c.moving = false;
    } else if (c.phase === 'climbing_down') {
      c.climbProgress = Math.min(1, c.climbProgress + dt / EVENING2.climbDuration);
      const u = c.climbProgress;
      const startX = -2.55;
      const endX = s.cloth.tip.x + 0.35;
      const nx = startX + (endX - startX) * u;
      const ny = clothSurfaceYAt(nx, s.cloth.tip.x);
      const nextY = clothSurfaceYAt(nx + 0.15, s.cloth.tip.x);
      const slope = Math.atan2(nextY - ny, 0.15);
      c.pos = { x: nx, z: 4.0 };
      c.y = Math.max(0, ny);
      c.heading = 0; // facing east down the cloth ramp
      c.pitch = slope; // tilts smoothly nose-down along the cloth slope
      c.moving = true;
      if (c.climbProgress >= 1 - 1e-6) {
        c.y = 0;
        c.pitch = 0;
        c.phase = 'following';
        s.events.push({ type: 'companionLanded' });
      }
    } else if (c.phase === 'following') {
      c.y = 0;
      c.pitch = 0;
      // Guide companion cleanly out through the Bread-side throat into Bread Pocket alongside the player
      const target: Vec2 =
        c.pos.x < 10.6
          ? { x: 11.4, z: 4.0 }
          : pointInRect(s.rat.pos, POCKETS.bread.rects[0])
            ? { x: Math.max(11.2, Math.min(14.8, s.rat.pos.x - 1.25)), z: Math.max(1.5, Math.min(8.5, s.rat.pos.z)) }
            : { x: 11.8, z: 4.0 };

      const dToTarget = dist(c.pos, target);
      if (dToTarget > 0.35) {
        const dir = { x: (target.x - c.pos.x) / dToTarget, z: (target.z - c.pos.z) / dToTarget };
        const stepLen = Math.min(dToTarget, EVENING2.companionSpeed * dt);
        const moved = sweepBody(
          { pos: c.pos, yaw: 0 },
          RAT_SHAPE,
          { x: dir.x * stepLen, z: dir.z * stepLen },
          level.statics,
        ).pos;
        c.pos = resolvePenetration({ pos: moved, yaw: 0 }, RAT_SHAPE, level.statics).pos;
        c.heading = approachAngle(c.heading, angleOf(dir), SIM.ratTurnRate * dt);
        c.moving = true;
      } else {
        // Turn gently to face the player once side-by-side in the safe pocket
        const toPlayer = { x: s.rat.pos.x - c.pos.x, z: s.rat.pos.z - c.pos.z };
        if (Math.hypot(toPlayer.x, toPlayer.z) > 1e-3) {
          c.heading = approachAngle(c.heading, angleOf(toPlayer), 6 * dt);
        }
        c.moving = false;
      }
    }

    const travelled = dist(prev, c.pos);
    c.distance += travelled;
    c.speed = travelled / dt;
  }

  private moveCompanionPoint(c: CompanionState, target: Vec2, speed: number, dt: number): boolean {
    const d = dist(c.pos, target);
    if (d <= 0.08) {
      c.pos = { x: target.x, z: target.z };
      c.moving = false;
      return true;
    }
    const stepLen = Math.min(d, speed * dt);
    const dir = { x: (target.x - c.pos.x) / d, z: (target.z - c.pos.z) / d };
    c.pos = { x: c.pos.x + dir.x * stepLen, z: c.pos.z + dir.z * stepLen };
    c.heading = approachAngle(c.heading, angleOf(dir), SIM.ratTurnRate * dt);
    c.moving = true;
    return false;
  }
}
