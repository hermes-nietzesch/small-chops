import * as THREE from 'three';
import { CLEARANCE, ROOM, type Vec2 } from '../config';
import type { Evening2State } from '../sim/evening2';
import { heelBitePoint, type Portion, type SimEvent, type SimState } from '../sim/sim';
import type { KitchenTextures } from './textures';

// ---------------------------------------------------------------------------
// Articulated protagonist & family rats (local +X = nose forward, +Z = right)
// ---------------------------------------------------------------------------
export function createRatMesh(
  tex: KitchenTextures,
  scale = 1,
  furHex = 0xb89d84,
  earHex = 0xdba498,
): {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  tail: THREE.Object3D[];
  paws: THREE.Mesh[];
} {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const fur = new THREE.MeshLambertMaterial({ map: tex.ratFur, color: furHex });
  const belly = new THREE.MeshLambertMaterial({ color: 0xd9c6b0 });
  const skin = new THREE.MeshLambertMaterial({ color: earHex });
  const innerEar = new THREE.MeshLambertMaterial({ color: 0xe69890 });
  const eyeMat = new THREE.MeshLambertMaterial({ color: 0x100d0c, emissive: 0x221914 });
  const whiskerMat = new THREE.MeshBasicMaterial({ color: 0xf4eadb });

  // Rotate base sphere +90deg around Z so UV/normal seam sits underneath against the floor (invisible from behind!)
  const torsoGeo = new THREE.SphereGeometry(0.36, 16, 12);
  torsoGeo.rotateZ(Math.PI / 2);
  const torsoPos = torsoGeo.attributes.position;
  for (let i = 0; i < torsoPos.count; i++) {
    const x = torsoPos.getX(i);
    const y = torsoPos.getY(i);
    const z = torsoPos.getZ(i);
    const t = (x + 0.36) / 0.72; // 0 = rump (-x), 1 = chest (+x)
    const widthFactor = 1.06 - 0.36 * t * t;
    const heightFactor = 0.88 - 0.16 * t;
    const archY = y > 0 ? y * heightFactor + Math.sin(t * Math.PI) * 0.04 : y * 0.45;
    torsoPos.setXYZ(i, x * 1.65, archY, z * widthFactor);
  }
  torsoGeo.computeVertexNormals();
  const torso = new THREE.Mesh(torsoGeo, fur);
  torso.position.set(-0.08, 0.28, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  // Tucked rounded hind thigh haunches for crisp rear silhouette
  const haunchGeo = new THREE.SphereGeometry(0.21, 10, 8);
  for (const s of [-1, 1]) {
    const haunch = new THREE.Mesh(haunchGeo, fur);
    haunch.scale.set(1.22, 0.92, 0.74);
    haunch.position.set(-0.34, 0.24, s * 0.22);
    haunch.rotation.y = s * -0.18;
    haunch.castShadow = true;
    body.add(haunch);
  }

  // Slender shoulders + warm pale underbelly
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), fur);
  shoulders.scale.set(1.12, 0.84, 0.82);
  shoulders.position.set(0.32, 0.3, 0);
  shoulders.castShadow = true;
  body.add(shoulders);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), belly);
  chest.scale.set(1.5, 0.46, 0.72);
  chest.position.set(0.04, 0.17, 0);
  body.add(chest);

  // Head + tapered conical muzzle + cupped rounded ears + whiskers
  const head = new THREE.Group();
  head.position.set(0.46, 0.39, 0);
  body.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), fur);
  skull.scale.set(1.15, 0.88, 0.92);
  skull.position.set(0.08, 0.01, 0);
  skull.castShadow = true;
  head.add(skull);

  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.17, 0.42, 10), fur);
  snout.rotation.z = -Math.PI / 2 - 0.14;
  snout.position.set(0.34, -0.05, 0);
  snout.castShadow = true;
  head.add(snout);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.056, 8, 6), skin);
  nose.position.set(0.55, -0.08, 0);
  head.add(nose);

  const earOuterGeo = new THREE.CylinderGeometry(0.145, 0.125, 0.036, 12);
  const earInnerGeo = new THREE.CylinderGeometry(0.105, 0.09, 0.04, 10);
  for (const s of [-1, 1]) {
    const earGroup = new THREE.Group();
    earGroup.position.set(-0.02, 0.21, s * 0.21);
    earGroup.rotation.set(s * 0.24, s * 0.42, -0.22);

    const earCup = new THREE.Mesh(earOuterGeo, fur);
    earCup.rotation.z = Math.PI / 2;
    earGroup.add(earCup);

    const earInner = new THREE.Mesh(earInnerGeo, innerEar);
    earInner.rotation.z = Math.PI / 2;
    earInner.position.x = 0.008;
    earGroup.add(earInner);
    head.add(earGroup);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 6), eyeMat);
    eye.position.set(0.24, 0.065, s * 0.165);
    head.add(eye);

    for (const pitch of [-0.14, 0.08]) {
      const whisker = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.01, 0.3, 5), whiskerMat);
      whisker.rotation.x = s * (Math.PI / 2 - 0.25);
      whisker.rotation.z = pitch;
      whisker.position.set(0.43, -0.06 + pitch * 0.12, s * 0.2);
      head.add(whisker);
    }
  }

  // Four tucked oval paws
  const paws: THREE.Mesh[] = [];
  const pawGeo = new THREE.SphereGeometry(0.095, 8, 6);
  const pawSpecs: [number, number, number][] = [
    [0.3, -0.24, 1.35],
    [0.3, 0.24, 1.35],
    [-0.34, -0.29, 1.72],
    [-0.34, 0.29, 1.72],
  ];
  for (const [px, pz, lenScale] of pawSpecs) {
    const paw = new THREE.Mesh(pawGeo, skin);
    paw.scale.set(lenScale, 0.62, 0.92);
    paw.position.set(px, 0.06, pz);
    paw.castShadow = true;
    body.add(paw);
    paws.push(paw);
  }

  // Seamless articulated tapered tail using nested joint pivots (zero broken sticks when swaying!)
  const tail: THREE.Object3D[] = [];
  const segCount = 6;
  const segLen = 0.25;
  const jointPitchRest = [0.22, -0.09, -0.07, -0.03, -0.01, 0];
  let parentJoint: THREE.Object3D = body;
  for (let i = 0; i < segCount; i++) {
    const joint = new THREE.Group();
    joint.position.set(i === 0 ? -0.56 : -segLen * 0.92, i === 0 ? 0.17 : 0, 0);
    joint.rotation.z = jointPitchRest[i];
    parentJoint.add(joint);

    const rBase = Math.max(0.015, 0.055 - i * 0.0072);
    const rTip = Math.max(0.01, 0.048 - i * 0.007);
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(rBase * 0.98, 7, 5), skin);
    joint.add(knuckle);

    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTip, rBase, segLen, 8), skin);
    seg.rotation.z = Math.PI / 2;
    seg.position.set(-segLen * 0.5, 0, 0);
    joint.add(seg);

    tail.push(joint);
    parentJoint = joint;
  }

  root.scale.setScalar(scale);
  return { root, body, head, tail, paws };
}

