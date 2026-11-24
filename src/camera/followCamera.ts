import * as THREE from 'three';
import { CAMERA, CUPBOARD, THROATS, type Rect, type Vec2 } from '../config';
import { pointInRect, raycastRects, segmentRectT } from '../sim/geometry';
import { getLevel } from '../sim/level';

export type CameraSolve = {
  pos: { x: number; y: number; z: number };
  look: { x: number; y: number; z: number };
  /** Camera is constrained beneath the cupboard underside. */
  low: boolean;
  /** 0..1 lowering factor while approaching a throat. */
  approach: number;
  maxY: number;
  distance: number;
};

const expand = (r: Rect, m: number): Rect => ({ minX: r.minX - m, maxX: r.maxX + m, minZ: r.minZ - m, maxZ: r.maxZ + m });

/**
 * Pure, deterministic third-person solve: wall-aware (pulls in along the
 * floor-plane line to the rat) and cupboard-underside-aware (stays below the
 * wood whenever the rat is beneath it or the camera line passes under it, and
 * lowers smoothly on approach to a throat).
 */
export function solveCamera(target: Vec2, yaw: number, pitch: number, distanceOverride?: number): CameraSolve {
  const level = getLevel();
  const fp = CUPBOARD.footprint;
  const dist = distanceOverride ?? CAMERA.distance;
  const horiz = dist * Math.cos(pitch);
  const up = dist * Math.sin(pitch);
  const f = { x: Math.cos(yaw), z: Math.sin(yaw) };
  const desired = { x: target.x - f.x * horiz, z: target.z - f.z * horiz };

  const under = pointInRect(target, fp);
  const lineUnder = segmentRectT(target, desired, fp) !== null;
  const low = under || lineUnder;
  const colliders = low ? level.cameraLow : level.cameraHigh;

  const t = raycastRects(target, desired, colliders);
  const hitDist = t * horiz;
  const camDist = t < 1 ? Math.max(Math.min(hitDist - CAMERA.wallMargin, horiz), Math.min(CAMERA.minDistance, hitDist * 0.9)) : horiz;
  const pos2 = { x: target.x - f.x * camDist, z: target.z - f.z * camDist };

  // approach lowering near either throat mouth
  let dThroat = Infinity;
  for (const th of Object.values(THROATS)) dThroat = Math.min(dThroat, Math.hypot(target.x - th.x, target.z - th.z));
  const approach = Math.min(1, Math.max(0, (CAMERA.approachDistance - dThroat) / (CAMERA.approachDistance - 1.5)));

  const normalY = CAMERA.targetHeight + up;
  let maxY = normalY + (CAMERA.undersideClearance - normalY) * approach;
  // anywhere under the carcass (including the overhanging lip) the camera must stay below the wood
  if (low || pointInRect(pos2, expand(fp, CUPBOARD.lipOverhang + 0.15))) maxY = CAMERA.undersideClearance;
  const y = Math.max(0.25, Math.min(normalY, maxY));

  return {
    pos: { x: pos2.x, y, z: pos2.z },
    look: { x: target.x, y: CAMERA.targetHeight, z: target.z },
    low,
    approach,
    maxY,
    distance: camDist,
  };
}

/** Mouse-look follow camera with gentle smoothing that never violates the solve's constraints. */
export class FollowCamera {
  readonly camera: THREE.PerspectiveCamera;
  yaw: number = CAMERA.initialYaw;
  pitch: number = CAMERA.pitchDefault;
  last: CameraSolve | null = null;
  private smoothY: number = CAMERA.targetHeight + CAMERA.distance * Math.sin(CAMERA.pitchDefault);
  private smoothDist: number = CAMERA.distance;
  private fixedShot: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.fovY, aspect, CAMERA.near, CAMERA.far);
  }

  look(dx: number, dy: number, sensitivity: number) {
    this.yaw += dx * sensitivity;
    this.pitch = Math.min(CAMERA.pitchMax, Math.max(CAMERA.pitchMin, this.pitch + dy * sensitivity));
  }

  setAspect(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setFixedShot(pos: THREE.Vector3 | null, look?: THREE.Vector3) {
    this.fixedShot = pos && look ? { pos: pos.clone(), look: look.clone() } : null;
  }

  reset() {
    this.yaw = CAMERA.initialYaw;
    this.pitch = CAMERA.pitchDefault;
    this.fixedShot = null;
    this.smoothDist = CAMERA.distance;
    this.smoothY = CAMERA.targetHeight + CAMERA.distance * Math.sin(CAMERA.pitchDefault);
  }

  update(target: Vec2, dt: number, snap = false) {
    if (this.fixedShot) {
      const k = snap ? 1 : 1 - Math.exp(-3 * dt);
      this.camera.position.lerp(this.fixedShot.pos, k);
      this.camera.lookAt(this.fixedShot.look);
      return;
    }
    const full = solveCamera(target, this.yaw, this.pitch);
    // Pull-in is immediate (never inside walls); easing back out is smoothed.
    if (snap || full.distance < this.smoothDist) this.smoothDist = full.distance;
    else this.smoothDist += (full.distance - this.smoothDist) * (1 - Math.exp(-CAMERA.positionLerp * 0.4 * dt));
    const s = solveCamera(target, this.yaw, this.pitch, this.smoothDist / Math.cos(this.pitch));
    const yTarget = s.pos.y;
    this.smoothY = snap ? yTarget : this.smoothY + (yTarget - this.smoothY) * (1 - Math.exp(-CAMERA.heightLerp * dt));
    const y = Math.min(this.smoothY, s.maxY, full.maxY);
    this.camera.position.set(s.pos.x, Math.max(0.25, y), s.pos.z);
    this.camera.lookAt(s.look.x, s.look.y, s.look.z);
    this.last = { ...s, pos: { x: s.pos.x, y, z: s.pos.z } };
  }
}
