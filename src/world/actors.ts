import * as THREE from 'three';
import { CLEARANCE, ROOM, VISION, WORKER_VISUAL, type Vec2 } from '../config';
import { getLevel } from '../sim/level';
import type { Portion, SimEvent, SimState } from '../sim/sim';
import { visibilityFan } from '../sim/worker';

// ---------------------------------------------------------------------------
// Articulated protagonist rat (local +X = nose forward, +Z = right)
// ---------------------------------------------------------------------------
function createRatMesh(scale = 1, furHex = 0x7b7168, earHex = 0xb88b82): {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  tail: THREE.Mesh[];
  paws: THREE.Mesh[];
} {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const fur = new THREE.MeshStandardMaterial({ color: furHex, roughness: 0.85 });
  const belly = new THREE.MeshStandardMaterial({ color: 0x9b9085, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: earHex, roughness: 0.7 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2 });

  // Torso + haunches
  const torso = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.56, 0.72), fur);
  torso.position.set(0.0, 0.42, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  const rump = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.58, 0.78), fur);
  rump.position.set(-0.34, 0.43, 0);
  rump.castShadow = true;
  body.add(rump);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.3, 0.58), belly);
  chest.position.set(0.18, 0.24, 0);
  body.add(chest);

  // Head + snout + ears + eyes
  const head = new THREE.Group();
  head.position.set(0.52, 0.45, 0);
  body.add(head);

  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.42, 0.54), fur);
  skull.position.set(0.14, 0, 0);
  skull.castShadow = true;
  head.add(skull);

  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.3), fur);
  snout.position.set(0.46, -0.05, 0);
  snout.castShadow = true;
  head.add(snout);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.12), skin);
  nose.position.set(0.64, -0.04, 0);
  head.add(nose);

  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.22), skin);
    ear.position.set(-0.02, 0.25, s * 0.24);
    ear.rotation.y = s * 0.35;
    head.add(ear);

    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), eyeMat);
    eye.position.set(0.34, 0.08, s * 0.22);
    head.add(eye);
  }

  // Four paws
  const paws: THREE.Mesh[] = [];
  const pawPositions: [number, number][] = [
    [0.32, -0.32],
    [0.32, 0.32],
    [-0.36, -0.36],
    [-0.36, 0.36],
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

export class RatRig {
  readonly rig = createRatMesh(1.0, 0x867c72, 0xc2938a);

  constructor(scene: THREE.Scene) {
    scene.add(this.rig.root);
  }

  update(state: SimState, time: number) {
    const r = state.rat;
    this.rig.root.position.set(r.pos.x, 0, r.pos.z);
    this.rig.root.rotation.y = -r.heading;

    const stride = r.distance * 4.2;
    const movingAmt = Math.min(1, r.speed / 2.2);

    // Scurry bob + subtle drag strain
    const bob = Math.abs(Math.sin(stride)) * 0.09 * movingAmt;
    const tearShake = state.tear.progress > 0 ? Math.sin(time * 38) * 0.05 : 0;
    this.rig.body.position.y = bob;
    this.rig.body.position.x = state.taut ? 0.05 : 0;
    this.rig.body.rotation.z = movingAmt * Math.sin(stride * 2) * 0.05;

    // Head breath or tear nibble
    this.rig.head.rotation.z = state.tear.progress > 0 ? -0.22 + Math.sin(time * 32) * 0.16 : Math.sin(time * 3.1) * 0.04;
    this.rig.head.rotation.y = tearShake * 3;

    // Alternating paw scurry
    this.rig.paws.forEach((p, idx) => {
      const phase = stride + (idx === 0 || idx === 3 ? 0 : Math.PI);
      const baseX = idx < 2 ? 0.32 : -0.36;
      p.position.x = baseX + Math.sin(phase) * 0.18 * movingAmt;
      p.position.y = 0.1 + Math.max(0, Math.cos(phase)) * 0.12 * movingAmt;
    });

    // Trailing wagging tail
    this.rig.tail.forEach((seg, i) => {
      const w = Math.sin(stride * 0.85 - i * 0.75 + time * 1.4) * (0.06 + i * 0.055) * (0.35 + movingAmt * 0.85);
      seg.position.z = w;
      seg.rotation.y = -w * 0.45;
    });
  }
}

// ---------------------------------------------------------------------------
// Bread heel, torn piece, non-interactive torn remainder, and crumb particles
// ---------------------------------------------------------------------------
function createHeelGroup(missingBite = false): THREE.Group {
  const g = new THREE.Group();
  // High-value pale crumb & golden crust so the bread stands out clearly across the kitchen.
  const crust = new THREE.MeshStandardMaterial({ color: 0xb97c3e, roughness: 0.78 });
  const crumb = new THREE.MeshStandardMaterial({ color: 0xf4e8c8, roughness: 0.88, emissive: 0x302614, emissiveIntensity: 0.22 });

  const depth = CLEARANCE.heelDepth; // along local X
  const width = CLEARANCE.heelWidth; // along local Z

  // Main pale sliced face (facing +X / rat side) & rounded dark-golden heel crust on -X
  const baseW = missingBite ? width * 0.72 : width;
  const offsetZ = missingBite ? -width * 0.14 : 0;

  const crumbCore = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.78, 0.72, baseW * 0.94), crumb);
  crumbCore.position.set(0.08, 0.36, offsetZ);
  crumbCore.castShadow = true;
  crumbCore.receiveShadow = true;
  g.add(crumbCore);

  const crustBack = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.36, 0.78, baseW), crust);
  crustBack.position.set(-depth * 0.34, 0.39, offsetZ);
  crustBack.castShadow = true;
  crustBack.receiveShadow = true;
  g.add(crustBack);

  const crustTop = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.86, 0.24, baseW * 0.9), crust);
  crustTop.position.set(-0.04, 0.82, offsetZ);
  crustTop.castShadow = true;
  g.add(crustTop);

  if (missingBite) {
    // Jagged torn edge where the piece came off
    const tearFace = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.5, 0.56, 0.22), crumb);
    tearFace.position.set(0.06, 0.32, offsetZ + baseW * 0.48);
    tearFace.rotation.y = 0.28;
    g.add(tearFace);
  }
  return g;
}