type DustPuff = { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number };

export class RatRig {
  readonly rig: ReturnType<typeof createRatMesh>;
  private readonly dustGroup = new THREE.Group();
  private readonly dustGeo = new THREE.BoxGeometry(0.16, 0.12, 0.16);
  private readonly dustMat = new THREE.MeshBasicMaterial({ color: 0xc2b29b, transparent: true, opacity: 0.55, depthWrite: false });
  private readonly dust: DustPuff[] = [];
  private dustCooldown = 0;
  private prevPos: Vec2 = { x: 0, z: 0 };
  private hasPrevPos = false;
  private walkCycle = 0;
  private readonly mouthWorld = new THREE.Vector3();

  constructor(scene: THREE.Scene, tex: KitchenTextures) {
    this.rig = createRatMesh(tex, 1.0, 0xc2a88e, 0xdca599);
    scene.add(this.rig.root);
    scene.add(this.dustGroup);
  }

  clearDust() {
    for (const d of this.dust) this.dustGroup.remove(d.mesh);
    this.dust.length = 0;
    this.hasPrevPos = false;
  }

  getMouthWorldPos(): THREE.Vector3 {
    this.rig.root.updateMatrixWorld(true);
    return this.rig.head.localToWorld(this.mouthWorld.set(0.5, -0.06, 0));
  }

