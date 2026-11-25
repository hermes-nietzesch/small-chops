import * as THREE from 'three';
import { CLEARANCE, ROOM, type Vec2 } from '../config';
import type { Portion, SimEvent, SimState } from '../sim/sim';
import type { KitchenTextures } from './textures';

// ---------------------------------------------------------------------------
// Articulated protagonist & family rats (local +X = nose forward, +Z = right)
// ---------------------------------------------------------------------------
function createRatMesh(
  tex: KitchenTextures,
  scale = 1,
  furHex = 0x8f8276,
  earHex = 0xc7958b,
): {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  tail: THREE.Mesh[];
  paws: THREE.Mesh[];
} {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const fur = new THREE.MeshLambertMaterial({ map: tex.ratFur, color: furHex });
  const belly = new THREE.MeshLambertMaterial({ color: 0xa6998c });
  const skin = new THREE.MeshLambertMaterial({ color: earHex });
  const eyeMat = new THREE.MeshLambertMaterial({ color: 0x100e0d, emissive: 0x1a1512 });
  const whiskerMat = new THREE.MeshBasicMaterial({ color: 0xddd2c4 });

  // Torso + tapered rounded haunches
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.54, 0.68), fur);
  torso.position.set(0.02, 0.42, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  const rump = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 0.74), fur);
  rump.position.set(-0.34, 0.43, 0);
  rump.castShadow = true;
  body.add(rump);

  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.56), fur);
  shoulders.position.set(0.36, 0.39, 0);
  body.add(shoulders);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.54), belly);
  chest.position.set(0.18, 0.24, 0);
  body.add(chest);

  // Head + tapered snout + whiskers + ears + eyes
  const head = new THREE.Group();
  head.position.set(0.52, 0.45, 0);
  body.add(head);

  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.48), fur);
  skull.position.set(0.12, 0, 0);
  skull.castShadow = true;
  head.add(skull);

  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.28), fur);
  snout.position.set(0.44, -0.05, 0);
  snout.castShadow = true;
  head.add(snout);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.12), skin);
  nose.position.set(0.62, -0.04, 0);
  head.add(nose);

  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.22), skin);
    ear.position.set(-0.02, 0.24, s * 0.22);
    ear.rotation.y = s * 0.35;
    head.add(ear);

    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), eyeMat);
    eye.position.set(0.31, 0.08, s * 0.21);
    head.add(eye);

    const whiskerA = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.3), whiskerMat);
    whiskerA.position.set(0.48, -0.06, s * 0.23);
    whiskerA.rotation.y = s * 0.24;
    head.add(whiskerA);
  }

  // Four paws
  const paws: THREE.Mesh[] = [];
  const pawPositions: [number, number][] = [
    [0.32, -0.31],
    [0.32, 0.31],
    [-0.36, -0.35],
    [-0.36, 0.35],
  ];
  for (const [px, pz] of pawPositions) {
    const paw = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.16), skin);
    paw.position.set(px, 0.1, pz);
    paw.castShadow = true;
    body.add(paw);
    paws.push(paw);
  }

  // Segmented tail
  const tail: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1 - i * 0.014, 0.1 - i * 0.014), skin);
    seg.position.set(-0.78 - i * 0.36, 0.22 - i * 0.03, 0);
    body.add(seg);
    tail.push(seg);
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

  constructor(scene: THREE.Scene, tex: KitchenTextures) {
    this.rig = createRatMesh(tex, 1.0, 0x998c80, 0xcc9a90);
    scene.add(this.rig.root);
    scene.add(this.dustGroup);
  }

  clearDust() {
    for (const d of this.dust) this.dustGroup.remove(d.mesh);
    this.dust.length = 0;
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

    if (state.alert.caughtTimer > 0) {
      this.rig.body.scale.set(1.22, 0.45, 1.28);
      this.rig.body.position.y = 0;
      this.rig.body.rotation.z = Math.sin(time * 60) * 0.14;
      this.updateDust(dt);
      return;
    }

    const sprinting = r.sprinting && r.moving;
    const stride = r.distance * (sprinting ? 5.6 : 4.2);
    const movingAmt = Math.min(1, r.speed / 2.2);

    this.rig.body.scale.set(sprinting ? 1.12 : 1, sprinting ? 0.86 : 1, sprinting ? 0.94 : 1);
    const bob = Math.abs(Math.sin(stride)) * (sprinting ? 0.13 : 0.09) * movingAmt;
    const tearShake = state.tear.progress > 0 ? Math.sin(time * 38) * 0.05 : 0;
    this.rig.body.position.y = bob;
    this.rig.body.position.x = state.taut ? 0.05 : sprinting ? 0.08 : 0;
    this.rig.body.rotation.z = movingAmt * Math.sin(stride * 2) * (sprinting ? 0.09 : 0.05);

    this.rig.head.rotation.z =
      state.tear.progress > 0
        ? -0.22 + Math.sin(time * 32) * 0.16
        : sprinting
          ? -0.08 + Math.sin(stride * 2) * 0.06
          : Math.sin(time * 3.1) * 0.04;
    this.rig.head.rotation.y = tearShake * 3;

    this.rig.paws.forEach((p, idx) => {
      const phase = stride + (idx === 0 || idx === 3 ? 0 : Math.PI);
      const baseX = idx < 2 ? 0.32 : -0.36;
      const reach = sprinting ? 0.25 : 0.18;
      p.position.x = baseX + Math.sin(phase) * reach * movingAmt;
      p.position.y = 0.1 + Math.max(0, Math.cos(phase)) * (sprinting ? 0.16 : 0.12) * movingAmt;
    });

    this.rig.tail.forEach((seg, i) => {
      const amp = (0.06 + i * 0.055) * (0.35 + movingAmt * (sprinting ? 1.25 : 0.85));
      const w = Math.sin(stride * (sprinting ? 1.15 : 0.85) - i * 0.75 + time * 1.4) * amp;
      seg.position.z = w;
      seg.rotation.y = -w * 0.45;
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
// Sculpted bread heel (dark toasted crust + bright pale interior), torn piece, & crumbs
// ---------------------------------------------------------------------------
function createHeelGroup(tex: KitchenTextures, missingBite = false): THREE.Group {
  const g = new THREE.Group();
  const crust = new THREE.MeshLambertMaterial({ map: tex.breadCrust, color: 0xc89566 });
  const crumb = new THREE.MeshLambertMaterial({ map: tex.breadCrumb, color: 0xfff5dc, emissive: 0x3b2f19 });

  const depth = CLEARANCE.heelDepth; // 1.4 along local X
  const width = CLEARANCE.heelWidth; // 2.0 along local Z
  const baseW = missingBite ? width * 0.72 : width;
  const offsetZ = missingBite ? -width * 0.14 : 0;

  // Bright pale sliced crumb face facing +X (toward rat / front)
  const crumbFace = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.56, 0.66, baseW * 0.88), crumb);
  crumbFace.position.set(0.16, 0.34, offsetZ);
  crumbFace.castShadow = true;
  crumbFace.receiveShadow = true;
  g.add(crumbFace);

  const crumbCrown = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.44, 0.18, baseW * 0.72), crumb);
  crumbCrown.position.set(0.14, 0.74, offsetZ);
  g.add(crumbCrown);

  // Dark toasted rounded dome crust wrapping the heel back (-X), sides, and top
  const crustHeel = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.48, 0.72, baseW * 0.96), crust);
  crustHeel.position.set(-depth * 0.25, 0.37, offsetZ);
  crustHeel.castShadow = true;
  crustHeel.receiveShadow = true;
  g.add(crustHeel);

  const crustBackCap = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.24, 0.54, baseW * 0.82), crust);
  crustBackCap.position.set(-depth * 0.44, 0.28, offsetZ);
  crustBackCap.castShadow = true;
  g.add(crustBackCap);

  const crustDome = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.84, 0.26, baseW * 0.86), crust);
  crustDome.position.set(-0.08, 0.79, offsetZ);
  crustDome.castShadow = true;
  g.add(crustDome);

  const crustRidge = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.58, 0.14, baseW * 0.66), crust);
  crustRidge.position.set(-0.1, 0.96, offsetZ);
  g.add(crustRidge);

  // Side crust shoulders framing the bright pale crumb slice
  for (const s of [-1, 1]) {
    if (missingBite && s === 1) continue;
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.62, 0.68, 0.14), crust);
    cheek.position.set(0.06, 0.35, offsetZ + s * (baseW * 0.46));
    g.add(cheek);
  }

  if (missingBite) {
    // Jagged torn pale interior edge showing where the piece broke free
    const tearFace = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.52, 0.56, 0.24), crumb);
    tearFace.position.set(0.06, 0.3, offsetZ + baseW * 0.46);
    tearFace.rotation.y = 0.32;
    g.add(tearFace);
  }
  return g;
}

