import * as THREE from 'three';
import './style.css';
import { CAMERA, CUPBOARD, ROOM, SIM } from './config';
import { FollowCamera } from './camera/followCamera';
import { DebugView } from './debug/debugView';
import { Evening2Simulation, EVENING2, canBiteCloth, getEvening2Level } from './sim/evening2';
import { pointInRect, segmentBlocked } from './sim/geometry';
import { Simulation } from './sim/sim';
import { SoundCues } from './ui/audio';
import { type EveningId, Hud } from './ui/hud';
import { KeyState } from './ui/input';
import { BreadRig, FamilyRig, RatRig } from './world/actors';
import { Evening2World } from './world/evening2World';
import { buildKitchen } from './world/kitchen';
import { createKitchenTextures } from './world/textures';
import { WorkerRig } from './world/workerRig';

const app = document.getElementById('app') as HTMLDivElement;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

function targetPixelRatio(w: number, h: number): number {
  return w * h >= 1920 * 1080 ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
}

// Default to Evening 2 rescue prototype unless `?evening=1` is requested
function initialEveningFromUrl(): EveningId {
  if (typeof window === 'undefined') return 2;
  return new URLSearchParams(window.location.search).get('evening') === '1' ? 1 : 2;
}

let activeEvening: EveningId = initialEveningFromUrl();

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(targetPixelRatio(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight)));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const textures = createKitchenTextures();
const kitchen = buildKitchen(scene, textures);
const ratRig = new RatRig(scene, textures);
const breadRig = new BreadRig(scene, textures);
const familyRig = new FamilyRig(scene, textures);
const workerRig = new WorkerRig(scene, textures);
const evening2World = new Evening2World(scene, textures);

const sim = new Simulation();
sim.setPaused(true);
const e2Sim = new Evening2Simulation();
e2Sim.setPaused(true);

const keys = new KeyState();
const sound = new SoundCues();

let viewportW = Math.max(1, window.innerWidth);
let viewportH = Math.max(1, window.innerHeight);
const followCam = new FollowCamera(viewportW / viewportH);
renderer.setSize(viewportW, viewportH, false);

const debugView = new DebugView(scene, app);

let started = false;
let pointerLocked = false;
let dragFallback = false;
let dragging = false;
let lastDragX = 0;
let lastDragY = 0;

function activePaused(): boolean {
  return activeEvening === 1 ? sim.state.paused : e2Sim.state.paused;
}

function activeFinished(): boolean {
  return activeEvening === 1 ? sim.state.mode !== 'playing' : e2Sim.state.mode !== 'playing';
}

function activeRatPos() {
  return activeEvening === 1 ? sim.state.rat.pos : e2Sim.state.rat.pos;
}

function activeSprinting(): boolean {
  return activeEvening === 1 ? sim.state.rat.sprinting : e2Sim.state.rat.sprinting;
}

function syncEveningSceneVisibility() {
  const isE1 = activeEvening === 1;
  breadRig.setVisible(isE1);
  familyRig.setVisible(isE1);
  evening2World.setVisible(!isE1);
  hud.setEvening(activeEvening);
}

function supportsPointerLock(): boolean {
  return typeof canvas.requestPointerLock === 'function' && 'pointerLockElement' in document;
}

function enableDragFallback() {
  dragFallback = true;
  hud.setDragFallback(true);
}

function requestLock() {
  if (!supportsPointerLock()) {
    enableDragFallback();
    return;
  }
  try {
    const res = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
    if (res && typeof res.catch === 'function') {
      res.catch(() => enableDragFallback());
    }
  } catch {
    enableDragFallback();
  }
}

function releaseLock() {
  try {
    if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
      document.exitPointerLock();
    }
  } catch {
    // Ignore exit errors
  }
}

function pauseGame() {
  keys.clear();
  dragging = false;
  sim.setPaused(true);
  e2Sim.setPaused(true);
}

