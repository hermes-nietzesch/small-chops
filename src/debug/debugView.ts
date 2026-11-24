import * as THREE from 'three';
import { NEST_DELIVERY, POCKETS, THROATS, VISION, type Rect, type Vec2 } from '../config';
import type { CameraSolve } from '../camera/followCamera';
import { worldCircles } from '../sim/collision';
import { getLevel } from '../sim/level';
import { RAT_SHAPE, type SimState, foodPocket, foodShape, isSafe, ratPocket, workerVisionFor } from '../sim/sim';
import { cachedAttackFan, cachedVisibilityFan } from '../sim/worker';
import { BROOM_FAN_RAYS, STOMP_FAN_RAYS } from '../world/workerRig';

function rectOutline(r: Rect, y: number, color: number): THREE.LineLoop {
  const pts = [
    new THREE.Vector3(r.minX, y, r.minZ),
    new THREE.Vector3(r.maxX, y, r.minZ),
    new THREE.Vector3(r.maxX, y, r.maxZ),
    new THREE.Vector3(r.minX, y, r.maxZ),
  ];
  return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
}

function rectFill(r: Rect, y: number, color: number, opacity: number): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(r.maxX - r.minX, r.maxZ - r.minZ),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set((r.minX + r.maxX) / 2, y, (r.minZ + r.maxZ) / 2);
  return m;
}

function circleRing(radius: number, y: number, color: number): THREE.LineLoop {
  const pts: THREE.Vector3[] = [];
  const segs = 28;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius));
  }
  return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
}

export function isDebugRequested(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('debug') === '1';
}

export class DebugView {
  readonly enabled: boolean;
  private readonly group = new THREE.Group();
  private readonly panel: HTMLPreElement | null = null;
  private readonly ratRing: THREE.LineLoop | null = null;
  private readonly foodRings: THREE.LineLoop[] = [];
  private readonly tetherLine: THREE.Line | null = null;
  private readonly losLine: THREE.Line | null = null;
  private readonly sightOutline: THREE.LineLoop | null = null;
  private readonly sightFill: THREE.Mesh | null = null;
  private readonly snagMarker: THREE.Mesh | null = null;
  private readonly lastKnownMarker: THREE.Mesh | null = null;
  private readonly stompOutline: THREE.LineLoop | null = null;
  private readonly broomOutline: THREE.LineLoop | null = null;
  private lastSightPts: readonly Vec2[] | null = null;
  private lastAttackPts: readonly Vec2[] | null = null;

