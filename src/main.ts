import * as THREE from 'three';
import './style.css';
import { CAMERA, ROOM, SIM } from './config';
import { FollowCamera } from './camera/followCamera';
import { DebugView } from './debug/debugView';
import { Simulation } from './sim/sim';
import { SoundCues } from './ui/audio';
import { Hud } from './ui/hud';
import { KeyState } from './ui/input';
import { BreadRig, FamilyRig, RatRig } from './world/actors';
import { buildKitchen } from './world/kitchen';
import { createKitchenTextures } from './world/textures';
import { WorkerRig } from './world/workerRig';

const app = document.getElementById('app') as HTMLDivElement;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

function targetPixelRatio(w: number, h: number): number {
  return w * h >= 1920 * 1080 ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
}

// Renderer (bundled Three.js, smart DPR cap & fast PCFShadowMap for >=45 FPS at 1080p+)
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

const sim = new Simulation();
sim.setPaused(true);

const keys = new KeyState();
const sound = new SoundCues();

let viewportW = Math.max(1, window.innerWidth);
let viewportH = Math.max(1, window.innerHeight);
const followCam = new FollowCamera(viewportW / viewportH);
renderer.setSize(viewportW, viewportH, false);

const debugView = new DebugView(scene, app);

// Pointer capture & graceful click-drag fallback state
let started = false;
let pointerLocked = false;
let dragFallback = false;
let dragging = false;
let lastDragX = 0;
let lastDragY = 0;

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
}

function startOrResume() {
  if (sim.state.mode !== 'playing') return;
  started = true;
  sound.unlock();
  sim.setPaused(false);
  if (!dragFallback) requestLock();
}

function replayGame() {
  sim.reset();
  keys.clear();
  dragging = false;
  ratRig.clearDust();
  breadRig.clearCrumbs();
  familyRig.reset();
  followCam.reset();
  followCam.update(sim.state.rat.pos, 0, true);
  started = true;
  sound.unlock();
  sim.setPaused(false);
  if (!dragFallback) requestLock();
}

const hud = new Hud(app, {
  onStartOrResume: startOrResume,
  onReplay: replayGame,
  onToggleMute() {
    sound.setMuted(!sound.muted);
    return sound.muted;
  },
});

// Canvas click begins/resumes or starts drag look in fallback mode
canvas.addEventListener('pointerdown', (e) => {
  if (sim.state.mode !== 'playing') return;
  if (!started || sim.state.paused) {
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
  if (!started || sim.state.paused || sim.state.mode !== 'playing') return;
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
  } else if (pointerLocked && started && sim.state.mode === 'playing' && !sim.state.paused) {
    // Pointer capture lost (e.g., Esc): pause and clear held keys & tear progress.
    pauseGame();
  }
  pointerLocked = nowLocked;
});

document.addEventListener('pointerlockerror', () => {
  enableDragFallback();
});

// Keyboard handling
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat) {
    sound.setMuted(!sound.muted);
    hud.setMutedLabel(sound.muted);
    return;
  }
  if (e.code === 'Escape') {
    if (started && sim.state.mode === 'playing' && !sim.state.paused) {
      pauseGame();
    }
    return;
  }
  if (!started || sim.state.paused || sim.state.mode !== 'playing') return;
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyR', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keys.keyDown(e.code);
});

window.addEventListener('keyup', (e) => {
  keys.keyUp(e.code);
});

// Window blur / tab hidden cleanly pauses without leaving stuck keys
window.addEventListener('blur', () => {
  if (started && sim.state.mode === 'playing' && !sim.state.paused) pauseGame();
  else keys.clear();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && started && sim.state.mode === 'playing' && !sim.state.paused) pauseGame();
});

// Live resize preserving exact game state across 1024x640 .. 3440x1440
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

// Initial framing snap before first frame
followCam.update(sim.state.rat.pos, 0, true);
ratRig.update(sim.state, 0);
breadRig.update(sim.state, 0, 0);
workerRig.update(sim.state, 0);
familyRig.update(sim.state, 0, 0);

// Fixed-timestep main loop
let lastNow = performance.now();
let accumulator = 0;
let visualTime = 0;
let fps = 60;
let wasDelivered = false;

function handleDeliveryShot() {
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

function frame(now: number) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  if (rawDt > 0.0001) fps = fps * 0.9 + (1 / rawDt) * 0.1;

  if (!sim.state.paused) {
    visualTime += rawDt;
  }

  if (started && !sim.state.paused && sim.state.mode === 'playing') {
    accumulator += rawDt;
    let steps = 0;
    while (accumulator >= SIM.dt && steps < SIM.maxStepsPerFrame) {
      const events = sim.step(keys.simInput(followCam.yaw));
      breadRig.consumeEvents(events);
      workerRig.consumeEvents(events);
      hud.consumeEvents(events);
      sound.consume(sim.state, events);
      for (const e of events) {
        if (e.type === 'attackStrike') {
          const d = Math.hypot(sim.state.rat.pos.x - e.pos.x, sim.state.rat.pos.z - e.pos.z);
          const near = Math.max(0.08, 1 - d / 16);
          followCam.addShake((e.kind === 'stomp' ? 0.34 : 0.2) * near, 0.24);
        } else if (e.type === 'caught') {
          followCam.addShake(0.45, 0.42);
        } else if (e.type === 'spotted') {
          followCam.addShake(0.12, 0.16);
        }
      }
      accumulator -= SIM.dt;
      steps++;
      if (events.some((e) => e.type === 'delivered')) {
        accumulator = 0;
        break;
      }
    }
  } else {
    accumulator = 0;
  }

  if (sim.state.mode === 'delivered' && !wasDelivered) {
    wasDelivered = true;
    handleDeliveryShot();
  } else if (sim.state.mode === 'playing') {
    wasDelivered = false;
  }

  const animDt = sim.state.paused ? 0 : rawDt;
  kitchen.update(visualTime);
  const hidePieceForSharing = familyRig.update(sim.state, animDt, visualTime);
  ratRig.update(sim.state, visualTime, animDt);
  breadRig.update(sim.state, animDt, visualTime, hidePieceForSharing, ratRig.getMouthWorldPos());
  workerRig.update(sim.state, visualTime, animDt);
  followCam.update(sim.state.rat.pos, rawDt, false, sim.state.rat.sprinting);

  hud.update(sim.state, started, followCam.yaw, rawDt);
  debugView.update(sim.state, followCam.last, fps, viewportW, viewportH);

  renderer.render(scene, followCam.camera);
}

requestAnimationFrame(frame);
