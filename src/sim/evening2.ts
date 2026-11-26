import {
  CARRY_SPEED,
  CLEARANCE,
  NEST_DELIVERY,
  POCKETS,
  ROOM,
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
import { approachAngle, angleOf, circleInUnion, dist, pointInRect, segmentBlocked } from './geometry';
import { type Level, buildVariantLevel } from './level';
import { type RatState, type SimInput, RAT_SHAPE } from './sim';
import { type WorkerPose, workerPoseAt } from './worker';
import {
  type SharedAlertState,
  type WorkerAIEvent,
  createInitialAlertState,
  pointInCoverVolume,
  pointNearCoverVolume,
  stepWorkerAI,
} from './workerAI';

/**
 * Evening 2: "The Wrong Side of the Wall"
 *
 * Beat 1 — Find the companion: blocked Nest shortcut with eye-level viewing slit reveals
 *   the stranded companion on a raised under-cupboard shelf.
 * Beat 2 — Make a crossing: detour to the east tunnel, bite the narrow loose end of a
 *   bunched cloth on the wooden lip, back away to unroll it into a broad ramp, and watch
 *   the companion place its front paws on it and climb down.
 * Beat 3 — Reunion & escorted crossing home: meet in Bread Pocket (reunion checkpoint),
 *   wait in cover while the kitchen worker patrols, lead the companion across the exposed
 *   floor (restarting together at Bread Pocket if either rat is caught), and reach home.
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
  /** Fixed top anchor of the bunched cloth roll on the east lip of the ledge. */
  clothAnchor: { x: -2.05, y: 0.63, z: 4.0 },
  /** Initial bunched narrow loose end hanging just off the east drop beside the bare ledge edge. */
  clothStartTip: { x: -1.25, z: 4.0 } as Vec2,
  /** Pull threshold: once the loose cloth end reaches this X, it unrolls into a broad climbable ramp. */
  clothDeployX: 0.85,
  clothMaxX: 1.55,
  clothMinX: -1.35,
  clothMinZ: 3.1,
  clothMaxZ: 4.9,
  clothReach: 1.45,
  /** Distance from the blocked Nest throat at which the player spots the companion through the slit. */
  discoveryRadius: 3.85,
  /** Pause while the companion places its front paws onto the freshly draped cloth before descending. */
  pawTouchDuration: 0.68,
  /** Companion climb duration down the draped cloth (seconds). */
  climbDuration: 1.55,
  /** Companion movement speed on ledge / tunnel. */
  companionSpeed: 3.85,
  /** Companion speed during exposed crossing so it keeps pace when the player sprints. */
  companionEscortSpeed: 6.4,
  /** Player home arrival rect (stepping into the nest doorway). */
  playerHomeRect: {
    minX: ROOM.nestOpening.minX,
    maxX: ROOM.nestOpening.maxX,
    minZ: ROOM.nestOpening.minZ,
    maxZ: 0.45,
  } as Rect,
  /** Nest-pocket home arrival zone (generous cover strip beside the nest opening). */
  companionHomeRect: {
    minX: NEST_DELIVERY.minX - 0.6,
    maxX: NEST_DELIVERY.maxX + 0.8,
    minZ: NEST_DELIVERY.minZ,
    maxZ: NEST_DELIVERY.maxZ + 1.4,
  } as Rect,
} as const;

export type CompanionPhase =
  | 'waiting'
  | 'approaching_west_drop'
  | 'at_west_drop'
  | 'moving_to_east_drop'
  | 'at_east_drop'
  | 'placing_paws'
  | 'climbing_down'
  | 'rejoining'
  | 'escorting';