function startOrResume() {
  if (activeFinished()) return;
  started = true;
  sound.unlock();
  sim.setPaused(activeEvening !== 1);
  e2Sim.setPaused(activeEvening !== 2);
  if (!dragFallback) requestLock();
}

function replayGame() {
  sim.reset();
  e2Sim.reset();
  keys.clear();
  dragging = false;
  ratRig.clearDust();
  breadRig.clearCrumbs();
  familyRig.reset();
  followCam.reset();
  hud.clearTransient();
  syncEveningSceneVisibility();
  followCam.update(activeRatPos(), 0, true);
  started = true;
  sound.unlock();
  sim.setPaused(activeEvening !== 1);
  e2Sim.setPaused(activeEvening !== 2);
  if (!dragFallback) requestLock();
}

function selectEvening(evening: EveningId) {
  if (evening === activeEvening) return;
  activeEvening = evening;
  if (started) {
    replayGame();
  } else {
    sim.reset();
    e2Sim.reset();
    sim.setPaused(true);
    e2Sim.setPaused(true);
    followCam.reset();
    hud.clearTransient();
    syncEveningSceneVisibility();
    followCam.update(activeRatPos(), 0, true);
  }
}

const hud = new Hud(app, {
  initialEvening: activeEvening,
  onStartOrResume: startOrResume,
  onReplay: replayGame,
  onSelectEvening: selectEvening,
  onToggleMute() {
    sound.setMuted(!sound.muted);
    return sound.muted;
  },
});

canvas.addEventListener('pointerdown', (e) => {
  if (activeFinished()) return;
  if (!started || activePaused()) {
    startOrResume();
    return;
  }
  if (!pointerLocked && e.button === 0) {
    if (!dragFallback) requestLock();
    dragging = true;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
  }
});

window.addEventListener('pointermove', (e) => {
  if (!started || activePaused() || activeFinished()) return;
  if (pointerLocked) {
    followCam.look(e.movementX, e.movementY, CAMERA.mouseSensitivity);
  } else if (dragging) {
    const dx = e.clientX - lastDragX;
    const dy = e.clientY - lastDragY;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    followCam.look(dx, dy, CAMERA.dragSensitivity);
  }
});

window.addEventListener('pointerup', () => {
  dragging = false;
});

document.addEventListener('pointerlockchange', () => {
  const nowLocked = document.pointerLockElement === canvas;
  if (nowLocked) {
    dragFallback = false;
    hud.setDragFallback(false);
  } else if (pointerLocked && started && !activeFinished() && !activePaused()) {
    pauseGame();
  }
  pointerLocked = nowLocked;
});

document.addEventListener('pointerlockerror', () => {
  enableDragFallback();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat) {
    sound.setMuted(!sound.muted);
    hud.setMutedLabel(sound.muted);
    return;
  }
  if (e.code === 'Escape') {
    if (started && !activeFinished() && !activePaused()) {
      pauseGame();
    }
    return;
  }
  if (!started || activePaused() || activeFinished()) return;
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyR', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keys.keyDown(e.code);
});

window.addEventListener('keyup', (e) => {
  keys.keyUp(e.code);
});

window.addEventListener('blur', () => {
  if (started && !activeFinished() && !activePaused()) pauseGame();
  else keys.clear();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && started && !activeFinished() && !activePaused()) pauseGame();
});

function handleResize() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  if (w === viewportW && h === viewportH) return;
  viewportW = w;
  viewportH = h;
  renderer.setPixelRatio(targetPixelRatio(w, h));
  renderer.setSize(w, h, false);
  followCam.setAspect(w / h);
}
window.addEventListener('resize', handleResize);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(handleResize).observe(app);
}

syncEveningSceneVisibility();
followCam.update(activeRatPos(), 0, true);
ratRig.update(sim.state, 0);
breadRig.update(sim.state, 0, 0);
workerRig.update(sim.state, 0);
familyRig.update(sim.state, 0, 0);
evening2World.update(e2Sim.state, 0);