  private spawnDust(pos: Vec2, heading: number) {
    const m = new THREE.Mesh(this.dustGeo, this.dustMat);
    const backX = -Math.cos(heading);
    const backZ = -Math.sin(heading);
    m.position.set(pos.x + backX * 0.55 + (Math.random() - 0.5) * 0.3, 0.12, pos.z + backZ * 0.55 + (Math.random() - 0.5) * 0.3);
    m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this.dustGroup.add(m);
    this.dust.push({
      mesh: m,
      vel: new THREE.Vector3(backX * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5), 0.7 + Math.random() * 0.9, backZ * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5)),
      life: 0,
      maxLife: 0.35 + Math.random() * 0.25,
    });
    while (this.dust.length > 40) {
      const old = this.dust.shift()!;
      this.dustGroup.remove(old.mesh);
    }
  }

  update(state: SimState, time: number, dt = 0) {
    const r = state.rat;
    this.rig.root.position.set(r.pos.x, 0, r.pos.z);
    this.rig.root.rotation.y = -r.heading;

    let stepDist = 0;
    let moveDot = 1;
    if (this.hasPrevPos) {
      const dx = r.pos.x - this.prevPos.x;
      const dz = r.pos.z - this.prevPos.z;
      stepDist = Math.hypot(dx, dz);
      if (stepDist > 1e-5) {
        moveDot = (dx * Math.cos(r.heading) + dz * Math.sin(r.heading)) / stepDist;
      }
    }
    this.prevPos = { x: r.pos.x, z: r.pos.z };
    this.hasPrevPos = true;

    if (state.alert.caughtTimer > 0) {
      this.rig.body.scale.set(1.22, 0.45, 1.28);
      this.rig.body.position.set(0, 0, 0);
      this.rig.body.rotation.z = Math.sin(time * 60) * 0.14;
      this.updateDust(dt);
      return;
    }

    const holdingHeel = state.food.held && state.food.portion === 'heel';
    const sprinting = r.sprinting && r.moving;
    const movingAmt = Math.min(1, r.speed / 2.2);

    const cycleFreq = holdingHeel ? 6.2 : sprinting ? 5.6 : 4.2;
    const stepSign = holdingHeel && moveDot < -0.15 ? -1 : 1;
    this.walkCycle += stepDist * cycleFreq * stepSign;
    const stride = this.walkCycle;

    if (holdingHeel) {
      const bite = heelBitePoint(r.pos, state.food.pos, state.food.yaw);
      this.applyPullPose(r, time, dt, stride, movingAmt, stepDist, sprinting, bite, state.taut, state.tear.progress > 0);
    } else {
      this.applyFreePose(r, time, dt, stride, movingAmt, sprinting, state.food.held && state.food.portion === 'piece');
    }
  }

  updateForEvening2(state: Evening2State, time: number, dt = 0) {
    const r = state.rat;
    this.rig.root.position.set(r.pos.x, 0, r.pos.z);
    this.rig.root.rotation.y = -r.heading;

    let stepDist = 0;
    let moveDot = 1;
    if (this.hasPrevPos) {
      const dx = r.pos.x - this.prevPos.x;
      const dz = r.pos.z - this.prevPos.z;
      stepDist = Math.hypot(dx, dz);
      if (stepDist > 1e-5) {
        moveDot = (dx * Math.cos(r.heading) + dz * Math.sin(r.heading)) / stepDist;
      }
    }
    this.prevPos = { x: r.pos.x, z: r.pos.z };
    this.hasPrevPos = true;

    const holdingCloth = state.cloth.held && !state.cloth.deployed;
    const sprinting = r.sprinting && r.moving;
    const movingAmt = Math.min(1, r.speed / 2.2);
    const cycleFreq = holdingCloth ? 6.2 : sprinting ? 5.6 : 4.2;
    const stepSign = holdingCloth && moveDot < -0.15 ? -1 : 1;
    this.walkCycle += stepDist * cycleFreq * stepSign;

    if (holdingCloth) {
      this.applyPullPose(r, time, dt, this.walkCycle, movingAmt, stepDist, sprinting, state.cloth.tip, state.taut, false);
    } else {
      this.applyFreePose(r, time, dt, this.walkCycle, movingAmt, sprinting, false);
    }
  }

  private applyPullPose(
    r: SimState['rat'],
    time: number,
    dt: number,
    stride: number,
    movingAmt: number,
    _stepDist: number,
    sprinting: boolean,
    bite: Vec2,
    taut: boolean,
    tearing: boolean,
  ) {
    const biteDist = Math.hypot(bite.x - r.pos.x, bite.z - r.pos.z);
    const gripOffsetX = Math.max(-0.22, Math.min(0.28, biteDist - 0.9));
    const heave = Math.sin(stride * 2) * 0.022 * movingAmt;
    const tearJitter = tearing ? Math.sin(time * 38) * 0.05 : 0;

    this.rig.body.scale.set(taut ? 1.05 : 1.0, 0.91, 1.05);
    this.rig.body.position.set(gripOffsetX + heave, 0.01 + Math.abs(Math.sin(stride)) * 0.035 * movingAmt, 0);
    this.rig.body.rotation.z = 0.065 + movingAmt * Math.sin(stride * 2) * 0.03;

    this.rig.head.rotation.z = tearing ? -0.26 + Math.sin(time * 32) * 0.14 : -0.22 - (taut ? 0.04 : 0);
    this.rig.head.rotation.y = tearJitter * 2.8;

    this.rig.paws.forEach((p, idx) => {
      const phase = stride + (idx === 0 || idx === 3 ? 0 : Math.PI);
      const baseX = idx < 2 ? 0.3 : -0.34;
      p.position.x = baseX + Math.sin(phase) * 0.125 * movingAmt;
      p.position.y = 0.06 + Math.max(0, Math.cos(phase)) * 0.06 * movingAmt;
    });

    this.rig.tail.forEach((joint, i) => {
      const amp = (0.03 + i * 0.016) * (0.25 + movingAmt * 0.65);
      joint.rotation.y = Math.sin(stride * 0.85 - i * 0.65 + time * 1.4) * amp;
    });

    if (sprinting && dt > 0) {
      this.dustCooldown -= dt;
      if (this.dustCooldown <= 0) {
        this.spawnDust(r.pos, r.heading);
        this.dustCooldown = 0.075;
      }
    }
    this.updateDust(dt);
  }

  private applyFreePose(
    r: SimState['rat'],
    time: number,
    dt: number,
    stride: number,
    movingAmt: number,
    sprinting: boolean,
    liftingPiece: boolean,
  ) {
    this.rig.body.scale.set(sprinting ? 1.12 : 1, sprinting ? 0.86 : 1, sprinting ? 0.94 : 1);
    const bob = Math.abs(Math.sin(stride)) * (sprinting ? 0.13 : 0.09) * movingAmt;
    this.rig.body.position.set(sprinting ? 0.08 : 0, bob, 0);
    this.rig.body.rotation.z = movingAmt * Math.sin(stride * 2) * (sprinting ? 0.09 : 0.05);

    const liftBase = liftingPiece ? 0.11 : 0;
    this.rig.head.rotation.z = sprinting
      ? liftBase - 0.05 + Math.sin(stride * 2) * 0.05
      : liftBase + Math.sin(time * 3.1) * 0.04;
    this.rig.head.rotation.y = 0;

    this.rig.paws.forEach((p, idx) => {
      const phase = stride + (idx === 0 || idx === 3 ? 0 : Math.PI);
      const baseX = idx < 2 ? 0.3 : -0.34;
      const reach = sprinting ? 0.24 : 0.17;
      p.position.x = baseX + Math.sin(phase) * reach * movingAmt;
      p.position.y = 0.06 + Math.max(0, Math.cos(phase)) * (sprinting ? 0.14 : 0.1) * movingAmt;
    });

    this.rig.tail.forEach((joint, i) => {
      const amp = (0.045 + i * 0.022) * (0.35 + movingAmt * (sprinting ? 1.15 : 0.8));
      joint.rotation.y = Math.sin(stride * (sprinting ? 1.15 : 0.85) - i * 0.65 + time * 1.4) * amp;
    });

    if (sprinting && dt > 0) {
      this.dustCooldown -= dt;
      if (this.dustCooldown <= 0) {
        this.spawnDust(r.pos, r.heading);
        this.dustCooldown = 0.075;
      }
    }
    this.updateDust(dt);
  }

  private updateDust(dt: number) {
    if (dt <= 0) return;
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        this.dustGroup.remove(d.mesh);
        this.dust.splice(i, 1);
        continue;
      }
      d.mesh.position.addScaledVector(d.vel, dt);
      d.vel.multiplyScalar(Math.max(0, 1 - 3.5 * dt));
      const s = 1 - d.life / d.maxLife;
      d.mesh.scale.setScalar(Math.max(0.01, s * 1.25));
    }
  }
}

