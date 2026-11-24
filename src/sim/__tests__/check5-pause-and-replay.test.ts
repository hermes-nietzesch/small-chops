import { describe, expect, it } from 'vitest';
import { TEAR, breadSource } from '../../config';
import { KeyState } from '../../ui/input';
import { Simulation } from '../sim';
import { type Log, drive, fetchHeelIntoBreadPocket, jamHeelAtBreadThroat, step, stepN, waitUntil, inSafeWindow, BREAD_TO_NEST_TUNNEL } from './helpers';

const TEAR_STEPS = Math.round(TEAR.holdDuration * 60);

describe('Build check 5: pause mid-tear and mid-crossing, resume, Replay', () => {
  it('pausing mid-tear clears held keys and tear progress; resume needs a full fresh hold', () => {
    const sim = new Simulation();
    const keys = new KeyState();
    const log: Log = [];
    fetchHeelIntoBreadPocket(sim, log);
    jamHeelAtBreadThroat(sim, log);
    step(sim);

    keys.keyDown('KeyR');
    for (let i = 0; i < 20; i++) sim.step(keys.simInput(0));
    expect(sim.state.tear.progress).toBeGreaterThan(0.3);

    // Esc / capture loss: input layer clears keys, sim pauses
    keys.clear();
    sim.setPaused(true);
    expect(keys.heldCount).toBe(0);
    expect(sim.state.tear.progress).toBe(0);
    const frozen = structuredClone({ t: sim.state.patrolTime, rat: sim.state.rat.pos, sus: sim.state.suspicion });
    for (let i = 0; i < 300; i++) sim.step({ move: { x: 1, z: 0 }, interact: true, tear: true });
    expect(sim.state.patrolTime).toBe(frozen.t);
    expect(sim.state.rat.pos).toEqual(frozen.rat);
    expect(sim.state.food.portion).toBe('heel');

    // resume: no keys are held, nothing continues by itself
    sim.setPaused(false);
    for (let i = 0; i < 30; i++) sim.step(keys.simInput(0));
    expect(sim.state.tear.progress).toBe(0);
    expect(sim.state.food.portion).toBe('heel');
    // a fresh full hold completes the tear
    keys.keyDown('KeyR');
    for (let i = 0; i < TEAR_STEPS - 1; i++) sim.step(keys.simInput(0));
    expect(sim.state.food.portion).toBe('heel');
    sim.step(keys.simInput(0));
    expect(sim.state.food.portion).toBe('piece');
  });

  it('pausing mid-crossing freezes patrol, suspicion and input; resume continues the run', () => {
    const sim = new Simulation();
    const keys = new KeyState();
    // walk out into the strip while the worker watches, so suspicion is rising
    waitUntil(sim, (s) => s.state.worker.phase.id === 'watch-crossing');
    drive(sim, [{ x: -11.5, z: 8.8 }, { x: -6.5, z: 8.6 }], { allowDetection: true, stopWhen: (s) => s.state.suspicion > 0.3 });
    expect(sim.state.suspicion).toBeGreaterThan(0.3);
    keys.keyDown('KeyD');
    keys.keyDown('KeyW');
    sim.step(keys.simInput(0));

    keys.clear();
    sim.setPaused(true);
    const before = structuredClone({ t: sim.state.patrolTime, sus: sim.state.suspicion, rat: sim.state.rat.pos });
    for (let i = 0; i < 600; i++) sim.step(keys.simInput(0));
    expect(keys.heldCount).toBe(0);
    expect(sim.state.patrolTime).toBe(before.t);
    expect(sim.state.suspicion).toBe(before.sus);
    expect(sim.state.rat.pos).toEqual(before.rat);
    expect(sim.state.detections).toBe(0);

    sim.setPaused(false);
    // retreat into cover; suspicion drains once out of sight
    drive(sim, [{ x: -11.5, z: 8.8 }, { x: -13, z: 5 }], { allowDetection: true });
    expect(sim.state.patrolTime).toBeGreaterThan(before.t);
    stepN(sim, 120);
    expect(sim.state.suspicion).toBe(0);
  });

  it('finishes, then Replay starts a fresh run with an intact heel', () => {
    const sim = new Simulation();
    const log: Log = [];
    fetchHeelIntoBreadPocket(sim, log);
    jamHeelAtBreadThroat(sim, log);
    step(sim);
    stepN(sim, TEAR_STEPS, { tear: true });
    expect(sim.state.food.portion).toBe('piece');
    drive(sim, BREAD_TO_NEST_TUNNEL);
    expect(sim.state.mode).toBe('delivered');

    sim.reset();
    const s = sim.state;
    expect(s.mode).toBe('playing');
    expect(s.food.portion).toBe('heel');
    expect(s.food.held).toBe(false);
    expect(s.food.pos).toEqual({ x: breadSource.x, z: breadSource.z });
    expect(s.remainder).toBeNull();
    expect(s.deliveries).toBe(0);
    expect(s.detections).toBe(0);
    expect(s.patrolTime).toBe(0);
    expect(s.paused).toBe(false);
    // the whole-heel ending is available again
    fetchHeelIntoBreadPocket(sim);
    waitUntil(sim, inSafeWindow);
    expect(sim.state.food.portion).toBe('heel');
  });

  it('KeyState maps WASD relative to camera yaw and edge-triggers E', () => {
    const k = new KeyState();
    k.keyDown('KeyW');
    const m = k.moveVector(Math.PI / 2);
    expect(m.x).toBeCloseTo(0);
    expect(m.z).toBeCloseTo(1);
    k.keyUp('KeyW');
    k.keyDown('KeyD');
    const r = k.moveVector(0); // camera looking +x: right is +z
    expect(r.z).toBeCloseTo(1);
    k.keyDown('KeyE');
    k.keyDown('KeyE'); // auto-repeat must not re-trigger
    expect(k.simInput(0).interact).toBe(true);
    expect(k.simInput(0).interact).toBe(false);
  });
});
