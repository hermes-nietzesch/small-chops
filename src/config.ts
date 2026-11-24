/**
 * Small Chops — single source of truth for every tunable constant.
 *
 * Units: 1 world unit = 1 rat body width (~6 cm). The floor plane is (x, z);
 * +y is up. Angles are radians in the floor plane, with direction
 * (cos θ, sin θ) mapped to (x, z).
 *
 * Layout (top-down, back wall at z = 0, room opens toward +z):
 *
 *   z=0  ┌──box──┬nest┬──pocket──┬════════ CUPBOARD (tunnel under) ════════┬──pocket──┬──box──┐
 *        │       │    │  NEST    │ throat ─────── void ─────── throat     │  BREAD   │       │
 *   z=7  │       └────┘  POCKET  └─────────────────────────────────────────┘  POCKET  │       │
 *        │             channel ── exposed front strip (worker can see) ── channel     │       │
 *   z≈10 └──────── nest crate ─────┘        [table legs]        └──── bread crate ────┘
 *                                worker patrol: worktop (front-left) <-> hearth (right)
 *
 * Playtest values: tune by sight in the browser.
 */

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };
export type Vec2 = { x: number; z: number };

const rect = (minX: number, maxX: number, minZ: number, maxZ: number): Rect => ({ minX, maxX, minZ, maxZ });

// ---------------------------------------------------------------------------
// Clearances (spec: gap ≈ 1.3 rat widths, piece within rat profile, heel ≈ 2x)
// ---------------------------------------------------------------------------
export const ratWidth = 1.0;
export const gapWidth = 1.3 * ratWidth;
export const pieceWidth = 0.8 * ratWidth; // must be <= 0.85 * ratWidth
export const heelWidth = 2.0 * ratWidth;
export const heelDepth = 1.4 * ratWidth; // > gapWidth, so the heel jams in any orientation
export const nestOpeningWidth = 3.2 * ratWidth; // must be >= 2.6 * ratWidth

export const CLEARANCE = {
  ratWidth,
  gapWidth,
  pieceWidth,
  heelWidth,
  heelDepth,
  nestOpeningWidth,
  ratRadius: ratWidth / 2,
  ratLength: 1.9 * ratWidth, // visual only; the collider is the body circle
  pieceRadius: pieceWidth / 2,
  heelRadius: heelDepth / 2, // heel collider = capsule of two circles across its width
  heelCircleOffset: (heelWidth - heelDepth) / 2,
} as const;

// ---------------------------------------------------------------------------
// Simulation timing & movement
// ---------------------------------------------------------------------------
export const SIM = {
  dt: 1 / 60,
  maxStepsPerFrame: 6,
  ratSpeed: 4.5, // units/s, empty
  ratTurnRate: 14, // rad/s visual heading slew
  /** Collision sub-step length as a fraction of the smallest circle radius ("swept" movement). */
  sweepFraction: 0.25,
  stationaryEpsilon: 0.05,
} as const;

/** Carry speeds (fraction of ratSpeed). Spec playtest values. */
export const CARRY_SPEED = {
  empty: 1.0,
  piece: 0.9,
  heel: 0.65,
} as const;

/** Rat sprint / scuttle burst ([Shift]). */
export const SPRINT = {
  /** Speed multipliers on top of carry speed while sprinting. */
  emptyMultiplier: 1.68,
  pieceMultiplier: 1.45,
  /** Dragging the whole heel allows only a small desperate heave; drop [E] to bolt fast. */
  heelMultiplier: 1.12,
  maxStamina: 1.0,
  /** Stamina drained per second while actively sprinting. */
  drainRate: 0.36,
  /** Delay (s) after stopping sprint before stamina starts refilling. */
  regenDelay: 0.4,
  /** Stamina refilled per second in exposed areas. */
  regenRate: 0.52,
  /** Faster stamina recovery while catching breath in cover. */
  coverRegenRate: 0.85,
  /** Minimum stamina required to begin a new sprint burst (prevents stutter at 0). */
  minToStart: 0.12,
} as const;

// ---------------------------------------------------------------------------
// Drag link (tether between rat body and held food)
// ---------------------------------------------------------------------------
export const DRAG = {
  /** Slack gap between rat body circle and food collider when the link is just taut. */
  tetherSlack: 0.1,
  /** Max extra separation before the rat itself is held back (separation cap). */
  maxStretch: 0.25,
  /** Reach from rat body edge to food collider edge for [E] Pick up. */
  pickupReach: 0.6,
} as const;