export type CompanionState = {
  pos: Vec2;
  y: number;
  heading: number;
  pitch: number;
  phase: CompanionPhase;
  phaseTimer: number;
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

export type Evening2Snapshot = {
  rat: { pos: Vec2; heading: number };
  companion: { pos: Vec2; heading: number };
};

export type Evening2Event =
  | WorkerAIEvent
  | { type: 'discovered' }
  | { type: 'pickupCloth' }
  | { type: 'dropCloth' }
  | { type: 'clothDeployed' }
  | { type: 'pawTouch' }
  | { type: 'companionLanded' }
  | { type: 'reunionCheckpoint' }
  | { type: 'detected' }
  | { type: 'home' };

export type Evening2PromptId = 'biteCloth' | 'releaseCloth';

export type Evening2State = {
  frame: number;
  time: number;
  mode: 'playing' | 'home';
  paused: boolean;
  objectiveRevealed: boolean;
  rat: RatState;
  cloth: ClothState;
  companion: CompanionState;
  taut: boolean;
  patrolTime: number;
  worker: WorkerPose;
  alert: SharedAlertState;
  suspicion: number;
  ratVisible: boolean;
  detections: number;
  reunionCommitted: boolean;
  reunionSnapshot: Evening2Snapshot | null;
  followTrail: Vec2[];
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
      phaseTimer: 0,
      climbProgress: 0,
      distance: 0,
      speed: 0,
      moving: false,
    },
    taut: false,
    patrolTime: 0,
    worker: workerPoseAt(0),
    alert: createInitialAlertState(),
    suspicion: 0,
    ratVisible: false,
    detections: 0,
    reunionCommitted: false,
    reunionSnapshot: null,
    followTrail: [],
    events: [],
  };
}

export function canBiteCloth(s: Evening2State): boolean {
  if (s.mode !== 'playing' || s.paused || s.alert.caughtTimer > 0 || s.cloth.held || s.cloth.deployed) return false;
  return dist(s.rat.pos, s.cloth.tip) <= CLEARANCE.ratRadius + EVENING2.clothReach;
}

export function evening2Prompts(s: Evening2State): Evening2PromptId[] {
  if (s.mode !== 'playing' || s.paused || s.alert.caughtTimer > 0) return [];
  if (s.cloth.held) return ['releaseCloth'];
  if (canBiteCloth(s)) return ['biteCloth'];
  return [];
}

function inBreadPocket(pos: Vec2): boolean {
  return circleInUnion(pos, CLEARANCE.ratRadius * 0.6, POCKETS.bread.rects);
}

function inNestPocket(pos: Vec2): boolean {
  return circleInUnion(pos, CLEARANCE.ratRadius * 0.6, POCKETS.nest.rects) || pointInRect(pos, NEST_DELIVERY);
}

/** Normalized unroll fraction [0..1] from bunched shelf cloth to deployed ramp. */
export function clothUnrollFraction(tipX: number, deployed: boolean): number {
  if (deployed) return 1;
  return Math.max(0, Math.min(1, (tipX - EVENING2.clothStartTip.x) / (EVENING2.clothDeployX - EVENING2.clothStartTip.x)));
}

/** Evaluate height along the draped cloth spine for any X between anchor (-2.05) and tip.x. */
export function clothSurfaceYAt(x: number, tipX: number): number {
  const ax = EVENING2.clothAnchor.x;
  const ay = EVENING2.clothAnchor.y;
  if (x <= ax) return ay;
  const span = Math.max(0.25, tipX - ax);
  const t = Math.max(0, Math.min(1, (x - ax) / span));
  const smooth = t * t * (3 - 2 * t);
  return ay * (1 - smooth) + 0.02 * smooth;
}

function clampToSafeBreadSpot(pos: Vec2): Vec2 {
  const r = POCKETS.bread.rects[0];
  return {
    x: Math.max(r.minX + 0.7, Math.min(r.maxX - 0.7, pos.x)),
    z: Math.max(r.minZ + 0.7, Math.min(r.maxZ - 0.9, pos.z)),
  };
}

/** True when a straight corridor of width `2 * halfWidth` is clear of statics between `a` and `b`. */
function hasCorridorClearance(a: Vec2, b: Vec2, blockers: readonly Rect[], halfWidth = CLEARANCE.ratRadius * 0.85): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len <= 1e-4) return true;
  if (segmentBlocked(a, b, blockers)) return false;
  if (halfWidth <= 1e-4) return true;
  const nx = -dz / len;
  const nz = dx / len;
  return (
    !segmentBlocked(
      { x: a.x + nx * halfWidth, z: a.z + nz * halfWidth },
      { x: b.x + nx * halfWidth, z: b.z + nz * halfWidth },
      blockers,
    ) &&
    !segmentBlocked(
      { x: a.x - nx * halfWidth, z: a.z - nz * halfWidth },
      { x: b.x - nx * halfWidth, z: b.z - nz * halfWidth },
      blockers,
    )
  );
}

