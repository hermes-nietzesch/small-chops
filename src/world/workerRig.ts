import * as THREE from 'three';
import { CHASE, VISION, WORKER_VISUAL, type Vec2 } from '../config';
import { getLevel } from '../sim/level';
import { workerVisionFor } from '../sim/sim';
import { broomSweepAngleAt, cachedAttackFan, cachedVisibilityFan } from '../sim/worker';
import { type SharedAlertState } from '../sim/workerAI';
import { type WorkerPose } from '../sim/worker';
import type { KitchenTextures } from './textures';

export const BROOM_FAN_RAYS = 48;
export const STOMP_FAN_RAYS = 64;

const UP = new THREE.Vector3(0, 1, 0);

function createDynamicFanMesh(rays: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((rays + 2) * 3), 3));
  const idx: number[] = [];
  for (let i = 1; i <= rays; i++) idx.push(0, i + 1, i);
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

function createDynamicOutline(pointCount: number, mat: THREE.LineBasicMaterial): THREE.LineLoop {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pointCount * 3), 3));
  const loop = new THREE.LineLoop(geo, mat);
  loop.frustumCulled = false;
  return loop;
}

function writeFanMesh(mesh: THREE.Mesh, pts: readonly Vec2[], y: number, scaleFromOrigin = 1) {
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const o = pts[0];
  pos.setXYZ(0, o.x, y, o.z);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    pos.setXYZ(i, o.x + (p.x - o.x) * scaleFromOrigin, y, o.z + (p.z - o.z) * scaleFromOrigin);
  }
  pos.needsUpdate = true;
}

function writeFanOutline(loop: THREE.LineLoop, pts: readonly Vec2[], y: number, includeOrigin: boolean) {
  const pos = loop.geometry.getAttribute('position') as THREE.BufferAttribute;
  if (includeOrigin) {
    for (let i = 0; i < pts.length; i++) pos.setXYZ(i, pts[i].x, y, pts[i].z);
  } else {
    // 360-degree stomp outline: perimeter vertices 1..pts.length-2 (avoid duplicate seam/spoke)
    const n = pos.count;
    for (let i = 0; i < n; i++) {
      const p = pts[i + 1];
      pos.setXYZ(i, p.x, y, p.z);
    }
  }
  pos.needsUpdate = true;
}

/**
 * Articulated kitchen worker with readable boots, low rat-height broom swat,
 * cached exact floor light pool, and occluded stomp/broom floor telegraphs.
 */
export class WorkerRig {
  readonly root = new THREE.Group();
  private readonly leftBoot = new THREE.Group();
  private readonly rightBoot = new THREE.Group();
  private readonly upperBody = new THREE.Group();
  private readonly broomHeadGroup = new THREE.Group();
  private readonly broomHandle: THREE.Mesh;
  private readonly plantRing: THREE.Mesh;
  private readonly lightPoolMesh: THREE.Mesh;
  private readonly lightPoolMat: THREE.MeshBasicMaterial;
  private readonly shadowDisc: THREE.Mesh;

  // Clipped floor attack telegraphs, looming boot shadow, & impact shockwave
  private readonly stompZone = new THREE.Group();
  private readonly stompBase: THREE.Mesh;
  private readonly stompFill: THREE.Mesh;
  private readonly stompOutline: THREE.LineLoop;
  private readonly stompOutlineMat: THREE.LineBasicMaterial;
  private readonly stompFillMat: THREE.MeshBasicMaterial;
  private readonly stompShadow: THREE.Mesh;
  private readonly stompShadowMat: THREE.MeshBasicMaterial;

  private readonly broomZone = new THREE.Group();
  private readonly broomBase: THREE.Mesh;
  private readonly broomFill: THREE.Mesh;
  private readonly broomOutline: THREE.LineLoop;
  private readonly broomOutlineMat: THREE.LineBasicMaterial;
  private readonly broomFillMat: THREE.MeshBasicMaterial;

  private readonly impactRing: THREE.Mesh;
  private impactAge = 99;

  private lastLightPts: readonly Vec2[] | null = null;
  private lastAttackPts: readonly Vec2[] | null = null;