export const heelLinkLength = CLEARANCE.ratRadius + CLEARANCE.heelRadius + DRAG.tetherSlack;
export const pieceLinkLength = CLEARANCE.ratRadius + CLEARANCE.pieceRadius + DRAG.tetherSlack;

// ---------------------------------------------------------------------------
// Snag & tear
// ---------------------------------------------------------------------------
export const TEAR = {
  holdDuration: 0.5, // seconds of stationary R hold
  crumbInterval: 0.1, // crumb events while tearing
  snagCrumbCooldown: 0.6, // crumb puff while pushing a snagged heel
  /** Heel collider counts as touching the cupboard within this distance. */
  contactTolerance: 0.08,
  /** Heel centre must be within this distance of a throat mouth to count as snagged there. */
  snagZoneRadius: 2.2,
} as const;

// ---------------------------------------------------------------------------
// Room layout (floor plane). Visual meshes are built separately from these.
// ---------------------------------------------------------------------------
export const ROOM = {
  bounds: rect(-28, 28, 0, 36),
  wallThickness: 2,
  wallHeight: 40,
  /** Nest alcove cut into the back wall (damaged skirting board). */
  nestOpening: rect(-13 - nestOpeningWidth / 2, -13 + nestOpeningWidth / 2, -3.6, 0),
  skirtingHeight: 2.2,
} as const;

/** Low-clearance cupboard against the back wall; a tunnel runs beneath it. */
export const CUPBOARD = {
  footprint: rect(-10, 10, 0, 7),
  /** Height of the underside (bottom of the carcass) above the floor. */
  undersideHeight: 1.6,
  /** Visual overhang of the carcass lip beyond the plinth/footprint. */
  lipOverhang: 0.6,
  height: 15,
  /** Interior void beneath the cupboard (camera may follow inside it). */
  voidRect: rect(-9, 9, 2.2, 5.8),
  throatDepth: 1.0,
  throatCenterZ: 4.0,
} as const;

export const throatMinZ = CUPBOARD.throatCenterZ - gapWidth / 2;
export const throatMaxZ = CUPBOARD.throatCenterZ + gapWidth / 2;

/** Throat mouths on the outer faces of the cupboard. */
export const THROATS = {
  nest: { x: CUPBOARD.footprint.minX, z: CUPBOARD.throatCenterZ, inward: 1 },
  bread: { x: CUPBOARD.footprint.maxX, z: CUPBOARD.throatCenterZ, inward: -1 },
} as const;

/** Solid furniture (blocks movement, camera and worker sight). Heights are visual. */
export const FURNITURE: { id: string; rect: Rect; height: number; kind: 'box' | 'crate' | 'leg' | 'counter' | 'hearth' }[] = [
  { id: 'nest-side-box', rect: rect(-20, -16, 0, 10.5), height: 7, kind: 'box' },
  { id: 'bread-side-box', rect: rect(16, 20, 0, 10.5), height: 7, kind: 'box' },
  { id: 'nest-crate', rect: rect(-18, -10.3, 10.5, 13), height: 3.2, kind: 'crate' },
  { id: 'bread-crate', rect: rect(7.5, 18, 10.5, 13), height: 3.2, kind: 'crate' },
  { id: 'table-leg-fl', rect: rect(-4.25, -2.75, 13.75, 15.25), height: 26, kind: 'leg' },
  { id: 'table-leg-fr', rect: rect(2.75, 4.25, 13.75, 15.25), height: 26, kind: 'leg' },
  { id: 'table-leg-bl', rect: rect(-4.25, -2.75, 20.25, 21.75), height: 26, kind: 'leg' },
  { id: 'table-leg-br', rect: rect(2.75, 4.25, 20.25, 21.75), height: 26, kind: 'leg' },
  { id: 'worktop', rect: rect(-22, -6, 30, 36), height: 30, kind: 'counter' },
  { id: 'hearth', rect: rect(22, 28, 18, 34), height: 34, kind: 'hearth' },
];

export const TABLE = { top: rect(-5, 5, 13, 22.5), topHeight: 26, topThickness: 1.2 } as const;

// ---------------------------------------------------------------------------
// Covered volumes, start & bread source
// ---------------------------------------------------------------------------
export const POCKETS = {
  // Each pocket = its floor area beside the cupboard (incl. the crate-shielded channel) + its cupboard throat (under the wood).
  nest: { id: 'Nest Pocket', rects: [rect(-16, -10, 0, 10.4), rect(-10.5, -8.5, 3.2, 4.8)] },
  bread: { id: 'Bread Pocket', rects: [rect(10, 16, 0, 10.4), rect(8.5, 10.5, 3.2, 4.8)] },
} as const;

