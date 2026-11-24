import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CAMERA, CUPBOARD, RESOLUTIONS, THROATS, WORKER_VISUAL, WORKTOP_SPOT } from '../../config';
import { Simulation } from '../../sim/sim';
import { getLevel } from '../../sim/level';
import { segmentBlocked } from '../../sim/geometry';
import { fetchHeelIntoBreadPocket, jamHeelAtBreadThroat, drive, NEST_TO_BREAD_TUNNEL } from '../../sim/__tests__/helpers';
import { solveCamera } from '../followCamera';

function project(cam: THREE.PerspectiveCamera, p: THREE.Vector3) {
  const v = p.clone().project(cam);
  return v;
}

const inFrame = (v: THREE.Vector3) => Math.abs(v.x) <= 0.98 && Math.abs(v.y) <= 0.98 && v.z < 1 && v.z > -1;

describe('Camera: cupboard lip framing and underside awareness', () => {
  it('from Bread Pocket at the lip, frames the bread contact and the worker boots at every supported size (incl. 1024x640)', () => {
    const sim = new Simulation();
    fetchHeelIntoBreadPocket(sim);
    jamHeelAtBreadThroat(sim);
    expect(sim.state.snagThroat).toBe('bread');
    const rat = sim.state.rat.pos;
    const yaw = Math.PI; // looking into the throat
    const s = solveCamera(rat, yaw, CAMERA.pitchDefault);
    // lowered beneath the lip on approach
    expect(s.pos.y).toBeLessThan(CUPBOARD.undersideHeight);

    const contact = new THREE.Vector3(THROATS.bread.x + 0.05, 0.4, THROATS.bread.z);
    const heel = new THREE.Vector3(sim.state.food.pos.x, 0.5, sim.state.food.pos.z);
    const bootL = new THREE.Vector3(WORKTOP_SPOT.x - WORKER_VISUAL.stanceWidth / 2, WORKER_VISUAL.bootHeight / 2, WORKTOP_SPOT.z);
    const bootR = new THREE.Vector3(WORKTOP_SPOT.x + WORKER_VISUAL.stanceWidth / 2, WORKER_VISUAL.bootHeight / 2, WORKTOP_SPOT.z);

    for (const [w, h] of RESOLUTIONS) {
      const cam = new THREE.PerspectiveCamera(CAMERA.fovY, w / h, CAMERA.near, CAMERA.far);
      cam.position.set(s.pos.x, s.pos.y, s.pos.z);
      cam.lookAt(s.look.x, s.look.y, s.look.z);
      cam.updateMatrixWorld();
      for (const p of [contact, heel, bootL, bootR]) {
        const v = project(cam, p);
        expect(inFrame(v), `${w}x${h} point ${p.toArray()} ndc ${v.toArray()}`).toBe(true);
      }
    }
    // nothing solid between the camera and the boots (floor-plane sight blockers)
    const level = getLevel();
    expect(segmentBlocked({ x: s.pos.x, z: s.pos.z }, { x: bootL.x, z: bootL.z }, level.sightBlockers)).toBe(false);
    expect(segmentBlocked({ x: s.pos.x, z: s.pos.z }, { x: bootR.x, z: bootR.z }, level.sightBlockers)).toBe(false);
  });

  it('stays below the wood while the rat is under the cupboard and until the camera clears the exit', () => {
    const sim = new Simulation();
    const steps: { y: number; low: boolean; x: number; camX: number }[] = [];
    // walk the tunnel from the nest side; camera looking along travel (+x)
    drive(sim, NEST_TO_BREAD_TUNNEL.slice(0, 3), {
      stopWhen: (s) => {
        const c = solveCamera(s.state.rat.pos, 0, CAMERA.pitchDefault);
        steps.push({ y: c.pos.y, low: c.low, x: s.state.rat.pos.x, camX: c.pos.x });
        return false;
      },
    });
    const f = CUPBOARD.footprint;
    for (const st of steps) {
      if (st.x > f.minX && st.x < f.maxX) {
        expect(st.low).toBe(true);
        expect(st.y).toBeLessThan(CUPBOARD.undersideHeight);
      }
      // camera under the carcass (or its lip) must be below the underside
      if (st.camX > f.minX - CUPBOARD.lipOverhang && st.camX < f.maxX + CUPBOARD.lipOverhang) {
        expect(st.y).toBeLessThan(CUPBOARD.undersideHeight);
      }
    }
    // after exiting, while the camera is still inside the tunnel behind the rat, it stays low
    const exit = solveCamera({ x: f.maxX + 1.0, z: 4 }, 0, CAMERA.pitchDefault);
    expect(exit.low).toBe(true);
    expect(exit.pos.y).toBeLessThan(CUPBOARD.undersideHeight);
    // well clear of the cupboard, the camera rises back to its normal height
    const clear = solveCamera({ x: 14, z: 8.8 }, Math.PI / 2, CAMERA.pitchDefault);
    expect(clear.low).toBe(false);
    expect(clear.pos.y).toBeGreaterThan(CUPBOARD.undersideHeight);
  });

  it('is wall-aware: pulls in instead of passing through walls and keeps wallMargin near Nest Pocket rear wall', () => {
    // rat against the back wall, camera looking toward +z: the camera would be behind the wall
    const s = solveCamera({ x: 22, z: 1.0 }, Math.PI / 2, CAMERA.pitchDefault);
    expect(s.pos.z).toBeGreaterThanOrEqual(CAMERA.wallMargin - 1e-4);

    // Against the solid back wall in Nest Pocket (east of nest opening) and Bread Pocket,
    // camera stays >= wallMargin clear of solid walls even at oblique look angles.
    for (const yaw of [Math.PI / 2 - 0.35, Math.PI / 2, Math.PI / 2 + 0.35]) {
      const n = solveCamera({ x: -10.8, z: 0.7 }, yaw, CAMERA.pitchDefault);
      expect(n.pos.z).toBeGreaterThanOrEqual(CAMERA.wallMargin - 1e-4);
    }
    for (const yaw of [0, 0.2, Math.PI / 2, Math.PI - 0.2, Math.PI]) {
      const b = solveCamera({ x: 13.0, z: 0.7 }, yaw, CAMERA.pitchDefault);
      expect(b.pos.z).toBeGreaterThanOrEqual(CAMERA.wallMargin - 1e-4);
    }
  });
});
