import { describe, expect, it } from 'vitest';
import { SIM, type Vec2 } from '../../config';
import { EVENING2, Evening2Simulation, clothSurfaceYAt, evening2Prompts } from '../evening2';
import { type SimInput } from '../sim';

function step(sim: Evening2Simulation, partial: Partial<SimInput> = {}) {
  return sim.step({
    move: partial.move ?? { x: 0, z: 0 },
    interact: partial.interact ?? false,
    tear: partial.tear ?? false,
    sprint: partial.sprint ?? false,
  });
}

function stepN(sim: Evening2Simulation, count: number, partial: Partial<SimInput> = {}) {
  for (let i = 0; i < count; i++) step(sim, partial);
}

function walkTo(sim: Evening2Simulation, target: Vec2, maxSteps = 500) {
  for (let i = 0; i < maxSteps; i++) {
    const dx = target.x - sim.state.rat.pos.x;
    const dz = target.z - sim.state.rat.pos.z;
    const d = Math.hypot(dx, dz);
    if (d <= 0.18) {
      step(sim);
      return;
    }
    step(sim, { move: { x: dx / d, z: dz / d }, sprint: true });
  }
  throw new Error(`walkTo timed out at (${sim.state.rat.pos.x.toFixed(2)}, ${sim.state.rat.pos.z.toFixed(2)}) -> (${target.x}, ${target.z})`);
}

describe('Build check 8: Evening 2 blocked shortcut, stranded rat, cloth ramp, and safe-pocket rescue', () => {
  it('blocks Nest shortcut, reveals objective + stranded companion on approach, and detours around to east drop', () => {
    const sim = new Evening2Simulation();
    expect(sim.state.objectiveRevealed).toBe(false);
    expect(sim.state.companion.phase).toBe('waiting');

    // Push east toward the blocked Nest cupboard throat
    walkTo(sim, { x: -12.2, z: 4.0 });
    for (let i = 0; i < 90; i++) step(sim, { move: { x: 1, z: 0 } });
    // Blocked west of the pushed board
    expect(sim.state.rat.pos.x).toBeLessThanOrEqual(EVENING2.boardRect.minX - 0.45);
    expect(sim.state.objectiveRevealed).toBe(true);

    // Let companion finish walking to the west drop
    stepN(sim, 90);
    expect(sim.state.companion.phase).toBe('at_west_drop');
    expect(sim.state.companion.y).toBeCloseTo(EVENING2.ledgeHeight, 2);

    // Detour around the cupboard front into Bread Pocket and enter east throat
    walkTo(sim, { x: -12.5, z: 8.8 });
    walkTo(sim, { x: 12.5, z: 8.8 });
    walkTo(sim, { x: 12.2, z: 4.0 });
    walkTo(sim, { x: 0.3, z: 4.0 });

    stepN(sim, 90);
    expect(sim.state.companion.phase).toBe('at_east_drop');
    expect(sim.state.companion.pos.x).toBeCloseTo(-2.55, 1);
  });

  it('allows biting, backward-pulling, releasing [E], deploying cloth ramp, climbing down, and reaching cover together', () => {
    const sim = new Evening2Simulation();
    walkTo(sim, { x: -12.2, z: 4.0 });
    walkTo(sim, { x: -12.5, z: 8.8 });
    walkTo(sim, { x: 12.5, z: 8.8 });
    walkTo(sim, { x: 12.2, z: 4.0 });
    walkTo(sim, { x: -0.25, z: 4.0 });
    step(sim);

    expect(evening2Prompts(sim.state)).toEqual(['biteCloth']);

    // Bite cloth -> rat faces west (-x) onto loose cloth tip
    const evPickup = step(sim, { interact: true });
    expect(evPickup.some((e) => e.type === 'pickupCloth')).toBe(true);
    expect(sim.state.cloth.held).toBe(true);
    expect(Math.cos(sim.state.rat.heading)).toBeLessThan(-0.8);
    expect(evening2Prompts(sim.state)).toEqual(['releaseCloth']);

    // Release immediately on E and walk freely, then re-bite
    step(sim, { interact: true });
    expect(sim.state.cloth.held).toBe(false);
    step(sim, { interact: true });
    expect(sim.state.cloth.held).toBe(true);

    // Pull backward (+x) until cloth deploys across the east ledge
    let deployed = false;
    for (let i = 0; i < 180; i++) {
      const ev = step(sim, { move: { x: 1, z: 0 } });
      if (!deployed) {
        expect(Math.cos(sim.state.rat.heading)).toBeLessThan(-0.7);
      }
      if (ev.some((e) => e.type === 'clothDeployed')) {
        deployed = true;
        break;
      }
    }
    expect(deployed).toBe(true);
    expect(sim.state.cloth.deployed).toBe(true);
    expect(sim.state.cloth.held).toBe(false);
    expect(sim.state.companion.phase).toBe('climbing_down');

    // Lead player into Bread Pocket while companion descends the cloth ramp & follows into cover
    const yMid = clothSurfaceYAt(-0.4, sim.state.cloth.tip.x);
    expect(yMid).toBeGreaterThan(0.05);
    expect(yMid).toBeLessThan(EVENING2.ledgeHeight);

    walkTo(sim, { x: 13.0, z: 4.0 });
    let rescued = false;
    for (let i = 0; i < 420; i++) {
      const ev = step(sim);
      if (ev.some((e) => e.type === 'rescued')) {
        rescued = true;
        break;
      }
    }
    expect(rescued).toBe(true);
    expect(sim.state.mode).toBe('rescued');
    expect(sim.state.companion.phase).toBe('following');
    expect(sim.state.companion.y).toBe(0);

    // Reset restores blocked initial state cleanly
    sim.reset();
    expect(sim.state.mode).toBe('playing');
    expect(sim.state.objectiveRevealed).toBe(false);
    expect(sim.state.companion.phase).toBe('waiting');
    expect(sim.state.cloth.deployed).toBe(false);
    expect(sim.state.time).toBe(0);
    expect(SIM.dt).toBeGreaterThan(0);
  });
});