  private readonly tmpHead = new THREE.Vector3();
  private readonly tmpHand = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpWorld = new THREE.Vector3();

  constructor(scene: THREE.Scene, tex: KitchenTextures) {
    // Fast Lambert materials with crisp high-contrast boot & bristle separation for muted chases
    const bootLeather = new THREE.MeshLambertMaterial({ map: tex.leatherBoot, color: 0xc2b2a4 });
    const bootWelt = new THREE.MeshLambertMaterial({ color: 0x8f6642 });
    const bootSole = new THREE.MeshLambertMaterial({ color: 0x160f0b });
    const buckle = new THREE.MeshLambertMaterial({ color: 0xe6be5c, emissive: 0x45320c });
    const stocking = new THREE.MeshLambertMaterial({ color: 0xc9beae });
    const trouser = new THREE.MeshLambertMaterial({ color: 0x3b3532 });
    const apron = new THREE.MeshLambertMaterial({ color: 0xb2a694 });
    const tunic = new THREE.MeshLambertMaterial({ color: 0x4d433b });

    const bl = WORKER_VISUAL.bootLength;
    const bw = WORKER_VISUAL.bootWidth;
    const bh = WORKER_VISUAL.bootHeight;
    const halfStance = WORKER_VISUAL.stanceWidth / 2;

    const buildBoot = (side: -1 | 1): THREE.Group => {
      const g = new THREE.Group();
      const sole = new THREE.Mesh(new THREE.BoxGeometry(bl + 0.18, 0.24, bw + 0.14), bootSole);
      sole.position.set(bl * 0.2, 0.12, 0);
      sole.castShadow = true;
      g.add(sole);
      // Warm tan leather welt rim so boot sole silhouette pops against dark shadow floorboards
      const welt = new THREE.Mesh(new THREE.BoxGeometry(bl + 0.22, 0.1, bw + 0.16), bootWelt);
      welt.position.set(bl * 0.2, 0.28, 0);
      g.add(welt);
      const vamp = new THREE.Mesh(new THREE.BoxGeometry(bl, bh * 0.56, bw), bootLeather);
      vamp.position.set(bl * 0.2, 0.32 + bh * 0.28, 0);
      vamp.castShadow = true;
      g.add(vamp);
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.06, bh * 1.25, bw * 1.04), bootLeather);
      cuff.position.set(-bl * 0.15, bh * 0.94, 0);
      cuff.castShadow = true;
      g.add(cuff);
      const turnDown = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.16, 0.34, bw * 1.14), bootWelt);
      turnDown.position.set(-bl * 0.15, bh * 1.56, 0);
      g.add(turnDown);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, bw * 0.7), buckle);
      b.position.set(bl * 0.36, bh * 0.68, 0);
      g.add(b);
      const sock = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.88, 3.2, bw * 0.88), stocking);
      sock.position.set(-bl * 0.15, bh + 1.6, 0);
      g.add(sock);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.96, 7.6, bw * 0.96), trouser);
      leg.position.set(-bl * 0.15, bh + 6.7, 0);
      leg.castShadow = true;
      g.add(leg);
      g.position.set(0, 0, side * halfStance);
      return g;
    };

    this.leftBoot = buildBoot(-1);
    this.rightBoot = buildBoot(1);
    this.root.add(this.leftBoot, this.rightBoot);

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.0, 3.6), trouser);
    pelvis.position.set(-0.2, 12.2, 0);
    pelvis.castShadow = true;
    this.upperBody.add(pelvis);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.2, 4.2), tunic);
    torso.position.set(-0.2, 17.8, 0);
    torso.castShadow = true;
    this.upperBody.add(torso);

    const apronMesh = new THREE.Mesh(new THREE.BoxGeometry(0.35, 11.5, 3.2), apron);
    apronMesh.position.set(1.2, 13.5, 0);
    apronMesh.castShadow = true;
    this.upperBody.add(apronMesh);

    const lantern = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 1.2, 0.75),
      new THREE.MeshLambertMaterial({ color: 0xffd27a, emissive: 0xffa833, emissiveIntensity: 1.5 }),
    );
    lantern.position.set(1.9, 11.5, 1.5);
    this.upperBody.add(lantern);

    const head = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.5, 2.0), new THREE.MeshLambertMaterial({ color: 0xc2a38b }));
    head.position.set(-0.1, 23.4, 0);
    this.upperBody.add(head);

    this.root.add(this.upperBody);

    // Kitchen broom (high-contrast fanned pale straw bristles + iron ferrule + walnut shaft)
    const handleMat = new THREE.MeshLambertMaterial({ color: 0x6b4728 });
    const capMat = new THREE.MeshLambertMaterial({ color: 0x452a16 });
    const bristleMat = new THREE.MeshLambertMaterial({ color: 0xedd38e, emissive: 0x36280c });
    const bristleTipMat = new THREE.MeshLambertMaterial({ color: 0xf7e3a8, emissive: 0x3d2e10 });
    const bandMat = new THREE.MeshLambertMaterial({ color: 0x2c2e33 });

    const bristles = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.62, 0.56), bristleMat);
    bristles.position.set(0, 0.08, 0);
    bristles.castShadow = true;
    this.broomHeadGroup.add(bristles);

    const bristleTips = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.24, 0.62), bristleTipMat);
    bristleTips.position.set(0, -0.24, 0);
    this.broomHeadGroup.add(bristleTips);

    const band = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.16, 0.6), bandMat);
    band.position.set(0, 0.24, 0);
    this.broomHeadGroup.add(band);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.28, 0.52), capMat);
    cap.position.set(0, 0.48, 0);
    cap.castShadow = true;
    this.broomHeadGroup.add(cap);
    this.root.add(this.broomHeadGroup);

    this.broomHandle = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1, 0.26), handleMat);
    this.broomHandle.castShadow = true;
    this.root.add(this.broomHandle);

    // Boot-plant telegraph floor ring
    const ringGeo = new THREE.RingGeometry(0.9, 1.45, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.plantRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xffcf70, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.plantRing.position.y = 0.05;
    scene.add(this.plantRing);

    // Grounded contact shadow disc
    const discGeo = new THREE.CircleGeometry(2.4, 24);
    discGeo.rotateX(-Math.PI / 2);
    this.shadowDisc = new THREE.Mesh(
      discGeo,
      new THREE.MeshBasicMaterial({ color: 0x090706, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.shadowDisc.position.y = 0.02;
    scene.add(this.shadowDisc);

    // Floor-projected light pool built directly from cachedVisibilityFan
    this.lightPoolMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.17,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.lightPoolMesh = createDynamicFanMesh(VISION.fanRays, this.lightPoolMat);
    scene.add(this.lightPoolMesh);

    // Clipped stomp floor danger zone (world-space occluded fan matching pointInAttackZone)
    const stompBaseMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.stompBase = createDynamicFanMesh(STOMP_FAN_RAYS, stompBaseMat);
    this.stompFillMat = new THREE.MeshBasicMaterial({
      color: 0xff5a36,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.stompFill = createDynamicFanMesh(STOMP_FAN_RAYS, this.stompFillMat);
    this.stompOutlineMat = new THREE.LineBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.9 });
    this.stompOutline = createDynamicOutline(STOMP_FAN_RAYS, this.stompOutlineMat);
    this.stompZone.add(this.stompBase, this.stompFill, this.stompOutline);
    this.stompZone.visible = false;
    scene.add(this.stompZone);

    // Darkening looming boot shadow directly over a.attackPos during stomp windup/strike
    const stompShadowGeo = new THREE.CircleGeometry(1.45, 24);
    stompShadowGeo.rotateX(-Math.PI / 2);
    this.stompShadowMat = new THREE.MeshBasicMaterial({ color: 0x080504, transparent: true, opacity: 0, depthWrite: false });
    this.stompShadow = new THREE.Mesh(stompShadowGeo, this.stompShadowMat);
    this.stompShadow.position.y = 0.05;
    this.stompShadow.visible = false;
    scene.add(this.stompShadow);

    // Clipped broom floor danger wedge (world-space occluded fan matching broomSweepFan & pointInAttackZone)
    const broomBaseMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.broomBase = createDynamicFanMesh(BROOM_FAN_RAYS, broomBaseMat);
    this.broomFillMat = new THREE.MeshBasicMaterial({
      color: 0xff6b3d,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.broomFill = createDynamicFanMesh(BROOM_FAN_RAYS, this.broomFillMat);
    this.broomOutlineMat = new THREE.LineBasicMaterial({ color: 0xff4b3a, transparent: true, opacity: 0.9 });
    this.broomOutline = createDynamicOutline(BROOM_FAN_RAYS + 2, this.broomOutlineMat);
    this.broomZone.add(this.broomBase, this.broomFill, this.broomOutline);
    this.broomZone.visible = false;
    scene.add(this.broomZone);

    // Impact shockwave ring on boot slam / broom impact
    const impGeo = new THREE.RingGeometry(0.6, 1.15, 28);
    impGeo.rotateX(-Math.PI / 2);
    this.impactRing = new THREE.Mesh(
      impGeo,
      new THREE.MeshBasicMaterial({ color: 0xffb36b, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.impactRing.position.y = 0.07;
    scene.add(this.impactRing);

    scene.add(this.root);
    this.poseBroom(0.7, 0.85, -2.05, 0.6, 12.6, -2.0, 0);
  }

  private poseBroom(
    hx: number,
    hy: number,
    hz: number,
    handX: number,
    handY: number,
    handZ: number,
    headYaw: number,
    headRoll = 0,
  ) {
    this.broomHeadGroup.position.set(hx, hy, hz);
    this.broomHeadGroup.rotation.set(0, headYaw, headRoll);

    this.tmpHead.set(hx, hy + 0.45, hz);
    this.tmpHand.set(handX, handY, handZ);
    this.tmpDir.subVectors(this.tmpHand, this.tmpHead);
    const length = Math.max(0.5, this.tmpDir.length());
    this.tmpMid.addVectors(this.tmpHead, this.tmpHand).multiplyScalar(0.5);

    this.broomHandle.position.copy(this.tmpMid);
    this.broomHandle.scale.set(1, length, 1);
    this.tmpDir.divideScalar(length);
    this.broomHandle.quaternion.setFromUnitVectors(UP, this.tmpDir);
  }

  consumeEvents(events: readonly { type: string; pos?: Vec2 }[]) {
    for (const e of events) {
      if (e.type === 'attackStrike' && e.pos) {
        this.impactRing.position.set(e.pos.x, 0.07, e.pos.z);
        this.impactAge = 0;
      }
    }
  }

  update(state: { worker: WorkerPose; alert: SharedAlertState; suspicion: number }, time: number, dt = 0) {
    const w = state.worker;
    const a = state.alert;
    const level = getLevel();
    const halfStance = WORKER_VISUAL.stanceWidth / 2;
    this.root.position.set(w.pos.x, 0, w.pos.z);
    this.root.rotation.y = -w.yaw;
    this.shadowDisc.position.set(w.pos.x, 0.02, w.pos.z);

    // Reset transforms
    this.leftBoot.position.set(0, 0, -halfStance);
    this.rightBoot.position.set(0, 0, halfStance);
    this.leftBoot.rotation.set(0, 0, 0);
    this.rightBoot.rotation.set(0, 0, 0);
    this.upperBody.position.set(0, 0, 0);
    this.upperBody.rotation.set(0, 0, 0);

    // Default upright broom resting beside worker
    this.poseBroom(0.7, 0.85, -2.05, 0.6, 12.6, -2.0, 0);

    const ringMat = this.plantRing.material as THREE.MeshBasicMaterial;
    ringMat.opacity = 0;
    this.stompZone.visible = false;
    this.stompShadow.visible = false;
    this.broomZone.visible = false;

    if (a.mode === 'patrol') {
      if (w.phase.kind === 'walk') {
        const cycle = (w.walkDistance / (WORKER_VISUAL.walkStepInterval * 6.5)) * Math.PI * 2;
        const swing = Math.sin(cycle) * 1.15;
        const liftL = Math.max(0, Math.cos(cycle)) * 0.45;
        const liftR = Math.max(0, -Math.cos(cycle)) * 0.45;
        this.leftBoot.position.set(swing, liftL, -halfStance);
        this.rightBoot.position.set(-swing, liftR, halfStance);
        this.upperBody.position.y = Math.abs(Math.sin(cycle)) * 0.16;
      } else if (w.phase.kind === 'plant') {
        const planted = w.phase.plantedBoot === 'left' ? this.leftBoot : this.rightBoot;
        const free = w.phase.plantedBoot === 'left' ? this.rightBoot : this.leftBoot;
        const stomp = Math.sin(Math.min(1, w.phaseT * 2.5) * Math.PI);
        planted.position.x = 0.55;
        planted.position.y = Math.max(0, 0.35 * (1 - Math.min(1, w.phaseT * 2.2)));
        free.position.x = -0.3;
        free.position.y = 0.28 * Math.min(1, w.phaseT * 1.5);
        free.rotation.z = -0.18;
        planted.getWorldPosition(this.tmpWorld);
        this.plantRing.position.set(this.tmpWorld.x, 0.05, this.tmpWorld.z);
        this.plantRing.scale.setScalar(0.75 + w.phaseT * 1.1);
        ringMat.color.setHex(0xffcf70);
        ringMat.opacity = (1 - w.phaseT) * 0.55 + stomp * 0.15;
      } else if (w.phase.kind === 'pivot') {
        const planted = w.phase.plantedBoot === 'left' ? this.leftBoot : this.rightBoot;
        const free = w.phase.plantedBoot === 'left' ? this.rightBoot : this.leftBoot;
        const arc = Math.sin(w.phaseT * Math.PI);
        planted.position.x = 0.35 * (1 - w.phaseT);
        free.position.y = arc * 0.45;
        free.position.x = -0.3 + arc * 0.6;
        free.rotation.z = -arc * 0.2;
      } else if (w.phase.kind === 'work') {
        this.upperBody.position.y = Math.sin(time * 2.4) * 0.1;
      }
    } else if (a.mode === 'startle') {
      const k = 1 - Math.max(0, a.timer / Math.max(0.01, a.duration));
      this.upperBody.position.y = Math.sin(k * Math.PI) * 0.55;
      this.upperBody.rotation.z = -0.1 * Math.sin(k * Math.PI);
      this.plantRing.position.set(w.pos.x, 0.05, w.pos.z);
      this.plantRing.scale.setScalar(1.0 + k * 1.8);
      ringMat.color.setHex(0xff4757);
      ringMat.opacity = (1 - k) * 0.75;
    } else if (a.mode === 'chase' || a.mode === 'return') {
      const fast = a.mode === 'chase';
      const stepStride = fast ? 2.25 : 2.75;
      const cycle = (a.chaseWalkDistance / stepStride) * Math.PI * 2;
      const swing = Math.sin(cycle) * (fast ? 1.55 : 1.15);
      const liftL = Math.max(0, Math.cos(cycle)) * (fast ? 0.85 : 0.45);
      const liftR = Math.max(0, -Math.cos(cycle)) * (fast ? 0.85 : 0.45);
      this.leftBoot.position.set(swing, liftL, -halfStance);
      this.rightBoot.position.set(-swing, liftR, halfStance);
      this.upperBody.position.y = Math.abs(Math.sin(cycle)) * (fast ? 0.34 : 0.16);
      this.upperBody.rotation.z = fast ? -0.14 : -0.04;
      if (fast) {
        // Carry broom low and forward-ready while pursuing
        this.poseBroom(2.05, 0.88 + Math.abs(Math.sin(cycle)) * 0.15, -1.75, 1.3, 11.4, -1.45, 0.28);
      }
    } else if (a.mode === 'windup' || a.mode === 'strike' || a.mode === 'recover') {
      const progress = 1 - Math.max(0, a.timer / Math.max(0.01, a.duration));
      if (a.attackKind === 'stomp') {
        const dx = a.attackPos.x - w.pos.x;
        const dz = a.attackPos.z - w.pos.z;
        const cs = Math.cos(w.yaw);
        const sn = Math.sin(w.yaw);
        const localX = dx * cs + dz * sn;
        const localZ = -dx * sn + dz * cs;
        // Boot sole mesh center is offset +0.2*bootLength along local X -> compensate so sole lands dead-center!
        const targetX = localX - WORKER_VISUAL.bootLength * 0.2;
        const targetZ = localZ;

        if (a.mode === 'windup' || a.mode === 'strike') {
          const fan = cachedAttackFan('stomp', a.attackPos, 0, level.sightBlockers, STOMP_FAN_RAYS);
          if (fan !== this.lastAttackPts) {
            writeFanMesh(this.stompBase, fan, 0.055, 1);
            writeFanOutline(this.stompOutline, fan, 0.068, false);
            this.lastAttackPts = fan;
          }
          const fillScale = a.mode === 'strike' ? 1 : Math.max(0.08, progress);
          writeFanMesh(this.stompFill, fan, 0.062, fillScale);
          this.stompZone.visible = true;
          this.stompShadow.visible = true;
          this.stompShadow.position.set(a.attackPos.x, 0.05, a.attackPos.z);
        }

        if (a.mode === 'windup') {
          // Lift active boot to a readable rat-height peak (y ~ 1.85), never offscreen!
          const lift = Math.sin(Math.min(1, progress * 1.25) * (Math.PI / 2));
          const horiz = Math.min(1, progress * 1.35);
          this.rightBoot.position.set(targetX * horiz, lift * 1.85, halfStance * (1 - horiz) + targetZ * horiz);
          this.rightBoot.rotation.z = 0.2 * lift;
          this.upperBody.position.y = lift * 0.35;
          this.stompOutlineMat.opacity = 0.65 + Math.sin(time * 28) * 0.25;
          this.stompFillMat.opacity = 0.22 + progress * 0.32;
          this.stompShadow.scale.setScalar(1.25 - progress * 0.32);
          this.stompShadowMat.opacity = 0.22 + progress * 0.5;
        } else if (a.mode === 'strike') {
          // Boot slams dead-center onto a.attackPos!
          this.rightBoot.position.set(targetX, 0, targetZ);
          this.rightBoot.rotation.z = 0;
          this.upperBody.position.y = -0.35;
          this.upperBody.rotation.z = -0.18;
          this.stompOutlineMat.opacity = 1;
          this.stompFillMat.opacity = 0.65;
          this.stompShadow.scale.setScalar(0.95);
          this.stompShadowMat.opacity = 0.72;
        } else {
          const back = 1 - progress;
          this.rightBoot.position.set(
            targetX * back,
            0.25 * Math.sin(progress * Math.PI),
            targetZ * back + halfStance * progress,
          );
          this.upperBody.rotation.z = -0.14 * back;
        }
      } else {
        // Broom swat: visibly low at rat eye-level from frame 0 of windup, sweeping cleanly across the clipped wedge!
        const rSweep = 3.45;
        if (a.mode === 'windup' || a.mode === 'strike') {
          const fan = cachedAttackFan('broom', a.attackPos, a.attackYaw, level.sightBlockers, BROOM_FAN_RAYS);
          if (fan !== this.lastAttackPts) {
            writeFanMesh(this.broomBase, fan, 0.055, 1);
            writeFanOutline(this.broomOutline, fan, 0.068, true);
            this.lastAttackPts = fan;
          }
          const fillScale = a.mode === 'strike' ? 1 : Math.max(0.1, progress);
          writeFanMesh(this.broomFill, fan, 0.062, fillScale);
          this.broomZone.visible = true;
        }

        if (a.mode === 'windup') {
          const k = Math.min(1, progress);
          const cockPhi = -CHASE.broomHalfAngle * (0.98 + 0.1 * k);
          const jitter = Math.sin(time * 42) * 0.05 * k;
          const hx = Math.cos(cockPhi) * rSweep;
          const hz = Math.sin(cockPhi) * rSweep + jitter;
          const hy = 0.95 - k * 0.45; // low & readable from frame 0 (0.95 -> 0.50)
          this.upperBody.rotation.z = -0.18 * (0.4 + 0.6 * k);
          this.poseBroom(hx, hy, hz, 1.5, 10.6 - 0.6 * k, -1.2 - 0.4 * k, -cockPhi, 0.08 * k);
          this.broomOutlineMat.opacity = 0.68 + Math.sin(time * 28) * 0.22;
          this.broomFillMat.opacity = 0.22 + k * 0.32;
        } else if (a.mode === 'strike') {
          const sweepU = a.sweepProgress;
          const sweepPhi = broomSweepAngleAt(sweepU);
          const hx = Math.cos(sweepPhi) * rSweep;
          const hz = Math.sin(sweepPhi) * rSweep;
          this.upperBody.rotation.z = -0.24;
          this.poseBroom(hx, 0.35, hz, 1.7, 10.0, -0.6 + sweepU * 1.4, -sweepPhi, -0.12);
          this.broomOutlineMat.opacity = 1;
          this.broomFillMat.opacity = 0.58;
        } else {
          const back = 1 - progress;
          const endPhi = CHASE.broomHalfAngle;
          const hx = Math.cos(endPhi) * rSweep * back + 2.05 * progress;
          const hz = Math.sin(endPhi) * rSweep * back - 1.75 * progress;
          const hy = 0.35 * back + 0.88 * progress;
          this.upperBody.rotation.z = -0.2 * back;
          this.poseBroom(hx, hy, hz, 1.5, 10.4 + progress, 0.6 * back - 1.45 * progress, -endPhi * back + 0.28 * progress);
        }
      }
    } else if (a.mode === 'search') {
      this.upperBody.rotation.z = -0.12;
      this.upperBody.position.y = Math.sin(time * 3.5) * 0.12;
      this.poseBroom(1.85, 0.88, -1.75, 1.2, 11.4, -1.5, 0.2);
    }

    // Impact shockwave animation
    const impMat = this.impactRing.material as THREE.MeshBasicMaterial;
    if (this.impactAge < 0.42) {
      this.impactAge += dt;
      const u = Math.min(1, this.impactAge / 0.42);
      this.impactRing.scale.setScalar(0.8 + u * 2.9);
      impMat.opacity = (1 - u) * 0.78;
    } else {
      impMat.opacity = 0;
    }

    // Update exact floor-projected light pool using cachedVisibilityFan (only copies when changed)
    const activeVision = workerVisionFor(state);
    const pts = cachedVisibilityFan(w, level.sightBlockers, VISION.fanRays, activeVision);
    if (pts !== this.lastLightPts) {
      writeFanMesh(this.lightPoolMesh, pts, 0.035, 1);
      this.lastLightPts = pts;
    }

    // Color & opacity shift cleanly with alert mode / suspicion
    const sus = state.suspicion;
    const chasing =
      a.mode === 'startle' || a.mode === 'chase' || a.mode === 'windup' || a.mode === 'strike' || a.mode === 'recover';
    if (chasing) {
      this.lightPoolMat.color.setHex(0xff4c38);
      this.lightPoolMat.opacity = 0.28 + Math.sin(time * 18) * 0.05;
    } else if (a.mode === 'search') {
      this.lightPoolMat.color.setHex(0xff9238);
      this.lightPoolMat.opacity = 0.23 + Math.sin(time * 10) * 0.03;
    } else if (sus > 0.01) {
      this.lightPoolMat.color.setRGB(1.0, 0.78 - sus * 0.55, 0.42 - sus * 0.32);
      this.lightPoolMat.opacity = 0.2 + sus * 0.22 + Math.sin(time * 16) * 0.03 * sus;
    } else {
      const watching = w.phase.id === 'watch-crossing' || w.phase.id === 'pivot-to-crossing';
      this.lightPoolMat.color.setHex(watching ? 0xffd782 : 0xf2c572);
      this.lightPoolMat.opacity = watching ? 0.19 : 0.13;
    }
  }
}
