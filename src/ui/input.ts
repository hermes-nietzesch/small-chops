import type { Vec2 } from '../config';
import type { SimInput } from '../sim/sim';

const MOVE_KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
} as const;

export const INTERACT_KEY = 'KeyE';
export const TEAR_KEY = 'KeyR';
export const SPRINT_KEYS = ['ShiftLeft', 'ShiftRight'] as const;

/** Pure held-key tracker (DOM-free, testable). */
export class KeyState {
  private down = new Set<string>();
  private pressed = new Set<string>();

  keyDown(code: string) {
    if (!this.down.has(code)) this.pressed.add(code);
    this.down.add(code);
  }

  keyUp(code: string) {
    this.down.delete(code);
  }

  isDown(code: string) {
    return this.down.has(code);
  }

  /** Edge-triggered: true once per physical press. */
  consumePressed(code: string): boolean {
    const had = this.pressed.has(code);
    this.pressed.delete(code);
    return had;
  }

  /** Clears every held key and pending press (pause, capture loss, blur). */
  clear() {
    this.down.clear();
    this.pressed.clear();
  }

  get heldCount() {
    return this.down.size;
  }

  private any(codes: readonly string[]) {
    return codes.some((c) => this.down.has(c));
  }

  /** WASD relative to the camera yaw, as a world floor direction (magnitude <= 1). */
  moveVector(cameraYaw: number): Vec2 {
    const f = (this.any(MOVE_KEYS.forward) ? 1 : 0) - (this.any(MOVE_KEYS.back) ? 1 : 0);
    const r = (this.any(MOVE_KEYS.right) ? 1 : 0) - (this.any(MOVE_KEYS.left) ? 1 : 0);
    if (f === 0 && r === 0) return { x: 0, z: 0 };
    const fx = Math.cos(cameraYaw);
    const fz = Math.sin(cameraYaw);
    // right of a camera looking along (fx, fz) is (-fz, fx)
    let x = fx * f - fz * r;
    let z = fz * f + fx * r;
    const l = Math.hypot(x, z);
    x /= l;
    z /= l;
    return { x, z };
  }

  /** Build one fixed-step input; consumes the [E] press. */
  simInput(cameraYaw: number): SimInput {
    return {
      move: this.moveVector(cameraYaw),
      interact: this.consumePressed(INTERACT_KEY),
      tear: this.isDown(TEAR_KEY),
      sprint: this.any(SPRINT_KEYS),
    };
  }
}