let lastNow = performance.now();
let accumulator = 0;
let visualTime = 0;
let fps = 60;
let wasEnded = false;

function handleEvening1DeliveryShot() {
  const cx = (ROOM.nestOpening.minX + ROOM.nestOpening.maxX) / 2;
  const food = sim.state.food.pos;
  followCam.setFixedShot(
    new THREE.Vector3(cx + 0.6, 2.35, 3.6),
    new THREE.Vector3((cx + food.x) / 2, 0.45, Math.min(-0.6, food.z)),
  );
  keys.clear();
  dragging = false;
  releaseLock();
}

function handleEvening2HomeShot() {
  const r = e2Sim.state.rat.pos;
  const c = e2Sim.state.companion.pos;
  const midX = (r.x + c.x) / 2;
  const midZ = (r.z + c.z) / 2;
  const underCupboard = midZ < CUPBOARD.footprint.maxZ + 0.4;
  const camX = Math.max(-15.2, Math.min(-10.8, midX - 2.3));
  const camZ = Math.min(9.6, midZ + 2.7);
  const camY = underCupboard ? 1.25 : 2.15;
  followCam.setFixedShot(
    new THREE.Vector3(camX, camY, camZ),
    new THREE.Vector3(midX, 0.35, midZ),
  );
  keys.clear();
  dragging = false;
  releaseLock();
}

function handleWorkerFeedback(events: readonly { type: string; pos?: { x: number; z: number }; kind?: 'stomp' | 'broom' }[], ratPos: { x: number; z: number }) {
  for (const e of events) {
    if (e.type === 'attackStrike' && e.pos) {
      const d = Math.hypot(ratPos.x - e.pos.x, ratPos.z - e.pos.z);
      const near = Math.max(0.08, 1 - d / 16);
      followCam.addShake((e.kind === 'stomp' ? 0.34 : 0.2) * near, 0.24);
    } else if (e.type === 'caught') {
      followCam.addShake(0.45, 0.42);
    } else if (e.type === 'spotted') {
      followCam.addShake(0.12, 0.16);
    }
  }
}

