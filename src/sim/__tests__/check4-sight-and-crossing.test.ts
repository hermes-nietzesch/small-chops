import { describe, expect, it } from 'vitest';
import { CARRY_SPEED, CROSSING, CUPBOARD, POCKETS, SIM, VISION, type Vec2, patrolCycleDuration } from '../../config';
import { getLevel } from '../level';
import { visibilityFan, workerCanSee, workerPoseAt } from '../worker';
import { Simulation } from '../sim';
import { type Log, drive, fetchHeelIntoBreadPocket, waitUntil } from './helpers';
import { pointInRect } from '../geometry';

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

const level = getLevel();
const insideStatic = (p: Vec2) => level.statics.some((r) => pointInRect(p, r));

describe('Build check 4: solid cover blocks sight; overlay matches detection; whole-heel crossing window', () => {
  it('both covered volumes and the tunnel are never visible at any point of the patrol', () => {
    for (let t = 0; t < patrolCycleDuration; t += 0.05) {
      const pose = workerPoseAt(t);
      for (const pocket of [...POCKETS.nest.rects, ...POCKETS.bread.rects, CUPBOARD.voidRect]) {
        for (let x = pocket.minX + 0.5; x <= pocket.maxX - 0.5 + 1e-9; x += 0.25) {
          for (let z = pocket.minZ + 0.5; z <= pocket.maxZ - 0.5 + 1e-9; z += 0.25) {
            const p = { x, z };
            if (insideStatic(p)) continue;
            if (workerCanSee(pose, p, level.sightBlockers)) throw new Error(`visible pocket point (${x},${z}) at t=${t.toFixed(2)}`);
          }
        }
      }
    }
  });

  it('sight overlay agrees with detection at both cupboard corners (around-the-corner check)', () => {
    const corners: Vec2[] = [
      { x: CUPBOARD.footprint.minX, z: CUPBOARD.footprint.maxZ },
      { x: CUPBOARD.footprint.maxX, z: CUPBOARD.footprint.maxZ },
    ];
    let mismatches = 0;
    let samples = 0;
    const seenAt = [0, 0];
    const hiddenAt = [0, 0];
    for (let t = 0; t < patrolCycleDuration; t += 0.1) {
      const pose = workerPoseAt(t);
      const fan = visibilityFan(pose, level.sightBlockers, 720);
      corners.forEach((c, ci) => {
        for (let dx = -3; dx <= 3; dx += 0.25) {
          for (let dz = -3; dz <= 3; dz += 0.25) {
            const p = { x: c.x + dx, z: c.z + dz };
            if (insideStatic(p) || pointInRect(p, CUPBOARD.footprint)) continue;
            const seen = workerCanSee(pose, p, level.sightBlockers);
            const inFan = pointInPolygon(p, fan);
            samples++;
            if (seen) seenAt[ci]++;
            else hiddenAt[ci]++;
            if (seen !== inFan && distToPolygonEdge(p, fan) > 0.15) mismatches++;
          }
        }
      });
    }
    expect(samples).toBeGreaterThan(1000);
    expect(mismatches).toBe(0);
    // meaningful: each corner has exposed and covered samples
    expect(seenAt[0]).toBeGreaterThan(0);
    expect(seenAt[1]).toBeGreaterThan(0);
    expect(hiddenAt[0]).toBeGreaterThan(0);
    expect(hiddenAt[1]).toBeGreaterThan(0);
  });

  it('the strip next to each cupboard corner is exposed during the watch but the side behind it is covered', () => {
    const watchT = 3.0 + 0.5 + 0.8 + 1.5;
    const pose = workerPoseAt(watchT);
    expect(pose.phase.id).toBe('watch-crossing');
    // in front of the corners: exposed
    expect(workerCanSee(pose, { x: -7.5, z: 8.2 }, level.sightBlockers)).toBe(true);
    expect(workerCanSee(pose, { x: 7.0, z: 8.2 }, level.sightBlockers)).toBe(true);
    // just around the corners, along the cupboard sides: covered by solid wood
    expect(workerCanSee(pose, { x: -10.6, z: 6.0 }, level.sightBlockers)).toBe(false);
    expect(workerCanSee(pose, { x: 10.6, z: 6.0 }, level.sightBlockers)).toBe(false);
    // range/angle limits are respected
    expect(VISION.range).toBeGreaterThan(20);
  });

  it('a boot plants and pivots before the worker faces the crossing', () => {
    const ids: string[] = [];
    for (let t = 0; t < patrolCycleDuration; t += 0.05) {
      const id = workerPoseAt(t).phase.id;
      if (ids.at(-1) !== id) ids.push(id);
    }
    const w = ids.indexOf('watch-crossing');
    expect(ids.slice(w - 2, w)).toEqual(['boot-plant', 'pivot-to-crossing']);
  });

  it('after waiting for the turn in Bread Pocket, the whole heel crosses at 65% speed with time to spare', () => {
    const sim = new Simulation();
    const log: Log = [];
    fetchHeelIntoBreadPocket(sim, log);
    // wait in the covered decision point through the next watch, until the worker turns away
    waitUntil(sim, (s) => s.state.worker.phase.id === 'watch-crossing', 60 * 60);
    waitUntil(sim, (s) => s.state.worker.phase.id === 'pivot-to-hearth', 60 * 10);
    const tStart = sim.state.patrolTime;
    let maxSpeed = 0;
    drive(sim, CROSSING.routeBreadToNest, {
      log,
      stopWhen: (s) => {
        maxSpeed = Math.max(maxSpeed, s.state.rat.speed);
        return false;
      },
    });
    const elapsed = sim.state.patrolTime - tStart;
    expect(sim.state.mode).toBe('delivered');
    expect(sim.state.deliveredPortion).toBe('heel');
    expect(sim.state.detections).toBe(0);
    expect(maxSpeed).toBeLessThanOrEqual(SIM.ratSpeed * CARRY_SPEED.heel + 1e-6);
    expect(maxSpeed).toBeGreaterThan(SIM.ratSpeed * CARRY_SPEED.heel * 0.95);

    // Find when the strip next becomes visible again (the next watch) and require a margin.
    const strip: Vec2[] = [];
    for (let x = -8; x <= 9; x += 0.5) strip.push({ x, z: 8.8 });
    let tDanger = tStart + 0.01;
    // skip the tail of the current pivot (worker still turning away)
    while (strip.some((p) => workerCanSee(workerPoseAt(tDanger), p, level.sightBlockers))) tDanger += 0.01;
    const windowOpen = tDanger;
    while (!strip.some((p) => workerCanSee(workerPoseAt(tDanger), p, level.sightBlockers))) tDanger += 0.01;
    const window = tDanger - windowOpen;
    expect(window - (elapsed - (windowOpen - tStart))).toBeGreaterThan(CROSSING.minSafetyMargin);
  });
});
