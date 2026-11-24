import { describe, expect, it } from 'vitest';
import { CARRY_SPEED, CHASE, CUPBOARD, SIM, SPRINT, type Vec2 } from '../../config';
import { KeyState } from '../../ui/input';
import { pointInRect } from '../geometry';
import { getLevel } from '../level';
import { Simulation, ratInCover } from '../sim';
import { broomSweepFan, pointInAttackZone, pointInBroomSweepSlice } from '../worker';
import { type Log, drive, fetchHeelIntoBreadPocket, step, stepN, waitUntil } from './helpers';

function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function distToPolygonEdge(p: Vec2, poly: Vec2[]): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j];
    const b = poly[i];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const l2 = abx * abx + abz * abz || 1e-12;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / l2));
    best = Math.min(best, Math.hypot(p.x - (a.x + abx * t), p.z - (a.z + abz * t)));
  }
  return best;
}

describe('Build check 6: rat sprint/scuttle, realistic worker chase, stomp/broom dodge, and escape-to-cover', () => {
  it('Shift sprint boosts empty speed, drains stamina, recovers faster in cover, and clears on pause', () => {
    const sim = new Simulation();
    const keys = new KeyState();
    keys.keyDown('KeyW');
    keys.keyDown('ShiftLeft');
    const inp = keys.simInput(0);
    expect(inp.sprint).toBe(true);

    // Sprint inside Nest Pocket (north toward back wall, then west/east inside pocket)
    const startStam = sim.state.rat.stamina;
    stepN(sim, 30, { move: { x: 0, z: -1 }, sprint: true });
    expect(sim.state.rat.sprinting).toBe(true);
    expect(sim.state.rat.speed).toBeCloseTo(SIM.ratSpeed * CARRY_SPEED.empty * SPRINT.emptyMultiplier, 1);
    expect(sim.state.rat.stamina).toBeLessThan(startStam);

    // Exhaust stamina completely while staying inside Nest Pocket (stop right on exhaustion)
    for (let i = 0; i < 200 && !sim.state.rat.exhausted; i++) {
      const dir = Math.floor(i / 20) % 2 === 0 ? -1 : 1;
      step(sim, { move: { x: dir, z: 0 }, sprint: true });
    }
    expect(sim.state.rat.stamina).toBe(0);
    expect(sim.state.rat.exhausted).toBe(true);
    expect(sim.state.rat.sprinting).toBe(false);

    // Pause clears held Shift and freezes stamina recovery
    keys.clear();
    sim.setPaused(true);
    expect(keys.simInput(0).sprint).toBe(false);
    const frozenStam = sim.state.rat.stamina;
    stepN(sim, 60);
    expect(sim.state.rat.stamina).toBe(frozenStam);

    // Resume in cover: stamina recovers briskly
    sim.setPaused(false);
    expect(ratInCover(sim.state)).toBe(true);
    stepN(sim, 120);
    expect(sim.state.rat.stamina).toBeGreaterThan(0.8);
    expect(sim.state.rat.exhausted).toBe(false);
  });

  it('spotting triggers live pursuit (no instant teleport); sprinting out of attack windup dodges the strike', () => {
    const sim = new Simulation();
    const log: Log = [];

    // Step onto the crossing strip while worker watches to get spotted
    waitUntil(sim, (s) => s.state.worker.phase.id === 'watch-crossing', 60 * 60, log);
    drive(sim, [{ x: -11.5, z: 8.8 }, { x: -4.0, z: 8.75 }], {
      log,
      allowDetection: true,
      stopWhen: (s) => s.state.alert.mode !== 'patrol',
    });
    waitUntil(sim, (s) => s.state.alert.mode === 'startle' || s.state.alert.mode === 'chase', 60 * 5, log);

    // Crucially: spotting does NOT teleport the rat back to Nest Pocket!
    expect(sim.state.detections).toBe(0);
    expect(sim.state.alert.alerts).toBe(1);
    expect(sim.state.rat.pos.x).toBeGreaterThan(-10);

    // Let worker close in until a telegraphed windup begins
    waitUntil(sim, (s) => s.state.alert.mode === 'windup', 60 * 10, log);
    const windupEvents = log.filter((e) => e.type === 'attackWindup');
    expect(windupEvents.length).toBeGreaterThanOrEqual(1);

    // During windup, sprint away along the open strip toward Nest Pocket to dodge the strike!
    for (let i = 0; i < 60; i++) {
      step(sim, { move: { x: -1, z: 0 }, sprint: true }, log);
      if (sim.state.alert.mode === 'recover') break;
    }
    const strikes = log.filter((e) => e.type === 'attackStrike');
    expect(strikes.length).toBeGreaterThanOrEqual(1);
    expect(strikes[0].type === 'attackStrike' && strikes[0].hit).toBe(false);
    expect(sim.state.detections).toBe(0);
  });

  it('scuttling into cover breaks chase -> worker searches -> escapes and returns to patrol without losing dropped food', () => {
    const sim = new Simulation();
    const log: Log = [];
    fetchHeelIntoBreadPocket(sim, log);

    // Drag heel out onto exposed strip while worker is facing worktop, then get spotted on watch!
    waitUntil(sim, (s) => s.state.worker.phase.id === 'walk-to-worktop' && s.state.worker.phaseT > 0.35, 60 * 60, log);
    drive(sim, [{ x: 12.0, z: 8.8 }, { x: 4.5, z: 8.8 }], {
      log,
      allowDetection: true,
      stopWhen: (s) => s.state.alert.mode !== 'patrol',
    });
    waitUntil(sim, (s) => s.state.alert.mode === 'startle' || s.state.alert.mode === 'chase', 60 * 12, log);
    expect(sim.state.alert.alerts).toBe(1);

    // Drop the heavy heel so we can sprint empty-handed back into Bread Pocket!
    step(sim, { interact: true }, log);
    expect(sim.state.food.held).toBe(false);
    const droppedPos = { ...sim.state.food.pos };

    // Sprint furiously into Bread Pocket cover
    for (let i = 0; i < 180; i++) {
      const r = sim.state.rat.pos;
      const tx = r.x < 11.8 ? 12.2 : 13.0;
      const tz = r.x < 11.8 ? 8.75 : 4.5;
      const dx = tx - r.x;
      const dz = tz - r.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.35) break;
      step(sim, { move: { x: dx / d, z: dz / d }, sprint: true }, log);
    }
    expect(ratInCover(sim.state)).toBe(true);

    // Worker chases up to cover threshold (cannot enter Bread Pocket!), searches, then gives up & returns
    waitUntil(sim, (s) => s.state.alert.mode === 'search', 60 * 12, log);
    expect(sim.state.worker.pos.x).toBeLessThanOrEqual(10 + 0.01);
    expect(sim.state.detections).toBe(0);

    waitUntil(sim, (s) => s.state.alert.mode === 'return', 60 * (CHASE.searchDuration + 2), log);
    expect(sim.state.alert.escapes).toBe(1);
    expect(log.some((e) => e.type === 'escaped')).toBe(true);

    // Worker walks back to worktop and cleanly resumes patrol
    waitUntil(sim, (s) => s.state.alert.mode === 'patrol', 60 * 20, log);
    expect(sim.state.detections).toBe(0);
    // Because we escaped instead of getting caught, the dropped heel is still sitting on the exposed floor!
    expect(sim.state.food.pos).toEqual(droppedPos);
    expect(sim.state.food.held).toBe(false);
  });

  it('open-floor chase triggers boot stomp (windup -> strike), verifying both hit and sprint dodge, then alternates to broom swat', () => {
    // 1. Dodge stomp on open floor, then verify second attack alternates to broom swat
    const simDodge = new Simulation();
    const logDodge: Log = [];
    waitUntil(simDodge, (s) => s.state.worker.phase.id === 'watch-crossing', 60 * 60, logDodge);
    drive(simDodge, [{ x: -11.5, z: 8.8 }, { x: -2.0, z: 8.75 }], {
      log: logDodge,
      allowDetection: true,
      stopWhen: (s) => s.state.alert.mode !== 'patrol',
    });
    waitUntil(simDodge, (s) => s.state.alert.mode === 'windup', 60 * 12, logDodge);
    expect(simDodge.state.alert.attackKind).toBe('stomp');
    expect(simDodge.state.alert.duration).toBeCloseTo(CHASE.stompWindup, 5);

    // Sprint sideways along open strip during stomp windup -> clean dodge
    for (let i = 0; i < 60; i++) {
      step(simDodge, { move: { x: 1, z: 0 }, sprint: true }, logDodge);
      if (simDodge.state.alert.mode === 'recover') break;
    }
    const firstStrike = logDodge.find((e) => e.type === 'attackStrike');
    expect(firstStrike && firstStrike.type === 'attackStrike' && firstStrike.kind).toBe('stomp');
    expect(firstStrike && firstStrike.type === 'attackStrike' && firstStrike.hit).toBe(false);
    expect(simDodge.state.detections).toBe(0);

    // Stay on open floor as worker recovers & closes in again -> alternates to broom swat!
    waitUntil(simDodge, (s) => s.state.alert.mode === 'windup', 60 * 10, logDodge);
    expect(simDodge.state.alert.attackKind).toBe('broom');
    expect(simDodge.state.alert.duration).toBeCloseTo(CHASE.broomWindup, 5);

    // 2. Stand still when stomp lands -> caught by stomp & restored to snapshot
    const simHit = new Simulation();
    const logHit: Log = [];
    waitUntil(simHit, (s) => s.state.worker.phase.id === 'watch-crossing', 60 * 60, logHit);
    drive(simHit, [{ x: -11.5, z: 8.8 }, { x: -2.0, z: 8.75 }], {
      log: logHit,
      allowDetection: true,
      stopWhen: (s) => s.state.alert.mode !== 'patrol',
    });
    waitUntil(simHit, (s) => s.state.alert.mode === 'windup', 60 * 12, logHit);
    expect(simHit.state.alert.attackKind).toBe('stomp');
    // Don't move: stomp lands and catches the rat
    waitUntil(simHit, (s) => s.state.detections > 0, 60 * 3, logHit);
    const hitStrike = logHit.find((e) => e.type === 'attackStrike');
    expect(hitStrike && hitStrike.type === 'attackStrike' && hitStrike.kind).toBe('stomp');
    expect(hitStrike && hitStrike.type === 'attackStrike' && hitStrike.hit).toBe(true);
    expect(logHit.some((e) => e.type === 'caught' && e.kind === 'stomp')).toBe(true);
    // After brief caught freeze, snapshot is restored cleanly
    waitUntil(simHit, (s) => s.state.alert.mode === 'patrol', 60 * 3, logHit);
    expect(logHit.some((e) => e.type === 'detected')).toBe(true);
  });

  it('solid cupboard corner blocks broom swat and stomp hits, and broomSweepFan matches pointInAttackZone', () => {
    const level = getLevel();
    const corner = { x: CUPBOARD.footprint.maxX, z: CUPBOARD.footprint.maxZ }; // (10, 7)
    // Worker standing just in front-west of the bread-side cupboard corner, swinging northeast toward the corner
    const attackPos: Vec2 = { x: 9.1, z: 8.0 };
    const attackYaw = -Math.PI / 4; // facing toward (+x, -z) across the cupboard corner

    // A point in front of the cupboard (clear LOS, within broom & stomp range): HIT
    const exposedPoint: Vec2 = { x: 10.1, z: 7.4 };
    expect(pointInAttackZone('broom', attackPos, attackYaw, exposedPoint, level.sightBlockers)).toBe(true);
    expect(pointInAttackZone('stomp', attackPos, attackYaw, exposedPoint, level.sightBlockers)).toBe(true);

    // A point tucked behind the cupboard corner (within broomRange 4.1 and stompRadius 2.15, but blocked by cupboard wood!): BLOCKED
    const behindCornerClose: Vec2 = { x: 10.3, z: 6.5 };
    expect(Math.hypot(behindCornerClose.x - attackPos.x, behindCornerClose.z - attackPos.z)).toBeLessThan(CHASE.stompRadius);
    expect(pointInAttackZone('stomp', attackPos, attackYaw, behindCornerClose, level.sightBlockers)).toBe(false);
    expect(pointInAttackZone('broom', attackPos, attackYaw, behindCornerClose, level.sightBlockers)).toBe(false);

    const behindCornerMid: Vec2 = { x: 10.6, z: 5.8 };
    expect(Math.hypot(behindCornerMid.x - attackPos.x, behindCornerMid.z - attackPos.z)).toBeLessThan(CHASE.broomRange);
    expect(pointInAttackZone('broom', attackPos, attackYaw, behindCornerMid, level.sightBlockers)).toBe(false);

    // Verify broomSweepFan clips cleanly against cupboard/furniture faces and agrees with pointInAttackZone
    const fan = broomSweepFan(attackPos, attackYaw, level.sightBlockers, 240);
    // No vertex of the broom fan may penetrate the interior of the cupboard
    for (const pt of fan) {
      expect(
        pointInRect(pt, {
          minX: CUPBOARD.footprint.minX + 0.02,
          maxX: CUPBOARD.footprint.maxX - 0.02,
          minZ: CUPBOARD.footprint.minZ + 0.02,
          maxZ: CUPBOARD.footprint.maxZ - 0.02,
        }),
      ).toBe(false);
    }

    let mismatches = 0;
    let hits = 0;
    let misses = 0;
    for (let dx = -3; dx <= 3; dx += 0.25) {
      for (let dz = -3; dz <= 3; dz += 0.25) {
        const p = { x: corner.x + dx, z: corner.z + dz };
        if (pointInRect(p, CUPBOARD.footprint)) continue;
        const inZone = pointInAttackZone('broom', attackPos, attackYaw, p, level.sightBlockers);
        const inFan = pointInPolygon(p, fan);
        if (inZone) hits++;
        else misses++;
        if (inZone !== inFan && distToPolygonEdge(p, fan) > 0.14) mismatches++;
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(misses).toBeGreaterThan(0);
    expect(mismatches).toBe(0);
  });

  it('broom tests each part of the arc progressively as the sweep moves, keeping solid-cover protection', () => {
    const level = getLevel();
    // 1. Pure slice math: starting side (-50 deg) hits early, far edge (+50 deg) hits only late, cover stays blocked
    const origin: Vec2 = { x: 0, z: 10.0 };
    const yaw = 0; // facing +x; starting side is -z (-58 deg), far side is +z (+58 deg)
    const r = 3.0;
    const startEdge: Vec2 = { x: origin.x + Math.cos(-0.87) * r, z: origin.z + Math.sin(-0.87) * r }; // ~-50 deg
    const farEdge: Vec2 = { x: origin.x + Math.cos(0.87) * r, z: origin.z + Math.sin(0.87) * r }; // ~+50 deg

    expect(pointInBroomSweepSlice(origin, yaw, 0, 0.15, startEdge, level.sightBlockers)).toBe(true);
    expect(pointInBroomSweepSlice(origin, yaw, 0.85, 1.0, startEdge, level.sightBlockers)).toBe(false);

    expect(pointInBroomSweepSlice(origin, yaw, 0, 0.15, farEdge, level.sightBlockers)).toBe(false);
    expect(pointInBroomSweepSlice(origin, yaw, 0.4, 0.55, farEdge, level.sightBlockers)).toBe(false);
    expect(pointInBroomSweepSlice(origin, yaw, 0.85, 1.0, farEdge, level.sightBlockers)).toBe(true);

    // Solid cupboard corner stays blocked across the full sweep (0 -> 1)
    const cornerOrigin: Vec2 = { x: 9.1, z: 8.0 };
    const behindCorner: Vec2 = { x: 10.3, z: 6.5 };
    expect(pointInBroomSweepSlice(cornerOrigin, -Math.PI / 4, 0, 1, behindCorner, level.sightBlockers)).toBe(false);

    // 2. Live Simulation: rat at far edge (+50 deg) is NOT caught when strike starts on the starting side (-58 deg)
    const setupBroomStrike = () => {
      const sim = new Simulation();
      const a = sim.state.alert;
      sim.state.worker = { ...sim.state.worker, pos: { x: 0, z: 9.5 }, yaw: 0 };
      a.mode = 'windup';
      a.attackKind = 'broom';
      a.attackPos = { x: 0, z: 9.5 };
      a.attackYaw = 0;
      a.attackHit = false;
      a.sweepProgress = 0;
      a.timer = SIM.dt; // 1 tick left in windup
      a.duration = CHASE.broomWindup;
      // Place rat at far edge (+50 deg, dist 3.0) in open floor
      sim.state.rat.pos = { x: Math.cos(0.87) * 3.0, z: 9.5 + Math.sin(0.87) * 3.0 };
      return sim;
    };

    // Case A: rat stands still at far edge -> NOT caught at start of strike, caught only once sweep reaches far edge
    const simHold = setupBroomStrike();
    const logHold: Log = [];
    step(simHold, {}, logHold); // ends windup -> enters strike at sweepProgress = 0
    expect(simHold.state.alert.mode).toBe('strike');
    expect(simHold.state.alert.sweepProgress).toBe(0);
    expect(simHold.state.detections).toBe(0);
    // First 3 ticks of strike (u <= ~0.36): broom is still on starting side -> rat at far edge MUST NOT be caught yet!
    stepN(simHold, 3, {}, logHold);
    expect(simHold.state.detections).toBe(0);
    expect(simHold.state.alert.caughtTimer).toBe(0);
    // Continue remaining strike ticks -> broom reaches far edge and catches the rat
    stepN(simHold, 8, {}, logHold);
    expect(simHold.state.detections).toBe(1);
    expect(simHold.state.alert.sweepProgress).toBeGreaterThan(0.75);
    expect(logHold.some((e) => e.type === 'caught' && e.kind === 'broom')).toBe(true);

    // Case B: rat at far edge sprints further past +58 deg as strike starts -> escapes cleanly before broom arrives!
    const simEscape = setupBroomStrike();
    const logEscape: Log = [];
    step(simEscape, {}, logEscape); // enters strike
    expect(simEscape.state.alert.mode).toBe('strike');
    // Sprint straight +z (out past the +58 deg far edge) for the entire strike duration
    stepN(simEscape, 12, { move: { x: 0, z: 1 }, sprint: true }, logEscape);
    expect(simEscape.state.detections).toBe(0);
    expect(simEscape.state.alert.mode).toBe('recover');
    const missEvt = logEscape.find((e) => e.type === 'attackStrike');
    expect(missEvt && missEvt.type === 'attackStrike' && missEvt.kind).toBe('broom');
    expect(missEvt && missEvt.type === 'attackStrike' && missEvt.hit).toBe(false);
  });
});
