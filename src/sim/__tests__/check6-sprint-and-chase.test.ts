import { describe, expect, it } from 'vitest';
import { CARRY_SPEED, CHASE, SIM, SPRINT } from '../../config';
import { KeyState } from '../../ui/input';
import { Simulation, ratInCover } from '../sim';
import { type Log, drive, fetchHeelIntoBreadPocket, step, stepN, waitUntil } from './helpers';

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
});