export const START = {
  rat: { x: -13.5, z: 7.5, heading: 0 },
} as const;

/** Intact heel rests just outside Bread Pocket, in the exposed strip by its channel mouth. */
export const breadSource = { x: 5.6, z: 8.8, yaw: 0.35 } as const;

/** Food whose centre crosses into this rect is delivered. */
export const NEST_DELIVERY = rect(ROOM.nestOpening.minX, ROOM.nestOpening.maxX, ROOM.nestOpening.minZ, -0.05);

// ---------------------------------------------------------------------------
// Worker patrol & stealth
// ---------------------------------------------------------------------------
export const WORKTOP_SPOT: Vec2 = { x: -14, z: 26 };
export const HEARTH_SPOT: Vec2 = { x: 18, z: 26 };
/** Where the worker looks when facing the crossing. */
export const CROSSING_FOCUS: Vec2 = { x: 0, z: 8.5 };

const FACE_WORKTOP = Math.PI / 2; // +z (toward worktop on the front wall, away from the crossing)
const FACE_HEARTH = 0; // +x
const FACE_WEST = Math.PI; // -x, walking back toward the worktop
const FACE_CROSSING = Math.atan2(CROSSING_FOCUS.z - WORKTOP_SPOT.z, CROSSING_FOCUS.x - WORKTOP_SPOT.x);

export type PatrolPhaseKind = 'work' | 'plant' | 'pivot' | 'watch' | 'walk';
export type PatrolPhaseDef = {
  id: string;
  kind: PatrolPhaseKind;
  duration: number;
  from: Vec2;
  to: Vec2;
  yawFrom: number;
  yawTo: number;
  /** Which boot is planted during plant/pivot telegraphs. */
  plantedBoot?: 'left' | 'right';
};

const W = WORKTOP_SPOT;
const H = HEARTH_SPOT;

/** Repeatable worktop <-> hearth routine. Phase 0 is the known start phase. */
export const PATROL: PatrolPhaseDef[] = [
  { id: 'worktop-work', kind: 'work', duration: 3.0, from: W, to: W, yawFrom: FACE_WORKTOP, yawTo: FACE_WORKTOP },
  { id: 'boot-plant', kind: 'plant', duration: 0.5, from: W, to: W, yawFrom: FACE_WORKTOP, yawTo: FACE_WORKTOP, plantedBoot: 'right' },
  { id: 'pivot-to-crossing', kind: 'pivot', duration: 0.8, from: W, to: W, yawFrom: FACE_WORKTOP, yawTo: FACE_CROSSING, plantedBoot: 'right' },
  { id: 'watch-crossing', kind: 'watch', duration: 3.0, from: W, to: W, yawFrom: FACE_CROSSING, yawTo: FACE_CROSSING },
  { id: 'pivot-to-hearth', kind: 'pivot', duration: 0.6, from: W, to: W, yawFrom: FACE_CROSSING, yawTo: FACE_HEARTH, plantedBoot: 'left' },
  { id: 'walk-to-hearth', kind: 'walk', duration: 8.0, from: W, to: H, yawFrom: FACE_HEARTH, yawTo: FACE_HEARTH },
  { id: 'hearth-work', kind: 'work', duration: 3.0, from: H, to: H, yawFrom: FACE_HEARTH, yawTo: FACE_HEARTH },
  // Turns through +z (away from the crossing) so the hearth turn never sweeps the strip.
  { id: 'pivot-to-worktop', kind: 'pivot', duration: 0.6, from: H, to: H, yawFrom: FACE_HEARTH, yawTo: FACE_WEST, plantedBoot: 'right' },
  { id: 'walk-to-worktop', kind: 'walk', duration: 8.0, from: H, to: W, yawFrom: FACE_WEST, yawTo: FACE_WEST },
  { id: 'pivot-face-worktop', kind: 'pivot', duration: 0.6, from: W, to: W, yawFrom: FACE_WEST, yawTo: FACE_WORKTOP + 0, plantedBoot: 'left' },
];

export const patrolCycleDuration = PATROL.reduce((s, p) => s + p.duration, 0);

export const VISION = {
  range: 30,
  halfAngle: (30 * Math.PI) / 180,
  /** Worker eye point is projected to the floor at the worker's position. */
  fanRays: 120,
} as const;