// ---------------------------------------------------------------------------
// Sculpted artisan bread heel (golden baked dome + pale crumb), torn piece, & crumbs
// ---------------------------------------------------------------------------
function buildLoafHeelGeometries(missingBite: boolean): {
  crustGeo: THREE.BufferGeometry;
  crumbGeo: THREE.BufferGeometry;
} {
  const rings = 12;
  const segs = 18;
  const depth = CLEARANCE.heelDepth; // 1.4 along local X
  const width = CLEARANCE.heelWidth; // 2.0 along local Z
  const halfWidthMax = width * 0.49; // 0.98 -> stays cleanly within collision capsule width 2.0
  const maxHeight = 0.66;
  const cutZ = 0.24;

  const evalPoint = (u: number, theta: number): [number, number, number] => {
    // Broad U-shaped cob heel curving seamlessly into a plump rounded crust nose at u = 1
    const uClamped = Math.min(0.999, u);
    const planProfile = Math.pow(Math.max(0.008, 1 - Math.pow(uClamped, 3.0)), 0.48);
    const domeHeight = maxHeight * Math.pow(Math.max(0.015, 1 - Math.pow(uClamped, 2.5)), 0.44);
    const puff = 0.88 + 0.12 * Math.sin(theta * 0.85 + 0.35);
    const c = Math.cos(theta);
    const s = Math.sin(theta);

    let x = 0.56 - 0.12 * s * (1 - u) - u * (depth - 0.18);
    let z = c * halfWidthMax * planProfile * puff;
    let y = Math.pow(Math.max(0, s), 0.78) * domeHeight;

    if (u > 0.999) {
      x = -depth * 0.47;
      z = 0;
      y = 0.03;
    }

    if (missingBite && z > cutZ) {
      // Torn off cheek: jagged interior cut plane along +Z
      const jag = 0.035 * Math.sin(u * 17 + theta * 5);
      z = Math.min(z, cutZ + jag);
      y *= 0.9;
    }
    return [x, y, z];
  };

  // 1. Crust dome + flat base (top-down planar UVs prevent polar pinch creases at the heel tip)
  const crustPos: number[] = [];
  const crustUv: number[] = [];
  const crustIdx: number[] = [];
  const grid: number[][] = [];

  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    const row: number[] = [];
    for (let j = 0; j <= segs; j++) {
      const v = j / segs;
      const theta = v * Math.PI;
      const [x, y, z] = evalPoint(u, theta);
      const idx = crustPos.length / 3;
      crustPos.push(x, y, z);
      crustUv.push(0.5 + z / width, Math.min(1, Math.max(0, (0.58 - x) / (depth - 0.12))));
      row.push(idx);
    }
    grid.push(row);
  }

  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = grid[i][j];
      const b = grid[i][j + 1];
      const c = grid[i + 1][j];
      const d = grid[i + 1][j + 1];
      crustIdx.push(a, b, c, c, b, d);
    }
  }
  // Bottom sole sealing floor contact
  for (let i = 0; i < rings; i++) {
    const r0 = grid[i][0];
    const r1 = grid[i + 1][0];
    const l0 = grid[i][segs];
    const l1 = grid[i + 1][segs];
    crustIdx.push(r0, r1, l0, r1, l1, l0);
  }

  const crustGeo = new THREE.BufferGeometry();
  crustGeo.setAttribute('position', new THREE.Float32BufferAttribute(crustPos, 3));
  crustGeo.setAttribute('uv', new THREE.Float32BufferAttribute(crustUv, 2));
  crustGeo.setIndex(crustIdx);
  crustGeo.computeVertexNormals();

  // 2. Bright porous sliced crumb front cap (+X), plus torn cheek cap if missingBite
  const crumbPos: number[] = [];
  const crumbUv: number[] = [];
  const crumbIdx: number[] = [];

  const sliceZCenter = missingBite ? -0.32 : 0;
  const centerIdx = 0;
  crumbPos.push(0.55, 0.24, sliceZCenter);
  crumbUv.push(0.5, 0.45);
  for (let j = 0; j <= segs; j++) {
    const theta = (j / segs) * Math.PI;
    const [x, y, z] = evalPoint(0, theta);
    crumbPos.push(x + 0.008, y, z);
    crumbUv.push(0.5 + z * 0.4, 0.1 + y * 0.9);
  }
  for (let j = 0; j < segs; j++) {
    crumbIdx.push(centerIdx, 1 + j + 1, 1 + j);
  }
  // Seal bottom chord of front slice
  crumbIdx.push(centerIdx, 1, 1 + segs);

  if (missingBite) {
    // Bright torn interior wall facing +Z where the chunk broke off
    const tearCenterIdx = crumbPos.length / 3;
    crumbPos.push(-0.02, 0.28, cutZ + 0.025);
    crumbUv.push(0.5, 0.5);
    const tearRing: number[] = [];
    const samples: [number, number][] = [];
    for (let i = 0; i <= rings; i++) samples.push([i / rings, 0.14]);
    for (let i = rings; i >= 0; i--) samples.push([i / rings, Math.PI * 0.48]);
    for (const [su, st] of samples) {
      const [tx, ty, tz] = evalPoint(su, st);
      tearRing.push(crumbPos.length / 3);
      crumbPos.push(tx, Math.max(0.02, ty), Math.max(cutZ - 0.02, tz) + 0.02);
      crumbUv.push(0.5 + tx * 0.5, 0.1 + ty * 0.9);
    }
    for (let k = 0; k < tearRing.length - 1; k++) {
      crumbIdx.push(tearCenterIdx, tearRing[k + 1], tearRing[k]);
    }
    crumbIdx.push(tearCenterIdx, tearRing[0], tearRing[tearRing.length - 1]);
  }

  const crumbGeo = new THREE.BufferGeometry();
  crumbGeo.setAttribute('position', new THREE.Float32BufferAttribute(crumbPos, 3));
  crumbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(crumbUv, 2));
  crumbGeo.setIndex(crumbIdx);
  crumbGeo.computeVertexNormals();

  return { crustGeo, crumbGeo };
}

