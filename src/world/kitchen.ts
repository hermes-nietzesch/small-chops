import * as THREE from 'three';
import { CUPBOARD, FURNITURE, ROOM, TABLE, throatMaxZ, throatMinZ } from '../config';

/**
 * Clean untextured greybox kitchen built strictly from Three.js primitives.
 * Decorative meshes are completely independent of `src/sim/level.ts` colliders.
 */
export type KitchenVisuals = {
  group: THREE.Group;
  emberLight: THREE.PointLight;
  update(time: number): void;
};

function boxMesh(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  return m;
}

function rectBox(
  r: { minX: number; maxX: number; minZ: number; maxZ: number },
  yMin: number,
  yMax: number,
  mat: THREE.Material,
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  return boxMesh(
    r.maxX - r.minX,
    yMax - yMin,
    r.maxZ - r.minZ,
    (r.minX + r.maxX) / 2,
    (yMin + yMax) / 2,
    (r.minZ + r.maxZ) / 2,
    mat,
    castShadow,
    receiveShadow,
  );
}

export function buildKitchen(scene: THREE.Scene): KitchenVisuals {
  const group = new THREE.Group();
  scene.background = new THREE.Color(0x161311);
  scene.fog = new THREE.FogExp2(0x161311, 0.011);

  // Lighting: muted-safe, high legibility at rat floor height even with worker head above frame.
  const hemi = new THREE.HemisphereLight(0xb9b5c4, 0x3b2c22, 0.72);
  scene.add(hemi);

  // Overhead cool-warm kitchen key light casting soft furniture shadows.
  const dir = new THREE.DirectionalLight(0xe6d7be, 0.85);
  dir.position.set(-10, 34, 22);
  dir.target.position.set(0, 0, 8);
  dir.castShadow = true;
  dir.shadow.mapSize.set(1024, 1024);
  dir.shadow.camera.near = 5;
  dir.shadow.camera.far = 85;
  dir.shadow.camera.left = -30;
  dir.shadow.camera.right = 30;
  dir.shadow.camera.top = 30;
  dir.shadow.camera.bottom = -30;
  dir.shadow.bias = -0.0006;
  scene.add(dir);
  scene.add(dir.target);

  // Warm hearth firelight on the right side of the kitchen.
  const emberLight = new THREE.PointLight(0xff8c42, 260, 48, 1.5);
  emberLight.position.set(21.5, 4.5, 25);
  scene.add(emberLight);

  // Gentle warm glow inside the nest alcove so home reads unmistakably.
  const nestGlow = new THREE.PointLight(0xffc98a, 18, 12, 1.6);
  nestGlow.position.set((ROOM.nestOpening.minX + ROOM.nestOpening.maxX) / 2, 1.8, -1.8);
  scene.add(nestGlow);

  // Subtle fill inside the cupboard tunnel so the throat edges & gap remain legible.
  const tunnelFill = new THREE.PointLight(0x8899aa, 6, 16, 1.6);
  tunnelFill.position.set(0, 1.2, CUPBOARD.throatCenterZ);
  scene.add(tunnelFill);

  // Materials (untextured greybox palette, fast Lambert shaders for smooth 1080p FPS)
  const floorMat = new THREE.MeshLambertMaterial({ color: 0x4b423a });
  const plankGrooveMat = new THREE.MeshLambertMaterial({ color: 0x2d2620 });
  const wallMat = new THREE.MeshLambertMaterial({ color: 0x5c534a });
  const skirtingMat = new THREE.MeshLambertMaterial({ color: 0x3a2c22 });
  const nestFloorMat = new THREE.MeshLambertMaterial({ color: 0x5e4934 });
  const cupboardWoodMat = new THREE.MeshLambertMaterial({ color: 0x4a3424 });
  const cupboardUndersideMat = new THREE.MeshLambertMaterial({ color: 0x2e1f15 });
  const cupboardTrimMat = new THREE.MeshLambertMaterial({ color: 0x3b281b });
  const crateMat = new THREE.MeshLambertMaterial({ color: 0x6b4e35 });
  const chestMat = new THREE.MeshLambertMaterial({ color: 0x4f3a29 });
  const tableMat = new THREE.MeshLambertMaterial({ color: 0x5e422c });
  const counterMat = new THREE.MeshLambertMaterial({ color: 0x6b5a4b });
  const stoneMat = new THREE.MeshLambertMaterial({ color: 0x4f4d4b });
  const emberMat = new THREE.MeshLambertMaterial({
    color: 0xff6b2b,
    emissive: 0xd9480f,
    emissiveIntensity: 1.6,
  });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x28272a, roughness: 0.5, metalness: 0.6 });

  // 1. Floor + instanced plank seam strips (1 draw call instead of 16) for motion cues at rat height.
  const b = ROOM.bounds;
  const floor = boxMesh(
    b.maxX - b.minX + 4,
    0.4,
    b.maxZ - b.minZ + 8,
    (b.minX + b.maxX) / 2,
    -0.2,
    (b.minZ + b.maxZ) / 2 - 2,
    floorMat,
    false,
    true,
  );
  group.add(floor);

  const plankZs: number[] = [];
  for (let z = 1; z < b.maxZ; z += 2.2) plankZs.push(z);
  const plankInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(b.maxX - b.minX, 0.015, 0.07),
    plankGrooveMat,
    plankZs.length,
  );
  plankInst.receiveShadow = true;
  const plankMtx = new THREE.Matrix4();
  plankZs.forEach((z, idx) => {
    plankMtx.makeTranslation(0, 0.006, z);
    plankInst.setMatrixAt(idx, plankMtx);
  });
  plankInst.instanceMatrix.needsUpdate = true;
  group.add(plankInst);
  // Subtle straw/wood-shaving bedding inside the nest alcove.
  group.add(rectBox(ROOM.nestOpening, 0, 0.06, nestFloorMat, false, true));

  // 2. Room walls + damaged skirting board framing the nest opening.
  const n = ROOM.nestOpening;
  const wt = ROOM.wallThickness;
  const wh = ROOM.wallHeight;
  const nestHeadHeight = 2.6;

  // Back wall left and right of nest opening, plus lintel above nest opening.
  group.add(rectBox({ minX: b.minX - wt, maxX: n.minX, minZ: -wt, maxZ: 0 }, 0, wh, wallMat, false, true));
  group.add(rectBox({ minX: n.maxX, maxX: b.maxX + wt, minZ: -wt, maxZ: 0 }, 0, wh, wallMat, false, true));
  group.add(rectBox({ minX: n.minX, maxX: n.maxX, minZ: -wt, maxZ: 0 }, nestHeadHeight, wh, wallMat, false, true));
  // Nest alcove interior walls & ceiling
  group.add(rectBox({ minX: n.minX - wt, maxX: n.minX, minZ: n.minZ - wt, maxZ: 0 }, 0, nestHeadHeight + 1, skirtingMat, false, true));
  group.add(rectBox({ minX: n.maxX, maxX: n.maxX + wt, minZ: n.minZ - wt, maxZ: 0 }, 0, nestHeadHeight + 1, skirtingMat, false, true));
  group.add(rectBox({ minX: n.minX - wt, maxX: n.maxX + wt, minZ: n.minZ - wt, maxZ: n.minZ }, 0, nestHeadHeight + 1, skirtingMat, false, true));
  group.add(rectBox({ minX: n.minX, maxX: n.maxX, minZ: n.minZ, maxZ: 0 }, nestHeadHeight, nestHeadHeight + 0.5, skirtingMat, false, true));

  // Side & front walls
  group.add(rectBox({ minX: b.minX - wt, maxX: b.minX, minZ: 0, maxZ: b.maxZ }, 0, wh, wallMat, false, true));
  group.add(rectBox({ minX: b.maxX, maxX: b.maxX + wt, minZ: 0, maxZ: b.maxZ }, 0, wh, wallMat, false, true));
  group.add(rectBox({ minX: b.minX - wt, maxX: b.maxX + wt, minZ: b.maxZ, maxZ: b.maxZ + wt }, 0, wh, wallMat, false, true));

  // Skirting board along the back wall, splintered/damaged around the nest opening.
  const skH = ROOM.skirtingHeight;
  group.add(rectBox({ minX: b.minX, maxX: n.minX - 0.15, minZ: 0, maxZ: 0.18 }, 0, skH, skirtingMat, false, true));
  group.add(rectBox({ minX: n.maxX + 0.15, maxX: b.maxX, minZ: 0, maxZ: 0.18 }, 0, skH, skirtingMat, false, true));
  // Splintered wood shards flanking the damaged skirting opening (visual storytelling, zero collision).
  const splinterL = boxMesh(0.45, 1.5, 0.22, n.minX - 0.1, 1.45, 0.12, skirtingMat, true, true);
  splinterL.rotation.z = -0.22;
  group.add(splinterL);
  const splinterR = boxMesh(0.4, 1.35, 0.22, n.maxX + 0.08, 1.5, 0.12, skirtingMat, true, true);
  splinterR.rotation.z = 0.26;
  group.add(splinterR);
  const splinterTop = boxMesh(n.maxX - n.minX + 0.6, 0.35, 0.24, (n.minX + n.maxX) / 2, nestHeadHeight + 0.05, 0.12, skirtingMat, true, true);
  splinterTop.rotation.z = 0.03;
  group.add(splinterTop);

  // 3. Low-clearance cupboard with overhanging underside lip & narrow tunnel throats.
  const fp = CUPBOARD.footprint;
  const vd = CUPBOARD.voidRect;
  const uh = CUPBOARD.undersideHeight;
  const td = CUPBOARD.throatDepth;
  const lip = CUPBOARD.lipOverhang;

  // Plinth walls below the underside (match the tunnel opening visually).
  group.add(rectBox({ minX: fp.minX, maxX: fp.maxX, minZ: fp.minZ, maxZ: vd.minZ }, 0, uh, cupboardUndersideMat));
  group.add(rectBox({ minX: fp.minX, maxX: fp.maxX, minZ: vd.maxZ, maxZ: fp.maxZ }, 0, uh, cupboardUndersideMat));
  // Left (nest-side) throat cheeks
  group.add(rectBox({ minX: fp.minX, maxX: fp.minX + td, minZ: vd.minZ, maxZ: throatMinZ }, 0, uh, cupboardTrimMat));
  group.add(rectBox({ minX: fp.minX, maxX: fp.minX + td, minZ: throatMaxZ, maxZ: vd.maxZ }, 0, uh, cupboardTrimMat));
  // Right (bread-side) throat cheeks
  group.add(rectBox({ minX: fp.maxX - td, maxX: fp.maxX, minZ: vd.minZ, maxZ: throatMinZ }, 0, uh, cupboardTrimMat));
  group.add(rectBox({ minX: fp.maxX - td, maxX: fp.maxX, minZ: throatMaxZ, maxZ: vd.maxZ }, 0, uh, cupboardTrimMat));

  // Overhanging underside lip slab (extends past plinth so the low clearance is unmistakable).
  group.add(
    rectBox(
      { minX: fp.minX - lip, maxX: fp.maxX + lip, minZ: fp.minZ, maxZ: fp.maxZ + lip },
      uh,
      uh + 0.45,
      cupboardTrimMat,
    ),
  );
  // Main upper cupboard carcass
  group.add(
    rectBox(
      { minX: fp.minX - lip * 0.4, maxX: fp.maxX + lip * 0.4, minZ: fp.minZ, maxZ: fp.maxZ + lip * 0.35 },
      uh + 0.45,
      CUPBOARD.height,
      cupboardWoodMat,
    ),
  );
  // Decorative front door panels & iron handles
  for (const dx of [-5.2, 0, 5.2]) {
    group.add(boxMesh(4.4, 9.6, 0.25, dx, uh + 6.4, fp.maxZ + lip * 0.35 + 0.12, cupboardTrimMat, false, true));
    group.add(boxMesh(0.22, 1.0, 0.35, dx + 1.5, uh + 6.4, fp.maxZ + lip * 0.35 + 0.32, ironMat, false, false));
  }
  // Top cornice
  group.add(
    rectBox(
      { minX: fp.minX - lip, maxX: fp.maxX + lip, minZ: fp.minZ, maxZ: fp.maxZ + lip },
      CUPBOARD.height,
      CUPBOARD.height + 0.8,
      cupboardTrimMat,
    ),
  );

  // 4. Solid cover furniture, crates, table, worktop, hearth.
  for (const f of FURNITURE) {
    if (f.kind === 'crate') {
      group.add(rectBox(f.rect, 0, f.height, crateMat));
      // Crate battens for silhouette readability
      const w = f.rect.maxX - f.rect.minX;
      const d = f.rect.maxZ - f.rect.minZ;
      const cx = (f.rect.minX + f.rect.maxX) / 2;
      const cz = (f.rect.minZ + f.rect.maxZ) / 2;
      group.add(boxMesh(w + 0.12, 0.35, d + 0.12, cx, f.height - 0.18, cz, cupboardTrimMat));
      group.add(boxMesh(w + 0.12, 0.35, d + 0.12, cx, 0.18, cz, cupboardTrimMat));
    } else if (f.kind === 'box') {
      group.add(rectBox(f.rect, 0, f.height, chestMat));
      const cx = (f.rect.minX + f.rect.maxX) / 2;
      const cz = (f.rect.minZ + f.rect.maxZ) / 2;
      group.add(boxMesh(f.rect.maxX - f.rect.minX + 0.25, 0.45, f.rect.maxZ - f.rect.minZ + 0.25, cx, f.height + 0.2, cz, cupboardTrimMat));
    } else if (f.kind === 'leg') {
      group.add(rectBox(f.rect, 0, f.height, tableMat));
    } else if (f.kind === 'counter') {
      group.add(rectBox(f.rect, 0, f.height - 1.2, counterMat));
      group.add(
        rectBox(
          { minX: f.rect.minX - 0.3, maxX: f.rect.maxX + 0.3, minZ: f.rect.minZ - 0.4, maxZ: f.rect.maxZ },
          f.height - 1.2,
          f.height,
          tableMat,
        ),
      );
    } else if (f.kind === 'hearth') {
      // Stone chimney breast + open firebox with glowing embers
      const r = f.rect;
      const fireMinZ = r.minZ + 3.5;
      const fireMaxZ = r.maxZ - 3.5;
      group.add(rectBox({ minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: fireMinZ }, 0, f.height, stoneMat));
      group.add(rectBox({ minX: r.minX, maxX: r.maxX, minZ: fireMaxZ, maxZ: r.maxZ }, 0, f.height, stoneMat));
      group.add(rectBox({ minX: r.minX + 2.2, maxX: r.maxX, minZ: fireMinZ, maxZ: fireMaxZ }, 0, f.height, stoneMat));
      group.add(rectBox({ minX: r.minX, maxX: r.maxX, minZ: fireMinZ, maxZ: fireMaxZ }, 9.5, f.height, stoneMat));
      // Hearth slab & glowing embers
      group.add(rectBox({ minX: r.minX - 1.2, maxX: r.maxX, minZ: r.minZ - 0.5, maxZ: r.maxZ + 0.5 }, 0, 0.45, stoneMat));
      group.add(boxMesh(1.6, 0.8, 5.2, r.minX + 1.2, 0.85, (fireMinZ + fireMaxZ) / 2, emberMat, false, false));
      // Mantle shelf
      group.add(rectBox({ minX: r.minX - 1.0, maxX: r.maxX, minZ: r.minZ - 0.6, maxZ: r.maxZ + 0.6 }, 9.5, 10.6, cupboardWoodMat));
    }
  }

  // Kitchen tabletop spanning the four table legs.
  group.add(rectBox(TABLE.top, TABLE.topHeight, TABLE.topHeight + TABLE.topThickness, tableMat));

  scene.add(group);

  return {
    group,
    emberLight,
    update(time: number) {
      emberLight.intensity = 250 + Math.sin(time * 7.3) * 18 + Math.sin(time * 13.1) * 10;
    },
  };
}
