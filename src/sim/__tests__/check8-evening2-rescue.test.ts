import { describe, expect, it } from 'vitest';
import { POCKETS, SIM, type Vec2 } from '../../config';
import {
  EVENING2,
  Evening2Simulation,
  clothSurfaceYAt,
  clothUnrollFraction,
  evening2Prompts,
} from '../evening2';
import { angleOf, circleInUnion, dist } from '../geometry';
import { type SimInput } from '../sim';
import { pointInCoverVolume } from '../workerAI';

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
    if (d <= 0.2) {
      step(sim);
      return;
    }
    step(sim, { move: { x: dx / d, z: dz / d }, sprint: true });
  }
  throw new Error(`walkTo timed out at (${sim.state.rat.pos.x.toFixed(2)}, ${sim.state.rat.pos.z.toFixed(2)}) -> (${target.x}, ${target.z})`);
}

function deployClothAndReunite(sim: Evening2Simulation) {
  walkTo(sim, { x: -12.2, z: 4.0 });
  walkTo(sim, { x: -12.5, z: 8.8 });
  // Wait briefly if worker is looking toward the crossing before passing across to Bread Pocket
  for (let i = 0; i < 600; i++) {
    if (Math.cos(sim.state.worker.yaw) > 0.3 && sim.state.worker.pos.z > 20) break;
    step(sim);
  }
  walkTo(sim, { x: 12.5, z: 8.8 });
  walkTo(sim, { x: 12.2, z: 4.0 });
  walkTo(sim, { x: -0.35, z: 4.0 });
  step(sim);

  // Bite & pull cloth across the drop
  step(sim, { interact: true });
  for (let i = 0; i < 180; i++) {
    const ev = step(sim, { move: { x: 1, z: 0 } });
    if (ev.some((e) => e.type === 'clothDeployed')) break;
  }

  // Return into Bread Pocket cover & let companion paw-touch, climb down, and reunite beside player
  walkTo(sim, { x: 12.6, z: 4.2 });
  let reunited = false;
  for (let i = 0; i < 500; i++) {
    const ev = step(sim);
    if (ev.some((e) => e.type === 'reunionCheckpoint')) {
      reunited = true;
      break;
    }
  }
  if (!reunited) {
    throw new Error(
      `Failed to reunite in Bread Pocket (comp=${sim.state.companion.phase} at ${sim.state.companion.pos.x.toFixed(2)}, ${sim.state.companion.pos.z.toFixed(2)})`,
    );
  }
  return sim;
}

