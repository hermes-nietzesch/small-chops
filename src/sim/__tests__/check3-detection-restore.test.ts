import { describe, expect, it } from 'vitest';
import { TEAR } from '../../config';
import { Simulation, type SimState, isSafe, ratPocket } from '../sim';
import { type Log, drive, fetchHeelIntoBreadPocket, jamHeelAtBreadThroat, step, stepN, waitUntil, inSafeWindow } from './helpers';

/** Mission food must exist exactly once: one food entity, never duplicated, and the remainder is never mission food. */
function assertFoodOnce(s: SimState) {
  const keys = Object.keys(s).filter((k) => k === 'food');
  expect(keys.length).toBe(1);
  expect(['heel', 'piece']).toContain(s.food.portion);
  if (s.food.portion === 'heel') expect(s.remainder).toBeNull();
  else expect(s.remainder).not.toBeNull();
}

const watching = (sim: Simulation) => sim.state.worker.phase.id === 'boot-plant';

/** Wait for the worker to spot, chase down, strike/catch, and finish the caught impact restore. */
function waitUntilCaughtAndRestored(sim: Simulation, log?: Log) {
  waitUntil(sim, (s) => s.state.detections > 0 && s.state.alert.caughtTimer <= 0 && s.state.alert.mode === 'patrol', 60 * 25, log);
}

describe('Build check 3: exposed drop + caught by chasing worker restores last safe snapshot', () => {
  it('pre-tear: restores rat, heel and attachment; walking back alone keeps the earlier snapshot', () => {
    const sim = new Simulation();
    const log: Log = [];
    fetchHeelIntoBreadPocket(sim, log);
    expect(isSafe(sim.state)).toBe(true);
    expect(sim.state.lastCommit.reason).toBe('entry');
    const snap = structuredClone(sim.state.snapshot);
    expect(snap.food.held).toBe(true);
    expect(snap.food.portion).toBe('heel');

    // drag the heel into the exposed strip and drop it there (no checkpoint: food not safe)
    waitUntil(sim, inSafeWindow, 60 * 60, log);
    drive(sim, [{ x: 12.0, z: 8.8 }, { x: 3.0, z: 8.8 }], { log });
    const commitsBefore = sim.state.commits;
    step(sim, { interact: true }, log);
    expect(sim.state.food.held).toBe(false);
    expect(sim.state.commits).toBe(commitsBefore);
    const droppedAt = { ...sim.state.food.pos };

    // walk back into cover alone: snapshot preserved
    drive(sim, [{ x: 12.0, z: 8.8 }, { x: 13.0, z: 5.0 }], { log });
    expect(ratPocket(sim.state)).toBe('bread');
    expect(sim.state.commits).toBe(commitsBefore);
    expect(sim.state.snapshot).toEqual(snap);

    // step out, get spotted (triggers chase!), stand still to get chased down and stomped/swatted
    waitUntil(sim, watching, 60 * 60, log);
    drive(sim, [{ x: 12.0, z: 8.8 }, { x: 4.0, z: 8.5 }], {
      log,
      allowDetection: true,
      stopWhen: (s) => s.state.alert.mode !== 'patrol',
    });
    waitUntilCaughtAndRestored(sim, log);
    expect(log.filter((e) => e.type === 'spotted').length).toBe(1);
    expect(log.filter((e) => e.type === 'caught').length).toBe(1);
    expect(log.filter((e) => e.type === 'detected').length).toBe(1);

    const s = sim.state;
    expect(s.rat.pos).toEqual(snap.rat.pos);
    expect(s.food).toEqual(snap.food);
    expect(s.food.pos).not.toEqual(droppedAt);
    expect(s.remainder).toBeNull();
    expect(s.suspicion).toBe(0);
    expect(s.patrolTime).toBe(0);
    expect(s.worker.phase.id).toBe('worktop-work');
    expect(s.alert.mode).toBe('patrol');
    assertFoodOnce(s);
    // no checkpoint fires immediately from the restore itself
    const c = s.commits;
    stepN(sim, 5);
    expect(sim.state.commits).toBe(c);
  });

  it('post-tear: restores rat, piece attachment and remainder position', () => {
    const sim = new Simulation();
    const log: Log = [];
    fetchHeelIntoBreadPocket(sim, log);
    jamHeelAtBreadThroat(sim, log);
    step(sim, {}, log);
    stepN(sim, Math.round(TEAR.holdDuration * 60), { tear: true }, log);
    expect(sim.state.food.portion).toBe('piece');
    expect(sim.state.lastCommit.reason).toBe('tear');
    const snap = structuredClone(sim.state.snapshot);
    expect(snap.food.portion).toBe('piece');
    expect(snap.food.held).toBe(true);
    expect(snap.remainder).not.toBeNull();
    step(sim, {}, log);

    // carry the piece out into the strip and drop it; walk back alone
    waitUntil(sim, inSafeWindow, 60 * 60, log);
    drive(sim, [{ x: 12.5, z: 6.0 }, { x: 12.0, z: 8.8 }, { x: 2.0, z: 8.8 }], { log });
    step(sim, { interact: true }, log);
    expect(sim.state.food.held).toBe(false);
    drive(sim, [{ x: 12.0, z: 8.8 }, { x: 13.0, z: 5.0 }], { log });
    expect(sim.state.snapshot).toEqual(snap);

    waitUntil(sim, watching, 60 * 60, log);
    drive(sim, [{ x: 12.0, z: 8.8 }, { x: 4.0, z: 8.5 }], {
      log,
      allowDetection: true,
      stopWhen: (s) => s.state.alert.mode !== 'patrol',
    });
    waitUntilCaughtAndRestored(sim, log);

    const s = sim.state;
    expect(s.rat.pos).toEqual(snap.rat.pos);
    expect(s.food).toEqual(snap.food);
    expect(s.remainder).toEqual(snap.remainder);
    expect(s.suspicion).toBe(0);
    expect(s.worker.phase.id).toBe('worktop-work');
    expect(s.alert.mode).toBe('patrol');
    assertFoodOnce(s);
  });

  it('getting caught before any safe commit restores the start (intact heel at the bread source)', () => {
    const sim = new Simulation();
    const start = structuredClone(sim.state.snapshot);
    waitUntil(sim, watching, 60 * 60);
    drive(sim, [{ x: -11.5, z: 8.8 }, { x: -4, z: 8.5 }], {
      allowDetection: true,
      stopWhen: (s) => s.state.alert.mode !== 'patrol',
    });
    waitUntilCaughtAndRestored(sim);
    expect(sim.state.rat.pos).toEqual(start.rat.pos);
    expect(sim.state.food).toEqual(start.food);
    assertFoodOnce(sim.state);
  });
});