/**
 * Compute a staggered follow/settle point (~1.85 back, ~1.05 sideways from the path axis)
 * anchored to the approach trail rather than rat.heading so turning to glance back never
 * spins the companion behind the player, while keeping both rats visually separated.
 */
function chooseShoulderSettlePos(
  ratPos: Vec2,
  ratHeading: number,
  compPos: Vec2,
  trail: readonly Vec2[],
  level: Level,
  requireInPocket?: (p: Vec2) => boolean,
): Vec2 {
  let tx = Math.cos(ratHeading);
  let tz = Math.sin(ratHeading);
  for (let i = trail.length - 1; i >= 0; i--) {
    const dx = ratPos.x - trail[i].x;
    const dz = ratPos.z - trail[i].z;
    const d = Math.hypot(dx, dz);
    if (d >= 1.1) {
      tx = dx / d;
      tz = dz / d;
      break;
    }
  }
  const bx = -tx;
  const bz = -tz;
  const rx = -bz;
  const rz = bx;

  const candidates: Vec2[] = [];
  const offsets: [number, number][] = requireInPocket
    ? [
        [0, 1.65],
        [0, -1.65],
        [-1.65, 0.85],
        [-1.65, -0.85],
        [1.78, 1.05],
        [1.78, -1.05],
        [1.95, 0],
        [-1.95, 0],
      ]
    : [
        [1.78, 1.05],
        [1.78, -1.05],
        [1.95, 0],
      ];
  for (const [back, side] of offsets) {
    const raw = { x: ratPos.x + bx * back + rx * side, z: ratPos.z + bz * back + rz * side };
    const resolved = resolvePenetration({ pos: raw, yaw: 0 }, RAT_SHAPE, level.statics).pos;
    if (
      dist(resolved, raw) < 0.28 &&
      dist(resolved, ratPos) >= 1.4 &&
      hasCorridorClearance(ratPos, resolved, level.statics, 0.34) &&
      (!requireInPocket || requireInPocket(resolved))
    ) {
      candidates.push(resolved);
    }
  }
  if (candidates.length > 0) {
    let best = candidates[0];
    let bestD = dist(compPos, best);
    for (let i = 1; i < candidates.length; i++) {
      const d = dist(compPos, candidates[i]);
      if (d < bestD) {
        best = candidates[i];
        bestD = d;
      }
    }
    return best;
  }
  if (requireInPocket) {
    // Deep pocket fallback so companion never gets left protruding into an exposed doorway
    const deep = { x: ratPos.x + (ratPos.x < 0 ? -1.4 : 1.4), z: ratPos.z };
    const resolvedDeep = resolvePenetration({ pos: deep, yaw: 0 }, RAT_SHAPE, level.statics).pos;
    if (requireInPocket(resolvedDeep)) return resolvedDeep;
  }
  const fallback = { x: ratPos.x + bx * 1.85, z: ratPos.z + bz * 1.85 };
  return resolvePenetration({ pos: fallback, yaw: 0 }, RAT_SHAPE, level.statics).pos;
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

    // 0. If either rat was just caught by a stomp/broom strike, play out the brief impact beat then restore checkpoint.
    if (s.alert.caughtTimer > 0) {
      s.rat.moving = false;
      s.rat.sprinting = false;
      s.rat.speed = 0;
      s.companion.moving = false;
      s.companion.speed = 0;
      s.alert.caughtTimer -= dt;
      if (s.alert.caughtTimer <= 0) {
        this.restoreCheckpointAfterCaught();
      }
      return s.events;
    }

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
      const rate = pointInCoverVolume(s.rat.pos) ? SPRINT.coverRegenRate : SPRINT.regenRate;
      s.rat.stamina = Math.min(SPRINT.maxStamina, s.rat.stamina + rate * dt);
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
        const pullTargetX = Math.max(EVENING2.clothMinX, Math.min(EVENING2.clothMaxX, s.rat.pos.x - link));
        const pullTargetZ = Math.max(EVENING2.clothMinZ, Math.min(EVENING2.clothMaxZ, s.rat.pos.z));
        const nextX = Math.max(s.cloth.tip.x, pullTargetX);
        const nextZ = s.cloth.tip.z + (pullTargetZ - s.cloth.tip.z) * Math.min(1, dt * 8);
        s.cloth.tip = { x: nextX, z: nextZ };
      }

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

      const toTip = { x: s.cloth.tip.x - s.rat.pos.x, z: s.cloth.tip.z - s.rat.pos.z };
      if (Math.hypot(toTip.x, toTip.z) > 1e-4) {
        s.rat.heading = approachAngle(s.rat.heading, angleOf(toTip), SIM.ratTurnRate * 1.8 * dt);
      }
      s.taut = dist(s.rat.pos, s.cloth.tip) >= link + 0.05;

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

    // 5. Shared Kitchen Worker patrol, vision, chase, stomp & progressive broom sweep.
    const companionVulnerable = s.companion.y === 0 && (s.companion.phase === 'rejoining' || s.companion.phase === 'escorting');
    const targets: Vec2[] = companionVulnerable ? [s.rat.pos, s.companion.pos] : [s.rat.pos];
    const aiHost = {
      patrolTime: s.patrolTime,
      worker: s.worker,
      alert: s.alert,
      suspicion: s.suspicion,
      ratVisible: s.ratVisible,
      detections: s.detections,
      targets,
      level,
      emit: (e: WorkerAIEvent) => s.events.push(e),
    };
    stepWorkerAI(aiHost, dt);
    s.patrolTime = aiHost.patrolTime;
    s.worker = aiHost.worker;
    s.suspicion = aiHost.suspicion;
    s.ratVisible = aiHost.ratVisible;
    s.detections = aiHost.detections;

    // 6. Arrival home together ("Together in Cover"): triggers only once BOTH rats reach Nest pocket safety.
    if (
      s.reunionCommitted &&
      s.companion.phase === 'escorting' &&
      inNestPocket(s.rat.pos) &&
      inNestPocket(s.companion.pos)
    ) {
      s.mode = 'home';
      s.events.push({ type: 'home' });
    }

    return s.events;
  }

  private restoreCheckpointAfterCaught() {
    const s = this.state;
    s.alert = createInitialAlertState();
    s.patrolTime = 0;
    s.worker = workerPoseAt(0);
    s.suspicion = 0;
    s.ratVisible = false;
    s.followTrail = [];
    s.rat.moving = false;
    s.rat.sprinting = false;
    s.rat.speed = 0;
    s.rat.stamina = SPRINT.maxStamina;
    s.rat.exhausted = false;
    s.rat.staminaDelay = 0;
    s.companion.moving = false;
    s.companion.speed = 0;

    if (s.reunionSnapshot) {
      s.rat.pos = { x: s.reunionSnapshot.rat.pos.x, z: s.reunionSnapshot.rat.pos.z };
      s.rat.heading = s.reunionSnapshot.rat.heading;
      s.companion.pos = { x: s.reunionSnapshot.companion.pos.x, z: s.reunionSnapshot.companion.pos.z };
      s.companion.heading = s.reunionSnapshot.companion.heading;
      s.companion.y = 0;
      s.companion.pitch = 0;
      s.companion.phase = 'escorting';
    } else if (s.cloth.deployed) {
      s.rat.pos = { x: 11.4, z: 4.0 };
      s.rat.heading = Math.PI;
      if (s.companion.y === 0) {
        s.companion.pos = { x: 10.2, z: 4.0 };
        s.companion.heading = 0;
        s.companion.phase = 'rejoining';
      }
    } else {
      s.cloth.held = false;
      s.taut = false;
      s.rat.pos = { x: START.rat.x, z: START.rat.z };
      s.rat.heading = START.rat.heading;
    }

    s.events.push({ type: 'detected' });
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

    // Once the cloth is deployed across the east ledge, pause at lip to place paws before descending
    if (
      s.cloth.deployed &&
      c.phase !== 'placing_paws' &&
      c.phase !== 'climbing_down' &&
      c.phase !== 'rejoining' &&
      c.phase !== 'escorting'
    ) {
      c.phase = 'placing_paws';
      c.phaseTimer = 0;
      s.events.push({ type: 'pawTouch' });
    }

    if (c.phase === 'waiting') {
      c.y = EVENING2.ledgeHeight;
      c.pitch = 0;
      c.moving = false;
    } else if (c.phase === 'approaching_west_drop') {
      const reached = this.moveCompanionPoint(c, { x: -5.75, z: 4.0 }, EVENING2.companionSpeed, dt);
      c.y = EVENING2.ledgeHeight;
      c.pitch = 0;
      if (reached) c.phase = 'at_west_drop';
    } else if (c.phase === 'at_west_drop') {
      c.y = EVENING2.ledgeHeight;
      c.heading = approachAngle(c.heading, Math.PI, 8 * dt);
      c.pitch = -0.18;
      c.moving = false;
    } else if (c.phase === 'moving_to_east_drop') {
      const reached = this.moveCompanionPoint(c, { x: -2.55, z: 4.0 }, EVENING2.companionSpeed, dt);
      c.y = EVENING2.ledgeHeight;
      c.pitch = 0;
      if (reached) c.phase = 'at_east_drop';
    } else if (c.phase === 'at_east_drop') {
      c.y = EVENING2.ledgeHeight;
      c.heading = approachAngle(c.heading, 0, 8 * dt);
      c.pitch = -0.2;
      c.moving = false;
    } else if (c.phase === 'placing_paws') {
      c.phaseTimer += dt;
      // Step right up to the east shelf lip so its front paws rest visibly on the upper cloth edge
      const lipStop = { x: -2.26, z: 4.0 };
      const dLip = dist(c.pos, lipStop);
      if (dLip > 0.04) {
        this.moveCompanionPoint(c, lipStop, EVENING2.companionSpeed * 0.7, dt);
      } else {
        c.moving = false;
      }
      c.y = EVENING2.ledgeHeight;
      c.heading = approachAngle(c.heading, 0, 10 * dt);
      c.pitch = -0.22;
      if (c.phaseTimer >= EVENING2.pawTouchDuration) {
        c.phase = 'climbing_down';
        c.climbProgress = 0;
      }
    } else if (c.phase === 'climbing_down') {
      c.climbProgress = Math.min(1, c.climbProgress + dt / EVENING2.climbDuration);
      const u = c.climbProgress;
      const startX = -2.26;
      const endX = s.cloth.tip.x + 0.35;
      const nx = startX + (endX - startX) * u;
      const ny = clothSurfaceYAt(nx, s.cloth.tip.x);
      const nextY = clothSurfaceYAt(nx + 0.15, s.cloth.tip.x);
      const slope = Math.atan2(nextY - ny, 0.15);
      c.pos = { x: nx, z: 4.0 };
      c.y = Math.max(0, ny);
      c.heading = 0;
      c.pitch = slope;
      c.moving = true;
      if (c.climbProgress >= 1 - 1e-6) {
        c.y = 0;
        c.pitch = 0;
        c.phase = 'rejoining';
        s.events.push({ type: 'companionLanded' });
      }
    } else if (c.phase === 'rejoining') {
      c.y = 0;
      c.pitch = 0;
      const playerInBread = inBreadPocket(s.rat.pos);
      const target: Vec2 =
        c.pos.x < 10.6
          ? { x: 11.4, z: 4.0 }
          : playerInBread
            ? clampToSafeBreadSpot({ x: s.rat.pos.x - 1.15, z: s.rat.pos.z })
            : { x: 11.8, z: 4.6 };

      const dToTarget = dist(c.pos, target);
      if (dToTarget > 0.35) {
        this.moveCompanionSwept(c, target, EVENING2.companionEscortSpeed, dt, level);
      } else {
        const toPlayer = { x: s.rat.pos.x - c.pos.x, z: s.rat.pos.z - c.pos.z };
        if (Math.hypot(toPlayer.x, toPlayer.z) > 1e-3) {
          c.heading = approachAngle(c.heading, angleOf(toPlayer), 7 * dt);
        }
        c.moving = false;
      }

      // Commit the reunion checkpoint once both rats meet inside Bread Pocket facing each other
      if (playerInBread && inBreadPocket(c.pos) && dist(c.pos, s.rat.pos) <= 2.35) {
        const snapRatPos = clampToSafeBreadSpot(s.rat.pos);
        const snapCompPos = clampToSafeBreadSpot(
          dist(c.pos, snapRatPos) <= 2.1
            ? c.pos
            : { x: snapRatPos.x - 1.15, z: snapRatPos.z },
        );
        const snapCompHeading =
          dist(snapRatPos, snapCompPos) > 0.05
            ? angleOf({ x: snapRatPos.x - snapCompPos.x, z: snapRatPos.z - snapCompPos.z })
            : s.rat.heading;
        s.reunionCommitted = true;
        s.reunionSnapshot = {
          rat: { pos: snapRatPos, heading: s.rat.heading },
          companion: { pos: snapCompPos, heading: snapCompHeading },
        };
        s.followTrail = [{ x: s.rat.pos.x, z: s.rat.pos.z }];
        c.phase = 'escorting';
        s.events.push({ type: 'reunionCheckpoint' });
      }
    } else if (c.phase === 'escorting') {
      c.y = 0;
      c.pitch = 0;

      // Record breadcrumbs around table legs and crate corners so the companion reliably clears them.
      const lastTrail = s.followTrail[s.followTrail.length - 1];
      if (!lastTrail || dist(lastTrail, s.rat.pos) >= 0.45) {
        s.followTrail.push({ x: s.rat.pos.x, z: s.rat.pos.z });
        if (s.followTrail.length > 28) s.followTrail.shift();
      }
      while (s.followTrail.length > 1 && dist(c.pos, s.followTrail[0]) < 0.75) {
        s.followTrail.shift();
      }

      const playerInCover = pointInCoverVolume(s.rat.pos);
      const compInCover = pointInCoverVolume(c.pos);

      if (playerInCover && compInCover) {
        // Wait inside cover while the player watches the worker; maintain non-overlapping shoulder spacing
        const sep = dist(c.pos, s.rat.pos);
        const needsNestFinish = inNestPocket(s.rat.pos) && !inNestPocket(c.pos);
        let waitTarget: Vec2 | null = null;
        if (needsNestFinish || sep < 1.42 || sep > 2.65) {
          if (inNestPocket(s.rat.pos) && c.pos.x < -8.5) {
            const candidate = chooseShoulderSettlePos(s.rat.pos, s.rat.heading, c.pos, s.followTrail, level, inNestPocket);
            if (pointInCoverVolume(candidate)) waitTarget = candidate;
          } else if (inBreadPocket(s.rat.pos) && c.pos.x > 8.5) {
            const candidate = clampToSafeBreadSpot(
              chooseShoulderSettlePos(s.rat.pos, s.rat.heading, c.pos, s.followTrail, level),
            );
            if (pointInCoverVolume(candidate) && dist(candidate, s.rat.pos) >= 1.35) waitTarget = candidate;
          }
        }

        if (waitTarget && dist(c.pos, waitTarget) > 0.3) {
          this.moveCompanionSwept(c, waitTarget, EVENING2.companionEscortSpeed, dt, level, s.rat.pos);
        } else {
          // Turn to face player cleanly without overlapping
          const toPlayer = { x: s.rat.pos.x - c.pos.x, z: s.rat.pos.z - c.pos.z };
          if (Math.hypot(toPlayer.x, toPlayer.z) > 1e-3) {
            c.heading = approachAngle(c.heading, angleOf(toPlayer), 6 * dt);
          }
          c.moving = false;
        }
      } else {
        // Follow player across the crossing or clear remaining corner after player pauses:
        // If player is already inside Nest or Bread pocket cover, ensure settle pulls companion all the way into cover!
        const coverFilter = inNestPocket(s.rat.pos)
          ? inNestPocket
          : inBreadPocket(s.rat.pos)
            ? inBreadPocket
            : undefined;
        const settle = chooseShoulderSettlePos(s.rat.pos, s.rat.heading, c.pos, s.followTrail, level, coverFilter);
        let navTarget = settle;
        if (!hasCorridorClearance(c.pos, settle, level.statics)) {
          // Pick furthest breadcrumb around the corner with clear rat-width corridor
          let found: Vec2 | null = null;
          for (let i = s.followTrail.length - 1; i >= 0; i--) {
            if (hasCorridorClearance(c.pos, s.followTrail[i], level.statics, 0.36)) {
              found = s.followTrail[i];
              break;
            }
          }
          if (!found) {
            for (let i = s.followTrail.length - 1; i >= 0; i--) {
              if (!segmentBlocked(c.pos, s.followTrail[i], level.statics)) {
                found = s.followTrail[i];
                break;
              }
            }
          }
          if (found) navTarget = found;
        }

        const dFollow = dist(c.pos, navTarget);
        const cornerBlocked = navTarget !== settle;
        if (dFollow > (cornerBlocked ? 0.16 : 0.28)) {
          const spd =
            s.rat.sprinting || cornerBlocked
              ? SIM.ratSpeed * SPRINT.emptyMultiplier * 0.935
              : EVENING2.companionEscortSpeed;
          this.moveCompanionSwept(c, navTarget, spd, dt, level, s.rat.pos);
        } else {
          const toPlayer = { x: s.rat.pos.x - c.pos.x, z: s.rat.pos.z - c.pos.z };
          if (Math.hypot(toPlayer.x, toPlayer.z) > 1e-3) {
            c.heading = approachAngle(c.heading, angleOf(toPlayer), 7 * dt);
          }
          c.moving = false;
        }
      }
    }

    const travelled = dist(prev, c.pos);
    c.distance += travelled;
    c.speed = travelled / dt;
  }

  private moveCompanionSwept(
    c: CompanionState,
    target: Vec2,
    speed: number,
    dt: number,
    level: Level,
    avoidRat?: Vec2,
  ) {
    const dToTarget = dist(c.pos, target);
    if (dToTarget <= 1e-4) {
      c.moving = false;
      return;
    }
    const baseDir = { x: (target.x - c.pos.x) / dToTarget, z: (target.z - c.pos.z) / dToTarget };
    const stepLen = Math.min(dToTarget, speed * dt);

    let moved = sweepBody(
      { pos: c.pos, yaw: 0 },
      RAT_SHAPE,
      { x: baseDir.x * stepLen, z: baseDir.z * stepLen },
      level.statics,
    ).pos;
    let movedDist = dist(c.pos, moved);
    let moveDir = baseDir;

    // If grazing a table leg or crate corner stalls straight movement, steer smoothly around the tangent
    if (stepLen > 0.01 && movedDist < stepLen * 0.22) {
      const tangentA = { x: -baseDir.z, z: baseDir.x };
      const tangentB = { x: baseDir.z, z: -baseDir.x };
      const tryA = sweepBody({ pos: c.pos, yaw: 0 }, RAT_SHAPE, { x: tangentA.x * stepLen, z: tangentA.z * stepLen }, level.statics).pos;
      const tryB = sweepBody({ pos: c.pos, yaw: 0 }, RAT_SHAPE, { x: tangentB.x * stepLen, z: tangentB.z * stepLen }, level.statics).pos;
      const gainA = dist(c.pos, target) - dist(tryA, target) + dist(c.pos, tryA) * 0.35;
      const gainB = dist(c.pos, target) - dist(tryB, target) + dist(c.pos, tryB) * 0.35;
      if (gainA >= gainB && dist(c.pos, tryA) > movedDist) {
        moved = tryA;
        movedDist = dist(c.pos, tryA);
        moveDir = tangentA;
      } else if (dist(c.pos, tryB) > movedDist) {
        moved = tryB;
        movedDist = dist(c.pos, tryB);
        moveDir = tangentB;
      }
    }

    // Enforce personal-space separation so the two rats never overlap bodies
    if (avoidRat) {
      const dRat = dist(moved, avoidRat);
      const minSep = 1.32;
      if (dRat > 1e-4 && dRat < minSep) {
        const push = (minSep - dRat) * 0.65;
        const awayX = (moved.x - avoidRat.x) / dRat;
        const awayZ = (moved.z - avoidRat.z) / dRat;
        moved = sweepBody({ pos: moved, yaw: 0 }, RAT_SHAPE, { x: awayX * push, z: awayZ * push }, level.statics).pos;
      }
    }

    c.pos = resolvePenetration({ pos: moved, yaw: 0 }, RAT_SHAPE, level.statics).pos;
    c.heading = approachAngle(c.heading, angleOf(moveDir), SIM.ratTurnRate * dt);
    c.moving = true;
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

export { pointNearCoverVolume };