export const SUSPICION = {
  /** Seconds of continuous visible exposure before detection (grace). */
  grace: 1.0,
  /** Suspicion drained per second while out of sight (full = 1). */
  drainRate: 0.6,
} as const;

/** Realistic worker pursuit, telegraphed stomp / broom-swat attacks, and search-to-give-up tuning. */
export const CHASE = {
  /** Human floor-plane collider radius (cannot fit under cupboard, under table, or inside pockets). */
  workerRadius: 1.05,
  /** Brief startle reaction when first spotting the rat so the player immediately reads the threat. */
  startleDuration: 0.28,
  /** Faster than walking rat (4.5) and heel drag (~3.3), slower than empty sprinting rat (~7.56). */
  chaseSpeed: 6.2,
  /** Brisk walk back to the worktop patrol anchor after losing the rat. */
  returnSpeed: 4.8,
  /** Agile turning speed (rad/s) during pursuit and searching. */
  turnRate: 7.5,
  /** Wider alert vision cone while actively hunting or searching. */
  visionRange: 34,
  visionHalfAngle: (45 * Math.PI) / 180,
  /** Distance from worker center to rat at which a telegraphed attack starts. */
  strikeTriggerRange: 3.6,
  /**
   * A stomp is only launched once the worker has closed to this distance (the attack intent is
   * chosen first; with 'stomp' intent the worker keeps closing instead of settling for the broom).
   */
  stompPreferRange: 2.6,
  /** If a stomp-intent worker stays within strikeTriggerRange this long without closing (rat skirting a corner), swat instead. */
  stompCloseTimeout: 1.2,
  /** Rat within this distance of an enterable cover volume (pockets, nest alcove) draws the wider broom swat. */
  nearCoverDistance: 1.25,
  /** Max boot lunge from the worker's stance toward the rat when stomping. */
  stompMaxLunge: 1.9,
  /** Boot stomp timings and lethal catch radius. */
  stompWindup: 0.42,
  stompStrike: 0.12,
  stompRecover: 0.55,
  stompRadius: 2.15,
  /** Broom swat timings and sweeping frontal arc. */
  broomWindup: 0.48,
  broomStrike: 0.14,
  broomRecover: 0.62,
  broomRange: 4.1,
  broomHalfAngle: (58 * Math.PI) / 180,
  /** Seconds worker sweeps lantern around last known position before giving up. */
  searchDuration: 4.0,
  /** Sweep half-angle (rad) while searching. */
  searchSweepAngle: 1.05,
  /** Brief visceral impact beat (s) when stomped/hit before restoring the last safe snapshot. */
  caughtFreezeDuration: 0.55,
} as const;

/**
 * Crossing window check: from the Bread Pocket decision point, after the worker
 * finishes watching and turns away, the whole heel at 65% speed must reach the
 * nest with margin to spare. Asserted in tests.
 */
export const CROSSING = {
  heelSpeedFraction: CARRY_SPEED.heel,
  minSafetyMargin: 3.0, // seconds of spare time required in the window
  routeBreadToNest: [
    { x: 12.5, z: 5.0 },
    { x: 12.0, z: 8.8 },
    { x: -12.5, z: 8.8 },
    { x: -13.0, z: 2.5 },
    { x: -13.0, z: -1.6 },
  ] as Vec2[],
} as const;

export const WORKER_VISUAL = {
  walkStepInterval: 0.42,
  height: 28,
  bootLength: 2.6,
  bootWidth: 1.2,
  bootHeight: 1.6,
  stanceWidth: 1.5,
} as const;

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
export const CAMERA = {
  fovY: 62,
  near: 0.05,
  far: 400,
  distance: 5.6,
  minDistance: 0.7,
  targetHeight: 0.55,
  pitchDefault: 0.28,
  pitchMin: -0.12,
  pitchMax: 0.75,
  mouseSensitivity: 0.0025,
  dragSensitivity: 0.005,
  wallMargin: 0.3,
  /** Max camera height while beneath / approaching the cupboard underside. */
  undersideClearance: CUPBOARD.undersideHeight - 0.32,
  /** Start lowering when the rat is within this distance of a throat mouth. */
  approachDistance: 4.5,
  heightLerp: 10,
  positionLerp: 14,
  initialYaw: 0,
} as const;

export const RESOLUTIONS: [number, number][] = [
  [1024, 640],
  [1366, 768],
  [1920, 1080],
  [2560, 1440],
  [3440, 1440],
];
