import * as THREE from 'three';
import { CUPBOARD, FURNITURE, ROOM, TABLE, THROATS, throatMaxZ, throatMinZ } from '../config';
import type { KitchenTextures } from './textures';

/**
 * Stylized 1665 London kitchen art pass built from lightweight local primitives
 * and procedural painterly CanvasTextures.
 * All decorative meshes fit strictly to `src/sim/level.ts` colliders.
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

export function buildKitchen(scene: THREE.Scene, tex: KitchenTextures): KitchenVisuals {
  const group = new THREE.Group();
  scene.background = new THREE.Color(0x16171a);
  scene.fog = new THREE.FogExp2(0x171618, 0.0095);

  // Lighting: cool slate shadows under furniture contrasting with warm amber hearth light on exposed boards
  const hemi = new THREE.HemisphereLight(0xb2c6de, 0x523f2e, 1.05);
  scene.add(hemi);

  // Key directional kitchen light casting crisp furniture shadows
  const dir = new THREE.DirectionalLight(0xf0dec0, 0.82);
  dir.position.set(-8, 34, 23);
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

  // Warm flickering amber hearth light washing across the exposed crossing floorboards
  const emberLight = new THREE.PointLight(0xff8e3c, 320, 54, 1.42);
  emberLight.position.set(20.5, 4.8, 23.5);
  scene.add(emberLight);

  // Warm tallow candle/lantern glow over the worktop station
  const worktopLight = new THREE.PointLight(0xffbf6e, 65, 22, 1.6);
  worktopLight.position.set(-14, 32.5, 31.5);
  scene.add(worktopLight);

  // Warm welcoming glow inside the nest alcove so home reads unmistakably from across the room
  const nestGlow = new THREE.PointLight(0xffc985, 28, 15, 1.5);
  nestGlow.position.set((ROOM.nestOpening.minX + ROOM.nestOpening.maxX) / 2, 1.9, -1.5);
  scene.add(nestGlow);

  // Soft cool-slate pocket & under-cupboard fills so rat, worn timber lip, bread contact, and gap stay legible
  const tunnelCenterFill = new THREE.PointLight(0x9bb2ce, 22, 18, 1.45);
  tunnelCenterFill.position.set(0, 1.25, CUPBOARD.throatCenterZ);
  scene.add(tunnelCenterFill);

  const breadLipFill = new THREE.PointLight(0xa7bdd6, 28, 14, 1.45);
  breadLipFill.position.set(THROATS.bread.x + 2.0, 1.5, THROATS.bread.z);
  scene.add(breadLipFill);

  const breadThroatRim = new THREE.PointLight(0xd4cbbd, 15, 8.5, 1.4);
  breadThroatRim.position.set(THROATS.bread.x - 1.1, 1.25, THROATS.bread.z);
  scene.add(breadThroatRim);

  const nestLipFill = new THREE.PointLight(0xa3b8d1, 22, 14, 1.45);
  nestLipFill.position.set(THROATS.nest.x - 2.0, 1.5, THROATS.nest.z);
  scene.add(nestLipFill);

  const nestThroatRim = new THREE.PointLight(0xd4cbbd, 12, 8.5, 1.4);
  nestThroatRim.position.set(THROATS.nest.x + 1.1, 1.25, THROATS.nest.z);
  scene.add(nestThroatRim);

  // Fast Lambert materials (keeps 1080p FPS >= 45 while delivering rich painterly texture)
  const floorMat = new THREE.MeshLambertMaterial({ map: tex.floorboards, color: 0xf0e4d2 });
  const plankSeamMat = new THREE.MeshLambertMaterial({ color: 0x3b2c1f });
  const wallMat = new THREE.MeshLambertMaterial({ map: tex.plasterWall, color: 0xd8dee6 });
  const skirtingMat = new THREE.MeshLambertMaterial({ map: tex.cupboardOak, color: 0xbda790 });
  const nestFloorMat = new THREE.MeshLambertMaterial({ color: 0x826343 });
  const cupboardWoodMat = new THREE.MeshLambertMaterial({ map: tex.cupboardOak, color: 0xebd9c6 });
  const cupboardUndersideMat = new THREE.MeshLambertMaterial({ map: tex.cupboardOak, color: 0xc2ab94 });
  const wornLipMat = new THREE.MeshLambertMaterial({ map: tex.wornLipOak, color: 0xf5e3cd });
  const cupboardTrimMat = new THREE.MeshLambertMaterial({ map: tex.cupboardOak, color: 0xc4a88d });
  const crateMat = new THREE.MeshLambertMaterial({ map: tex.crateWood, color: 0xebd9c2 });
  const chestMat = new THREE.MeshLambertMaterial({ map: tex.cupboardOak, color: 0xd4bea6 });
  const tableMat = new THREE.MeshLambertMaterial({ map: tex.wornLipOak, color: 0xe6d0b8 });
  const counterMat = new THREE.MeshLambertMaterial({ map: tex.plasterWall, color: 0xb8aca0 });
  const stoneMat = new THREE.MeshLambertMaterial({ map: tex.hearthBrick, color: 0xd4c8be });
  const slateStoneMat = new THREE.MeshLambertMaterial({ color: 0x4b4744 });
  const emberMat = new THREE.MeshLambertMaterial({ color: 0xff6b2b, emissive: 0xd9480f, emissiveIntensity: 1.5 });
  const ironMat = new THREE.MeshLambertMaterial({ color: 0x2a2b2e });
  const pewterMat = new THREE.MeshLambertMaterial({ color: 0x8b9299 });
  const clayMat = new THREE.MeshLambertMaterial({ color: 0x8f5238 });
  const sackMat = new THREE.MeshLambertMaterial({ color: 0xb79f79 });
  const clothMat = new THREE.MeshLambertMaterial({ map: tex.frayedCloth, color: 0xf0d8d0, side: THREE.DoubleSide });
  const waxMat = new THREE.MeshLambertMaterial({ color: 0xe8d9b5 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffb84d });

  // 1. Floorboards + subtle shallow flush plank seams (visually distinct from passable openings)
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

  const seamZs: number[] = [];
  for (let z = 1.1; z < b.maxZ; z += 2.2) seamZs.push(z);
  const seamGeo = new THREE.BoxGeometry(b.maxX - b.minX, 0.004, 0.045);
  const seams = new THREE.InstancedMesh(seamGeo, plankSeamMat, seamZs.length);
  seams.receiveShadow = true;
  const dummy = new THREE.Object3D();
  seamZs.forEach((z, idx) => {
    dummy.position.set(0, 0.002, z);
    dummy.updateMatrix();
    seams.setMatrixAt(idx, dummy.matrix);
  });
  seams.instanceMatrix.needsUpdate = true;
  group.add(seams);

  // Warm straw/shaving bedding inside the nest alcove
  group.add(rectBox(ROOM.nestOpening, 0, 0.06, nestFloorMat, false, true));

  // 2. Room walls + damaged skirting board + frayed cloth landmark at nest opening
  const n = ROOM.nestOpening;
  const wt = ROOM.wallThickness;
  const wh = ROOM.wallHeight;
  const nestHeadHeight = 2.6;

  group.add(rectBox({ minX: b.minX - wt, maxX: n.minX, minZ: -wt, maxZ: 0 }, 0, wh, wallMat, false, true));
  group.add(rectBox({ minX: n.maxX, maxX: b.maxX + wt, minZ: -wt, maxZ: 0 }, 0, wh, wallMat, false, true));
  group.add(rectBox({ minX: n.minX, maxX: n.maxX, minZ: -wt, maxZ: 0 }, nestHeadHeight, wh, wallMat, false, true));

  group.add(rectBox({ minX: n.minX - wt, maxX: n.minX, minZ: n.minZ - wt, maxZ: 0 }, 0, nestHeadHeight + 1, skirtingMat, false, true));
  group.add(rectBox({ minX: n.maxX, maxX: n.maxX + wt, minZ: n.minZ - wt, maxZ: 0 }, 0, nestHeadHeight + 1, skirtingMat, false, true));
  group.add(rectBox({ minX: n.minX - wt, maxX: n.maxX + wt, minZ: n.minZ - wt, maxZ: n.minZ }, 0, nestHeadHeight + 1, skirtingMat, false, true));
  group.add(rectBox({ minX: n.minX, maxX: n.maxX, minZ: n.minZ, maxZ: 0 }, nestHeadHeight, nestHeadHeight + 0.5, skirtingMat, false, true));

  // Side & front walls
  group.add(rectBox({ minX: b.minX - wt, maxX: b.minX, minZ: 0, maxZ: b.maxZ }, 0, wh, wallMat, false, true));
  group.add(rectBox({ minX: b.maxX, maxX: b.maxX + wt, minZ: 0, maxZ: b.maxZ }, 0, wh, wallMat, false, true));
  group.add(rectBox({ minX: b.minX - wt, maxX: b.maxX + wt, minZ: b.maxZ, maxZ: b.maxZ + wt }, 0, wh, wallMat, false, true));

  // Wall timber wainscoting / overhead oak beams (high up, zero route interference)
  for (const bx of [-16, -5, 6, 17]) {
    group.add(boxMesh(1.4, 1.8, b.maxZ, bx, 35, b.maxZ / 2, cupboardTrimMat, false, false));
  }
  group.add(boxMesh(b.maxX - b.minX, 0.9, 0.5, 0, 14, 0.25, cupboardTrimMat, false, true));

  // Skirting board along the back wall, splintered around the nest opening
  const skH = ROOM.skirtingHeight;
  group.add(rectBox({ minX: b.minX, maxX: n.minX - 0.15, minZ: 0, maxZ: 0.2 }, 0, skH, skirtingMat, false, true));
  group.add(rectBox({ minX: n.maxX + 0.15, maxX: b.maxX, minZ: 0, maxZ: 0.2 }, 0, skH, skirtingMat, false, true));
  group.add(rectBox({ minX: b.minX, maxX: n.minX - 0.15, minZ: 0.15, maxZ: 0.28 }, skH - 0.22, skH + 0.08, wornLipMat, false, true));
  group.add(rectBox({ minX: n.maxX + 0.15, maxX: b.maxX, minZ: 0.15, maxZ: 0.28 }, skH - 0.22, skH + 0.08, wornLipMat, false, true));

  // Splintered wood shards flanking the damaged skirting opening
  const splinterL = boxMesh(0.45, 1.5, 0.22, n.minX - 0.1, 1.45, 0.14, wornLipMat, true, true);
  splinterL.rotation.z = -0.22;
  group.add(splinterL);
  const splinterR = boxMesh(0.4, 1.35, 0.22, n.maxX + 0.08, 1.5, 0.14, wornLipMat, true, true);
  splinterR.rotation.z = 0.26;
  group.add(splinterR);
  const splinterTop = boxMesh(n.maxX - n.minX + 0.6, 0.35, 0.24, (n.minX + n.maxX) / 2, nestHeadHeight + 0.05, 0.14, wornLipMat, true, true);
  splinterTop.rotation.z = 0.03;
  group.add(splinterTop);

  // Frayed crimson-ochre cloth caught in the damaged skirting corner (home landmark on return trip)
  const clothAnchor = new THREE.Group();
  clothAnchor.position.set(n.maxX + 0.18, 1.78, 0.26);
  const ragMain = boxMesh(0.42, 0.95, 0.06, 0, -0.45, 0.04, clothMat, false, true);
  ragMain.rotation.z = 0.14;
  clothAnchor.add(ragMain);
  const ragStrip = boxMesh(0.18, 0.68, 0.05, -0.14, -0.58, 0.07, clothMat, false, true);
  ragStrip.rotation.z = -0.12;
  clothAnchor.add(ragStrip);
  const ragKnot = boxMesh(0.24, 0.22, 0.14, 0, 0.02, 0.02, clothMat, false, true);
  clothAnchor.add(ragKnot);
  group.add(clothAnchor);

  // 3. Low-clearance cupboard with worn timber lip & framed narrow tunnel throats
  const fp = CUPBOARD.footprint;
  const vd = CUPBOARD.voidRect;
  const uh = CUPBOARD.undersideHeight;
  const td = CUPBOARD.throatDepth;
  const lip = CUPBOARD.lipOverhang;

  // Plinth walls below the underside
  group.add(rectBox({ minX: fp.minX, maxX: fp.maxX, minZ: fp.minZ, maxZ: vd.minZ }, 0, uh, cupboardUndersideMat));
  group.add(rectBox({ minX: fp.minX, maxX: fp.maxX, minZ: vd.maxZ, maxZ: fp.maxZ }, 0, uh, cupboardUndersideMat));
  // Left (nest-side) throat cheeks + worn timber cheek jambs
  group.add(rectBox({ minX: fp.minX, maxX: fp.minX + td, minZ: vd.minZ, maxZ: throatMinZ }, 0, uh, cupboardTrimMat));
  group.add(rectBox({ minX: fp.minX, maxX: fp.minX + td, minZ: throatMaxZ, maxZ: vd.maxZ }, 0, uh, cupboardTrimMat));
  // Right (bread-side) throat cheeks
  group.add(rectBox({ minX: fp.maxX - td, maxX: fp.maxX, minZ: vd.minZ, maxZ: throatMinZ }, 0, uh, cupboardTrimMat));
  group.add(rectBox({ minX: fp.maxX - td, maxX: fp.maxX, minZ: throatMaxZ, maxZ: vd.maxZ }, 0, uh, cupboardTrimMat));

  // Worn lighter scuffed timber jamb trim right at the throat mouths so contact & gap silhouette pop
  for (const tx of [fp.minX - 0.06, fp.maxX - 0.14]) {
    group.add(boxMesh(0.2, uh, 0.18, tx + 0.1, uh / 2, throatMinZ - 0.05, wornLipMat, false, true));
    group.add(boxMesh(0.2, uh, 0.18, tx + 0.1, uh / 2, throatMaxZ + 0.05, wornLipMat, false, true));
  }

  // Squat oak corner feet framing the overhanging lip (matching reference kitchen view)
  for (const fx of [fp.minX + 0.35, fp.maxX - 0.35]) {
    group.add(boxMesh(0.7, uh, 0.72, fx, uh / 2, fp.maxZ - 0.34, wornLipMat, true, true));
  }

  // Worn timber overhang lip slab + scuffed lighter nose molding right above the gap
  group.add(
    rectBox(
      { minX: fp.minX - lip, maxX: fp.maxX + lip, minZ: fp.minZ, maxZ: fp.maxZ + lip },
      uh,
      uh + 0.45,
      wornLipMat,
    ),
  );
  // Subtle chamfered front & side edge bevel trim on the worn lip
  group.add(boxMesh(0.16, 0.24, fp.maxZ - fp.minZ + lip, fp.maxX + lip + 0.04, uh + 0.22, (fp.minZ + fp.maxZ + lip) / 2, wornLipMat, false, true));
  group.add(boxMesh(0.16, 0.24, fp.maxZ - fp.minZ + lip, fp.minX - lip - 0.04, uh + 0.22, (fp.minZ + fp.maxZ + lip) / 2, wornLipMat, false, true));
  group.add(boxMesh(fp.maxX - fp.minX + lip * 2.1, 0.24, 0.16, (fp.minX + fp.maxX) / 2, uh + 0.22, fp.maxZ + lip + 0.04, wornLipMat, false, true));

  // Main upper cupboard carcass
  group.add(
    rectBox(
      { minX: fp.minX - lip * 0.4, maxX: fp.maxX + lip * 0.4, minZ: fp.minZ, maxZ: fp.maxZ + lip * 0.35 },
      uh + 0.45,
      CUPBOARD.height,
      cupboardWoodMat,
    ),
  );
  // Decorative front door panels, iron strap hinges & handles
  for (const dx of [-5.2, 0, 5.2]) {
    const fz = fp.maxZ + lip * 0.35;
    group.add(boxMesh(4.4, 9.6, 0.25, dx, uh + 6.4, fz + 0.12, cupboardTrimMat, false, true));
    group.add(boxMesh(0.22, 1.0, 0.35, dx + 1.5, uh + 6.4, fz + 0.32, ironMat, false, false));
    group.add(boxMesh(1.1, 0.2, 0.08, dx - 1.5, uh + 9.8, fz + 0.28, ironMat, false, false));
    group.add(boxMesh(1.1, 0.2, 0.08, dx - 1.5, uh + 3.2, fz + 0.28, ironMat, false, false));
  }
  // Top cornice + decorative pewter plates on top of cupboard (y > 15.8)
  group.add(
    rectBox(
      { minX: fp.minX - lip, maxX: fp.maxX + lip, minZ: fp.minZ, maxZ: fp.maxZ + lip },
      CUPBOARD.height,
      CUPBOARD.height + 0.8,
      wornLipMat,
    ),
  );
  for (const px of [-6.0, 4.5]) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.9, 0.2, 12), pewterMat);
    plate.position.set(px, CUPBOARD.height + 0.9, 3.6);
    group.add(plate);
  }

  // 4. Solid cover furniture, crates, table, worktop, hearth + period kitchen props
  const flames: THREE.Mesh[] = [];
  for (const f of FURNITURE) {
    const cx = (f.rect.minX + f.rect.maxX) / 2;
    const cz = (f.rect.minZ + f.rect.maxZ) / 2;
    const w = f.rect.maxX - f.rect.minX;
    const d = f.rect.maxZ - f.rect.minZ;

    if (f.kind === 'crate') {
      group.add(rectBox(f.rect, 0, f.height, crateMat));
      group.add(boxMesh(w + 0.12, 0.35, d + 0.12, cx, f.height - 0.18, cz, wornLipMat));
      group.add(boxMesh(w + 0.12, 0.35, d + 0.12, cx, 0.18, cz, wornLipMat));
    } else if (f.kind === 'box') {
      group.add(rectBox(f.rect, 0, f.height, chestMat));
      group.add(boxMesh(w + 0.25, 0.45, d + 0.25, cx, f.height + 0.2, cz, wornLipMat));
      // Iron chest bands + ceramic crock on top (y > 7.4, clear of floor)
      group.add(boxMesh(w + 0.28, 0.18, 0.35, cx, f.height * 0.55, cz, ironMat, false, false));
      const crock = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.8, 1.5, 10), clayMat);
      crock.position.set(cx, f.height + 1.15, cz - 1.2);
      group.add(crock);
    } else if (f.kind === 'leg') {
      group.add(rectBox(f.rect, 0, f.height, tableMat));
      // Decorative chamfered foot collar
      group.add(boxMesh(w + 0.14, 0.6, d + 0.14, cx, 0.3, cz, wornLipMat, false, true));
    } else if (f.kind === 'counter') {
      group.add(rectBox(f.rect, 0, f.height - 1.2, counterMat));
      group.add(
        rectBox(
          { minX: f.rect.minX - 0.3, maxX: f.rect.maxX + 0.3, minZ: f.rect.minZ - 0.4, maxZ: f.rect.maxZ },
          f.height - 1.2,
          f.height,
          wornLipMat,
        ),
      );
      // Period worktop props on y = 30 (chopping board, flour sack, mixing bowl, tallow candle)
      group.add(boxMesh(3.4, 0.25, 2.4, cx - 2.0, f.height + 0.12, cz - 0.5, crateMat, false, true));
      const flourSack = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 2.4, 9), sackMat);
      flourSack.position.set(cx + 3.4, f.height + 1.2, cz + 0.4);
      group.add(flourSack);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.72, 0.85, 10), clayMat);
      bowl.position.set(cx - 5.2, f.height + 0.42, cz);
      group.add(bowl);
      const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 1.1, 8), waxMat);
      candle.position.set(cx + 0.8, f.height + 0.55, cz - 1.2);
      group.add(candle);
      const cFlame = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 6), flameMat);
      cFlame.position.set(cx + 0.8, f.height + 1.35, cz - 1.2);
      group.add(cFlame);
      flames.push(cFlame);
    } else if (f.kind === 'hearth') {
      const r = f.rect;
      const fireMinZ = r.minZ + 3.5;
      const fireMaxZ = r.maxZ - 3.5;
      const fz = (fireMinZ + fireMaxZ) / 2;
      group.add(rectBox({ minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: fireMinZ }, 0, f.height, stoneMat));
      group.add(rectBox({ minX: r.minX, maxX: r.maxX, minZ: fireMaxZ, maxZ: r.maxZ }, 0, f.height, stoneMat));
      group.add(rectBox({ minX: r.minX + 2.2, maxX: r.maxX, minZ: fireMinZ, maxZ: fireMaxZ }, 0, f.height, stoneMat));
      group.add(rectBox({ minX: r.minX, maxX: r.maxX, minZ: fireMinZ, maxZ: fireMaxZ }, 9.5, f.height, stoneMat));
      // Slate hearth slab & glowing ember logs + cauldron + flame cones
      group.add(rectBox({ minX: r.minX - 1.2, maxX: r.maxX, minZ: r.minZ - 0.5, maxZ: r.maxZ + 0.5 }, 0, 0.45, slateStoneMat));
      group.add(boxMesh(1.6, 0.75, 5.4, r.minX + 1.2, 0.78, fz, emberMat, false, false));
      for (const lz of [-1.4, 0, 1.4]) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 2.2, 7), cupboardTrimMat);
        log.rotation.z = Math.PI / 2;
        log.rotation.y = lz * 0.22;
        log.position.set(r.minX + 1.15, 1.1, fz + lz);
        group.add(log);
      }
      for (let i = 0; i < 4; i++) {
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.65 - i * 0.08, 2.4 + (i % 2) * 0.8, 6), flameMat);
        fl.position.set(r.minX + 1.2, 2.1, fz - 1.6 + i * 1.05);
        group.add(fl);
        flames.push(fl);
      }
      const pot = new THREE.Mesh(new THREE.SphereGeometry(1.45, 10, 8), ironMat);
      pot.scale.set(1, 0.82, 1);
      pot.position.set(r.minX + 1.0, 3.6, fz + 0.2);
      group.add(pot);

      // Mantle shelf & period pewter/clay vessels (y = 10.6)
      group.add(rectBox({ minX: r.minX - 1.0, maxX: r.maxX, minZ: r.minZ - 0.6, maxZ: r.maxZ + 0.6 }, 9.5, 10.6, wornLipMat));
      const pitcher = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 2.1, 9), clayMat);
      pitcher.position.set(r.minX + 0.6, 11.65, r.minZ + 2.2);
      group.add(pitcher);
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, 1.2, 8), pewterMat);
      mug.position.set(r.minX + 0.5, 11.2, r.maxZ - 2.4);
      group.add(mug);
    }
  }

  // Kitchen tabletop + cross stretchers + tabletop props (y >= 27.2, completely above rat & worker floor space)
  group.add(rectBox(TABLE.top, TABLE.topHeight, TABLE.topHeight + TABLE.topThickness, tableMat));
  const ty = TABLE.topHeight + TABLE.topThickness;
  const trencher = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.05, 0.22, 10), crateMat);
  trencher.position.set(-1.5, ty + 0.11, 17.5);
  group.add(trencher);
  const tableJug = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 2.2, 10), clayMat);
  tableJug.position.set(2.0, ty + 1.1, 18.2);
  group.add(tableJug);

  // Far perimeter oak barrels & clay crocks tucked right against outer walls (zero route/camera impact)
  const cornerProps: [number, number, number, number, THREE.Material][] = [
    [-25.6, 4.0, 1.65, 4.4, crateMat],
    [-25.6, 7.6, 1.15, 2.4, clayMat],
    [25.6, 4.2, 1.6, 4.2, crateMat],
    [25.6, 7.8, 1.1, 2.2, clayMat],
    [-25.5, 28.0, 1.7, 4.6, crateMat],
  ];
  for (const [px, pz, pr, ph, mat] of cornerProps) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(pr * 0.9, pr, ph, 10), mat);
    mesh.position.set(px, ph / 2, pz);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  scene.add(group);

  return {
    group,
    emberLight,
    update(time: number) {
      emberLight.intensity = 310 + Math.sin(time * 7.3) * 24 + Math.sin(time * 13.1) * 14;
      worktopLight.intensity = 62 + Math.sin(time * 9.1 + 1.2) * 6;
      clothAnchor.rotation.z = Math.sin(time * 1.9) * 0.04;
      flames.forEach((fl, i) => {
        fl.scale.set(1 + Math.sin(time * 14 + i) * 0.12, 0.9 + Math.cos(time * 18 + i * 1.7) * 0.22, 1);
      });
    },
  };
}
