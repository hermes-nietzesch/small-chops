import * as THREE from 'three';
import { CUPBOARD, gapWidth, throatMaxZ, throatMinZ } from '../config';
import { EVENING2, type Evening2State, clothSurfaceYAt, clothUnrollFraction } from '../sim/evening2';
import { createRatMesh } from './actors';
import type { KitchenTextures } from './textures';

const CLOTH_SEGS = 20;
const NARROW_HALF_W = 0.17;
const BROAD_HALF_W = 0.58;

/**
 * World visuals for Evening 2 ("The Wrong Side of the Wall"):
 * - Pushed oak board blocking the Nest-side cupboard opening with an eye-level viewing slit
 * - Raised under-cupboard shelf creating sheer drops at both ends
 * - Bunched layered cloth folds on top of the shelf that unroll into a broad climbable ramp
 * - Stranded companion rat waiting, peering down, placing front paws on cloth, climbing, and escorting
 */
export class Evening2World {
  readonly root = new THREE.Group();
  readonly companion: ReturnType<typeof createRatMesh>;
  private readonly clothGeo: THREE.BufferGeometry;
  private readonly clothPos: Float32Array;
  private readonly clothHem: THREE.Mesh;
  private readonly bunchedFolds: THREE.Mesh[] = [];
  private prevCompPos = { x: 0, z: 0 };
  private hasPrevCompPos = false;
  private compWalkCycle = 0;

  constructor(scene: THREE.Scene, tex: KitchenTextures) {
    const oakMat = new THREE.MeshLambertMaterial({ map: tex.cupboardOak, color: 0xe2ceb8 });
    const lipMat = new THREE.MeshLambertMaterial({ map: tex.wornLipOak, color: 0xf7e6cf });
    const wedgeMat = new THREE.MeshLambertMaterial({ map: tex.crateWood, color: 0xd9c2a6 });
    const clothMat = new THREE.MeshLambertMaterial({
      map: tex.frayedCloth,
      color: 0xffeae2,
      side: THREE.DoubleSide,
    });
    const foldMat = new THREE.MeshLambertMaterial({ map: tex.frayedCloth, color: 0xf6d8c4 });
    const hemMat = new THREE.MeshLambertMaterial({ map: tex.frayedCloth, color: 0xf6d5b8 });

    // 1. Blocked Nest shortcut board at x = -10.0, leaving a tall eye-level viewing slit
    const cx = (EVENING2.boardRect.minX + EVENING2.boardRect.maxX) / 2;
    const cz = CUPBOARD.throatCenterZ;
    const boardSpan = gapWidth + 0.32;

    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
      return m;
    };

    // Lower barrier plank + upper header plank framing the slit
    addBox(0.32, 0.34, boardSpan, cx, 0.17, cz, oakMat);
    addBox(0.36, 0.06, boardSpan, cx, 0.33, cz, lipMat);
    const uh = CUPBOARD.undersideHeight;
    const topH = uh - 1.38;
    addBox(0.32, topH, boardSpan, cx, 1.38 + topH / 2, cz, oakMat);
    addBox(0.36, 0.06, boardSpan, cx, 1.38, cz, lipMat);
    addBox(0.28, uh, 0.16, cx + 0.04, uh / 2, throatMinZ + 0.03, lipMat);
    addBox(0.28, uh, 0.16, cx + 0.04, uh / 2, throatMaxZ - 0.03, lipMat);
    const propBrace = addBox(0.55, 0.24, 0.26, cx + 0.22, 0.12, cz + 0.36, wedgeMat);
    propBrace.rotation.z = -0.22;

    // 2. Raised under-cupboard shelf stranding the companion above the floorboards
    const lr = EVENING2.ledgeRect;
    const lh = EVENING2.ledgeHeight;
    addBox(lr.maxX - lr.minX, lh, lr.maxZ - lr.minZ, (lr.minX + lr.maxX) / 2, lh / 2, (lr.minZ + lr.maxZ) / 2, oakMat);
    addBox(0.24, 0.12, lr.maxZ - lr.minZ, lr.minX + 0.1, lh - 0.05, cz, lipMat);
    addBox(0.24, 0.12, lr.maxZ - lr.minZ, lr.maxX - 0.1, lh - 0.05, cz, lipMat);

    // Non-shadow-casting tunnel fill lights so slit, bare ledge drop, cloth folds, and companion read clearly
    const westDropLight = new THREE.PointLight(0xffebc2, 32, 11.5, 1.4);
    westDropLight.position.set(-5.8, 1.38, cz);
    this.root.add(westDropLight);