  constructor(scene: THREE.Scene, parent: HTMLElement, enabled = isDebugRequested()) {
    this.enabled = enabled;
    if (!enabled) return;

    const level = getLevel();
    // 1. Gameplay static colliders
    const cupboardSet = new Set(level.cupboard);
    for (const r of level.statics) {
      const col = cupboardSet.has(r) ? 0xff9f43 : 0x54a0ff;
      this.group.add(rectOutline(r, 0.14, col));
      this.group.add(rectFill(r, 0.08, col, 0.12));
    }

    // 2. Covered volumes (Nest Pocket & Bread Pocket) + Nest delivery zone
    for (const p of Object.values(POCKETS)) {
      for (const r of p.rects) {
        this.group.add(rectOutline(r, 0.12, 0x2ed573));
        this.group.add(rectFill(r, 0.06, 0x2ed573, 0.14));
      }
    }
    this.group.add(rectOutline(NEST_DELIVERY, 0.16, 0xeccc68));
    this.group.add(rectFill(NEST_DELIVERY, 0.09, 0xeccc68, 0.2));

    // 3. Dynamic actor collider rings
    this.ratRing = circleRing(RAT_SHAPE[0].radius, 0.18, 0x00d2d3);
    this.group.add(this.ratRing);

    for (let i = 0; i < 2; i++) {
      const fr = circleRing(1, 0.18, 0xffdd59);
      this.group.add(fr);
      this.foodRings.push(fr);
    }

    // Drag tether & Worker->Rat LOS ray
    const tetherGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.tetherLine = new THREE.Line(tetherGeo, new THREE.LineBasicMaterial({ color: 0xffffff }));
    this.group.add(this.tetherLine);

    const losGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.losLine = new THREE.Line(losGeo, new THREE.LineBasicMaterial({ color: 0x2ed573 }));
    this.group.add(this.losLine);

    // Snag marker
    this.snagMarker = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.25, 1.4, 12),
      new THREE.MeshBasicMaterial({ color: 0xff4757, wireframe: true }),
    );
    this.snagMarker.visible = false;
    this.group.add(this.snagMarker);

    // Last known rat position marker during chase/search
    this.lastKnownMarker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45, 0),
      new THREE.MeshBasicMaterial({ color: 0xffa502, wireframe: true }),
    );
    this.lastKnownMarker.visible = false;
    this.group.add(this.lastKnownMarker);

    // Clipped attack zone wireframes (exact match with pointInAttackZone & floor telegraphs)
    const stompGeo = new THREE.BufferGeometry();
    stompGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STOMP_FAN_RAYS * 3), 3));
    this.stompOutline = new THREE.LineLoop(stompGeo, new THREE.LineBasicMaterial({ color: 0xff3b30 }));
    this.stompOutline.frustumCulled = false;
    this.stompOutline.visible = false;
    this.group.add(this.stompOutline);

    const broomGeo = new THREE.BufferGeometry();
    broomGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((BROOM_FAN_RAYS + 2) * 3), 3));
    this.broomOutline = new THREE.LineLoop(broomGeo, new THREE.LineBasicMaterial({ color: 0xff6b3d }));
    this.broomOutline.frustumCulled = false;
    this.broomOutline.visible = false;
    this.group.add(this.broomOutline);

    // Exact worker sight fan overlay (polygon + crisp boundary)
    const count = VISION.fanRays + 2;
    const outlineGeo = new THREE.BufferGeometry();
    outlineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.sightOutline = new THREE.LineLoop(outlineGeo, new THREE.LineBasicMaterial({ color: 0xff6b81 }));
    this.sightOutline.frustumCulled = false;
    this.group.add(this.sightOutline);

    const fillGeo = new THREE.BufferGeometry();
    fillGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const idx: number[] = [];
    for (let i = 1; i <= VISION.fanRays; i++) idx.push(0, i + 1, i);
    fillGeo.setIndex(idx);
    this.sightFill = new THREE.Mesh(
      fillGeo,
      new THREE.MeshBasicMaterial({ color: 0xff4757, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.sightFill.frustumCulled = false;
    this.group.add(this.sightFill);

    scene.add(this.group);

    // Compact live state HUD (offset below top alert banner so it never overlaps at narrow widths)
    const panel = document.createElement('pre');
    panel.id = 'debug-hud';
    panel.style.cssText =
      'position:fixed;top:56px;right:10px;margin:0;padding:7px 9px;background:rgba(10,12,15,0.82);' +
      'color:#dfe4ea;font:11px/1.35 ui-monospace,SFMono-Regular,Consolas,monospace;border:1px solid rgba(255,255,255,0.2);' +
      'border-radius:4px;pointer-events:none;z-index:50;white-space:pre;';
    parent.appendChild(panel);
    this.panel = panel;
  }

  update(state: SimState, camSolve: CameraSolve | null, fps: number, width: number, height: number) {
    if (!this.enabled || !this.panel) return;
    const level = getLevel();

    this.ratRing!.position.set(state.rat.pos.x, 0, state.rat.pos.z);

    const circles = worldCircles({ pos: state.food.pos, yaw: state.food.yaw }, foodShape(state.food.portion));
    this.foodRings.forEach((ring, i) => {
      const c = circles[i];
      if (!c) {
        ring.visible = false;
        return;
      }
      ring.visible = true;
      ring.position.set(c.c.x, 0, c.c.z);
      ring.scale.set(c.radius, 1, c.radius);
    });

    // Tether
    const tPos = this.tetherLine!.geometry.getAttribute('position') as THREE.BufferAttribute;
    tPos.setXYZ(0, state.rat.pos.x, 0.22, state.rat.pos.z);
    tPos.setXYZ(1, state.food.pos.x, 0.22, state.food.pos.z);
    tPos.needsUpdate = true;
    this.tetherLine!.visible = state.food.held;
    (this.tetherLine!.material as THREE.LineBasicMaterial).color.setHex(state.taut ? 0xff4757 : 0x7bed9f);

    // Worker->Rat LOS ray
    const lPos = this.losLine!.geometry.getAttribute('position') as THREE.BufferAttribute;
    lPos.setXYZ(0, state.worker.pos.x, 0.26, state.worker.pos.z);
    lPos.setXYZ(1, state.rat.pos.x, 0.26, state.rat.pos.z);
    lPos.needsUpdate = true;
    (this.losLine!.material as THREE.LineBasicMaterial).color.setHex(state.ratVisible ? 0xff4757 : 0x2ed573);

    // Snag marker
    if (state.snagThroat) {
      const th = THROATS[state.snagThroat];
      this.snagMarker!.visible = true;
      this.snagMarker!.position.set(th.x, 0.7, th.z);
    } else {
      this.snagMarker!.visible = false;
    }

    // Last known marker & attack ring
    const a = state.alert;
    if (a.mode !== 'patrol') {
      this.lastKnownMarker!.visible = true;
      this.lastKnownMarker!.position.set(a.lastKnownPos.x, 0.75, a.lastKnownPos.z);
    } else {
      this.lastKnownMarker!.visible = false;
    }
    if (a.mode === 'windup' || a.mode === 'strike') {
      const rays = a.attackKind === 'broom' ? BROOM_FAN_RAYS : STOMP_FAN_RAYS;
      const fan = cachedAttackFan(a.attackKind, a.attackPos, a.attackYaw, level.sightBlockers, rays);
      if (a.attackKind === 'stomp') {
        this.stompOutline!.visible = true;
        this.broomOutline!.visible = false;
        if (fan !== this.lastAttackPts) {
          const pos = this.stompOutline!.geometry.getAttribute('position') as THREE.BufferAttribute;
          for (let i = 0; i < STOMP_FAN_RAYS; i++) pos.setXYZ(i, fan[i + 1].x, 0.2, fan[i + 1].z);
          pos.needsUpdate = true;
          this.lastAttackPts = fan;
        }
      } else {
        this.stompOutline!.visible = false;
        this.broomOutline!.visible = true;
        if (fan !== this.lastAttackPts) {
          const pos = this.broomOutline!.geometry.getAttribute('position') as THREE.BufferAttribute;
          for (let i = 0; i < fan.length; i++) pos.setXYZ(i, fan[i].x, 0.2, fan[i].z);
          pos.needsUpdate = true;
          this.lastAttackPts = fan;
        }
      }
    } else {
      this.stompOutline!.visible = false;
      this.broomOutline!.visible = false;
    }

    // Sight fan polygon (reuses cachedVisibilityFan shared with WorkerRig; skips upload when unchanged)
    const fan = cachedVisibilityFan(state.worker, level.sightBlockers, VISION.fanRays, workerVisionFor(state));
    if (fan !== this.lastSightPts) {
      const oPos = this.sightOutline!.geometry.getAttribute('position') as THREE.BufferAttribute;
      const fPos = this.sightFill!.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < fan.length; i++) {
        oPos.setXYZ(i, fan[i].x, 0.16, fan[i].z);
        fPos.setXYZ(i, fan[i].x, 0.1, fan[i].z);
      }
      oPos.needsUpdate = true;
      fPos.needsUpdate = true;
      this.lastSightPts = fan;
    }

    const rp = ratPocket(state) ?? 'exposed';
    const fp = foodPocket(state) ?? 'exposed';
    const w = state.worker;
    const alertStr =
      a.mode === 'patrol'
        ? `patrol (${w.phase.id} ${(w.phaseT * 100).toFixed(0)}%)`
        : `${a.mode}${a.mode === 'windup' || a.mode === 'strike' ? `(${a.attackKind})` : ''}${a.timer > 0 ? ` ${a.timer.toFixed(2)}s` : ''}`;
    this.panel.textContent = [
      `DEBUG (?debug=1)  ${width}x${height}  ${fps.toFixed(0)} FPS`,
      `mode: ${state.mode}${state.paused ? ' [PAUSED]' : ''}  t=${state.time.toFixed(1)}s`,
      `rat: (${state.rat.pos.x.toFixed(2)}, ${state.rat.pos.z.toFixed(2)})  spd=${state.rat.speed.toFixed(2)}${state.rat.sprinting ? ' [SPRINT]' : ''}  stam=${(state.rat.stamina * 100).toFixed(0)}%  pocket=${rp}`,
      `food: ${state.food.portion} held=${state.food.held} (${state.food.pos.x.toFixed(2)}, ${state.food.pos.z.toFixed(2)})  pocket=${fp}`,
      `snag: ${state.snagThroat ?? 'none'}  tether=${state.linkDistance.toFixed(2)}${state.taut ? ' [TAUT]' : ''}  tear=${(state.tear.progress * 200).toFixed(0)}%`,
      `alert: ${alertStr}`,
      `sight: visible=${state.ratVisible}  suspicion=${(state.suspicion * 100).toFixed(0)}%  alerts=${a.alerts}  escapes=${a.escapes}  caught=${state.detections}`,
      `checkpoint: #${state.commits} (${state.lastCommit.reason})  safeNow=${isSafe(state)}`,
      `camera: ${camSolve ? `${camSolve.low ? 'LOW' : 'HIGH'} y=${camSolve.pos.y.toFixed(2)} d=${camSolve.distance.toFixed(2)}` : 'fixed'}`,
    ].join('\n');
  }
}