function createHeelGroup(tex: KitchenTextures, missingBite = false): THREE.Group {
  const g = new THREE.Group();
  const crust = new THREE.MeshLambertMaterial({ map: tex.breadCrust, color: 0xffebd4 });
  const crumb = new THREE.MeshLambertMaterial({ map: tex.breadCrumb, color: 0xfff8e6, emissive: 0x3b2c14 });

  const { crustGeo, crumbGeo } = buildLoafHeelGeometries(missingBite);
  const crustMesh = new THREE.Mesh(crustGeo, crust);
  crustMesh.castShadow = true;
  crustMesh.receiveShadow = true;
  g.add(crustMesh);

  const crumbMesh = new THREE.Mesh(crumbGeo, crumb);
  crumbMesh.castShadow = true;
  crumbMesh.receiveShadow = true;
  g.add(crumbMesh);
  return g;
}

function createPieceGroup(tex: KitchenTextures): THREE.Group {
  const g = new THREE.Group();
  const crust = new THREE.MeshLambertMaterial({ map: tex.breadCrust, color: 0xffebd4 });
  const crumb = new THREE.MeshLambertMaterial({ map: tex.breadCrumb, color: 0xfff8e6, emissive: 0x45351a });

  const r = CLEARANCE.pieceWidth * 0.45; // 0.36 -> fits cleanly inside pieceWidth = 0.8
  const bodyGeo = new THREE.SphereGeometry(r, 12, 8);
  const pos = bodyGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const wobble = 1 + 0.12 * Math.sin(x * 11 + z * 9);
    pos.setXYZ(i, x * 0.96 * wobble, y > 0 ? y * 0.72 * wobble : y * 0.28, z * 1.04 * wobble);
  }
  bodyGeo.computeVertexNormals();

  const chunk = new THREE.Mesh(bodyGeo, crumb);
  chunk.position.set(0.03, 0.14, 0);
  chunk.castShadow = true;
  chunk.receiveShadow = true;
  g.add(chunk);

  // Soft puffy torn crumb tuft + curved golden-brown crust lip on one edge
  const tuft = new THREE.Mesh(new THREE.SphereGeometry(r * 0.56, 8, 6), crumb);
  tuft.scale.set(1.0, 0.72, 1.15);
  tuft.position.set(0.08, 0.32, 0.06);
  g.add(tuft);

  const crustLip = new THREE.Mesh(new THREE.SphereGeometry(r * 0.65, 10, 6), crust);
  crustLip.scale.set(0.45, 0.78, 1.25);
  crustLip.position.set(-0.22, 0.2, -0.02);
  crustLip.castShadow = true;
  g.add(crustLip);
  return g;
}