function createPieceGroup(tex: KitchenTextures): THREE.Group {
  const g = new THREE.Group();
  const crust = new THREE.MeshLambertMaterial({ map: tex.breadCrust, color: 0xc89566 });
  const crumb = new THREE.MeshLambertMaterial({ map: tex.breadCrumb, color: 0xfff5dc, emissive: 0x42341b });

  const w = CLEARANCE.pieceWidth; // 0.8 (clearly pale & small next to the 2.0 dark-crusted heel)
  const chunk = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.48, w * 0.88), crumb);
  chunk.position.set(0.04, 0.24, 0);
  chunk.castShadow = true;
  chunk.receiveShadow = true;
  g.add(chunk);

  const tuft = new THREE.Mesh(new THREE.BoxGeometry(w * 0.58, 0.2, w * 0.62), crumb);
  tuft.position.set(0.06, 0.54, 0.04);
  tuft.rotation.y = 0.25;
  g.add(tuft);

  const crustCorner = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 0.5, w * 0.72), crust);
  crustCorner.position.set(-w * 0.32, 0.25, -0.04);
  crustCorner.castShadow = true;
  g.add(crustCorner);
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

  consumeEvents(events: readonly SimEvent[]) {
    for (const e of events) {
      if (e.type === 'crumbs') this.spawnCrumbs(e.pos, e.strength);
      else if (e.type === 'detected') this.clearCrumbs();
    }
  }

  update(state: SimState, dt: number, time: number, hidePieceForSharing = false) {
    const f = state.food;
    const isHeel = f.portion === 'heel';
    this.heelMesh.visible = isHeel;
    this.pieceMesh.visible = !isHeel && !hidePieceForSharing;

    const active = isHeel ? this.heelMesh : this.pieceMesh;
    const jitter = state.tear.progress > 0 ? Math.sin(time * 42) * 0.06 : 0;
    active.position.set(f.pos.x + jitter, 0, f.pos.z);
    active.rotation.y = -f.yaw;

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
    this.waiter = createRatMesh(tex, 0.92, 0x84766a, 0xc29288);
    this.pups = [
      createRatMesh(tex, 0.66, 0x9f9286, 0xd0a298),
      createRatMesh(tex, 0.62, 0x7c7065, 0xc4958b),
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