describe('Build check 8: Evening 2 cloth unroll, paw touch, Bread Pocket reunion checkpoint, and escorted crossing home', () => {
  it('blocks Nest shortcut, reveals objective + stranded companion on approach, and detours around to east drop', () => {
    const sim = new Evening2Simulation();
    expect(sim.state.objectiveRevealed).toBe(false);
    expect(sim.state.companion.phase).toBe('waiting');

    // Push east toward the blocked Nest cupboard throat
    walkTo(sim, { x: -12.2, z: 4.0 });
    for (let i = 0; i < 90; i++) step(sim, { move: { x: 1, z: 0 } });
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

  it('unrolls bunched cloth backward, places companion paws onto it, climbs down, and commits Bread Pocket reunion facing player', () => {
    const sim = new Evening2Simulation();
    walkTo(sim, { x: -12.2, z: 4.0 });
    walkTo(sim, { x: -12.5, z: 8.8 });
    walkTo(sim, { x: 12.5, z: 8.8 });
    walkTo(sim, { x: 12.2, z: 4.0 });
    walkTo(sim, { x: -0.35, z: 4.0 });
    step(sim);

    expect(clothUnrollFraction(sim.state.cloth.tip.x, sim.state.cloth.deployed)).toBeCloseTo(0, 2);
    expect(evening2Prompts(sim.state)).toEqual(['biteCloth']);

    // Bite cloth -> rat faces west (-x) onto narrow loose cloth tip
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

    // Pull backward (+x) until bunched cloth unrolls across the drop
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
    expect(clothUnrollFraction(sim.state.cloth.tip.x, sim.state.cloth.deployed)).toBe(1);
    expect(sim.state.companion.phase).toBe('placing_paws');

    // Companion holds a brief front-paw check on top of the cloth before climbing down
    stepN(sim, Math.round(EVENING2.pawTouchDuration * 60) + 4);
    expect(sim.state.companion.phase).toBe('climbing_down');

    const yMid = clothSurfaceYAt(-0.4, sim.state.cloth.tip.x);
    expect(yMid).toBeGreaterThan(0.05);
    expect(yMid).toBeLessThan(EVENING2.ledgeHeight);

    // Move to Bread Pocket and wait for companion to catch up and commit reunion facing player
    walkTo(sim, { x: 12.8, z: 4.2 });
    let checkpointed = false;
    for (let i = 0; i < 420; i++) {
      const ev = step(sim);
      if (ev.some((e) => e.type === 'reunionCheckpoint')) {
        checkpointed = true;
        break;
      }
    }
    expect(checkpointed).toBe(true);
    expect(sim.state.reunionCommitted).toBe(true);
    expect(sim.state.reunionSnapshot).not.toBeNull();
    expect(sim.state.companion.phase).toBe('escorting');
    expect(circleInUnion(sim.state.companion.pos, 0.3, POCKETS.bread.rects)).toBe(true);

    // Give a few settle frames for facing angle toward player
    stepN(sim, 20);
    const toPlayerAngle = angleOf({
      x: sim.state.rat.pos.x - sim.state.companion.pos.x,
      z: sim.state.rat.pos.z - sim.state.companion.pos.z,
    });
    expect(Math.abs(Math.atan2(Math.sin(toPlayerAngle - sim.state.companion.heading), Math.cos(toPlayerAngle - sim.state.companion.heading)))).toBeLessThan(0.45);
  });

  it('waits in cover, follows out across the exposed crossing, restores BOTH rats to Bread Pocket if either is caught, and finishes home together', () => {
    const sim = deployClothAndReunite(new Evening2Simulation());

    // 1. Companion waits inside cover while player waits in Bread Pocket watching the worker patrol
    stepN(sim, 180);
    expect(sim.state.companion.moving).toBe(false);
    expect(pointInCoverVolume(sim.state.companion.pos)).toBe(true);
    expect(sim.state.detections).toBe(0);

    // 2. Round the corner beside table-leg-fr (x: 2.75..4.25, z: 13.75..15.25) and pause:
    // companion must clear the table-leg corner, catch up, maintain non-overlapping shoulder spacing, and settle.
    walkTo(sim, { x: 12.2, z: 8.8 });
    walkTo(sim, { x: 5.1, z: 14.8 });
    walkTo(sim, { x: 4.8, z: 12.8 });
    walkTo(sim, { x: 1.9, z: 13.0 });
    stepN(sim, 120);
    expect(pointInCoverVolume(sim.state.companion.pos)).toBe(false);
    expect(sim.state.companion.pos.x).toBeLessThan(4.25);
    expect(sim.state.companion.pos.z).toBeLessThan(13.75);
    expect(sim.state.companion.moving).toBe(false);
    const sepAfterLeg = dist(sim.state.rat.pos, sim.state.companion.pos);
    expect(sepAfterLeg).toBeGreaterThanOrEqual(1.3);
    expect(sepAfterLeg).toBeLessThan(2.65);

    // 3. Deliberately get caught on the exposed floor after rescue -> hit-stop -> BOTH resume in Bread Pocket
    // with cloth.deployed still true and crossing available to retry!
    walkTo(sim, { x: 0, z: 13.2 });
    let caught = false;
    let detectedReset = false;
    for (let i = 0; i < 1200; i++) {
      const dx = sim.state.worker.pos.x - sim.state.rat.pos.x;
      const dz = sim.state.worker.pos.z - sim.state.rat.pos.z;
      const d = Math.hypot(dx, dz);
      const ev = step(
        sim,
        sim.state.alert.mode === 'patrol' && d > 8
          ? { move: { x: dx / d, z: dz / d } }
          : {},
      );
      if (ev.some((e) => e.type === 'caught')) caught = true;
      if (ev.some((e) => e.type === 'detected')) {
        detectedReset = true;
        break;
      }
    }
    expect(caught).toBe(true);
    expect(detectedReset).toBe(true);
    expect(sim.state.mode).toBe('playing');
    expect(sim.state.cloth.deployed).toBe(true);
    expect(sim.state.reunionCommitted).toBe(true);
    expect(sim.state.companion.phase).toBe('escorting');
    expect(sim.state.alert.mode).toBe('patrol');
    expect(circleInUnion(sim.state.rat.pos, 0.3, POCKETS.bread.rects)).toBe(true);
    expect(circleInUnion(sim.state.companion.pos, 0.3, POCKETS.bread.rects)).toBe(true);

    // 4. Retry crossing: wait safely in Bread Pocket until worker walks toward hearth facing east (+x),
    // then sprint into Nest Pocket ahead of companion -> Together in Cover triggers ONLY when 2nd rat crosses into safety!
    for (let i = 0; i < 900; i++) {
      if (sim.state.worker.pos.x > 6 && Math.cos(sim.state.worker.yaw) > 0.4) break;
      step(sim);
    }
    walkTo(sim, { x: 12.2, z: 8.8 });
    walkTo(sim, { x: -11.4, z: 8.8 });

    // Player is inside Nest Pocket while companion is still exposed outside: MUST still be playing!
    expect(circleInUnion(sim.state.rat.pos, 0.3, POCKETS.nest.rects)).toBe(true);
    expect(circleInUnion(sim.state.companion.pos, 0.3, POCKETS.nest.rects)).toBe(false);
    expect(sim.state.mode).toBe('playing');

    let arrivedHome = false;
    for (let i = 0; i < 300; i++) {
      const ev = step(sim);
      if (ev.some((e) => e.type === 'home')) {
        arrivedHome = true;
        break;
      }
      // Until companion finishes crossing into Nest Pocket, mode remains playing
      if (!circleInUnion(sim.state.companion.pos, 0.3, POCKETS.nest.rects)) {
        expect(sim.state.mode).toBe('playing');
      }
    }
    expect(arrivedHome).toBe(true);
    expect(sim.state.mode).toBe('home');
    expect(circleInUnion(sim.state.rat.pos, 0.3, POCKETS.nest.rects)).toBe(true);
    expect(circleInUnion(sim.state.companion.pos, 0.3, POCKETS.nest.rects)).toBe(true);
    expect(SIM.dt).toBeGreaterThan(0);
  });
});