type Crumb = { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number };

export class BreadRig {
  readonly heelMesh: THREE.Group;
  readonly pieceMesh: THREE.Group;
  readonly remainderMesh: THREE.Group;
  private readonly crumbs: Crumb[] = [];
  private readonly crumbGroup = new THREE.Group();
  private readonly crumbGeo = new THREE.BoxGeometry(0.11, 0.09, 0.11);
  private readonly crumbMat: THREE.MeshLambertMaterial;
  private enabled = true;

  constructor(scene: THREE.Scene, tex: KitchenTextures) {
    this.heelMesh = createHeelGroup(tex, false);
    this.pieceMesh = createPieceGroup(tex);
    this.remainderMesh = createHeelGroup(tex, true);
    this.crumbMat = new THREE.MeshLambertMaterial({ map: tex.breadCrumb, color: 0xf7e7c0 });

    scene.add(this.heelMesh);
    scene.add(this.pieceMesh);
    this.remainderMesh.visible = false;
    scene.add(this.remainderMesh);
    scene.add(this.crumbGroup);
  }

  spawnCrumbs(pos: Vec2, strength: number) {
    const count = Math.max(4, Math.round(strength * 14));
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.crumbGeo, this.crumbMat);
      m.position.set(pos.x + (Math.random() - 0.5) * 0.5, 0.35 + Math.random() * 0.35, pos.z + (Math.random() - 0.5) * 0.5);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.crumbGroup.add(m);
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.8 + Math.random() * 2.4) * (0.6 + strength * 0.6);
      this.crumbs.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 1.4 + Math.random() * 2.2, Math.sin(ang) * spd),
        life: 0,
        maxLife: 1.0 + Math.random() * 0.9,
      });
    }
    while (this.crumbs.length > 90) {
      const old = this.crumbs.shift()!;
      this.crumbGroup.remove(old.mesh);
    }
  }

  clearCrumbs() {
    for (const c of this.crumbs) this.crumbGroup.remove(c.mesh);
    this.crumbs.length = 0;
  }

  setVisible(visible: boolean) {
    this.enabled = visible;
    this.crumbGroup.visible = visible;
    if (!visible) {
      this.heelMesh.visible = false;
      this.pieceMesh.visible = false;
      this.remainderMesh.visible = false;
    }
  }

  consumeEvents(events: readonly SimEvent[]) {
    for (const e of events) {
      if (e.type === 'crumbs') this.spawnCrumbs(e.pos, e.strength);
      else if (e.type === 'detected') this.clearCrumbs();
    }
  }

  update(
    state: SimState,
    dt: number,
    time: number,
    hidePieceForSharing = false,
    ratMouthPos?: THREE.Vector3,
  ) {
    if (!this.enabled) {
      this.heelMesh.visible = false;
      this.pieceMesh.visible = false;
      this.remainderMesh.visible = false;
      return;
    }
    const f = state.food;
    const isHeel = f.portion === 'heel';
    this.heelMesh.visible = isHeel;
    this.pieceMesh.visible = !isHeel && !hidePieceForSharing;

    if (isHeel) {
      const jitter = state.tear.progress > 0 ? Math.sin(time * 42) * 0.05 : 0;
      this.heelMesh.position.set(f.pos.x + jitter, 0, f.pos.z);
      this.heelMesh.rotation.set(0, -f.yaw, 0);
    } else if (f.held && ratMouthPos) {
      // Torn piece lifted cleanly between the rat's teeth while scurrying forward
      const h = state.rat.heading;
      this.pieceMesh.position.set(
        ratMouthPos.x + Math.cos(h) * 0.2,
        Math.max(0.18, ratMouthPos.y - 0.1),
        ratMouthPos.z + Math.sin(h) * 0.2,
      );
      this.pieceMesh.rotation.set(0, -h, 0.12);
    } else {
      this.pieceMesh.position.set(f.pos.x, 0, f.pos.z);
      this.pieceMesh.rotation.set(0, -f.yaw, 0);
    }

    if (state.remainder) {
      this.remainderMesh.visible = true;
      this.remainderMesh.position.set(state.remainder.pos.x, 0, state.remainder.pos.z);
      this.remainderMesh.rotation.y = -state.remainder.yaw;
    } else {
      this.remainderMesh.visible = false;
    }

    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        this.crumbGroup.remove(c.mesh);
        this.crumbs.splice(i, 1);
        continue;
      }
      c.vel.y -= 9.5 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      if (c.mesh.position.y < 0.05) {
        c.mesh.position.y = 0.05;
        c.vel.y *= -0.25;
        c.vel.x *= 0.65;
        c.vel.z *= 0.65;
      }
      const s = 1 - Math.max(0, (c.life - c.maxLife * 0.65) / (c.maxLife * 0.35));
      c.mesh.scale.setScalar(Math.max(0.01, s));
    }
  }
}