function createPieceGroup(): THREE.Group {
  const g = new THREE.Group();
  const crust = new THREE.MeshStandardMaterial({ color: 0xb97c3e, roughness: 0.78 });
  const crumb = new THREE.MeshStandardMaterial({ color: 0xf4e8c8, roughness: 0.88, emissive: 0x302614, emissiveIntensity: 0.22 });

  const w = CLEARANCE.pieceWidth;
  const chunk = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.52, w * 0.92), crumb);
  chunk.position.set(0, 0.26, 0);
  chunk.castShadow = true;
  chunk.receiveShadow = true;
  g.add(chunk);

  const edge = new THREE.Mesh(new THREE.BoxGeometry(w * 0.35, 0.56, w * 0.96), crust);
  edge.position.set(-w * 0.32, 0.28, 0);
  edge.castShadow = true;
  g.add(edge);
  return g;
}

type Crumb = { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number };

export class BreadRig {
  readonly heelMesh = createHeelGroup(false);
  readonly pieceMesh = createPieceGroup();
  readonly remainderMesh = createHeelGroup(true);
  private readonly crumbs: Crumb[] = [];
  private readonly crumbGroup = new THREE.Group();
  private readonly crumbGeo = new THREE.BoxGeometry(0.11, 0.09, 0.11);
  private readonly crumbMat = new THREE.MeshStandardMaterial({ color: 0xf1e1b8, roughness: 0.9 });

  constructor(scene: THREE.Scene) {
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
    // Keep crumb count bounded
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
  private readonly waiter = createRatMesh(0.92, 0x73685e, 0xb88b82);
  private readonly pups = [
    createRatMesh(0.66, 0x8d8277, 0xc99c92),
    createRatMesh(0.62, 0x6f645b, 0xbe9086),
  ];
  private readonly sharedMorsels: THREE.Mesh[] = [];
  private deliveryClock = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.waiter.root);
    for (const p of this.pups) scene.add(p.root);

    const crumb = new THREE.MeshStandardMaterial({ color: 0xf4e8c8, roughness: 0.85, emissive: 0x302614, emissiveIntensity: 0.2 });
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

