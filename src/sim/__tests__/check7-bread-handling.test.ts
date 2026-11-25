import { describe, expect, it } from 'vitest';
import { SIM, TEAR, THROATS } from '../../config';
import { wrapAngle } from '../geometry';
import { PIECE_MOUTH_OFFSET, Simulation, heelBitePoint, prompts } from '../sim';
import { fetchHeelIntoBreadPocket, jamHeelAtBreadThroat, push, step, stepN } from './helpers';

describe('Build check 7: two-portion bread handling (heel backward drag vs. mouth-held torn piece)', () => {
  it('turns rat toward nearest crust on heel pickup, walks backward facing bread on pull, and backs tail-first into snag', () => {
    const sim = new Simulation();
    fetchHeelIntoBreadPocket(sim);
    const s = sim.state;
    expect(s.food.held).toBe(true);
    expect(s.food.portion).toBe('heel');

    // Moving east (+x) away from bread while dragging: rat moves +x but faces the bread (-x)
    const beforeX = s.rat.pos.x;
    push(sim, { x: 1, z: 0 }, 40);
    expect(s.rat.pos.x).toBeGreaterThan(beforeX + 0.5);
    const biteAfterPull = heelBitePoint(s.rat.pos, s.food.pos, s.food.yaw);
    const angToBite = Math.atan2(biteAfterPull.z - s.rat.pos.z, biteAfterPull.x - s.rat.pos.x);
    expect(Math.abs(wrapAngle(s.rat.heading - angToBite))).toBeLessThan(0.2);
    // Rat faces opposite its +x travel direction (walking backward)
    expect(Math.cos(s.rat.heading)).toBeLessThan(-0.7);

    // Back tail-first into Bread Pocket cupboard throat until snag
    jamHeelAtBreadThroat(sim);
    step(sim); // stationary
    expect(s.snagThroat).toBe('bread');
    expect(prompts(s)).toEqual(['drop', 'tear']);
    expect(s.rat.pos.x).toBeLessThan(THROATS.bread.x);
    expect(s.food.pos.x).toBeGreaterThan(THROATS.bread.x);
    // Snout still faces outward (+x) toward the snagged crust when [Hold R] Tear appears
    expect(Math.cos(s.rat.heading)).toBeGreaterThan(0.8);
    const snagBite = heelBitePoint(s.rat.pos, s.food.pos, s.food.yaw);
    expect(Math.hypot(snagBite.x - s.rat.pos.x, snagBite.z - s.rat.pos.z)).toBeLessThanOrEqual(1.12);
  });

  it('tears piece into mouth, turns to carry it forward through tunnel, and releases either portion immediately on E', () => {
    const sim = new Simulation();
    fetchHeelIntoBreadPocket(sim);
    jamHeelAtBreadThroat(sim);
    step(sim);

    // Complete tear -> remainder stays at lip, torn piece rides in front of rat's teeth
    const heelPos = { ...sim.state.food.pos };
    stepN(sim, Math.round(TEAR.holdDuration * 60), { tear: true });
    expect(sim.state.food.portion).toBe('piece');
    expect(sim.state.food.held).toBe(true);
    expect(sim.state.remainder?.pos).toEqual(heelPos);
    expect(sim.state.linkDistance).toBeCloseTo(PIECE_MOUTH_OFFSET, 1);

    // Run west (-x) into the tunnel: rat turns forward (-x) with piece carried ahead of its snout
    push(sim, { x: -1, z: 0 }, 35);
    expect(Math.cos(sim.state.rat.heading)).toBeLessThan(-0.9);
    expect(sim.state.food.pos.x).toBeLessThan(sim.state.rat.pos.x - 0.5);

    // Pressing E releases the torn piece immediately so rat can bolt at full empty speed
    step(sim, { interact: true });
    expect(sim.state.food.held).toBe(false);
    const xBeforeFlee = sim.state.rat.pos.x;
    step(sim, { move: { x: -1, z: 0 } });
    expect(sim.state.rat.pos.x).toBeLessThan(xBeforeFlee - SIM.ratSpeed * SIM.dt * 0.9);
  });
});