// ---------------------------------------------------------------------------
// Waiting family rats at the nest opening + distinct delivery choreography
// ---------------------------------------------------------------------------
export class FamilyRig {
  private readonly waiter: ReturnType<typeof createRatMesh>;
  private readonly pups: ReturnType<typeof createRatMesh>[];
  private readonly sharedMorsels: THREE.Mesh[] = [];
  private deliveryClock = 0;

  constructor(scene: THREE.Scene, tex: KitchenTextures) {
    this.waiter = createRatMesh(tex, 0.92, 0xad9279, 0xd49d92);
    this.pups = [
      createRatMesh(tex, 0.66, 0xc7ad94, 0xe0aa9e),
      createRatMesh(tex, 0.62, 0xa28870, 0xd49f94),
    ];
    scene.add(this.waiter.root);
    for (const p of this.pups) scene.add(p.root);

    const crumb = new THREE.MeshLambertMaterial({ map: tex.breadCrumb, color: 0xfff5dc, emissive: 0x3b2f19 });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.3), crumb);
      m.visible = false;
      m.castShadow = true;
      scene.add(m);
      this.sharedMorsels.push(m);
    }
    this.reset();
  }

  reset() {
    this.deliveryClock = 0;
    const cx = (ROOM.nestOpening.minX + ROOM.nestOpening.maxX) / 2;
    this.waiter.root.position.set(cx + 0.8, 0, -0.55);
    this.waiter.root.rotation.y = -Math.PI / 2 - 0.15;
    this.pups[0].root.position.set(cx - 0.85, 0, -2.0);
    this.pups[0].root.rotation.y = -Math.PI / 2 + 0.2;
    this.pups[1].root.position.set(cx + 0.55, 0, -2.35);
    this.pups[1].root.rotation.y = -Math.PI / 2 - 0.25;
    for (const m of this.sharedMorsels) m.visible = false;
  }

  setVisible(visible: boolean) {
    this.waiter.root.visible = visible;
    for (const p of this.pups) p.root.visible = visible;
    if (!visible) {
      for (const m of this.sharedMorsels) m.visible = false;
    }
  }

  update(state: SimState, dt: number, time: number): boolean {
    if (state.mode !== 'delivered') {
      this.deliveryClock = 0;
      for (const m of this.sharedMorsels) m.visible = false;
      this.waiter.head.rotation.y = Math.sin(time * 1.4) * 0.22;
      this.waiter.head.rotation.z = Math.sin(time * 2.5) * 0.05;
      this.pups.forEach((p, idx) => {
        p.head.rotation.y = Math.sin(time * 1.8 + idx * 2) * 0.18;
      });
      return false;
    }

    this.deliveryClock += dt;
    const food = state.food.pos;
    const portion: Portion = state.deliveredPortion ?? state.food.portion;
    const k = Math.min(1, this.deliveryClock / 1.4);

    if (portion === 'heel') {
      const spots: [THREE.Vector3, { root: THREE.Group; head: THREE.Group }][] = [
        [new THREE.Vector3(food.x + 1.25, 0, food.z + 0.15), this.waiter],
        [new THREE.Vector3(food.x - 1.1, 0, food.z - 0.35), this.pups[0]],
        [new THREE.Vector3(food.x + 0.15, 0, food.z - 1.15), this.pups[1]],
      ];
      for (const [target, actor] of spots) {
        actor.root.position.lerp(target, Math.min(1, dt * 3.2));
        const ang = Math.atan2(food.z - actor.root.position.z, food.x - actor.root.position.x);
        actor.root.rotation.y = -ang;
        actor.head.rotation.z = -0.2 + Math.sin(time * 10 + target.x * 3) * 0.1;
      }
      return false;
    }

    const breakDone = this.deliveryClock > 1.05;
    const waiterSpot = new THREE.Vector3(food.x + 0.72, 0, food.z - 0.15);
    this.waiter.root.position.lerp(waiterSpot, Math.min(1, dt * 3.8));
    const wAng = Math.atan2(food.z - this.waiter.root.position.z, food.x - this.waiter.root.position.x);
    this.waiter.root.rotation.y = -wAng;
    this.waiter.head.rotation.z = breakDone ? -0.1 : -0.25 + Math.sin(time * 22) * 0.15;

    const pupTargets = [
      new THREE.Vector3(food.x - 0.95, 0, food.z - 0.65),
      new THREE.Vector3(food.x + 0.25, 0, food.z - 1.15),
    ];
    this.pups.forEach((p, i) => {
      p.root.position.lerp(pupTargets[i], Math.min(1, dt * (breakDone ? 3.5 : 1.5)));
      const a = Math.atan2(food.z - p.root.position.z, food.x - p.root.position.x);
      p.root.rotation.y = -a;
      p.head.rotation.z = breakDone ? -0.18 + Math.sin(time * 12 + i) * 0.1 : 0.05;
    });

    if (breakDone) {
      const spread = Math.min(1, (this.deliveryClock - 1.05) / 0.9);
      const targets = [
        new THREE.Vector3(food.x + 0.2, 0.12, food.z + 0.12),
        new THREE.Vector3(food.x - 0.55, 0.12, food.z - 0.4),
        new THREE.Vector3(food.x + 0.1, 0.12, food.z - 0.7),
      ];
      this.sharedMorsels.forEach((m, i) => {
        m.visible = true;
        m.position.set(
          food.x + (targets[i].x - food.x) * spread,
          0.12 + Math.sin(spread * Math.PI) * 0.12,
          food.z + (targets[i].z - food.z) * spread,
        );
        m.rotation.y = i * 1.1 + k;
      });
    }
    return breakDone;
  }
}