  /** Returns true once the waiting rat has broken the torn piece into shared morsels. */
  update(state: SimState, dt: number, time: number): boolean {
    if (state.mode !== 'delivered') {
      this.deliveryClock = 0;
      for (const m of this.sharedMorsels) m.visible = false;
      // Gentle idle waiting animation at the nest threshold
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
      // Whole heel: family gathers closely around the intact heel together.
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

    // Torn piece: waiting rat steps up, breaks the piece apart, and shares morsels with the smaller rats.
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

// ---------------------------------------------------------------------------
// Articulated kitchen worker + heavy readable boots + exact floor light pool
// ---------------------------------------------------------------------------
export class WorkerRig {
  readonly root = new THREE.Group();
  private readonly leftBoot = new THREE.Group();
  private readonly rightBoot = new THREE.Group();
  private readonly upperBody = new THREE.Group();
  private readonly plantRing: THREE.Mesh;
  private readonly lightPoolMesh: THREE.Mesh;
  private readonly lightPoolMat: THREE.MeshBasicMaterial;
  private readonly lightPoolGeo: THREE.BufferGeometry;
  private readonly shadowDisc: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const bootLeather = new THREE.MeshStandardMaterial({ color: 0x261a14, roughness: 0.72 });
    const bootSole = new THREE.MeshStandardMaterial({ color: 0x150e0a, roughness: 0.95 });
    const buckle = new THREE.MeshStandardMaterial({ color: 0xc29b4a, roughness: 0.35, metalness: 0.7 });
    const trouser = new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.9 });
    const apron = new THREE.MeshStandardMaterial({ color: 0x9b9282, roughness: 0.88 });
    const tunic = new THREE.MeshStandardMaterial({ color: 0x4d433b, roughness: 0.85 });

    const bl = WORKER_VISUAL.bootLength;
    const bw = WORKER_VISUAL.bootWidth;
    const bh = WORKER_VISUAL.bootHeight;
    const halfStance = WORKER_VISUAL.stanceWidth / 2;

    const buildBoot = (side: -1 | 1): THREE.Group => {
      const g = new THREE.Group();
      // Sole
      const sole = new THREE.Mesh(new THREE.BoxGeometry(bl + 0.14, 0.24, bw + 0.1), bootSole);
      sole.position.set(bl * 0.2, 0.12, 0);
      sole.castShadow = true;
      g.add(sole);
      // Toe + vamp (strongly directional forward along +X so facing/pivot reads at rat height!)
      const vamp = new THREE.Mesh(new THREE.BoxGeometry(bl, bh * 0.58, bw), bootLeather);
      vamp.position.set(bl * 0.2, 0.24 + bh * 0.29, 0);
      vamp.castShadow = true;
      g.add(vamp);
      // Ankle cuff & lower leg
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.05, bh * 1.25, bw * 1.02), bootLeather);
      cuff.position.set(-bl * 0.15, bh * 0.9, 0);
      cuff.castShadow = true;
      g.add(cuff);
      // Bright brass buckle on the front of the boot so foot angle is readable in dim light
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, bw * 0.6), buckle);
      b.position.set(bl * 0.32, bh * 0.65, 0);
      g.add(b);
      // Lower calf
      const leg = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.95, 10.5, bw * 0.95), trouser);
      leg.position.set(-bl * 0.15, bh + 5.2, 0);
      leg.castShadow = true;
      g.add(leg);
      g.position.set(0, 0, side * halfStance);
      return g;
    };

    this.leftBoot = buildBoot(-1);
    this.rightBoot = buildBoot(1);
    this.root.add(this.leftBoot, this.rightBoot);

    // Upper body & apron (head sits high at y ~ 26-28, naturally above rat-height framing)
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

    // Lantern held slightly forward at waist height (visually anchors the floor light pool)
    const lantern = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 1.2, 0.75),
      new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa833, emissiveIntensity: 1.8 }),
    );
    lantern.position.set(1.9, 11.5, 1.5);
    this.upperBody.add(lantern);

    const head = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.5, 2.0), new THREE.MeshStandardMaterial({ color: 0xc2a38b, roughness: 0.85 }));
    head.position.set(-0.1, 23.4, 0);
    this.upperBody.add(head);

    this.root.add(this.upperBody);

    // Boot-plant telegraph floor ring (visible during boot-plant / pivot phases with audio muted!)
    const ringGeo = new THREE.RingGeometry(0.9, 1.45, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.plantRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xffcf70, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.plantRing.position.y = 0.05;
    scene.add(this.plantRing);

    // Grounded contact shadow disc beneath the worker
    const discGeo = new THREE.CircleGeometry(2.4, 24);
    discGeo.rotateX(-Math.PI / 2);
    this.shadowDisc = new THREE.Mesh(
      discGeo,
      new THREE.MeshBasicMaterial({ color: 0x090706, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.shadowDisc.position.y = 0.02;
    scene.add(this.shadowDisc);

    // Floor-projected light pool built directly from exact visibilityFan
    const vertCount = VISION.fanRays + 2;
    this.lightPoolGeo = new THREE.BufferGeometry();
    this.lightPoolGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
    const idx: number[] = [];
    for (let i = 1; i <= VISION.fanRays; i++) idx.push(0, i + 1, i);
    this.lightPoolGeo.setIndex(idx);
    this.lightPoolMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.17,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.lightPoolMesh = new THREE.Mesh(this.lightPoolGeo, this.lightPoolMat);
    this.lightPoolMesh.frustumCulled = false;
    scene.add(this.lightPoolMesh);

    scene.add(this.root);
  }

  update(state: SimState, time: number) {
    const w = state.worker;
    const halfStance = WORKER_VISUAL.stanceWidth / 2;
    this.root.position.set(w.pos.x, 0, w.pos.z);
    this.root.rotation.y = -w.yaw;
    this.shadowDisc.position.set(w.pos.x, 0.02, w.pos.z);

    // Reset boot offsets
    this.leftBoot.position.set(0, 0, -halfStance);
    this.rightBoot.position.set(0, 0, halfStance);
    this.leftBoot.rotation.set(0, 0, 0);
    this.rightBoot.rotation.set(0, 0, 0);
    this.upperBody.position.y = 0;

    const ringMat = this.plantRing.material as THREE.MeshBasicMaterial;
    ringMat.opacity = 0;

    if (w.phase.kind === 'walk') {
      const cycle = (w.walkDistance / (WORKER_VISUAL.walkStepInterval * 6.5)) * Math.PI * 2;
      const swing = Math.sin(cycle) * 1.15;
      const liftL = Math.max(0, Math.cos(cycle)) * 0.45;
      const liftR = Math.max(0, -Math.cos(cycle)) * 0.45;
      this.leftBoot.position.set(swing, liftL, -halfStance);
      this.rightBoot.position.set(-swing, liftR, halfStance);
      this.upperBody.position.y = Math.abs(Math.sin(cycle)) * 0.16;
    } else if (w.phase.kind === 'plant') {
      // Explicit boot-plant telegraph before turning: planted boot stomps firmly, free boot lifts slightly!
      const planted = w.phase.plantedBoot === 'left' ? this.leftBoot : this.rightBoot;
      const free = w.phase.plantedBoot === 'left' ? this.rightBoot : this.leftBoot;
      const stomp = Math.sin(Math.min(1, w.phaseT * 2.5) * Math.PI);
      planted.position.x = 0.55;
      planted.position.y = Math.max(0, 0.35 * (1 - Math.min(1, w.phaseT * 2.2)));
      free.position.x = -0.3;
      free.position.y = 0.28 * Math.min(1, w.phaseT * 1.5);
      free.rotation.z = -0.18;
      // Visual floor ripple ring under the planted boot (muted-safe telegraph)
      const wp = new THREE.Vector3();
      planted.getWorldPosition(wp);
      this.plantRing.position.set(wp.x, 0.05, wp.z);
      const s = 0.75 + w.phaseT * 1.1;
      this.plantRing.scale.setScalar(s);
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
      // Subtle worktop/hearth sway
      this.upperBody.position.y = Math.sin(time * 2.4) * 0.1;
    }

    // Update exact floor-projected light pool from worker sight fan
    const level = getLevel();
    const pts = visibilityFan(w, level.sightBlockers, VISION.fanRays);
    const posAttr = this.lightPoolGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pts.length; i++) {
      posAttr.setXYZ(i, pts[i].x, 0.035, pts[i].z);
    }
    posAttr.needsUpdate = true;

    // Color & opacity shift cleanly with suspicion/visibility state (completely synced to sim!)
    const sus = state.suspicion;
    const watching = w.phase.id === 'watch-crossing' || w.phase.id === 'pivot-to-crossing';
    if (sus > 0.01) {
      this.lightPoolMat.color.setRGB(1.0, 0.78 - sus * 0.55, 0.42 - sus * 0.32);
      this.lightPoolMat.opacity = 0.2 + sus * 0.22 + Math.sin(time * 16) * 0.03 * sus;
    } else {
      this.lightPoolMat.color.setHex(watching ? 0xffd782 : 0xf2c572);
      this.lightPoolMat.opacity = watching ? 0.19 : 0.13;
    }
  }
}
