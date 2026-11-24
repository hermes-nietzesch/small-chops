import { describe, expect, it } from 'vitest';
import { CARRY_SPEED, CROSSING, SIM, THROATS, breadSource } from '../../config';
import { Simulation, canPickUp, prompts } from '../sim';
import { type Log, drive, fetchHeelIntoBreadPocket, jamHeelAtBreadThroat, push, step, stepN, waitUntil, inSafeWindow } from './helpers';

describe('Build check 1: angled heel jam, reverse, drop, re-pickup, whole-heel delivery via open floor', () => {
  it('jams the whole heel at the lip and limits rat travel once taut', () => {
    const sim = new Simulation();
    const log: Log = [];
    fetchHeelIntoBreadPocket(sim, log);
    expect(sim.state.food.held).toBe(true);
    expect(sim.state.food.portion).toBe('heel');
    jamHeelAtBreadThroat(sim, log);
    const s = sim.state;
    expect(s.snagThroat).toBe('bread');
    expect(log.some((e) => e.type === 'snag')).toBe(true);
    expect(log.some((e) => e.type === 'crumbs')).toBe(true);
    // the heel stays outside the cupboard face, the rat is inside the throat
    expect(s.food.pos.x).toBeGreaterThan(THROATS.bread.x + 0.3);
    expect(s.rat.pos.x).toBeLessThan(THROATS.bread.x);
    // pushing further does not move the rat or the heel forward
    const ratX = s.rat.pos.x;
    const heelX = s.food.pos.x;
    push(sim, { x: -1, z: 0 }, 60);
    expect(sim.state.rat.pos.x).toBeGreaterThan(ratX - 0.02);
    expect(sim.state.food.pos.x).toBeGreaterThan(heelX - 0.02);
    expect(sim.state.linkDistance).toBeLessThanOrEqual(1.3 + 0.25 + 1e-6);
    // stationary: tear prompt appears; while pushing it does not
    step(sim);
    expect(prompts(sim.state)).toEqual(['drop', 'tear']);
    push(sim, { x: -1, z: 0 }, 1);
    expect(prompts(sim.state)).toEqual(['drop']);
  });

  it('reverses on the very next input, drops, re-picks up, then drags the whole heel home around the front', () => {
    const sim = new Simulation();
    const log: Log = [];
    fetchHeelIntoBreadPocket(sim, log);
    jamHeelAtBreadThroat(sim, log);
    expect(sim.state.snagThroat).toBe('bread');

    // Reverse: the very next step moves the rat back out.
    const x0 = sim.state.rat.pos.x;
    step(sim, { move: { x: 1, z: 0 } });
    expect(sim.state.rat.pos.x).toBeGreaterThan(x0 + SIM.ratSpeed * CARRY_SPEED.heel * SIM.dt * 0.9);
    push(sim, { x: 1, z: 0 }, 20);

    // Re-jam then drop on the next input.
    push(sim, { x: -1, z: 0 }, 60);
    expect(sim.state.snagThroat).toBe('bread');
    step(sim, { interact: true }, log);
    expect(sim.state.food.held).toBe(false);
    expect(log.filter((e) => e.type === 'drop').length).toBe(1);
    // free to walk on into the tunnel at full speed
    const xr = sim.state.rat.pos.x;
    step(sim, { move: { x: -1, z: 0 } });
    expect(sim.state.rat.pos.x).toBeLessThan(xr - SIM.ratSpeed * SIM.dt * 0.9);
    push(sim, { x: 1, z: 0 }, 6);
    expect(canPickUp(sim.state)).toBe(true);
    expect(prompts(sim.state)).toEqual(['pickup']);
    step(sim, { interact: true }, log);
    expect(sim.state.food.held).toBe(true);
    expect(sim.state.food.portion).toBe('heel');

    // Pull it back into the pocket, wait for the worker to turn away, then go round the open floor.
    drive(sim, [{ x: 13.5, z: 5.5 }], { log });
    waitUntil(sim, inSafeWindow, 60 * 60, log);
    drive(sim, CROSSING.routeBreadToNest, { log });
    expect(sim.state.mode).toBe('delivered');
    expect(sim.state.deliveredPortion).toBe('heel');
    expect(sim.state.deliveries).toBe(1);
    expect(sim.state.detections).toBe(0);
    expect(sim.state.remainder).toBeNull();
    expect(log.filter((e) => e.type === 'delivered').length).toBe(1);
  });

  it('heel rests at the bread source outside Bread Pocket at start', () => {
    const sim = new Simulation();
    expect(sim.state.food.pos).toEqual({ x: breadSource.x, z: breadSource.z });
    stepN(sim, 1);
    expect(sim.state.food.held).toBe(false);
  });
});
