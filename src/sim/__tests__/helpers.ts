import { type Vec2 } from '../../config';
import { NO_INPUT, type SimEvent, type SimInput, Simulation } from '../sim';

export type Log = SimEvent[];

export function step(sim: Simulation, input: Partial<SimInput> = {}, log?: Log): SimEvent[] {
  const ev = sim.step({ ...NO_INPUT, ...input });
  if (log) log.push(...ev);
  return [...ev];
}

export function stepN(sim: Simulation, n: number, input: Partial<SimInput> = {}, log?: Log) {
  for (let i = 0; i < n; i++) step(sim, input, log);
}

/** Step with no input until the predicate holds. */
export function waitUntil(sim: Simulation, pred: (s: Simulation) => boolean, maxSteps = 60 * 120, log?: Log): number {
  for (let i = 0; i < maxSteps; i++) {
    if (pred(sim)) return i;
    step(sim, {}, log);
  }
  throw new Error('waitUntil timed out at patrol t=' + sim.state.patrolTime.toFixed(2));
}

/**
 * Steer the rat toward each waypoint in turn at full input.
 * Throws if it stalls or a detection occurs (unless allowed).
 */
export function drive(
  sim: Simulation,
  points: Vec2[],
  opts: { tol?: number; maxSteps?: number; log?: Log; allowDetection?: boolean; stopWhen?: (s: Simulation) => boolean } = {},
): number {
  const tol = opts.tol ?? 0.25;
  const maxSteps = opts.maxSteps ?? 60 * 60;
  let steps = 0;
  const det0 = sim.state.detections;
  for (const p of points) {
    let stall = 0;
    let last = { ...sim.state.rat.pos };
    while (true) {
      if (opts.stopWhen && opts.stopWhen(sim)) return steps;
      const r = sim.state.rat.pos;
      const dx = p.x - r.x;
      const dz = p.z - r.z;
      const d = Math.hypot(dx, dz);
      if (d < tol) break;
      step(sim, { move: { x: dx / d, z: dz / d } }, opts.log);
      steps++;
      if (sim.state.mode !== 'playing') return steps;
      if (!opts.allowDetection && sim.state.detections !== det0) {
        throw new Error(`detected while driving to (${p.x},${p.z}) at patrol t=${sim.state.patrolTime.toFixed(2)}`);
      }
      const moved = Math.hypot(sim.state.rat.pos.x - last.x, sim.state.rat.pos.z - last.z);
      last = { ...sim.state.rat.pos };
      stall = moved < 1e-4 ? stall + 1 : 0;
      if (stall > 30) throw new Error(`stalled at (${r.x.toFixed(2)},${r.z.toFixed(2)}) heading to (${p.x},${p.z})`);
      if (steps > maxSteps) throw new Error('drive exceeded max steps');
    }
  }
  return steps;
}

/** Push in a fixed direction for n steps. */
export function push(sim: Simulation, dir: Vec2, n: number, log?: Log) {
  const l = Math.hypot(dir.x, dir.z);
  stepN(sim, n, { move: { x: dir.x / l, z: dir.z / l } }, log);
}

export const NEST_TO_BREAD_TUNNEL: Vec2[] = [
  { x: -12.5, z: 4.0 },
  { x: -8.0, z: 4.0 },
  { x: 8.0, z: 4.0 },
  { x: 12.0, z: 4.0 },
  { x: 12.5, z: 6.5 },
];

export const BREAD_TO_NEST_TUNNEL: Vec2[] = [
  { x: 8.0, z: 4.0 },
  { x: -8.0, z: 4.0 },
  { x: -11.5, z: 4.0 },
  { x: -13.0, z: 2.0 },
  { x: -13.0, z: -2.0 },
];

/** True during the long safe window after the worker has turned away from the crossing. */
export const inSafeWindow = (sim: Simulation) => {
  const id = sim.state.worker.phase.id;
  return id === 'walk-to-hearth' && sim.state.worker.phaseT < 0.2;
};

/** From the start, go through the tunnel to Bread Pocket, wait for the turn, grab the heel and drag it into the pocket. */
export function fetchHeelIntoBreadPocket(sim: Simulation, log?: Log) {
  drive(sim, NEST_TO_BREAD_TUNNEL, { log });
  waitUntil(sim, inSafeWindow, 60 * 60, log);
  drive(sim, [{ x: 11.5, z: 8.8 }, { x: 7.2, z: 8.8 }], { log, stopWhen: (s) => canReach(s) });
  step(sim, { interact: true }, log);
  if (!sim.state.food.held) throw new Error('pickup failed');
  drive(sim, [{ x: 12.0, z: 8.8 }, { x: 13.0, z: 6.0 }, { x: 13.0, z: 4.5 }], { log });
  // let the heel settle fully inside
  push(sim, { x: 0, z: -1 }, 20, log);
}

import { canPickUp } from '../sim';
const canReach = (s: Simulation) => canPickUp(s.state);

/** With the heel held inside Bread Pocket, jam it against the bread-side throat at an angle. */
export function jamHeelAtBreadThroat(sim: Simulation, log?: Log) {
  drive(sim, [{ x: 13.5, z: 6.0 }], { log });
  // approach at an angle toward the throat mouth
  drive(sim, [{ x: 10.6, z: 4.6 }], { log, tol: 0.3 });
  push(sim, { x: -1, z: -0.25 }, 90, log);
}
