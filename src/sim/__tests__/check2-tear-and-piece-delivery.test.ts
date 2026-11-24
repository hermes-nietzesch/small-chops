import { describe, expect, it } from 'vitest';
import { TEAR, THROATS } from '../../config';
import { Simulation, prompts } from '../sim';
import { BREAD_TO_NEST_TUNNEL, type Log, drive, fetchHeelIntoBreadPocket, jamHeelAtBreadThroat, push, step, stepN } from './helpers';

const TEAR_STEPS = Math.round(TEAR.holdDuration * 60);

function readySnag(sim: Simulation, log: Log) {
  fetchHeelIntoBreadPocket(sim, log);
  jamHeelAtBreadThroat(sim, log);
  step(sim, {}, log); // become stationary
  expect(sim.state.snagThroat).toBe('bread');
  expect(prompts(sim.state)).toContain('tear');
}

describe('Build check 2: partial tear cancel, complete tear, gap delivery, one delivery per run', () => {
  it('cancels a partial tear on release, movement, drop and pause', () => {
    const sim = new Simulation();
    const log: Log = [];
    readySnag(sim, log);

    // release early
    stepN(sim, 10, { tear: true }, log);
    expect(sim.state.tear.progress).toBeGreaterThan(0.1);
    step(sim, {}, log);
    expect(sim.state.tear.progress).toBe(0);
    expect(log.at(-1)).toEqual({ type: 'tearCancel', reason: 'release' });
    expect(sim.state.food.portion).toBe('heel');

    // movement cancels (pushing into the snag counts as movement input)
    stepN(sim, 10, { tear: true }, log);
    step(sim, { tear: true, move: { x: -1, z: 0 } }, log);
    expect(sim.state.tear.progress).toBe(0);
    expect(log.filter((e) => e.type === 'tearCancel').at(-1)).toEqual({ type: 'tearCancel', reason: 'move' });
    // holding R after a cancel does not silently restart: a fresh press is required
    stepN(sim, 40, { tear: true }, log);
    expect(sim.state.food.portion).toBe('heel');
    expect(sim.state.tear.progress).toBe(0);
    step(sim, {}, log);

    // drop cancels
    stepN(sim, 10, { tear: true }, log);
    step(sim, { tear: true, interact: true }, log);
    expect(sim.state.food.held).toBe(false);
    expect(sim.state.tear.progress).toBe(0);
    expect(log.filter((e) => e.type === 'tearCancel').at(-1)).toEqual({ type: 'tearCancel', reason: 'drop' });
    step(sim, { interact: true }, log); // re-pick up
    expect(sim.state.food.held).toBe(true);
    push(sim, { x: -1, z: 0 }, 30, log);
    step(sim, {}, log);
    expect(sim.state.snagThroat).toBe('bread');

    // pause cancels
    stepN(sim, 10, { tear: true }, log);
    sim.setPaused(true);
    expect(sim.state.tear.progress).toBe(0);
    expect(sim.state.events.at(-1)).toEqual({ type: 'tearCancel', reason: 'pause' });
    sim.setPaused(false);
    expect(sim.state.food.portion).toBe('heel');
  });

  it('completes a 0.5 s stationary tear, leaves the remainder as scenery, delivers the piece through the gap exactly once', () => {
    const sim = new Simulation();
    const log: Log = [];
    readySnag(sim, log);
    // a partial attempt first
    stepN(sim, 12, { tear: true }, log);
    step(sim, {}, log);
    expect(sim.state.food.portion).toBe('heel');

    const heelPos = { ...sim.state.food.pos };
    stepN(sim, TEAR_STEPS - 1, { tear: true }, log);
    expect(sim.state.food.portion).toBe('heel');
    step(sim, { tear: true }, log);
    expect(sim.state.food.portion).toBe('piece');
    expect(sim.state.food.held).toBe(true);
    expect(sim.state.remainder).not.toBeNull();
    expect(sim.state.remainder!.pos).toEqual(heelPos);
    expect(log.filter((e) => e.type === 'tearComplete').length).toBe(1);
    expect(sim.state.lastCommit.reason).toBe('tear'); // torn in cover with rat and piece safe
    // the remainder is not interactive
    expect(prompts(sim.state)).toEqual(['drop']);

    // the piece clears the same opening: carry it through the tunnel to the nest
    const remainderBefore = { ...sim.state.remainder! };
    drive(sim, BREAD_TO_NEST_TUNNEL, { log });
    expect(sim.state.mode).toBe('delivered');
    expect(sim.state.deliveredPortion).toBe('piece');
    expect(sim.state.deliveries).toBe(1);
    expect(sim.state.remainder).toEqual(remainderBefore);
    expect(sim.state.remainder!.pos.x).toBeGreaterThan(THROATS.bread.x);

    // nothing further happens after delivery: no second delivery, no checkpoint
    const commits = sim.state.commits;
    for (let i = 0; i < 120; i++) {
      const ev = step(sim, { move: { x: 0, z: -1 }, interact: i % 10 === 0, tear: true });
      expect(ev).toEqual([]);
    }
    expect(sim.state.deliveries).toBe(1);
    expect(sim.state.commits).toBe(commits);
    expect(log.filter((e) => e.type === 'delivered').length).toBe(1);
  });
});
