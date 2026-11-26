import * as THREE from 'three';
import { CAMERA, CUPBOARD, THROATS, type Rect, type Vec2 } from '../config';
import { type LocalCircle, resolvePenetration } from '../sim/collision';
import { pointInRect, raycastRects, segmentRectT } from '../sim/geometry';
import { getLevel } from '../sim/level';

const CAMERA_MARGIN_SHAPE: readonly LocalCircle[] = [{ along: 0, across: 0, radius: CAMERA.wallMargin }];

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
  const camDist = t < 1 ? Math.max(Math.min(hitDist - CAMERA.wallMargin, horiz), Math.min(CAMERA.minDistance, Math.max(0.15, hitDist - CAMERA.wallMargin))) : horiz;
  const rawPos2 = { x: target.x - f.x * camDist, z: target.z - f.z * camDist };
  // Enforce full wallMargin clearance even when the camera ray glances parallel to a rear/alcove wall.
  const pos2 = resolvePenetration({ pos: rawPos2, yaw: 0 }, CAMERA_MARGIN_SHAPE, colliders).pos;
  const actualDist = Math.hypot(pos2.x - target.x, pos2.z - target.z);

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
    distance: actualDist,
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
  private smoothFov: number = CAMERA.fovY;
  private smoothYawOffset = 0;
  private shakeIntensity = 0;
  private shakeTimer = 0;
  private shakeDuration = 0;
  private shakePhase = 0;
  private fixedShot: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.fovY, aspect, CAMERA.near, CAMERA.far);
  }

  addShake(intensity: number, duration: number) {
    if (intensity >= this.shakeIntensity || this.shakeTimer <= 0) {
      this.shakeIntensity = intensity;
      this.shakeDuration = Math.max(0.05, duration);
      this.shakeTimer = this.shakeDuration;
    }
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
    this.smoothYawOffset = 0;
    this.smoothDist = CAMERA.distance;
    this.smoothY = CAMERA.targetHeight + CAMERA.distance * Math.sin(CAMERA.pitchDefault);
    this.smoothFov = CAMERA.fovY;
    this.shakeIntensity = 0;
    this.shakeTimer = 0;
    this.camera.fov = CAMERA.fovY;
    this.camera.updateProjectionMatrix();
  }

  update(target: Vec2, dt: number, snap = false, sprinting = false, renderYawOffset = 0, extraDist = 0) {
    // Subtle FOV widening during frantic rat sprint
    const targetFov = sprinting && !this.fixedShot ? CAMERA.fovY + 4.5 : CAMERA.fovY;
    const nextFov = snap ? targetFov : this.smoothFov + (targetFov - this.smoothFov) * (1 - Math.exp(-8 * dt));
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.smoothFov = nextFov;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    } else {
      this.smoothFov = nextFov;
    }

    if (this.fixedShot) {
      const k = snap ? 1 : 1 - Math.exp(-3 * dt);
      this.camera.position.lerp(this.fixedShot.pos, k);
      this.camera.lookAt(this.fixedShot.look);
      return;
    }
    if (snap) this.smoothYawOffset = renderYawOffset;
    else this.smoothYawOffset += (renderYawOffset - this.smoothYawOffset) * (1 - Math.exp(-5.5 * dt));
    const camYaw = this.yaw + this.smoothYawOffset;

    const full = solveCamera(target, camYaw, this.pitch, CAMERA.distance + extraDist);
    // Pull-in is immediate (never inside walls); easing back out is smoothed.
    if (snap || full.distance < this.smoothDist) this.smoothDist = full.distance;
    else this.smoothDist += (full.distance - this.smoothDist) * (1 - Math.exp(-CAMERA.positionLerp * 0.4 * dt));
    const s = solveCamera(target, camYaw, this.pitch, this.smoothDist / Math.cos(this.pitch));
    const yTarget = s.pos.y;
    this.smoothY = snap ? yTarget : this.smoothY + (yTarget - this.smoothY) * (1 - Math.exp(-CAMERA.heightLerp * dt));
    const y = Math.min(this.smoothY, s.maxY, full.maxY);

    let sx = 0;
    let sy = 0;
    let sz = 0;
    if (this.shakeTimer > 0 && dt > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      this.shakePhase += dt * 48;
      const decay = this.shakeTimer / Math.max(0.01, this.shakeDuration);
      const amp = this.shakeIntensity * decay;
      sx = Math.sin(this.shakePhase * 1.1) * amp;
      sy = Math.cos(this.shakePhase * 1.7) * amp * 0.8;
      sz = Math.sin(this.shakePhase * 0.9 + 1.3) * amp;
    }

    const finalY = Math.max(0.25, Math.min(s.maxY, y + sy));
    this.camera.position.set(s.pos.x + sx, finalY, s.pos.z + sz);
    this.camera.lookAt(s.look.x, s.look.y + sy * 0.35, s.look.z);
    this.last = { ...s, pos: { x: s.pos.x, y, z: s.pos.z } };
  }
}