function activeCamFraming(): { target: { x: number; z: number }; yawOffset: number; extraDist: number } {
  if (activeEvening !== 2) return { target: sim.state.rat.pos, yawOffset: 0, extraDist: 0 };
  const s = e2Sim.state;
  const climbingOrPaws = s.companion.phase === 'placing_paws' || s.companion.phase === 'climbing_down';
  const inEastLedgeView =
    s.rat.pos.x > -2.6 &&
    s.rat.pos.x < (climbingOrPaws ? 9.2 : 7.2) &&
    s.rat.pos.z > 2.2 &&
    s.rat.pos.z < 5.8 &&
    (s.cloth.held || climbingOrPaws || canBiteCloth(s));
  if (inEastLedgeView) {
    const focusX = s.cloth.held
      ? s.rat.pos.x * 0.58 + s.cloth.tip.x * 0.42
      : climbingOrPaws
        ? s.rat.pos.x * 0.28 + s.companion.pos.x * 0.72
        : s.rat.pos.x * 0.65 + EVENING2.clothAnchor.x * 0.35;
    // Angle slightly sideways (~0.34 rad) toward the open +z tunnel space so muzzle, unrolling cloth,
    // bare ledge drop, and companion paws read cleanly without mutating WASD camera-relative axes.
    return { target: { x: focusX, z: s.rat.pos.z }, yawOffset: 0.34, extraDist: 0 };
  }

  // Escort crossing framing: pull slightly wider in open kitchen and bias gently toward the companion
  // so rounding table legs and corner waits keep both rats legible without losing sight of danger.
  if (s.reunionCommitted && s.companion.phase === 'escorting' && !pointInRect(s.rat.pos, CUPBOARD.footprint)) {
    const dx = s.companion.pos.x - s.rat.pos.x;
    const dz = s.companion.pos.z - s.rat.pos.z;
    const gap = Math.hypot(dx, dz);
    const extraDist = s.rat.pos.z > 7.2 ? Math.min(1.45, Math.max(0.5, (gap - 1.15) * 0.45)) : 0;
    let target = s.rat.pos;
    if (gap > 0.2 && gap < 6.0) {
      const bias = Math.min(0.24, Math.max(0.06, (gap - 1.3) * 0.08));
      const shift = Math.min(0.85, gap * bias);
      const cand = { x: s.rat.pos.x + (dx / gap) * shift, z: s.rat.pos.z + (dz / gap) * shift };
      const blockers = getEvening2Level().sightBlockers;
      if (!segmentBlocked(s.rat.pos, cand, blockers) && !blockers.some((r) => pointInRect(cand, r))) {
        target = cand;
      }
    }
    return { target, yawOffset: 0, extraDist };
  }

  return { target: s.rat.pos, yawOffset: 0, extraDist: 0 };
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  if (rawDt > 0.0001) fps = fps * 0.9 + (1 / rawDt) * 0.1;

  if (!activePaused()) {
    visualTime += rawDt;
  }

  if (started && !activePaused() && !activeFinished()) {
    accumulator += rawDt;
    let steps = 0;
    while (accumulator >= SIM.dt && steps < SIM.maxStepsPerFrame) {
      if (activeEvening === 1) {
        const events = sim.step(keys.simInput(followCam.yaw));
        breadRig.consumeEvents(events);
        workerRig.consumeEvents(events);
        hud.consumeEvents(events);
        sound.consume(sim.state, events);
        handleWorkerFeedback(events, sim.state.rat.pos);
        accumulator -= SIM.dt;
        steps++;
        if (events.some((e) => e.type === 'delivered')) {
          accumulator = 0;
          break;
        }
      } else {
        const events = e2Sim.step(keys.simInput(followCam.yaw));
        workerRig.consumeEvents(events);
        hud.consumeEvening2Events(events);
        sound.consumeEvening2(e2Sim.state, events);
        handleWorkerFeedback(events, e2Sim.state.rat.pos);
        accumulator -= SIM.dt;
        steps++;
        if (events.some((e) => e.type === 'home')) {
          accumulator = 0;
          break;
        }
      }
    }
  } else {
    accumulator = 0;
  }

  const endedNow = activeFinished();
  if (endedNow && !wasEnded) {
    wasEnded = true;
    if (activeEvening === 1) handleEvening1DeliveryShot();
    else handleEvening2HomeShot();
  } else if (!endedNow) {
    wasEnded = false;
  }

  const animDt = activePaused() ? 0 : rawDt;
  kitchen.update(visualTime);

  if (activeEvening === 1) {
    const hidePieceForSharing = familyRig.update(sim.state, animDt, visualTime);
    ratRig.update(sim.state, visualTime, animDt);
    breadRig.update(sim.state, animDt, visualTime, hidePieceForSharing, ratRig.getMouthWorldPos());
    workerRig.update(sim.state, visualTime, animDt);
    hud.update(sim.state, started, followCam.yaw, rawDt);
  } else {
    ratRig.updateForEvening2(e2Sim.state, visualTime, animDt);
    evening2World.update(e2Sim.state, visualTime);
    workerRig.update(e2Sim.state, visualTime, animDt);
    hud.updateEvening2(e2Sim.state, started, followCam.yaw, rawDt);
  }

  const camFrame = activeCamFraming();
  followCam.update(camFrame.target, rawDt, false, activeSprinting(), camFrame.yawOffset, camFrame.extraDist);
  debugView.update(sim.state, followCam.last, fps, viewportW, viewportH);

  renderer.render(scene, followCam.camera);
}

requestAnimationFrame(frame);