    const eastDropLight = new THREE.PointLight(0xffebc2, 30, 11.5, 1.4);
    eastDropLight.position.set(-1.3, 1.4, cz);
    this.root.add(eastDropLight);

    // 3. Bunched cloth folds stacked atop the east ledge (unroll & disappear into broad ramp when pulled)
    for (let f = 0; f < 3; f++) {
      const w = 0.22 - f * 0.025;
      const h = 0.11;
      const d = 1.08 - f * 0.14;
      const fold = addBox(w, h, d, -2.18 - f * 0.16, lh + 0.055 + f * 0.06, cz, foldMat);
      fold.rotation.z = 0.18 - f * 0.12;
      this.bunchedFolds.push(fold);
    }

    // 4. Dynamic draped cloth strip mesh (narrow loose tail before bite -> broad floor-spanning ramp when pulled)
    const vertCount = (CLOTH_SEGS + 1) * 2;
    this.clothPos = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];
    for (let i = 0; i <= CLOTH_SEGS; i++) {
      const u = i / CLOTH_SEGS;
      uvs[i * 4 + 0] = 0;
      uvs[i * 4 + 1] = u * 2.2;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = u * 2.2;
      if (i < CLOTH_SEGS) {
        const a = i * 2;
        const b = i * 2 + 1;
        const c = (i + 1) * 2;
        const d = (i + 1) * 2 + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    this.clothGeo = new THREE.BufferGeometry();
    this.clothGeo.setAttribute('position', new THREE.BufferAttribute(this.clothPos, 3));
    this.clothGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.clothGeo.setIndex(indices);

    const clothMesh = new THREE.Mesh(this.clothGeo, clothMat);
    clothMesh.receiveShadow = true;
    clothMesh.frustumCulled = false;
    this.root.add(clothMesh);

    // Weighted hem bar sized via scale.z to match narrow loose tail -> broad unrolled edge
    this.clothHem = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.065, 2), hemMat);
    this.clothHem.castShadow = true;
    this.root.add(this.clothHem);

    // 5. Companion rat (distinct warm fawn-cream coat so both rats read apart at a glance)
    this.companion = createRatMesh(tex, 0.96, 0xd8c3a8, 0xe8b2a4);
    this.root.add(this.companion.root);

    scene.add(this.root);
    this.root.visible = false;
  }

  setVisible(visible: boolean) {
    this.root.visible = visible;
    if (!visible) this.hasPrevCompPos = false;
  }

  update(state: Evening2State, time: number) {
    this.updateCloth(state);
    this.updateCompanion(state, time);
  }

  private updateCloth(state: Evening2State) {
    const tip = state.cloth.tip;
    const anchorBackX = -2.42;
    const lipX = EVENING2.clothAnchor.x;
    const topY = EVENING2.ledgeHeight + 0.025;
    const unroll = clothUnrollFraction(tip.x, state.cloth.deployed);
    const slackFactor = 1 - unroll;

    // Stacked shelf folds unroll and flatten out into the lengthening ramp
    const cz = EVENING2.clothAnchor.z;
    this.bunchedFolds.forEach((fold, idx) => {
      const rem = Math.max(0, 1 - unroll * (1.1 + idx * 0.28));
      fold.visible = rem > 0.04;
      fold.scale.set(0.3 + rem * 0.7, Math.max(0.18, rem), 0.75 + rem * 0.25);
      fold.position.set(-2.15 - idx * 0.14 * rem + unroll * 0.12, EVENING2.ledgeHeight + (0.045 + idx * 0.055) * rem, cz);
    });

    for (let i = 0; i <= CLOTH_SEGS; i++) {
      let x: number;
      let y: number;
      let zCenter: number;
      let halfW: number;
      if (i <= 2) {
        const lu = i / 2;
        x = anchorBackX + (lipX - anchorBackX) * lu;
        y = topY + (i === 1 ? 0.035 * slackFactor : 0);
        zCenter = cz;
        // Top of ledge stays bundled wider (~0.48), narrowing toward the loose hanging tab when slack
        halfW = i === 0 ? 0.44 + unroll * 0.12 : (NARROW_HALF_W + 0.16) * (1 - unroll) + BROAD_HALF_W * unroll;
      } else {
        const du = (i - 2) / (CLOTH_SEGS - 2);
        x = lipX + (tip.x - lipX) * du;
        const baseY = clothSurfaceYAt(x, tip.x);
        const ripple = Math.sin(du * Math.PI * 2.5) * 0.055 * slackFactor * Math.sin(du * Math.PI);
        y = Math.max(0.025, baseY + ripple);
        const pullShift = tip.z - cz;
        zCenter = cz + pullShift * (du * du);
        // Distinct narrow loose tab before bite -> continuously unrolls into broad ramp!
        const looseHalfW = (NARROW_HALF_W + 0.16) * (1 - du * 0.95) + NARROW_HALF_W * (du * 0.95);
        halfW = looseHalfW * (1 - unroll) + BROAD_HALF_W * unroll;
      }
      if (i === CLOTH_SEGS && state.cloth.held && !state.cloth.deployed) {
        y = 0.24;
      }
      this.clothPos[i * 6 + 0] = x;
      this.clothPos[i * 6 + 1] = y;
      this.clothPos[i * 6 + 2] = zCenter - halfW;

      this.clothPos[i * 6 + 3] = x;
      this.clothPos[i * 6 + 4] = y;
      this.clothPos[i * 6 + 5] = zCenter + halfW;
    }

    (this.clothGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.clothGeo.computeVertexNormals();

    const tipHalfW = NARROW_HALF_W * (1 - unroll) + BROAD_HALF_W * unroll;
    this.clothHem.scale.z = tipHalfW * 1.02;
    this.clothHem.position.set(
      tip.x,
      state.cloth.held && !state.cloth.deployed ? 0.24 : 0.04,
      tip.z,
    );
  }

  private updateCompanion(state: Evening2State, time: number) {
    const c = state.companion;
    this.companion.root.position.set(c.pos.x, c.y, c.pos.z);
    this.companion.root.rotation.set(0, -c.heading, c.pitch);

    let stepDist = 0;
    if (this.hasPrevCompPos) {
      stepDist = Math.hypot(c.pos.x - this.prevCompPos.x, c.pos.z - this.prevCompPos.z);
    }
    this.prevCompPos = { x: c.pos.x, z: c.pos.z };
    this.hasPrevCompPos = true;

    this.compWalkCycle += stepDist * 4.6;
    const stride = this.compWalkCycle;
    const movingAmt = c.moving ? Math.min(1, c.speed / 2.2) : 0;

    if (c.phase === 'placing_paws') {
      const reach = Math.min(1, c.phaseTimer / Math.max(0.05, EVENING2.pawTouchDuration * 0.55));
      this.companion.body.position.set(reach * 0.08, -reach * 0.03, 0);
      this.companion.body.rotation.z = -reach * 0.14;
      this.companion.head.rotation.z = -0.18 * reach;
      this.companion.head.rotation.y = Math.sin(time * 3.5) * 0.08;
      this.companion.paws.forEach((p, idx) => {
        if (idx < 2) {
          // Place both front paws visibly forward & down onto the upper cloth lip
          p.position.x = 0.3 + reach * 0.19;
          p.position.y = 0.06 - reach * 0.04;
        } else {
          p.position.x = -0.34;
          p.position.y = 0.06;
        }
      });
    } else {
      this.companion.body.position.set(0, Math.abs(Math.sin(stride)) * 0.07 * movingAmt, 0);
      this.companion.body.rotation.z = movingAmt * Math.sin(stride * 2) * 0.04;
      this.companion.head.rotation.z = c.moving
        ? Math.sin(stride * 2) * 0.05
        : Math.sin(time * 2.8) * 0.06 - (c.phase === 'at_west_drop' || c.phase === 'at_east_drop' ? 0.14 : 0);
      this.companion.head.rotation.y =
        !c.moving && (c.phase === 'at_west_drop' || c.phase === 'at_east_drop') ? Math.sin(time * 2.1) * 0.16 : 0;

      this.companion.paws.forEach((p, idx) => {
        const phase = stride + (idx === 0 || idx === 3 ? 0 : Math.PI);
        const baseX = idx < 2 ? 0.3 : -0.34;
        p.position.x = baseX + Math.sin(phase) * 0.16 * movingAmt;
        p.position.y = 0.06 + Math.max(0, Math.cos(phase)) * 0.1 * movingAmt;
      });
    }

    this.companion.tail.forEach((joint, i) => {
      const amp = (0.04 + i * 0.02) * (0.35 + movingAmt * 0.8);
      joint.rotation.y = Math.sin(stride * 0.9 - i * 0.65 + time * 1.6) * amp;
    });
  }
}
